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

VALID_AGENT_RUN_STATUSES = frozenset({"queued", "starting", "running", "idle", "completed", "failed", "interrupted"})
TERMINAL_AGENT_RUN_STATUSES = frozenset({"completed", "failed", "interrupted"})
ACTIVE_AGENT_RUN_STATUSES = frozenset({"queued", "starting", "running", "idle"})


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
    read_only: bool = False
    rev_before: int | None = None
    rev_after: int | None = None
    read_only_violation: bool = False
    turn_started_at: str = ""
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    @staticmethod
    def requests_read_only(note: str) -> bool:
        directive = note.casefold()
        return any(token in directive for token in (
            "只读", "read-only", "read only", "readonly", "不要修改", "do not edit", "don't edit",
            "不写入", "仅审查", "no writes", "do not write",
        ))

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
            "read_only": self.read_only,
            "rev_before": self.rev_before,
            "rev_after": self.rev_after,
            "read_only_violation": self.read_only_violation,
            "turn_started_at": self.turn_started_at,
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

        def _opt_int(key: str) -> int | None:
            raw_val = data.get(key)
            return int(raw_val) if raw_val is not None and str(raw_val).strip() != "" else None

        user_note_val = str(data.get("user_note") or "").strip()
        if "read_only" in data and data.get("read_only") is not None:
            read_only_val = bool(data.get("read_only"))
        else:
            read_only_val = cls.requests_read_only(user_note_val)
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
            user_note=user_note_val,
            directory=str(data.get("directory") or "").strip(),
            opencode_session_id=str(data.get("opencode_session_id") or "").strip(),
            status=status,
            latest_reply=str(data.get("latest_reply") or ""),
            error=str(data.get("error") or "").strip(),
            expected_rev=expected_rev,
            read_only=read_only_val,
            rev_before=_opt_int("rev_before"),
            rev_after=_opt_int("rev_after"),
            read_only_violation=bool(data.get("read_only_violation")),
            turn_started_at=str(data.get("turn_started_at") or ""),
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

    def update_run(self, run_id: str, *, force_status: bool = False, **fields: Any) -> AgentRunRecord:
        rid = str(run_id or "").strip()
        if not rid:
            raise ValueError("run_id 不能为空")
        with self._lock():
            records = self._read_all_unlocked()
            idx = next((i for i, r in enumerate(records) if r.run_id == rid), None)
            if idx is None:
                raise FileNotFoundError(f"未找到 Agent 运行记录：{rid}")
            current = records[idx]
            merged = current.to_dict()
            for k, v in fields.items():
                if k in merged and k not in ("run_id", "created_at"):
                    merged[k] = v
            # Terminal statuses are absorbing: late derivations/relay events must never rewrite
            # completed/failed/interrupted into another state unless the caller explicitly resumes.
            new_status = str(merged.get("status") or current.status)
            if (
                not force_status
                and current.status in TERMINAL_AGENT_RUN_STATUSES
                and new_status != current.status
            ):
                merged["status"] = current.status
            merged["updated_at"] = _now_iso()
            updated = AgentRunRecord.from_dict(merged)
            records[idx] = updated
            self._write_all_unlocked(records)
            return updated

    def transition_run(
        self,
        run_id: str,
        new_status: str,
        *,
        allowed_from: set[str] | frozenset[str] | None = None,
        **fields: Any,
    ) -> AgentRunRecord | None:
        """Atomically move a run to `new_status` only when the current status permits it.

        Returns the updated record, or None when the transition was rejected (terminal lock or
        unexpected source status). Used by the SSE relay and GET reconciliation so concurrent
        writers cannot clobber a terminal state.
        """
        rid = str(run_id or "").strip()
        if not rid:
            raise ValueError("run_id 不能为空")
        target = str(new_status or "").strip().lower()
        if target not in VALID_AGENT_RUN_STATUSES:
            raise ValueError(f"未知的 Agent 运行状态：{new_status}")
        with self._lock():
            records = self._read_all_unlocked()
            idx = next((i for i, r in enumerate(records) if r.run_id == rid), None)
            if idx is None:
                return None
            current = records[idx]
            if current.status in TERMINAL_AGENT_RUN_STATUSES and target != current.status:
                return None
            if allowed_from is not None and current.status not in allowed_from:
                return None
            if target == current.status and not fields:
                return current
            merged = current.to_dict()
            for k, v in fields.items():
                if k in merged and k not in ("run_id", "created_at"):
                    merged[k] = v
            merged["status"] = target
            merged["updated_at"] = _now_iso()
            updated = AgentRunRecord.from_dict(merged)
            records[idx] = updated
            self._write_all_unlocked(records)
            return updated

    def list_active_for_brief(self, brief_id: str, *, exclude_run_id: str = "") -> list[AgentRunRecord]:
        bid = str(brief_id or "").strip()
        if not bid:
            return []
        return [
            r
            for r in self._read_all_unlocked()
            if r.brief_id == bid and r.status in ACTIVE_AGENT_RUN_STATUSES and r.run_id != exclude_run_id
        ]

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
