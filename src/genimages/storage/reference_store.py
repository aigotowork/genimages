"""External Reference Library persistence store (V3 · ADR-015, V7 · ADR-019).

Stores external inspiration images, reference websites, and UI snippets under
`<workspace>/_references/references.json` with atomic writes, file locking,
and headless Chrome visual snapshot capture into `<workspace>/_references/assets/`.
"""

from __future__ import annotations

import contextlib
import fcntl
import hashlib
import io
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from PIL import Image

from ..contracts import product_workbench as _pw
from ..contracts.product_workbench import ExternalReference

REFERENCE_ASSET_URL_PREFIX = "/api/references/assets/"
ALLOWED_ASSET_MIME_TYPES: dict[str, str] = {
    ".png": "image/png",
    ".webp": "image/webp",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
}
_SAFE_SLUG_RE = re.compile(r"[^A-Za-z0-9._-]+")
_CHROME_CANDIDATES = (
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
)
_DEFAULT_CAPTURE_UA = (
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/131.0.0.0 Safari/537.36"
)

# Register local reference asset URL prefix so ExternalReference.validate() accepts
# locally captured screenshots served via GET /api/references/assets/<filename>.
if REFERENCE_ASSET_URL_PREFIX not in _pw.SAFE_LOCAL_IMAGE_PREFIXES:
    _pw.SAFE_LOCAL_IMAGE_PREFIXES = (*_pw.SAFE_LOCAL_IMAGE_PREFIXES, REFERENCE_ASSET_URL_PREFIX)


def _sanitize_ref_id(ref_id: str) -> str:
    cleaned = _SAFE_SLUG_RE.sub("-", (ref_id or "").strip()).strip(".-")
    return cleaned or "reference"


def _find_chrome_binary() -> str | None:
    for candidate in _CHROME_CANDIDATES:
        found = shutil.which(candidate)
        if found:
            return found
    return None


def capture_reference_snapshot(
    ref_id: str,
    url: str,
    *,
    assets_dir: Path | None = None,
    timeout: int = 12,
) -> str:
    """Capture a 1440x900 headless Chrome screenshot into `output/_references/assets/<ref_id>.png`.

    Returns `/api/references/assets/<ref_id>.png` on success, or `""` cleanly on any failure.
    """
    target_url = (url or "").strip()
    if not target_url:
        return ""
    parsed = urlparse(target_url)
    if parsed.scheme.lower() not in {"http", "https"} or not parsed.netloc:
        return ""

    host = parsed.hostname
    if not host:
        return ""
    port = parsed.port or (443 if parsed.scheme.lower() == "https" else 80)
    try:
        with socket.create_connection((host, port), timeout=min(4, max(1, int(timeout)))):
            pass
    except OSError:
        return ""

    chrome_bin = _find_chrome_binary()
    if not chrome_bin:
        return ""

    safe_id = _sanitize_ref_id(ref_id)
    dest_dir = (assets_dir or (Path("output") / "_references" / "assets")).resolve()
    try:
        dest_dir.mkdir(parents=True, exist_ok=True)
    except OSError:
        return ""

    filename = f"{safe_id}.png"
    target_path = dest_dir / filename
    tmp_path = dest_dir / f".tmp-{safe_id}-{os.getpid()}.png"

    cmd = [
        chrome_bin,
        "--headless=new",
        "--disable-gpu",
        "--no-sandbox",
        "--disable-dev-shm-usage",
        "--password-store=basic",
        "--use-mock-keychain",
        "--hide-scrollbars",
        "--virtual-time-budget=4000",
        f"--user-agent={_DEFAULT_CAPTURE_UA}",
        "--window-size=1440,900",
        f"--screenshot={tmp_path}",
        target_url,
    ]
    chrome_env = dict(os.environ)
    chrome_env.pop("DBUS_SESSION_BUS_ADDRESS", None)
    try:
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=max(1, int(timeout)),
            check=False,
            env=chrome_env,
        )
        if tmp_path.is_file() and tmp_path.stat().st_size > 0:
            os.replace(tmp_path, target_path)
            return f"{REFERENCE_ASSET_URL_PREFIX}{filename}"
    except (subprocess.TimeoutExpired, OSError):
        pass
    finally:
        if tmp_path.exists():
            with contextlib.suppress(OSError):
                tmp_path.unlink()
    return ""


