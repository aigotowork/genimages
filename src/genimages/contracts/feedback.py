"""Feedback and evidence loop domain contract for V5 Iterative Design Graph (ADR-017)."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .product_workbench import RepresentationKind, ResourceRef

VALID_FEEDBACK_SOURCES = frozenset(
    {"human-review", "user-interview", "ux-probe", "visual-diff", "analytics", "agent"}
)
VALID_FEEDBACK_SEVERITIES = frozenset({"p0", "p1", "p2", "insight"})
VALID_FEEDBACK_STATUSES = frozenset(
    {"new", "triaged", "exploring", "planned", "resolved", "verified", "wontfix"}
)
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_str_list(items: Any) -> list[str]:
    if not items:
        return []
    out: list[str] = []
    seen: set[str] = set()
    for raw in items:
        val = str(raw).strip()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return out


def _parse_resource_refs(items: Any) -> list[ResourceRef]:
    if not isinstance(items, list):
        return []
    out: list[ResourceRef] = []
    for entry in items:
        if isinstance(entry, ResourceRef):
            out.append(entry)
            continue
        if not isinstance(entry, dict):
            continue
        raw_kind = str(entry.get("kind") or "external_ref").strip().lower()
        try:
            kind = RepresentationKind(raw_kind)
        except ValueError:
            kind = RepresentationKind.EXTERNAL_REF
        out.append(
            ResourceRef(
                resource_id=str(entry.get("resource_id") or "").strip(),
                provider=str(entry.get("provider") or "genimages").strip(),
                kind=kind,
                role=str(entry.get("role") or "evidence").strip(),
                uri=str(entry.get("uri") or "").strip(),
                title=str(entry.get("title") or "").strip(),
                version=str(entry.get("version") or "").strip(),
                source_hash=str(entry.get("source_hash") or "").strip(),
                metadata=dict(entry.get("metadata") or {}) if isinstance(entry.get("metadata"), dict) else {},
            )
        )
    return out


@dataclass
class FeedbackItem:
    """A first-class piece of product feedback anchored to any design target with evidence."""

    feedback_id: str = field(default_factory=lambda: f"fb-{uuid.uuid4().hex[:6]}")
    title: str = ""
    body_md: str = ""
    source: str = "human-review"
    severity: str = "p1"
    status: str = "new"
    target_ref: str = ""
    iteration_id: str = ""
    evidence_refs: list[ResourceRef] = field(default_factory=list)
    promoted_to: list[str] = field(default_factory=list)
    rev: int = 1
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.feedback_id.strip():
            raise ValueError("FeedbackItem.feedback_id 不能为空")
        if not self.title.strip():
            raise ValueError("FeedbackItem.title 不能为空")
        if self.source not in VALID_FEEDBACK_SOURCES:
            raise ValueError(
                f"无效的 FeedbackItem.source: {self.source}（可选：{', '.join(sorted(VALID_FEEDBACK_SOURCES))}）"
            )
        if self.severity not in VALID_FEEDBACK_SEVERITIES:
            raise ValueError(
                f"无效的 FeedbackItem.severity: {self.severity}（可选：{', '.join(sorted(VALID_FEEDBACK_SEVERITIES))}）"
            )
        if self.status not in VALID_FEEDBACK_STATUSES:
            raise ValueError(
                f"无效的 FeedbackItem.status: {self.status}（可选：{', '.join(sorted(VALID_FEEDBACK_STATUSES))}）"
            )
        if self.rev < 1:
            raise ValueError(f"FeedbackItem.rev 必须 >= 1，收到：{self.rev}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "feedback_id": self.feedback_id,
            "title": self.title,
            "body_md": self.body_md,
            "source": self.source,
            "severity": self.severity,
            "status": self.status,
            "target_ref": self.target_ref,
            "iteration_id": self.iteration_id,
            "evidence_refs": [e.to_dict() for e in self.evidence_refs],
            "promoted_to": list(self.promoted_to),
            "rev": self.rev,
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "FeedbackItem":
        if not isinstance(data, dict):
            raise ValueError("FeedbackItem 必须是对象")
        raw_id = str(data.get("feedback_id") or data.get("id") or "").strip()
        fb_id = _SLUG_RE.sub("-", raw_id.lower()).strip("-") if raw_id else f"fb-{uuid.uuid4().hex[:6]}"
        if not fb_id:
            fb_id = f"fb-{uuid.uuid4().hex[:6]}"
        source = str(data.get("source") or "human-review").strip().lower()
        if lenient and source not in VALID_FEEDBACK_SOURCES:
            source = "human-review"
        severity = str(data.get("severity") or "p1").strip().lower()
        if lenient and severity not in VALID_FEEDBACK_SEVERITIES:
            severity = "p1"
        status = str(data.get("status") or "new").strip().lower()
        if lenient and status not in VALID_FEEDBACK_STATUSES:
            status = "new"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        title = str(data.get("title") or "").strip()
        item = cls(
            feedback_id=fb_id,
            title=title or (fb_id if lenient else ""),
            body_md=str(data.get("body_md") or data.get("body") or ""),
            source=source,
            severity=severity,
            status=status,
            target_ref=str(data.get("target_ref") or "").strip(),
            iteration_id=str(data.get("iteration_id") or "").strip(),
            evidence_refs=_parse_resource_refs(data.get("evidence_refs")),
            promoted_to=_clean_str_list(data.get("promoted_to")),
            rev=rev,
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            item.validate()
        return item
