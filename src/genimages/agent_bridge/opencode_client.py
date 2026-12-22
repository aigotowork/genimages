"""Zero-dependency HTTP client for the local OpenCode V2 server (T-92 · ADR-025).

Auto-discovers server URL (`OPENCODE_SERVER_URL` or `opencode service status`) and
Basic Auth password (`OPENCODE_SERVER_PASSWORD` or `~/.config/opencode/service.json`).
Never exposes credentials in return payloads or error messages.
"""

from __future__ import annotations

import base64
import json
import os
import re
import subprocess
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

PROJECT_AGENT_IDS = frozenset(
    {
        "product-shaper",
        "visual-director",
        "prototype-crafter",
        "design-reviewer",
    }
)

_URL_RE = re.compile(r"https?://[^\s'\"<>]+")
_DEFAULT_SERVICE_JSON = Path.home() / ".config" / "opencode" / "service.json"


class OpenCodeError(RuntimeError):
    """Raised when the local OpenCode V2 service is unreachable or returns an error."""

    def __init__(self, message: str, *, status_code: int | None = None) -> None:
        super().__init__(message)
        self.status_code = status_code


def _normalize_url(raw: str) -> str:
    url = str(raw or "").strip().rstrip("/")
    if not url:
        return ""
    parsed = urllib.parse.urlparse(url)
    if parsed.hostname == "0.0.0.0":
        netloc = f"127.0.0.1:{parsed.port}" if parsed.port else "127.0.0.1"
        url = urllib.parse.urlunparse((parsed.scheme, netloc, parsed.path.rstrip("/"), "", "", ""))
    return url


