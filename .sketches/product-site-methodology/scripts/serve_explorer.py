#!/usr/bin/env python3
"""Thin LAN HTTP server for the Product Taste & Reference Explorer.

Zero external dependencies (Python 3.10+ stdlib only).
Rebuilds explorer/data/workspace-data.json on startup and serves static files
plus minimal action endpoints (/actions/rebuild, /actions/calibrate, /actions/curate).
"""

from __future__ import annotations

import argparse
import json
import mimetypes
import os
import sys
from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any
from urllib.parse import unquote, urlparse

SCRIPTS_DIR = Path(__file__).resolve().parent
ROOT_DIR = SCRIPTS_DIR.parent
JUDGMENT_DIR = ROOT_DIR / "judgment"
EXPLORER_DIR = ROOT_DIR / "explorer"

for p in (SCRIPTS_DIR, JUDGMENT_DIR):
    if str(p) not in sys.path:
        sys.path.insert(0, str(p))

import build_explorer_data  # noqa: E402
import engine  # noqa: E402

ALLOWED_STATIC_EXTENSIONS = frozenset(
    {".html", ".css", ".js", ".json", ".svg", ".png", ".jpg", ".jpeg", ".webp", ".gif", ".ico", ".woff2"}
)


def resolve_confined_path(base_dir: Path, rel_path: str) -> tuple[Path | None, bool]:
    """Resolve rel_path strictly inside base_dir, rejecting traversal and null bytes."""
    if "\x00" in rel_path:
        return (None, False)
    decoded = unquote(rel_path)
    if not decoded or "\x00" in decoded or decoded.startswith("/") or "\\" in decoded:
        return (None, False)
    parts = decoded.split("/")
    if any(part in ("", ".", "..") for part in parts):
        return (None, False)
    base_resolved = base_dir.resolve()
    target = (base_resolved / Path(*parts)).resolve()
    try:
        target.relative_to(base_resolved)
    except ValueError:
        return (None, False)
    return (target, True)


class ExplorerServer(ThreadingHTTPServer):
    allow_reuse_address = True

    def __init__(
        self,
        server_address: tuple[str, int],
        handler_class: type[BaseHTTPRequestHandler],
        *,
        explorer_dir: Path = EXPLORER_DIR,
        root_dir: Path = ROOT_DIR,
    ) -> None:
        super().__init__(server_address, handler_class)
        self.explorer_dir = explorer_dir
        self.root_dir = root_dir


