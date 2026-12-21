"""Product Design Resource Graph contracts: DesignRevision version chains, deterministic hash freshness, and Product Status (M20-V2 · ADR-012)."""

from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .design_system import DesignSystemSpec
    from .prd import PrdScreenSpec


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


class RevisionStatus(str, Enum):
    """Lifecycle status of a DesignRevision inside a SurfaceSlot."""

    EXPLORING = "exploring"
    CANDIDATE = "candidate"
    ADOPTED = "adopted"
    SUPERSEDED = "superseded"


def _short_sha256(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


def compute_screen_hash(screen: "PrdScreenSpec") -> str:
    """Deterministic structural fingerprint of a PrdScreenSpec (excluding mutable bindings/revisions)."""
    return _short_sha256(
        {
            "screen_id": screen.screen_id,
            "title": screen.title,
            "route": screen.route,
            "role": screen.role.value,
            "summary": screen.summary,
            "key_blocks": list(screen.key_blocks),
            "required_assets": list(screen.required_assets),
            "transitions_to": list(getattr(screen, "transitions_to", []) or []),
        }
    )


def compute_design_hash(spec: "DesignSystemSpec") -> str:
    """Deterministic fingerprint of a DesignSystemSpec (world, grammar, tokens, anchors)."""
    return _short_sha256(
        {
            "world_id": spec.world_id,
            "color_strategy": spec.color_strategy.value,
            "grammar": spec.grammar.to_dict(),
            "tokens": spec.tokens.to_dict(),
            "anchor_refs": list(spec.anchor_refs),
        }
    )


@dataclass
class DesignRevision:
    """One immutable design revision mounted onto a SurfaceSlot (`platform:state`)."""

    version: int = 1
    revision_id: str = field(default_factory=lambda: f"rev_{uuid.uuid4().hex[:6]}")
    run_id: str = ""
    artifact_id: str = ""
    path: str = ""
    status: RevisionStatus = RevisionStatus.CANDIDATE
    prd_screen_hash: str = ""
    design_system_hash: str = ""
    anchor_revision_id: str = ""
    binding_id: str = ""
    notes: str = ""
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if self.version < 1:
            raise ValueError(f"DesignRevision.version 必须 >= 1，收到：{self.version}")
        if not self.revision_id.strip():
            raise ValueError("DesignRevision.revision_id 不能为空")
        has_run_ref = bool(self.run_id.strip() and self.artifact_id.strip())
        has_path = bool(self.path.strip())
        if not has_run_ref and not has_path:
            raise ValueError("DesignRevision 必须提供 (run_id + artifact_id) 或 path")

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "revision_id": self.revision_id,
            "version": self.version,
            "status": self.status.value,
            "created_at": self.created_at,
        }
        if self.run_id:
            out["run_id"] = self.run_id
        if self.artifact_id:
            out["artifact_id"] = self.artifact_id
        if self.path:
            out["path"] = self.path
        if self.prd_screen_hash:
            out["prd_screen_hash"] = self.prd_screen_hash
        if self.design_system_hash:
            out["design_system_hash"] = self.design_system_hash
        if self.anchor_revision_id:
            out["anchor_revision_id"] = self.anchor_revision_id
        if self.binding_id:
            out["binding_id"] = self.binding_id
        if self.notes.strip():
            out["notes"] = self.notes.strip()
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DesignRevision":
        raw_st = str(data.get("status", RevisionStatus.CANDIDATE.value)).strip().lower()
        try:
            st = RevisionStatus(raw_st)
        except ValueError as exc:
            raise ValueError(f"无效的 RevisionStatus：{raw_st}（可选：exploring, candidate, adopted, superseded）") from exc
        rev = cls(
            revision_id=str(data.get("revision_id") or f"rev_{uuid.uuid4().hex[:6]}").strip(),
            version=int(data.get("version", 1) or 1),
            run_id=str(data.get("run_id", "")).strip(),
            artifact_id=str(data.get("artifact_id", "")).strip(),
            path=str(data.get("path", "")).strip(),
            status=st,
            prd_screen_hash=str(data.get("prd_screen_hash", "")).strip(),
            design_system_hash=str(data.get("design_system_hash", "")).strip(),
            anchor_revision_id=str(data.get("anchor_revision_id", "")).strip(),
            binding_id=str(data.get("binding_id", "")).strip(),
            notes=str(data.get("notes", "")).strip(),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        rev.validate()
        return rev


def evaluate_slot_freshness(
    revision: DesignRevision | None,
    *,
    current_screen_hash: str,
    current_design_hash: str,
    current_anchor_revision_id: str = "",
) -> tuple[bool, list[str]]:
    """Deterministically evaluate whether a DesignRevision is stale against current PRD / DesignSystem / Anchor."""
    if revision is None:
        return False, []
    reasons: list[str] = []
    if revision.prd_screen_hash and current_screen_hash and revision.prd_screen_hash != current_screen_hash:
        reasons.append("PRD 页面定义或核心业务块已变更")
    if revision.design_system_hash and current_design_hash and revision.design_system_hash != current_design_hash:
        reasons.append("视觉世界、Token 或锁定锚点已变更")
    if (
        revision.anchor_revision_id
        and current_anchor_revision_id
        and revision.anchor_revision_id != current_anchor_revision_id
    ):
        reasons.append(f"首页锚点已升级为 {current_anchor_revision_id}")
    return (len(reasons) > 0), reasons