MAX_UPLOAD_IMAGE_BYTES = 15 * 1024 * 1024
_PILLOW_FORMAT_TO_EXT: dict[str, str] = {
    "PNG": ".png",
    "JPEG": ".jpg",
    "WEBP": ".webp",
}


class ReferenceStore:
    """Persists external references shared across products and workbenches."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.ref_dir = self.root_dir / "_references"
        self.assets_dir = self.ref_dir / "assets"
        self.ref_file = self.ref_dir / "references.json"

    def ensure_dirs(self) -> None:
        self.ref_dir.mkdir(parents=True, exist_ok=True)
        self.assets_dir.mkdir(parents=True, exist_ok=True)

    @contextlib.contextmanager
    def _lock(self) -> Iterator[None]:
        self.ensure_dirs()
        lock_path = self.ref_dir / ".references.lock"
        with lock_path.open("a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)

    def _read_all_unlocked(self) -> list[ExternalReference]:
        if not self.ref_file.is_file():
            return []
        try:
            raw = json.loads(self.ref_file.read_text(encoding="utf-8"))
        except Exception:
            return []
        items = raw.get("references", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        out: list[ExternalReference] = []
        for entry in items:
            if isinstance(entry, dict):
                try:
                    out.append(ExternalReference.from_dict(entry))
                except Exception:
                    continue
        return out

    def _write_all_unlocked(self, refs: list[ExternalReference]) -> None:
        self.ensure_dirs()
        payload = {"schema_version": "1.0", "references": [r.to_dict() for r in refs]}
        fd, tmp_name = tempfile.mkstemp(dir=str(self.ref_dir), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            os.replace(tmp_name, self.ref_file)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def list_references(self, *, group: str = "", kind: str = "") -> list[ExternalReference]:
        refs = self._read_all_unlocked()
        g_filter = group.strip()
        k_filter = kind.strip().lower()
        if g_filter:
            refs = [r for r in refs if g_filter in r.product_groups]
        if k_filter:
            refs = [r for r in refs if r.kind == k_filter]
        return refs

    def get_reference(self, ref_id: str) -> ExternalReference | None:
        rid = ref_id.strip()
        if not rid:
            return None
        for ref in self._read_all_unlocked():
            if ref.ref_id == rid:
                return ref
        return None

    def upsert_reference(self, ref: ExternalReference) -> ExternalReference:
        ref.validate()
        with self._lock():
            refs = self._read_all_unlocked()
            updated: list[ExternalReference] = []
            replaced = False
            for existing in refs:
                if existing.ref_id == ref.ref_id:
                    updated.append(ref)
                    replaced = True
                else:
                    updated.append(existing)
            if not replaced:
                updated.insert(0, ref)
            self._write_all_unlocked(updated)
            return ref

    def delete_reference(self, ref_id: str) -> bool:
        rid = ref_id.strip()
        if not rid:
            return False
        with self._lock():
            refs = self._read_all_unlocked()
            kept = [r for r in refs if r.ref_id != rid]
            if len(kept) == len(refs):
                return False
            self._write_all_unlocked(kept)
            return True

    def update_reference(self, ref_id: str, patch: dict[str, Any]) -> ExternalReference:
        """Apply a partial patch (pattern_type, annotations, notes, tags, title, image_url, etc.)."""
        rid = ref_id.strip()
        if not rid:
            raise ValueError("ref_id 不能为空")
        if not isinstance(patch, dict):
            raise ValueError("patch 必须是 JSON 对象")
        allowed_fields = {
            "pattern_type",
            "annotations",
            "notes",
            "tags",
            "title",
            "image_url",
            "url",
            "kind",
            "product_groups",
        }
        with self._lock():
            refs = self._read_all_unlocked()
            idx = next((i for i, r in enumerate(refs) if r.ref_id == rid), None)
            if idx is None:
                raise FileNotFoundError(f"未找到外部参考：{rid}")
            existing = refs[idx]
            merged = existing.to_dict()
            for key, val in patch.items():
                if key in allowed_fields:
                    merged[key] = val
            merged["ref_id"] = existing.ref_id
            merged["created_at"] = existing.created_at
            updated = ExternalReference.from_dict(merged, lenient=False)
            refs[idx] = updated
            self._write_all_unlocked(refs)
            return updated

    def crop_reference(
        self,
        ref_id: str,
        bbox: list[float] | tuple[float, ...],
        *,
        label: str = "",
        takeaway: str = "",
        save_as_new: bool = False,
    ) -> dict[str, Any]:
        """Crop a normalized [x, y, w, h] region from a reference's local image into `_references/assets/`."""
        rid = ref_id.strip()
        existing = self.get_reference(rid)
        if existing is None:
            raise FileNotFoundError(f"未找到外部参考：{ref_id}")
        if not isinstance(bbox, (list, tuple)) or len(bbox) != 4:
            raise ValueError("bbox 必须是 4 个归一化数字 [x, y, w, h]")
        try:
            x, y, w, h = (float(bbox[0]), float(bbox[1]), float(bbox[2]), float(bbox[3]))
        except (TypeError, ValueError) as exc:
            raise ValueError(f"bbox 必须为数字：{bbox}") from exc
        if not (0.0 <= x < 1.0 and 0.0 <= y < 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
            raise ValueError(f"bbox 必须在 0..1 归一化范围内且宽高 > 0：{bbox}")
        x2 = min(1.0, x + w)
        y2 = min(1.0, y + h)
        norm_w = max(0.001, x2 - x)
        norm_h = max(0.001, y2 - y)

        img_url = existing.image_url.strip()
        if not img_url.startswith(REFERENCE_ASSET_URL_PREFIX):
            raise ValueError(f"参考 {rid} 缺少本地图片资源（image_url={img_url or '空'}），无法裁切")
        src_name = img_url[len(REFERENCE_ASSET_URL_PREFIX) :].strip()
        resolved = self.resolve_asset_path(src_name)
        if resolved is None:
            raise FileNotFoundError(f"未找到参考源图片：{src_name}")
        src_path, _ = resolved

        clean_label = str(label or "").strip()
        clean_takeaway = str(takeaway or "").strip()
        hash_seed = json.dumps(
            [rid, round(x, 4), round(y, 4), round(norm_w, 4), round(norm_h, 4), clean_label, clean_takeaway],
            ensure_ascii=False,
        ).encode("utf-8")
        short_hash = hashlib.sha256(hash_seed).hexdigest()[:8]
        safe_id = _sanitize_ref_id(rid)
        crop_filename = f"{safe_id}-crop-{short_hash}.png"
        self.ensure_dirs()
        dest_path = self.assets_dir / crop_filename
        tmp_path = self.assets_dir / f".tmp-{crop_filename}-{os.getpid()}.png"

        try:
            with Image.open(src_path) as img:
                img_w, img_h = img.size
                left = max(0, min(img_w - 1, int(round(x * img_w))))
                top = max(0, min(img_h - 1, int(round(y * img_h))))
                right = max(left + 1, min(img_w, int(round(x2 * img_w))))
                bottom = max(top + 1, min(img_h, int(round(y2 * img_h))))
                cropped = img.crop((left, top, right, bottom))
                crop_w, crop_h = cropped.size
                cropped.save(tmp_path, format="PNG")
            os.replace(tmp_path, dest_path)
        finally:
            if tmp_path.exists():
                with contextlib.suppress(OSError):
                    tmp_path.unlink()

        crop_url = f"{REFERENCE_ASSET_URL_PREFIX}{crop_filename}"
        annotation: dict[str, Any] = {
            "id": f"ann-{short_hash}",
            "bbox": [round(x, 4), round(y, 4), round(norm_w, 4), round(norm_h, 4)],
            "label": clean_label or f"Crop {short_hash[:4]}",
            "takeaway": clean_takeaway,
            "crop_url": crop_url,
        }

        new_ref: ExternalReference | None = None
        with self._lock():
            refs = self._read_all_unlocked()
            idx = next((i for i, r in enumerate(refs) if r.ref_id == rid), None)
            if idx is None:
                raise FileNotFoundError(f"未找到外部参考：{rid}")
            src_ref = refs[idx]
            anns = [a for a in src_ref.annotations if a.get("id") != annotation["id"]]
            anns.append(annotation)
            src_ref.annotations = anns
            src_ref.validate()
            refs[idx] = src_ref

            if save_as_new:
                new_ref_id = f"{safe_id}-crop-{short_hash}"
                tags = list(dict.fromkeys([*src_ref.tags, "crop"]))
                new_ref = ExternalReference(
                    ref_id=new_ref_id,
                    kind="image",
                    pattern_type=src_ref.pattern_type,
                    title=clean_label or f"{src_ref.title} · Crop",
                    url=src_ref.url,
                    image_url=crop_url,
                    notes=clean_takeaway or src_ref.notes,
                    tags=tags,
                    product_groups=list(src_ref.product_groups),
                )
                new_ref.validate()
                refs = [r for r in refs if r.ref_id != new_ref.ref_id]
                refs.insert(0, new_ref)
            self._write_all_unlocked(refs)

        result: dict[str, Any] = {
            "crop_url": crop_url,
            "width": crop_w,
            "height": crop_h,
            "annotation": annotation,
        }
        if new_ref is not None:
            result["new_reference"] = new_ref.to_dict()
        return result

    def upload_reference_image(
        self,
        raw_bytes: bytes,
        filename: str,
        *,
        title: str = "",
        group: str = "",
        pattern_type: str = "visual",
        notes: str = "",
    ) -> ExternalReference:
        """Validate PNG/JPEG/WebP bytes (<=15MB), save under `_references/assets/`, and persist ExternalReference."""
        if not raw_bytes:
            raise ValueError("上传图片内容不能为空")
        if len(raw_bytes) > MAX_UPLOAD_IMAGE_BYTES:
            raise ValueError(f"上传图片超出 15MB 限制（当前 {len(raw_bytes)} 字节）")
        try:
            with Image.open(io.BytesIO(raw_bytes)) as img:
                img.verify()
            with Image.open(io.BytesIO(raw_bytes)) as img2:
                fmt = str(img2.format or "").upper()
        except Exception as exc:
            raise ValueError(f"无效的图片文件（仅支持 PNG/JPEG/WebP）：{exc}") from exc
        ext = _PILLOW_FORMAT_TO_EXT.get(fmt)
        if not ext:
            raise ValueError(f"不支持的图片格式：{fmt or 'unknown'}（仅支持 PNG/JPEG/WebP）")

        ref_id = f"ref-{uuid.uuid4().hex[:8]}"
        safe_id = _sanitize_ref_id(ref_id)
        stored_name = f"{safe_id}{ext}"
        self.ensure_dirs()
        dest_path = self.assets_dir / stored_name
        tmp_path = self.assets_dir / f".tmp-{safe_id}-{os.getpid()}{ext}"
        try:
            tmp_path.write_bytes(raw_bytes)
            os.replace(tmp_path, dest_path)
        finally:
            if tmp_path.exists():
                with contextlib.suppress(OSError):
                    tmp_path.unlink()

        clean_title = str(title or "").strip() or Path(str(filename or stored_name)).stem or stored_name
        groups = [group.strip()] if str(group or "").strip() else []
        ref = ExternalReference(
            ref_id=ref_id,
            kind="image",
            pattern_type=str(pattern_type or "visual").strip().lower() or "visual",
            title=clean_title,
            url="",
            image_url=f"{REFERENCE_ASSET_URL_PREFIX}{stored_name}",
            notes=str(notes or "").strip(),
            tags=["upload"],
            product_groups=groups,
        )
        return self.upsert_reference(ref)

    def capture_reference_snapshot(self, ref_id: str, url: str, *, timeout: int = 12) -> str:
        """Capture a screenshot for `ref_id` into this store's `_references/assets/` directory."""
        self.ensure_dirs()
        return capture_reference_snapshot(ref_id, url, assets_dir=self.assets_dir, timeout=timeout)

    def capture_and_update(self, ref_id: str, *, timeout: int = 12) -> tuple[ExternalReference, bool]:
        """Re-capture an existing reference's URL and persist the updated `image_url`."""
        existing = self.get_reference(ref_id)
        if existing is None:
            raise FileNotFoundError(f"未找到外部参考：{ref_id}")
        if not existing.url.strip():
            return existing, False
        captured_url = self.capture_reference_snapshot(existing.ref_id, existing.url, timeout=timeout)
        if not captured_url:
            return existing, False
        existing.image_url = captured_url
        saved = self.upsert_reference(existing)
        return saved, True

    def resolve_asset_path(self, filename: str) -> tuple[Path, str] | None:
        """Strictly resolve a filename under `_references/assets/` with path-traversal protection."""
        clean = (filename or "").strip()
        if not clean or "/" in clean or "\\" in clean or "\x00" in clean or clean in {".", ".."}:
            return None
        if ".." in clean:
            return None
        base_dir = self.assets_dir.resolve()
        candidate = (base_dir / clean).resolve()
        if candidate.parent != base_dir or not candidate.is_file():
            return None
        mime = ALLOWED_ASSET_MIME_TYPES.get(candidate.suffix.lower())
        if not mime:
            return None
        return candidate, mime