class ExplorerHandler(BaseHTTPRequestHandler):
    server: ExplorerServer

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        sys.stderr.write(f"[explorer] {self.address_string()} - {format % args}\n")

    def _send_bytes(
        self,
        status: int,
        data: bytes,
        content_type: str,
        *,
        cache_control: str = "no-cache",
        extra_headers: dict[str, str] | None = None,
        head_only: bool = False,
    ) -> None:
        try:
            self.send_response(status)
            self.send_header("Content-Type", content_type)
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", cache_control)
            self.send_header("X-Content-Type-Options", "nosniff")
            self.send_header("X-Explorer-Mode", "server")
            if extra_headers:
                for k, v in extra_headers.items():
                    self.send_header(k, v)
            self.end_headers()
            if not head_only:
                self.wfile.write(data)
        except (BrokenPipeError, ConnectionResetError):
            return

    def _send_json(self, status: int, payload: Any, *, head_only: bool = False) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self._send_bytes(
            status,
            body,
            "application/json; charset=utf-8",
            cache_control="no-store",
            head_only=head_only,
        )

    def _send_file(self, path: Path, *, cache_control: str = "no-cache", head_only: bool = False) -> None:
        if not path.exists() or not path.is_file():
            self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"}, head_only=head_only)
            return
        if path.suffix.lower() not in ALLOWED_STATIC_EXTENSIONS:
            self._send_json(
                HTTPStatus.FORBIDDEN,
                {"error": f"Forbidden file type: {path.suffix or 'none'}"},
                head_only=head_only,
            )
            return
        ctype, _ = mimetypes.guess_type(str(path))
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json", "image/svg+xml"):
            ctype = f"{ctype}; charset=utf-8"
        data = path.read_bytes()
        extra_headers: dict[str, str] | None = None
        if path.name == "sandbox.html":
            extra_headers = {"Content-Security-Policy": "sandbox allow-scripts"}
        self._send_bytes(
            HTTPStatus.OK,
            data,
            ctype,
            cache_control=cache_control,
            extra_headers=extra_headers,
            head_only=head_only,
        )

    def _read_json_body(self) -> dict[str, Any]:
        raw_len = self.headers.get("Content-Length", "0")
        try:
            length = int(raw_len)
        except ValueError as exc:
            raise ValueError("Invalid Content-Length") from exc
        if length <= 0:
            return {}
        if length > 2 * 1024 * 1024:
            raise ValueError("Request body too large")
        raw = self.rfile.read(length)
        try:
            parsed = json.loads(raw.decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise ValueError(f"Invalid JSON body: {exc}") from exc
        if not isinstance(parsed, dict):
            raise ValueError("JSON body must be an object")
        return parsed

    def _dispatch_get(self, *, head_only: bool = False) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path in ("/", "/index.html"):
            self._send_file(self.server.explorer_dir / "index.html", head_only=head_only)
            return

        if path == "/health":
            self._send_json(
                HTTPStatus.OK,
                {
                    "ok": True,
                    "mode": "server",
                    "capabilities": {"rebuild": True, "calibrate": True, "curate": True},
                },
                head_only=head_only,
            )
            return

        if path == "/data/workspace-data.json":
            data_file = self.server.explorer_dir / "data" / "workspace-data.json"
            if not data_file.exists():
                build_explorer_data.build_workspace_data(
                    root_dir=self.server.root_dir,
                    out_dir=self.server.explorer_dir / "data",
                )
            self._send_file(data_file, cache_control="no-store", head_only=head_only)
            return

        rel = path.lstrip("/")
        target, safe = resolve_confined_path(self.server.explorer_dir, rel)
        if not safe or target is None:
            self._send_json(HTTPStatus.FORBIDDEN, {"error": "Forbidden path"}, head_only=head_only)
            return
        self._send_file(target, head_only=head_only)

    def do_HEAD(self) -> None:  # noqa: N802
        try:
            self._dispatch_get(head_only=True)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled HEAD error: %s", exc)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)}, head_only=True)

    def do_GET(self) -> None:  # noqa: N802
        try:
            self._dispatch_get(head_only=False)
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled GET error: %s", exc)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})

    def _dispatch_post(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        try:
            body = self._read_json_body()
        except ValueError as exc:
            self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
            return

        if path == "/actions/rebuild":
            workspace = build_explorer_data.build_workspace_data(
                root_dir=self.server.root_dir,
                out_dir=self.server.explorer_dir / "data",
            )
            self._send_json(HTTPStatus.OK, workspace)
            return

        if path == "/actions/calibrate":
            target = str(body.get("target") or "").strip()
            dimension = str(body.get("dimension") or "").strip()
            direction = str(body.get("direction") or "").strip()
            note = str(body.get("note") or "").strip()
            archetypes_raw = body.get("archetypes")
            archetypes = (
                [str(x).strip() for x in archetypes_raw if str(x).strip()]
                if isinstance(archetypes_raw, list)
                else ["*"]
            )
            if not target:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "target is required"})
                return
            try:
                record = engine.add_calibration(
                    target=target,
                    dimension=dimension,
                    direction=direction,
                    note=note,
                    archetypes=archetypes or ["*"],
                    base_dir=self.server.root_dir / "judgment",
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            workspace = build_explorer_data.build_workspace_data(
                root_dir=self.server.root_dir,
                out_dir=self.server.explorer_dir / "data",
            )
            self._send_json(HTTPStatus.CREATED, {"calibration": record, "workspace": workspace})
            return

        if path == "/actions/curate":
            pid = str(body.get("id") or "").strip()
            action = str(body.get("action") or "").strip()
            reason = str(body.get("reason") or "").strip()
            if not pid or action not in ("approve", "reject"):
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": "id and action (approve|reject) are required"})
                return
            try:
                result = engine.curate_proposal(
                    pid,
                    action,
                    reason=reason,
                    base_dir=self.server.root_dir / "judgment",
                )
            except ValueError as exc:
                self._send_json(HTTPStatus.BAD_REQUEST, {"error": str(exc)})
                return
            workspace = build_explorer_data.build_workspace_data(
                root_dir=self.server.root_dir,
                out_dir=self.server.explorer_dir / "data",
            )
            self._send_json(HTTPStatus.OK, {"curated": result, "workspace": workspace})
            return

        self._send_json(HTTPStatus.NOT_FOUND, {"error": "Not found"})

    def do_POST(self) -> None:  # noqa: N802
        try:
            self._dispatch_post()
        except (BrokenPipeError, ConnectionResetError):
            return
        except Exception as exc:  # noqa: BLE001
            self.log_message("Unhandled POST error: %s", exc)
            self._send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": str(exc)})


def main() -> int:
    default_host = os.environ.get("EXPLORER_HOST", "").strip() or "192.168.10.10"
    raw_port = os.environ.get("EXPLORER_PORT", "").strip()
    try:
        default_port = int(raw_port) if raw_port else 8819
    except ValueError:
        default_port = 8819

    parser = argparse.ArgumentParser(description="LAN Product Taste & Reference Explorer Server")
    parser.add_argument("--host", default=default_host, help=f"Bind host (default: {default_host})")
    parser.add_argument("--port", type=int, default=default_port, help=f"Bind port (default: {default_port})")
    parser.add_argument("--lan-ip", default="", help="Optional LAN IP for printed URL banner")
    args = parser.parse_args()

    build_explorer_data.build_workspace_data(root_dir=ROOT_DIR, out_dir=EXPLORER_DIR / "data")

    try:
        server = ExplorerServer((args.host, args.port), ExplorerHandler)
    except OSError as exc:
        print(
            f"Error: failed to bind explorer server to {args.host}:{args.port}: {exc}\n"
            "Hint: check port availability or pass --host 127.0.0.1 --port <port>.",
            file=sys.stderr,
        )
        return 1

    actual_host, actual_port = server.server_address[:2]
    display_host = args.lan_ip.strip() or actual_host
    print(f"URL: http://{display_host}:{actual_port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
