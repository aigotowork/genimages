"""Iteration container domain contract for V5 Iterative Design Graph (ADR-017)."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

VALID_ITERATION_STATUSES = frozenset({"planned", "active", "shipped", "archived"})
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _slugify_id(raw: str, prefix: str = "iter") -> str:
    cleaned = _SLUG_RE.sub("-", str(raw or "").strip().lower()).strip("-")
    return cleaned or f"{prefix}-{uuid.uuid4().hex[:6]}"


@dataclass
class Iteration:
    """A time-boxed product design iteration container (e.g. V1.0, V1.1)."""

    iteration_id: str = field(default_factory=lambda: f"iter-{uuid.uuid4().hex[:6]}")
    title: str = ""
    status: str = "active"
    goal_md: str = ""
    scope_notes_md: str = ""
    rev: int = 1
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.iteration_id.strip():
            raise ValueError("Iteration.iteration_id 不能为空")
        if not self.title.strip():
            raise ValueError("Iteration.title 不能为空")
        if self.status not in VALID_ITERATION_STATUSES:
            raise ValueError(
                f"无效的 Iteration.status: {self.status}（可选：{', '.join(sorted(VALID_ITERATION_STATUSES))}）"
            )
        if self.rev < 1:
            raise ValueError(f"Iteration.rev 必须 >= 1，收到：{self.rev}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "iteration_id": self.iteration_id,
            "title": self.title,
            "status": self.status,
            "goal_md": self.goal_md,
            "scope_notes_md": self.scope_notes_md,
            "rev": self.rev,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "Iteration":
        if not isinstance(data, dict):
            raise ValueError("Iteration 必须是对象")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("iteration_id") or data.get("id") or "").strip()
        iter_id = _slugify_id(raw_id or title, prefix="iter") if (raw_id or title) else f"iter-{uuid.uuid4().hex[:6]}"
        status = str(data.get("status") or "active").strip().lower()
        if lenient and status not in VALID_ITERATION_STATUSES:
            status = "active"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        item = cls(
            iteration_id=iter_id,
            title=title or (iter_id if lenient else ""),
            status=status,
            goal_md=str(data.get("goal_md") or data.get("goal") or ""),
            scope_notes_md=str(data.get("scope_notes_md") or data.get("scope_notes") or ""),
            rev=rev,
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            item.validate()
        return item
