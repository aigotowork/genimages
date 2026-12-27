"""Persistent store for dispatched OpenCode Agent runs (T-92 · ADR-025).

Persisted under `<root_dir>/_agent_runs/runs.json` with `fcntl.flock` + atomic writes.
"""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import tempfile
import uuid
from collections.abc import Iterator
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

VALID_AGENT_RUN_STATUSES = frozenset({"queued", "running", "idle", "completed", "failed", "interrupted"})


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


@dataclass
class AgentRunRecord:
    """Record of a Studio-dispatched OpenCode Agent session."""

    run_id: str = field(default_factory=lambda: f"arun-{uuid.uuid4().hex[:8]}")
    product_id: str = ""
    task_kind: str = "shape-product"
    agent: str = "product-shaper"
    focus: str = ""
    brief_id: str = ""
    title: str = ""
    prompt: str = ""
    user_note: str = ""
    directory: str = ""
    opencode_session_id: str = ""
    status: str = "running"
    latest_reply: str = ""
    error: str = ""
    expected_rev: int | None = None
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    @staticmethod
    def requests_read_only(note: str) -> bool:
        directive = note.casefold()
        return any(token in directive for token in (
            "只读", "read-only", "read only", "readonly", "不要修改", "do not edit", "don't edit",
        ))

    @property
    def read_only(self) -> bool:
        return self.requests_read_only(self.user_note)

    @property
    def owns_brief(self) -> bool:
        """A review references the brief as evidence, never as a delivery assignment."""
        return bool(self.product_id and self.brief_id and not self.read_only
                    and self.task_kind.casefold() != "review-audit" and self.agent != "design-reviewer")

    def to_dict(self) -> dict[str, Any]:
        screen_id = self.focus[len("screen:") :] if self.focus.startswith("screen:") else ""
        return {
            "run_id": self.run_id,
            "product_id": self.product_id,
            "screen_id": screen_id,
            "task_kind": self.task_kind,
            "agent": self.agent,
            "agent_id": self.agent,
            "focus": self.focus,
            "brief_id": self.brief_id,
            "title": self.title,
            "prompt": self.prompt,
            "prompt_preview": self.prompt[:320],
            "user_note": self.user_note,
            "directory": self.directory,
            "opencode_session_id": self.opencode_session_id,
            "status": self.status,
            "latest_reply": self.latest_reply,
            "error": self.error,
            "expected_rev": self.expected_rev,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "AgentRunRecord":
        if not isinstance(data, dict):
            raise ValueError("AgentRunRecord 必须是对象")
        status = str(data.get("status") or "running").strip().lower()
        if status not in VALID_AGENT_RUN_STATUSES:
            status = "running"
        raw_rev = data.get("expected_rev")
        expected_rev = int(raw_rev) if raw_rev is not None and str(raw_rev).strip() != "" else None
        now = _now_iso()
        return cls(
            run_id=str(data.get("run_id") or f"arun-{uuid.uuid4().hex[:8]}").strip(),
            product_id=str(data.get("product_id") or "").strip(),
            task_kind=str(data.get("task_kind") or "shape-product").strip(),
            agent=str(data.get("agent") or "product-shaper").strip(),
            focus=str(data.get("focus") or "").strip(),
            brief_id=str(data.get("brief_id") or "").strip(),
            title=str(data.get("title") or "").strip(),
            prompt=str(data.get("prompt") or ""),
            user_note=str(data.get("user_note") or "").strip(),
            directory=str(data.get("directory") or "").strip(),
            opencode_session_id=str(data.get("opencode_session_id") or "").strip(),
            status=status,
            latest_reply=str(data.get("latest_reply") or ""),
            error=str(data.get("error") or "").strip(),
            expected_rev=expected_rev,
            created_at=str(data.get("created_at") or now),
            updated_at=str(data.get("updated_at") or now),
        )


class AgentRunStore:
    """Thread-safe & process-safe JSON store for AgentRunRecords under `<root_dir>/_agent_runs/runs.json`."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.runs_dir = self.root_dir / "_agent_runs"
        self.runs_file = self.runs_dir / "runs.json"

    def ensure_dirs(self) -> None:
        self.runs_dir.mkdir(parents=True, exist_ok=True)

    @contextlib.contextmanager
    def _lock(self) -> Iterator[None]:
        self.ensure_dirs()
        lock_path = self.runs_dir / ".runs.lock"
        with lock_path.open("a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)

    def _read_all_unlocked(self) -> list[AgentRunRecord]:
        if not self.runs_file.is_file():
            return []
        try:
            raw = json.loads(self.runs_file.read_text(encoding="utf-8"))
        except Exception:
            return []
        items = raw.get("runs", []) if isinstance(raw, dict) else (raw if isinstance(raw, list) else [])
        out: list[AgentRunRecord] = []
        for entry in items:
            if isinstance(entry, dict):
                try:
                    out.append(AgentRunRecord.from_dict(entry))
                except Exception:
                    continue
        return out

    def _write_all_unlocked(self, records: list[AgentRunRecord]) -> None:
        self.ensure_dirs()
        payload = {"schema_version": "1.0", "runs": [r.to_dict() for r in records]}
        fd, tmp_name = tempfile.mkstemp(dir=str(self.runs_dir), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            os.replace(tmp_name, self.runs_file)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def list_runs(self, *, product_id: str = "", limit: int = 50) -> list[AgentRunRecord]:
        records = self._read_all_unlocked()
        pid = product_id.strip().lower()
        if pid:
            records = [r for r in records if r.product_id.lower() == pid]
        return records[: max(1, int(limit))]

    def get_run(self, run_id: str) -> AgentRunRecord | None:
        rid = str(run_id or "").strip()
        if not rid:
            return None
        for rec in self._read_all_unlocked():
            if rec.run_id == rid:
                return rec
        return None

    def find_by_session_id(self, session_id: str) -> AgentRunRecord | None:
        sid = str(session_id or "").strip()
        if not sid:
            return None
        for rec in self._read_all_unlocked():
            if rec.opencode_session_id == sid:
                return rec
        return None

    def upsert_run(self, record: AgentRunRecord) -> AgentRunRecord:
        record.updated_at = _now_iso()
        with self._lock():
            records = self._read_all_unlocked()
            updated: list[AgentRunRecord] = []
            replaced = False
            for existing in records:
                if existing.run_id == record.run_id:
                    updated.append(record)
                    replaced = True
                else:
                    updated.append(existing)
            if not replaced:
                updated.insert(0, record)
            self._write_all_unlocked(updated)
            return record

    def update_run(self, run_id: str, **fields: Any) -> AgentRunRecord:
        rid = str(run_id or "").strip()
        if not rid:
            raise ValueError("run_id 不能为空")
        with self._lock():
            records = self._read_all_unlocked()
            idx = next((i for i, r in enumerate(records) if r.run_id == rid), None)
            if idx is None:
                raise FileNotFoundError(f"未找到 Agent 运行记录：{rid}")
            merged = records[idx].to_dict()
            for k, v in fields.items():
                if k in merged and k not in ("run_id", "created_at"):
                    merged[k] = v
            merged["updated_at"] = _now_iso()
            updated = AgentRunRecord.from_dict(merged)
            records[idx] = updated
            self._write_all_unlocked(records)
            return updated

    def delete_run(self, run_id: str) -> bool:
        rid = str(run_id or "").strip()
        if not rid:
            return False
        with self._lock():
            records = self._read_all_unlocked()
            kept = [r for r in records if r.run_id != rid]
            if len(kept) == len(records):
                return False
            self._write_all_unlocked(kept)
            return True
