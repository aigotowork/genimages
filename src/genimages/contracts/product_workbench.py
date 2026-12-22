"""V3 Product-Centric Multi-Workbench domain contracts (ADR-015).

Defines stable product design entities (Persona, ProductBrief, WireframeBlock)
and polymorphic ResourceRef / Representation contracts that decouple product
design from any single production workbench (genimages, component studio,
reference library, ui-ux-walkthrough).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any
from urllib.parse import urlparse

WIREFRAME_KINDS = frozenset(
    {
        "nav",
        "hero",
        "media",
        "form",
        "list",
        "grid",
        "panel",
        "rail",
        "player",
        "cta",
        "footer",
    }
)
REFERENCE_KINDS = frozenset({"image", "website", "snippet"})
REFERENCE_PATTERN_TYPES = frozenset({"visual", "flow", "component", "copy"})
SAFE_EXTERNAL_SCHEMES = frozenset({"http", "https"})
SAFE_LOCAL_IMAGE_PREFIXES = ("/files/", "/thumb/", "/api/references/assets/")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clean_list(items: Any) -> list[str]:
    if not isinstance(items, (list, tuple)):
        return []
    out: list[str] = []
    for item in items:
        s = str(item).strip()
        if s and s not in out:
            out.append(s)
    return out


def validate_safe_url(raw: str, *, field_name: str = "url", allow_local_media: bool = False) -> str:
    """Validate URL scheme to prevent stored XSS (javascript:/data: URIs)."""
    val = raw.strip()
    if not val:
        return ""
    if allow_local_media and any(val.startswith(prefix) for prefix in SAFE_LOCAL_IMAGE_PREFIXES):
        return val
    parsed = urlparse(val)
    if parsed.scheme.lower() not in SAFE_EXTERNAL_SCHEMES or not parsed.netloc:
        raise ValueError(f"{field_name} 必须是有效的 http:// 或 https:// 地址，收到：{val}")
    return val


class RepresentationKind(str, Enum):
    """Polymorphic fidelity/source representation attached to a Screen or Component."""

    SPEC = "spec"
    WIREFRAME = "wireframe"
    VISUAL_COMP = "visual_comp"
    LIVE_COMPONENT = "live_component"
    EXTERNAL_REF = "external_ref"
    AUDIT_REPORT = "audit_report"


@dataclass
class ResourceRef:
    """Cross-workbench read-only reference contract (Supply via Contract)."""

    resource_id: str
    provider: str
    kind: RepresentationKind
    role: str = "inspiration"
    uri: str = ""
    title: str = ""
    version: str = ""
    source_hash: str = ""
    metadata: dict[str, Any] = field(default_factory=dict)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "resource_id": self.resource_id,
            "provider": self.provider,
            "kind": self.kind.value,
            "role": self.role,
        }
        if self.uri:
            out["uri"] = self.uri
        if self.title:
            out["title"] = self.title
        if self.version:
            out["version"] = self.version
        if self.source_hash:
            out["source_hash"] = self.source_hash
        if self.metadata:
            out["metadata"] = dict(self.metadata)
        return out


@dataclass
class Persona:
    """Target user persona in Stage 1 (Concept & Definition)."""

    persona_id: str = field(default_factory=lambda: f"persona-{uuid.uuid4().hex[:6]}")
    name: str = ""
    role: str = ""
    goals: list[str] = field(default_factory=list)
    pain_points: list[str] = field(default_factory=list)
    context: str = ""

    def validate(self) -> None:
        if not self.name.strip():
            raise ValueError("Persona.name 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "persona_id": self.persona_id.strip() or f"persona-{uuid.uuid4().hex[:6]}",
            "name": self.name.strip(),
            "role": self.role.strip(),
            "goals": list(self.goals),
            "pain_points": list(self.pain_points),
            "context": self.context.strip(),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "Persona":
        p = cls(
            persona_id=str(data.get("persona_id") or f"persona-{uuid.uuid4().hex[:6]}").strip(),
            name=str(data.get("name", "")).strip(),
            role=str(data.get("role", "")).strip(),
            goals=_clean_list(data.get("goals")),
            pain_points=_clean_list(data.get("pain_points")),
            context=str(data.get("context", "")).strip(),
        )
        p.validate()
        return p


@dataclass
class ProductBrief:
    """Stage 1 product narrative: vision, value proposition, personas, and principles."""

    vision: str = ""
    value_proposition: str = ""
    experience_principles: list[str] = field(default_factory=list)
    personas: list[Persona] = field(default_factory=list)
    anti_goals: list[str] = field(default_factory=list)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        for p in self.personas:
            p.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "vision": self.vision.strip(),
            "value_proposition": self.value_proposition.strip(),
            "experience_principles": list(self.experience_principles),
            "personas": [p.to_dict() for p in self.personas],
            "anti_goals": list(self.anti_goals),
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "ProductBrief | None":
        if not isinstance(data, dict):
            return None
        raw_personas = data.get("personas") or []
        if not isinstance(raw_personas, list):
            raise ValueError("ProductBrief.personas 必须是数组")
        personas: list[Persona] = []
        for entry in raw_personas:
            if not isinstance(entry, dict):
                if lenient:
                    continue
                raise ValueError("Persona 条目必须是 JSON 对象")
            if lenient and not str(entry.get("name", "")).strip():
                continue
            personas.append(Persona.from_dict(entry))
        brief = cls(
            vision=str(data.get("vision", "")).strip(),
            value_proposition=str(data.get("value_proposition", "")).strip(),
            experience_principles=_clean_list(data.get("experience_principles")),
            personas=personas,
            anti_goals=_clean_list(data.get("anti_goals")),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        brief.validate()
        return brief


@dataclass
class WireframeBlock:
    """Low-fidelity structural wireframe block for Stage 2 architecture design."""

    id: str
    label: str
    kind: str = "panel"
    span: int = 12  # 12-column grid span (3..12)
    note: str = ""

    def validate(self) -> None:
        if not self.label.strip():
            raise ValueError("WireframeBlock.label 不能为空")
        if self.kind not in WIREFRAME_KINDS:
            raise ValueError(f"不支持的 wireframe block kind: {self.kind}（可选：{sorted(WIREFRAME_KINDS)}）")
        if not (3 <= int(self.span) <= 12):
            raise ValueError(f"WireframeBlock.span 必须在 3..12 之间，收到：{self.span}")

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": self.id.strip() or f"wf-{uuid.uuid4().hex[:5]}",
            "label": self.label.strip(),
            "kind": self.kind,
            "span": int(self.span),
        }
        if self.note.strip():
            out["note"] = self.note.strip()
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "WireframeBlock":
        raw_kind = str(data.get("kind", "panel")).strip().lower()
        kind = raw_kind if (not lenient or raw_kind in WIREFRAME_KINDS) else "panel"
        raw_span_val = data.get("span", 12)
        try:
            span = int(12 if raw_span_val is None else raw_span_val)
        except (TypeError, ValueError) as exc:
            if lenient:
                span = 12
            else:
                raise ValueError(f"WireframeBlock.span 必须是整数，收到：{raw_span_val}") from exc
        if lenient:
            span = max(3, min(12, span))
        block = cls(
            id=str(data.get("id") or f"wf-{uuid.uuid4().hex[:5]}").strip(),
            label=str(data.get("label", "")).strip(),
            kind=kind,
            span=span,
            note=str(data.get("note", "")).strip(),
        )
        block.validate()
        return block


def _infer_wireframe_kind(label: str) -> tuple[str, int]:
    low = label.lower()
    if any(k in low for k in ("top nav", "nav", "header", "topbar", "导航")):
        return "nav", 12
    if any(k in low for k in ("footer", "scrubber", "waveform", "播放条", "波形", "页脚")):
        return "player", 12
    if any(k in low for k in ("left ", "right ", "rail", "sidebar", "contact-sheet", "contact sheet", "侧栏", "胶片")):
        return "rail", 3
    if any(k in low for k in ("center ", "cinema", "stage", "player", "frame", "舞台", "电影")):
        return "player", 6
    if any(k in low for k in ("form", "wizard", "input", "composer", "stepper", "表单", "输入", "创作")):
        return "form", 8
    if any(k in low for k in ("grid", "gallery", "vault", "cards", "矩阵", "珍藏", "列表")):
        return "grid", 12
    if any(k in low for k in ("cta", "action", "button", "unlock", "keepsake", "行动", "按钮")):
        return "cta", 4
    if any(k in low for k in ("hero", "thesis", "envelope", "title", "首屏", "信封", "主张")):
        return "hero", 12
    if any(k in low for k in ("media", "cover", "image", "photo", "视觉", "封面")):
        return "media", 6
    return "panel", 6


def derive_default_wireframe(screen_id: str, key_blocks: list[str], *, title: str = "") -> list[WireframeBlock]:
    """Deterministically derive a faithful low-fi wireframe skeleton when none is authored yet."""
    blocks: list[WireframeBlock] = []
    has_nav = any(
        any(k in raw.lower() for k in ("top nav", "nav", "header", "topbar", "导航"))
        for raw in key_blocks
    )
    if not has_nav:
        blocks.append(
            WireframeBlock(id=f"{screen_id}-nav", label="Top Navigation", kind="nav", span=12, note="Brand & route links")
        )
    if not key_blocks:
        blocks.append(
            WireframeBlock(
                id=f"{screen_id}-hero",
                label=title or screen_id,
                kind="hero",
                span=12,
                note="Primary screen canvas",
            )
        )
        return blocks

    inferred: list[tuple[str, str, int]] = []
    for raw in key_blocks[:8]:
        kind, span = _infer_wireframe_kind(raw)
        inferred.append((raw, kind, span))

    # Balance rows so adjacent non-full-width blocks sum cleanly to 12 columns
    i = 0
    while i < len(inferred):
        raw, kind, span = inferred[i]
        if span == 12:
            blocks.append(WireframeBlock(id=f"{screen_id}-b{i + 1}", label=raw, kind=kind, span=12))
            i += 1
            continue
        # Detect 3-column band (e.g. Left Rail + Center Stage + Right Rail -> 3 + 6 + 3 = 12)
        if i + 2 < len(inferred) and inferred[i + 1][2] < 12 and inferred[i + 2][2] < 12:
            s0, s1, s2 = inferred[i][2], inferred[i + 1][2], inferred[i + 2][2]
            if s0 + s1 + s2 == 12:
                for offset in range(3):
                    r_lbl, r_kind, r_span = inferred[i + offset]
                    blocks.append(WireframeBlock(id=f"{screen_id}-b{i + offset + 1}", label=r_lbl, kind=r_kind, span=r_span))
                i += 3
                continue
        # Detect 2-column band -> normalize to 12 cols
        if i + 1 < len(inferred) and inferred[i + 1][2] < 12:
            r0_lbl, r0_kind, s0 = inferred[i]
            r1_lbl, r1_kind, s1 = inferred[i + 1]
            if s0 + s1 != 12:
                if s0 > s1:
                    s0, s1 = 8, 4
                elif s1 > s0:
                    s0, s1 = 4, 8
                else:
                    s0, s1 = 6, 6
            blocks.append(WireframeBlock(id=f"{screen_id}-b{i + 1}", label=r0_lbl, kind=r0_kind, span=s0))
            blocks.append(WireframeBlock(id=f"{screen_id}-b{i + 2}", label=r1_lbl, kind=r1_kind, span=s1))
            i += 2
            continue
        blocks.append(WireframeBlock(id=f"{screen_id}-b{i + 1}", label=raw, kind=kind, span=12))
        i += 1

    return blocks


def _clean_annotations(items: Any, *, lenient: bool = False) -> list[dict[str, Any]]:
    if not items:
        return []
    if not isinstance(items, list):
        if lenient:
            return []
        raise ValueError("ExternalReference.annotations 必须是数组")
    out: list[dict[str, Any]] = []
    seen_ids: set[str] = set()
    for entry in items:
        if not isinstance(entry, dict):
            if lenient:
                continue
            raise ValueError("annotation 条目必须是 JSON 对象")
        raw_bbox = entry.get("bbox")
        if not isinstance(raw_bbox, (list, tuple)) or len(raw_bbox) != 4:
            if lenient:
                continue
            raise ValueError("annotation.bbox 必须是包含 4 个归一化数字的数组 [x, y, w, h]")
        try:
            x, y, w, h = (float(raw_bbox[0]), float(raw_bbox[1]), float(raw_bbox[2]), float(raw_bbox[3]))
        except (TypeError, ValueError) as exc:
            if lenient:
                continue
            raise ValueError(f"annotation.bbox 必须为数字：{raw_bbox}") from exc
        if lenient:
            x = max(0.0, min(1.0, x))
            y = max(0.0, min(1.0, y))
            w = max(0.001, min(1.0 - x, w))
            h = max(0.001, min(1.0 - y, h))
        else:
            if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
                raise ValueError(f"annotation.bbox 必须在 0..1 归一化范围内且宽高 > 0：{raw_bbox}")
        ann_id = str(entry.get("id") or f"ann-{uuid.uuid4().hex[:6]}").strip()
        if ann_id in seen_ids:
            ann_id = f"ann-{uuid.uuid4().hex[:6]}"
        seen_ids.add(ann_id)
        item: dict[str, Any] = {
            "id": ann_id,
            "bbox": [round(x, 4), round(y, 4), round(w, 4), round(h, 4)],
            "label": str(entry.get("label") or "").strip(),
            "takeaway": str(entry.get("takeaway") or "").strip(),
        }
        crop_url = str(entry.get("crop_url") or "").strip()
        if crop_url:
            if not lenient:
                validate_safe_url(crop_url, field_name="annotation.crop_url", allow_local_media=True)
            item["crop_url"] = crop_url
        out.append(item)
    return out


@dataclass
class ExternalReference:
    """External inspiration asset (image, website URL, or UI snippet) managed in Reference Library."""

    ref_id: str = field(default_factory=lambda: f"ref-{uuid.uuid4().hex[:6]}")
    kind: str = "website"
    pattern_type: str = "visual"
    title: str = ""
    url: str = ""
    image_url: str = ""
    notes: str = ""
    tags: list[str] = field(default_factory=list)
    product_groups: list[str] = field(default_factory=list)
    annotations: list[dict[str, Any]] = field(default_factory=list)
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if self.kind not in REFERENCE_KINDS:
            raise ValueError(f"不支持的 reference kind: {self.kind}（可选：{sorted(REFERENCE_KINDS)}）")
        if self.pattern_type not in REFERENCE_PATTERN_TYPES:
            raise ValueError(
                f"不支持的 reference pattern_type: {self.pattern_type}（可选：{sorted(REFERENCE_PATTERN_TYPES)}）"
            )
        if not self.title.strip():
            raise ValueError("ExternalReference.title 不能为空")
        if not self.url.strip() and not self.image_url.strip():
            raise ValueError("ExternalReference 至少需要提供 url 或 image_url")
        if self.url.strip():
            validate_safe_url(self.url, field_name="ExternalReference.url", allow_local_media=False)
        if self.image_url.strip():
            validate_safe_url(self.image_url, field_name="ExternalReference.image_url", allow_local_media=True)
        self.annotations = _clean_annotations(self.annotations, lenient=False)

    def to_dict(self) -> dict[str, Any]:
        return {
            "ref_id": self.ref_id,
            "kind": self.kind,
            "pattern_type": self.pattern_type,
            "title": self.title.strip(),
            "url": self.url.strip(),
            "image_url": self.image_url.strip(),
            "notes": self.notes.strip(),
            "tags": list(self.tags),
            "product_groups": list(self.product_groups),
            "annotations": [dict(a) for a in self.annotations],
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ExternalReference":
        raw_kind = str(data.get("kind", "website")).strip().lower()
        kind = raw_kind if (not lenient or raw_kind in REFERENCE_KINDS) else "website"
        raw_pt = str(data.get("pattern_type") or "visual").strip().lower()
        pattern_type = raw_pt if (not lenient or raw_pt in REFERENCE_PATTERN_TYPES) else "visual"
        ref = cls(
            ref_id=str(data.get("ref_id") or f"ref-{uuid.uuid4().hex[:6]}").strip(),
            kind=kind,
            pattern_type=pattern_type,
            title=str(data.get("title", "")).strip(),
            url=str(data.get("url", "")).strip(),
            image_url=str(data.get("image_url", "")).strip(),
            notes=str(data.get("notes", "")).strip(),
            tags=_clean_list(data.get("tags")),
            product_groups=_clean_list(data.get("product_groups")),
            annotations=_clean_annotations(data.get("annotations") or [], lenient=lenient),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        ref.validate()
        return ref
