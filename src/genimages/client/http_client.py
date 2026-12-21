"""Generic OpenAI-compatible async multi-reference image generation API client."""

from __future__ import annotations

import base64
import hashlib
import io
import json
import mimetypes
import re
import sys
import time
import uuid
from dataclasses import dataclass
from pathlib import Path
from typing import Any
from urllib.error import HTTPError, URLError
from urllib.parse import quote, urlparse
from urllib.request import Request, urlopen

from ..config import AppConfig, load_config

TERMINAL_FAILURES = {"FAILURE", "FAILED", "ERROR", "CANCELLED", "CANCELED"}
TERMINAL_SUCCESSES = {"SUCCESS", "COMPLETED", "SUCCEEDED"}
DEFAULT_MAX_REF_BYTES = 9_000_000


def _prepare_reference_image(path: Path, max_bytes: int = DEFAULT_MAX_REF_BYTES) -> tuple[bytes, str]:
    """Read a reference image and transparently compress in-memory to JPEG if it exceeds max_bytes.

    Never mutates the source file on disk.
    """
    raw_bytes = path.read_bytes()
    mime = mimetypes.guess_type(path.name)[0] or "application/octet-stream"
    if len(raw_bytes) <= max_bytes:
        return raw_bytes, mime

    from PIL import Image

    with Image.open(io.BytesIO(raw_bytes)) as src:
        if src.mode in ("RGBA", "LA") or (src.mode == "P" and "transparency" in src.info):
            bg = Image.new("RGB", src.size, (255, 255, 255))
            rgba = src.convert("RGBA")
            bg.paste(rgba, mask=rgba.split()[3])
            img = bg
        else:
            img = src.convert("RGB")

        data = raw_bytes
        for quality in (92, 85, 78):
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=quality, optimize=True)
            data = buf.getvalue()
            if len(data) <= max_bytes:
                return data, "image/jpeg"

        cur = img
        for _ in range(12):
            new_w = max(64, int(round(cur.width * 0.85)))
            new_h = max(64, int(round(cur.height * 0.85)))
            if (new_w, new_h) == cur.size:
                break
            cur = cur.resize((new_w, new_h), Image.Resampling.LANCZOS)
            buf = io.BytesIO()
            cur.save(buf, format="JPEG", quality=78, optimize=True)
            data = buf.getvalue()
            if len(data) <= max_bytes:
                return data, "image/jpeg"

        return data, "image/jpeg"


@dataclass(frozen=True)
class RemoteImageResult:
    task_id: str
    saved_paths: list[Path]
    duration_ms: int
    raw_response: dict[str, Any]


