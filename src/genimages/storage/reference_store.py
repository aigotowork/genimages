"""External Reference Library persistence store (V3 · ADR-015).

Stores external inspiration images, reference websites, and UI snippets under
`<workspace>/_references/references.json` with atomic writes and file locking.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import tempfile
from collections.abc import Iterator
from pathlib import Path

from ..contracts.product_workbench import ExternalReference


class ReferenceStore:
    """Persists external references shared across products and workbenches."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.ref_dir = self.root_dir / "_references"
        self.ref_file = self.ref_dir / "references.json"

    def ensure_dirs(self) -> None:
        self.ref_dir.mkdir(parents=True, exist_ok=True)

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
