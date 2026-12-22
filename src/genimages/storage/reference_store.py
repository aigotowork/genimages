"""External Reference Library persistence store (V3 · ADR-015, V7 · ADR-019).

Stores external inspiration images, reference websites, and UI snippets under
`<workspace>/_references/references.json` with atomic writes, file locking,
and headless Chrome visual snapshot capture into `<workspace>/_references/assets/`.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import re
import shutil
import socket
import subprocess
import tempfile
from collections.abc import Iterator
from pathlib import Path
from urllib.parse import urlparse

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
        "--hide-scrollbars",
        "--virtual-time-budget=4000",
        f"--user-agent={_DEFAULT_CAPTURE_UA}",
        "--window-size=1440,900",
        f"--screenshot={tmp_path}",
        target_url,
    ]
    try:
        subprocess.run(
            cmd,
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            timeout=max(1, int(timeout)),
            check=False,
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
