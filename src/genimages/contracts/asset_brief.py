"""AssetBrief and AssetProvenance domain contracts (T-92 · ADR-025).

Tracks structured visual/prototype/component production briefs inside a ProductProject
and preserves end-to-end provenance from external references -> brief -> agent run ->
genimages run/artifact -> promoted screen.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

VALID_BRIEF_KINDS = frozenset({"exploration", "comp", "texture", "icons", "prototype", "component"})
VALID_BRIEF_STATUSES = frozenset({"open", "in_progress", "ready", "adopted", "archived"})


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_str_list(items: Any) -> list[str]:
    if not items:
        return []
    if isinstance(items, str):
        items = [items]
    if not isinstance(items, (list, tuple, set)):
        return []
    out: list[str] = []
    seen: set[str] = set()
    for raw in items:
        val = str(raw or "").strip()
        if val and val not in seen:
            seen.add(val)
            out.append(val)
    return out


@dataclass
class AssetProvenance:
    """End-to-end lineage connecting references, briefs, agent runs, generated artifacts, and screens."""

    source_ref_ids: list[str] = field(default_factory=list)
    brief_id: str = ""
    agent_run_id: str = ""
    gen_run_id: str = ""
    artifact_id: str = ""
    promoted_to_screen_id: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "source_ref_ids": list(self.source_ref_ids),
            "brief_id": self.brief_id,
            "agent_run_id": self.agent_run_id,
            "gen_run_id": self.gen_run_id,
            "artifact_id": self.artifact_id,
            "promoted_to_screen_id": self.promoted_to_screen_id,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "AssetProvenance":
        if not isinstance(data, dict):
            return cls()
        return cls(
            source_ref_ids=_clean_str_list(data.get("source_ref_ids")),
            brief_id=str(data.get("brief_id") or "").strip(),
            agent_run_id=str(data.get("agent_run_id") or "").strip(),
            gen_run_id=str(data.get("gen_run_id") or "").strip(),
            artifact_id=str(data.get("artifact_id") or "").strip(),
            promoted_to_screen_id=str(data.get("promoted_to_screen_id") or "").strip(),
        )


@dataclass
class AssetBrief:
    """Structured production brief for a visual exploration, comp, atomic asset, prototype, or component."""

    brief_id: str = field(default_factory=lambda: f"brief-{uuid.uuid4().hex[:8]}")
    product_id: str = ""
    screen_id: str = ""
    topic_id: str = ""
    kind: str = "exploration"
    title: str = ""
    prompt: str = ""
    status: str = "open"
    target_platform: str = "web"
    source_refs: list[str] = field(default_factory=list)
    provenance: AssetProvenance = field(default_factory=AssetProvenance)
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.brief_id.strip():
            raise ValueError("AssetBrief.brief_id 不能为空")
        if not self.title.strip():
            raise ValueError("AssetBrief.title 不能为空")
        if self.kind not in VALID_BRIEF_KINDS:
            raise ValueError(f"无效的 AssetBrief.kind: {self.kind}（可选：{sorted(VALID_BRIEF_KINDS)}）")
        if self.status not in VALID_BRIEF_STATUSES:
            raise ValueError(f"无效的 AssetBrief.status: {self.status}（可选：{sorted(VALID_BRIEF_STATUSES)}）")

    def to_dict(self) -> dict[str, Any]:
        return {
            "brief_id": self.brief_id,
            "product_id": self.product_id,
            "screen_id": self.screen_id,
            "topic_id": self.topic_id,
            "kind": self.kind,
            "title": self.title,
            "prompt": self.prompt,
            "status": self.status,
            "target_platform": self.target_platform,
            "source_refs": list(self.source_refs),
            "provenance": self.provenance.to_dict(),
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "AssetBrief":
        if not isinstance(data, dict):
            raise ValueError("AssetBrief 必须是对象")
        kind = str(data.get("kind") or "exploration").strip().lower()
        if lenient and kind not in VALID_BRIEF_KINDS:
            kind = "exploration"
        status = str(data.get("status") or "open").strip().lower()
        if lenient and status not in VALID_BRIEF_STATUSES:
            status = "open"
        brief_id = str(data.get("brief_id") or data.get("id") or f"brief-{uuid.uuid4().hex[:8]}").strip()
        source_refs = _clean_str_list(data.get("source_refs"))
        prov = AssetProvenance.from_dict(data.get("provenance"))
        if not prov.brief_id:
            prov.brief_id = brief_id
        if not prov.source_ref_ids and source_refs:
            prov.source_ref_ids = list(source_refs)
        now = _now_iso()
        brief = cls(
            brief_id=brief_id,
            product_id=str(data.get("product_id") or "").strip(),
            screen_id=str(data.get("screen_id") or "").strip().lower(),
            topic_id=str(data.get("topic_id") or "").strip(),
            kind=kind,
            title=str(data.get("title") or "").strip(),
            prompt=str(data.get("prompt") or "").strip(),
            status=status,
            target_platform=str(data.get("target_platform") or "web").strip().lower() or "web",
            source_refs=source_refs,
            provenance=prov,
            created_at=str(data.get("created_at") or now),
            updated_at=str(data.get("updated_at") or now),
        )
        if not lenient:
            brief.validate()
        return brief