def discover_opencode_url() -> str:
    """Resolve OpenCode V2 base URL from env or `opencode service status`."""
    env_url = _normalize_url(os.environ.get("OPENCODE_SERVER_URL", ""))
    if env_url:
        return env_url
    try:
        proc = subprocess.run(
            ["opencode", "service", "status"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
        output = f"{proc.stdout or ''}\n{proc.stderr or ''}"
        match = _URL_RE.search(output)
        if match:
            return _normalize_url(match.group(0))
    except (OSError, subprocess.SubprocessError):
        pass
    return ""


def discover_opencode_password(service_json_path: Path | None = None) -> str:
    """Resolve OpenCode V2 Basic Auth password from env or `~/.config/opencode/service.json`."""
    env_pw = os.environ.get("OPENCODE_SERVER_PASSWORD", "").strip()
    if env_pw:
        return env_pw
    cfg_path = service_json_path or _DEFAULT_SERVICE_JSON
    if cfg_path.is_file():
        try:
            data = json.loads(cfg_path.read_text(encoding="utf-8"))
            if isinstance(data, dict):
                pw = str(data.get("password") or "").strip()
                if pw:
                    return pw
        except (OSError, json.JSONDecodeError):
            pass
    return ""


class OpenCodeClient:
    """Stdlib `urllib.request` client for OpenCode V2 REST API."""

    def __init__(
        self,
        base_url: str | None = None,
        password: str | None = None,
        *,
        timeout: float = 12.0,
        service_json_path: Path | None = None,
    ) -> None:
        self._explicit_url = _normalize_url(base_url) if base_url else ""
        self._explicit_password = password if password is not None else None
        self._service_json_path = service_json_path
        self.timeout = float(timeout)

    def resolve_url(self) -> str:
        return self._explicit_url or discover_opencode_url()

    def _resolve_password(self) -> str:
        if self._explicit_password is not None:
            return self._explicit_password
        return discover_opencode_password(self._service_json_path)

    def _build_headers(self, directory: str = "", *, has_body: bool = False) -> dict[str, str]:
        headers: dict[str, str] = {"Accept": "application/json"}
        if has_body:
            headers["Content-Type"] = "application/json"
        if directory:
            headers["x-opencode-directory"] = directory
        pw = self._resolve_password()
        if pw:
            token = base64.b64encode(f"opencode:{pw}".encode("utf-8")).decode("ascii")
            headers["Authorization"] = f"Basic {token}"
        return headers

    def _request(
        self,
        method: str,
        path: str,
        *,
        directory: str = "",
        query: dict[str, Any] | None = None,
        body: dict[str, Any] | None = None,
        timeout: float | None = None,
    ) -> tuple[Any, dict[str, str]]:
        base = self.resolve_url()
        if not base:
            raise OpenCodeError("未检测到本地 OpenCode V2 服务地址（请设置 OPENCODE_SERVER_URL 或启动 opencode service）")
        url = f"{base}{path}"
        if query:
            qs = urllib.parse.urlencode({k: v for k, v in query.items() if v is not None and v != ""})
            if qs:
                url = f"{url}?{qs}"
        data_bytes = json.dumps(body, ensure_ascii=False).encode("utf-8") if body is not None else None
        headers = self._build_headers(directory, has_body=body is not None)
        req = urllib.request.Request(url, data=data_bytes, headers=headers, method=method.upper())
        try:
            with urllib.request.urlopen(req, timeout=timeout or self.timeout) as resp:
                raw = resp.read()
                resp_headers = {k.lower(): v for k, v in resp.headers.items()} if getattr(resp, "headers", None) else {}
                if not raw:
                    return {}, resp_headers
                text = raw.decode("utf-8", errors="replace")
                try:
                    return json.loads(text), resp_headers
                except json.JSONDecodeError:
                    return {"raw": text}, resp_headers
        except urllib.error.HTTPError as exc:
            detail = ""
            try:
                err_body = exc.read().decode("utf-8", errors="replace")[:280]
                detail = f": {err_body}" if err_body else ""
            except Exception:
                pass
            raise OpenCodeError(
                f"OpenCode API 返回 HTTP {exc.code} ({method.upper()} {path}){detail}",
                status_code=exc.code,
            ) from exc
        except (urllib.error.URLError, TimeoutError, OSError) as exc:
            raise OpenCodeError(f"无法连接 OpenCode 服务（{base}）：{exc}") from exc

    def status(self, directory: str = "") -> dict[str, Any]:
        """Probe local OpenCode V2 server connectivity without leaking credentials."""
        url = self.resolve_url()
        if not url:
            return {
                "connected": False,
                "version": "",
                "url": "",
                "directory": directory,
                "error": "未检测到运行中的 OpenCode V2 服务",
            }
        try:
            data, headers = self._request(
                "GET",
                "/api/info",
                directory=directory,
                timeout=min(self.timeout, 5.0),
            )
            version = str(headers.get("x-opencode-version") or "").strip()
            if not version and isinstance(data, dict):
                version = str(data.get("version") or "").strip()
            return {
                "connected": True,
                "version": version,
                "url": url,
                "directory": directory,
                "error": "",
            }
        except OpenCodeError as exc:
            return {
                "connected": False,
                "version": "",
                "url": url,
                "directory": directory,
                "error": str(exc),
            }

    def list_agents(self, directory: str) -> list[dict[str, Any]]:
        """List available OpenCode agents and tag project-specific design agents."""
        data, _ = self._request(
            "GET",
            "/api/agent",
            directory=directory,
            query={"directory": directory} if directory else None,
        )
        raw_list = (
            data
            if isinstance(data, list)
            else (data.get("data") or data.get("agents") or data.get("items") or [] if isinstance(data, dict) else [])
        )
        out: list[dict[str, Any]] = []
        for item in raw_list:
            if not isinstance(item, dict):
                continue
            aid = str(item.get("id") or item.get("name") or "").strip()
            name = str(item.get("name") or aid).strip()
            if not aid:
                continue
            out.append(
                {
                    "id": aid,
                    "name": name,
                    "description": str(item.get("description") or "").strip(),
                    "mode": str(item.get("mode") or "").strip(),
                    "color": str(item.get("color") or "").strip(),
                    "is_project_agent": aid in PROJECT_AGENT_IDS or name in PROJECT_AGENT_IDS,
                }
            )
        out.sort(key=lambda a: (0 if a["is_project_agent"] else 1, a["name"].lower()))
        return out

    def create_session(self, directory: str, title: str, agent: str | None = None) -> dict[str, Any]:
        """Create a new OpenCode session bound to `directory` and optional `agent`."""
        payload: dict[str, Any] = {
            "title": str(title or "Product Design Task").strip(),
            "location": {"directory": directory},
        }
        if agent and str(agent).strip():
            payload["agent"] = str(agent).strip()
        data, _ = self._request("POST", "/api/session", directory=directory, body=payload)
        return data if isinstance(data, dict) else {"result": data}

    def prompt_session(self, session_id: str, text: str, directory: str) -> dict[str, Any]:
        """Send a prompt message to an existing OpenCode session."""
        sid = urllib.parse.quote(str(session_id or "").strip(), safe="")
        if not sid:
            raise ValueError("session_id 不能为空")
        data, _ = self._request(
            "POST",
            f"/api/session/{sid}/prompt",
            directory=directory,
            body={"text": str(text or "")},
            timeout=max(self.timeout, 15.0),
        )
        return data if isinstance(data, dict) else {"result": data}

    def get_session(self, session_id: str, directory: str) -> dict[str, Any]:
        """Retrieve OpenCode session metadata and current state."""
        sid = urllib.parse.quote(str(session_id or "").strip(), safe="")
        if not sid:
            raise ValueError("session_id 不能为空")
        data, _ = self._request("GET", f"/api/session/{sid}", directory=directory)
        return data if isinstance(data, dict) else {"result": data}

    def get_messages(self, session_id: str, directory: str, limit: int = 30) -> list[dict[str, Any]]:
        """Fetch recent messages from an OpenCode session."""
        sid = urllib.parse.quote(str(session_id or "").strip(), safe="")
        if not sid:
            raise ValueError("session_id 不能为空")
        data, _ = self._request(
            "GET",
            f"/api/session/{sid}/message",
            directory=directory,
            query={"limit": max(1, int(limit))},
        )
        if isinstance(data, list):
            return [m for m in data if isinstance(m, dict)]
        if isinstance(data, dict):
            items = data.get("data") or data.get("messages") or data.get("items") or []
            if isinstance(items, list):
                return [m for m in items if isinstance(m, dict)]
        return []

    def interrupt_session(self, session_id: str, directory: str) -> dict[str, Any]:
        """Interrupt a running OpenCode session."""
        sid = urllib.parse.quote(str(session_id or "").strip(), safe="")
        if not sid:
            raise ValueError("session_id 不能为空")
        data, _ = self._request("POST", f"/api/session/{sid}/interrupt", directory=directory, body={})
        return data if isinstance(data, dict) else {"result": data}

    def iter_events(
        self,
        directory: str = "",
        *, 
        stop_event: Any | None = None,
        read_timeout: float = 35.0,
    ):
        """Yield parsed JSON payloads from OpenCode V2 `GET /api/event` SSE stream."""
        base = self.resolve_url()
        if not base:
            return
        headers = self._build_headers(directory, has_body=False)
        headers["Accept"] = "text/event-stream"
        req = urllib.request.Request(f"{base}/api/event", headers=headers, method="GET")
        with urllib.request.urlopen(req, timeout=read_timeout) as resp:
            data_lines: list[str] = []
            while True:
                if stop_event is not None and stop_event.is_set():
                    break
                raw_line = resp.readline()
                if not raw_line:
                    break
                line = raw_line.decode("utf-8", errors="replace").rstrip("\r\n")
                if not line:
                    if data_lines:
                        joined = "\n".join(data_lines).strip()
                        data_lines.clear()
                        if joined:
                            try:
                                parsed = json.loads(joined)
                                if isinstance(parsed, dict):
                                    yield parsed
                            except json.JSONDecodeError:
                                pass
                    continue
                if line.startswith(":"):
                    continue
                if line.startswith("data:"):
                    data_lines.append(line[5:].lstrip())