class ImageAPIClient:
    """Encapsulates submission, polling, and downloading for async image generation APIs."""

    def __init__(
        self,
        config: AppConfig | None = None,
        *,
        config_path: str | Path | None = None,
        base_url: str | None = None,
        api_key: str | None = None,
        poll_interval: float | None = None,
        timeout: float | None = None,
    ) -> None:
        if config is None:
            config = load_config(
                config_path,
                base_url=base_url,
                api_key=api_key,
                poll_interval=poll_interval,
                timeout=timeout,
            )
        self.config = config
        self.base_url = (base_url or config.provider.base_url).strip().rstrip("/")
        self._api_key = (api_key or config.provider.api_key).strip()
        self.poll_interval = max(1.0, float(poll_interval if poll_interval is not None else config.provider.poll_interval))
        self.timeout = max(1.0, float(timeout if timeout is not None else config.provider.timeout))

    def reconfigure(self, config: AppConfig) -> None:
        """Hot-reload endpoint credentials and timing parameters from an updated AppConfig."""
        self.config = config
        self.base_url = config.provider.base_url.strip().rstrip("/")
        self._api_key = config.provider.api_key.strip()
        self.poll_interval = max(1.0, float(config.provider.poll_interval))
        self.timeout = max(1.0, float(config.provider.timeout))

    def test_connection(
        self,
        *,
        base_url: str | None = None,
        api_key: str | None = None,
        timeout: float = 10.0,
    ) -> dict[str, Any]:
        """Lightweight connectivity and auth probe against the configured provider endpoint."""
        target_url = (base_url if base_url is not None else self.base_url).strip().rstrip("/")
        target_key = (api_key if api_key is not None and api_key.strip() else self._api_key).strip()
        if not target_url:
            return {"ok": False, "latency_ms": 0, "status_code": None, "message": "请先填写 Base URL"}
        if not target_key:
            return {"ok": False, "latency_ms": 0, "status_code": None, "message": "请先填写 API Key"}

        probe_url = f"{target_url}/models"
        req = Request(
            probe_url,
            headers={
                "Authorization": f"Bearer {target_key}",
                "Accept": "application/json",
            },
            method="GET",
        )
        started = time.monotonic()
        try:
            with urlopen(req, timeout=max(2.0, float(timeout))) as resp:
                code = int(getattr(resp, "status", 200) or 200)
                latency = int(round((time.monotonic() - started) * 1000))
                return {
                    "ok": 200 <= code < 400,
                    "latency_ms": latency,
                    "status_code": code,
                    "message": f"已连通（HTTP {code}）",
                }
        except HTTPError as exc:
            latency = int(round((time.monotonic() - started) * 1000))
            code = int(exc.code)
            if code in (401, 403):
                return {
                    "ok": False,
                    "latency_ms": latency,
                    "status_code": code,
                    "message": f"鉴权失败（HTTP {code}），请检查 API Key",
                }
            if code == 404:
                return {
                    "ok": False,
                    "warning": True,
                    "latency_ms": latency,
                    "status_code": code,
                    "message": "主机可达但 /models 返回 404，请确认 Base URL 路径是否正确",
                }
            return {
                "ok": False,
                "latency_ms": latency,
                "status_code": code,
                "message": f"服务返回 HTTP {code}：{exc.reason}",
            }
        except (URLError, TimeoutError, OSError) as exc:
            latency = int(round((time.monotonic() - started) * 1000))
            reason = getattr(exc, "reason", exc)
            return {
                "ok": False,
                "latency_ms": latency,
                "status_code": None,
                "message": f"连接失败：{reason}",
            }

    def _require_ready(self) -> tuple[str, str]:
        missing: list[str] = []
        if not self.base_url:
            missing.append("provider.base_url (or GENIMAGES_BASE_URL)")
        if not self._api_key:
            missing.append("provider.api_key (or GENIMAGES_API_KEY)")
        if missing:
            raise ValueError(
                f"缺少生图服务配置：{', '.join(missing)}。"
                f"请运行 `genimages config init` 并编辑 {self.config.config_path}。"
            )
        return self.base_url, self._api_key

    def generate(
        self,
        *,
        prompt: str,
        model: str,
        image_size: str,
        aspect_ratio: str,
        input_fidelity: str,
        output_dir: Path,
        prefix: str,
        refs: list[str] | None = None,
        mask: str | None = None,
    ) -> RemoteImageResult:
        self._require_ready()
        started = time.monotonic()
        payload: dict[str, Any] = {
            "model": model,
            "prompt": prompt,
            "image_size": image_size,
            "aspect_ratio": aspect_ratio,
            "input_fidelity": input_fidelity,
        }
        if mask:
            payload["mask"] = mask
        if refs:
            payload["image"] = list(refs)

        initial = self._submit(payload)
        final_result, images = self._wait_for_result(initial)
        nested = final_result.get("data") if isinstance(final_result.get("data"), dict) else {}
        task_id = str(
            final_result.get("task_id")
            or final_result.get("record_id")
            or nested.get("task_id")
            or nested.get("record_id")
            or prefix
        )
        short_id = hashlib.sha1(task_id.encode("utf-8")).hexdigest()[:8]
        safe_prefix = re.sub(r"[^a-zA-Z0-9_-]+", "-", prefix).strip("-")[:48] or "img"
        saved = self._save_images(images, output_dir, f"{safe_prefix}-{short_id}")
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return RemoteImageResult(
            task_id=task_id,
            saved_paths=saved,
            duration_ms=elapsed_ms,
            raw_response=final_result,
        )

    def query(self, task_id: str, output_dir: Path) -> RemoteImageResult:
        self._require_ready()
        started = time.monotonic()
        final_result, images = self._wait_for_result({}, known_id=task_id)
        saved = self._save_images(images, output_dir, task_id)
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return RemoteImageResult(
            task_id=task_id,
            saved_paths=saved,
            duration_ms=elapsed_ms,
            raw_response=final_result,
        )

    def _api_json(
        self,
        url: str,
        method: str = "GET",
        body: dict[str, Any] | None = None,
        headers: dict[str, str] | None = None,
        timeout: int = 60,
    ) -> dict[str, Any]:
        _, api_key = self._require_ready()
        req_headers = {"Authorization": f"Bearer {api_key}", "Accept": "application/json"}
        if headers:
            req_headers.update(headers)
        data = None
        if body is not None:
            data = json.dumps(body, ensure_ascii=False).encode("utf-8")
            req_headers["Content-Type"] = "application/json"
        request = Request(url, data=data, headers=req_headers, method=method)
        try:
            with urlopen(request, timeout=timeout) as response:
                content = response.read()
        except HTTPError as exc:
            detail = exc.read().decode("utf-8", errors="replace")
            raise RuntimeError(f"HTTP {exc.code}: {detail}") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise RuntimeError(f"请求失败：{exc}") from exc
        try:
            return json.loads(content)
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise RuntimeError("API 返回了无效 JSON") from exc

    def _multipart_request(
        self,
        url: str,
        fields: dict[str, Any],
        paths: list[str],
        idempotency_key: str,
    ) -> dict[str, Any]:
        _, api_key = self._require_ready()
        boundary = "----genimages-" + uuid.uuid4().hex
        chunks: list[bytes] = []
        for name, value in fields.items():
            chunks.extend(
                [
                    f"--{boundary}\r\n".encode(),
                    f'Content-Disposition: form-data; name="{name}"\r\n\r\n'.encode(),
                    str(value).encode("utf-8"),
                    b"\r\n",
                ]
            )
        for path_string in paths:
            path = Path(path_string).expanduser()
            if not path.is_file():
                raise ValueError(f"参考图文件不存在：{path}")
            payload_bytes, mime = _prepare_reference_image(path)
            upload_name = (
                f"{path.stem}.jpg"
                if mime == "image/jpeg" and path.suffix.lower() not in {".jpg", ".jpeg"}
                else path.name
            )
            chunks.extend(
                [
                    f"--{boundary}\r\n".encode(),
                    f'Content-Disposition: form-data; name="image"; filename="{upload_name}"\r\n'.encode(),
                    f"Content-Type: {mime}\r\n\r\n".encode(),
                    payload_bytes,
                    b"\r\n",
                ]
            )
        chunks.append(f"--{boundary}--\r\n".encode())
        req = Request(
            url,
            data=b"".join(chunks),
            headers={
                "Authorization": f"Bearer {api_key}",
                "Accept": "application/json",
                "Content-Type": f"multipart/form-data; boundary={boundary}",
                "Idempotency-Key": idempotency_key,
            },
            method="POST",
        )
        try:
            with urlopen(req, timeout=600) as response:
                content = response.read()
        except HTTPError as exc:
            raise RuntimeError(f"HTTP {exc.code}: {exc.read().decode('utf-8', errors='replace')}") from exc
        except (URLError, TimeoutError, OSError) as exc:
            raise RuntimeError(
                f"提交结果未知（{exc}）。如有 task_id/record_id，请查询原任务，不要直接重复提交。Idempotency-Key={idempotency_key}"
            ) from exc
        try:
            return json.loads(content)
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise RuntimeError("API 返回了无效 JSON") from exc

    def _submit(self, payload: dict[str, Any]) -> dict[str, Any]:
        base_url, _ = self._require_ready()
        refs = payload.get("image", [])
        fields = {
            key: payload[key]
            for key in ("model", "prompt", "n", "image_size", "aspect_ratio", "input_fidelity", "mask")
            if key in payload
        }
        idempotency_key = str(uuid.uuid4())
        url = f"{base_url}/images/async/generations"
        local_refs = [item for item in refs if not urlparse(item).scheme]
        if local_refs:
            if len(local_refs) != len(refs):
                raise ValueError("同一次请求请使用全 URL 或全本地参考图")
            return self._multipart_request(url, fields, local_refs, idempotency_key)
        if refs:
            fields["image"] = refs
        return self._api_json(url, "POST", fields, {"Idempotency-Key": idempotency_key}, timeout=600)

    @staticmethod
    def _status_and_images(result: dict[str, Any]) -> tuple[str, list[dict[str, Any]], dict[str, Any]]:
        nested = result.get("data") if isinstance(result.get("data"), dict) else {}
        status = str(result.get("status") or nested.get("status") or nested.get("state") or "").strip().upper()
        if str(result.get("code", "")).lower() in ("failed", "failure", "error"):
            status = "FAILED"
        data = result.get("data") if isinstance(result.get("data"), list) else []
        if not data and nested.get("result_url"):
            data = [{"url": nested["result_url"]}]
        images = [
            item for item in data if isinstance(item, dict) and (item.get("url") or item.get("b64_json"))
        ]
        return status, images, nested

    def _wait_for_result(
        self, result: dict[str, Any], known_id: str | None = None
    ) -> tuple[dict[str, Any], list[dict[str, Any]]]:
        base_url, _ = self._require_ready()
        deadline = time.monotonic() + self.timeout
        while True:
            status, images, nested = self._status_and_images(result)
            if status in TERMINAL_FAILURES:
                raise RuntimeError(
                    f"生成失败：{result.get('error') or nested.get('error') or json.dumps(result, ensure_ascii=False)}"
                )
            if images and status in ("", *TERMINAL_SUCCESSES):
                return result, images
            task_id = (
                result.get("task_id")
                or result.get("record_id")
                or nested.get("task_id")
                or nested.get("record_id")
                or known_id
            )
            if not task_id:
                raise RuntimeError("响应中没有图片结果或 task_id/record_id，提交结果未知，请先核对使用记录")
            remaining = deadline - time.monotonic()
            if remaining <= 0:
                raise TimeoutError(f"等待超时。使用 genimages query {task_id} 继续查询原任务")
            print(f"任务 {task_id} 状态 {status or '处理中'}，继续等待…", file=sys.stderr, flush=True)
            time.sleep(min(self.poll_interval, remaining))
            result = self._api_json(f"{base_url}/images/async/{quote(str(task_id), safe='')}", timeout=60)

    @staticmethod
    def _save_images(images: list[dict[str, Any]], output_dir: Path, prefix: str) -> list[Path]:
        output_dir.mkdir(parents=True, exist_ok=True)
        saved: list[Path] = []
        for index, image in enumerate(images, 1):
            if image.get("url"):
                url = image["url"]
                suffix = Path(urlparse(url).path).suffix or ".png"
                output = output_dir / f"{prefix}-{index}{suffix}"
                try:
                    request = Request(url, headers={"User-Agent": "Mozilla/5.0"})
                    with urlopen(request, timeout=120) as response:
                        output.write_bytes(response.read())
                except (HTTPError, URLError, TimeoutError, OSError) as exc:
                    raise RuntimeError(f"下载图片失败：{url}: {exc}") from exc
                saved.append(output)
            else:
                content = base64.b64decode(image["b64_json"])
                suffix = (
                    ".jpg"
                    if content.startswith(bytes.fromhex("ffd8ff"))
                    else ".webp"
                    if content[8:12] == b"WEBP"
                    else ".png"
                )
                output = output_dir / f"{prefix}-{index}{suffix}"
                output.write_bytes(content)
                saved.append(output)
        return saved
