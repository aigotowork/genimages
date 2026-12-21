"""Domain models for post-generation artifact annotations, extensible namespaced tags, and style families."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any

TAG_SEGMENT_RE = re.compile(r"[^a-z0-9\u4e00-\u9fff_-]+")

KNOWN_TAG_NAMESPACES: tuple[str, ...] = (
    "style",
    "element",
    "structure",
    "scene",
    "material",
    "mood",
    "subject",
    "palette",
    "medium",
)

DEFAULT_TAG_ALIASES: dict[str, str] = {
    "element:chalk": "element:chalkboard",
    "material:chalk": "material:chalk-slate",
    "material:washi-paper": "material:washi-indigo",
    "element:wax": "element:wax-seal",
    "scene:wedding-seating-chart": "scene:wedding-seating",
    "scene:classroom-seating-chart": "scene:classroom-seating",
    "structure:sidebar": "structure:split-workbench",
    "style:minimalist": "style:minimal",
    "style:brutalism": "style:brutalist",
}


class AnnotationSource(str, Enum):
    """Provenance priority order: AUTO_PIXEL < VISION_LLM < AGENT_REVIEWED < HUMAN_EDITED."""

    AUTO_PIXEL = "auto-pixel"
    VISION_LLM = "vision-llm"
    AGENT_REVIEWED = "agent-reviewed"
    HUMAN_EDITED = "human-edited"

    @property
    def priority(self) -> int:
        return {
            AnnotationSource.AUTO_PIXEL: 10,
            AnnotationSource.VISION_LLM: 20,
            AnnotationSource.AGENT_REVIEWED: 30,
            AnnotationSource.HUMAN_EDITED: 40,
        }[self]


class ReuseHint(str, Enum):
    BASELINE = "baseline"
    INSPIRATION = "inspiration"
    ELEMENT = "element"
    PLATE = "plate"
    PALETTE = "palette"
    LAYOUT = "layout"


def _slug_segment(text: str) -> str:
    cleaned = TAG_SEGMENT_RE.sub("-", text.strip().lower()).strip("-_")
    return re.sub(r"-{2,}", "-", cleaned)


def normalize_namespaced_tag(
    raw: str,
    *,
    default_namespace: str = "tag",
    aliases: dict[str, str] | None = None,
) -> str:
    """Normalize an open tag into canonical `namespace:slug` form and apply alias folding."""
    text = str(raw or "").strip()
    if not text:
        return ""
    if ":" in text:
        ns_raw, val_raw = text.split(":", 1)
        ns = _slug_segment(ns_raw) or _slug_segment(default_namespace) or "tag"
        val = _slug_segment(val_raw)
    else:
        ns = _slug_segment(default_namespace) or "tag"
        val = _slug_segment(text)
    if not val:
        return ""
    canonical = f"{ns}:{val}"
    merged_aliases = DEFAULT_TAG_ALIASES if aliases is None else {**DEFAULT_TAG_ALIASES, **aliases}
    return merged_aliases.get(canonical, canonical)


def dedupe_namespaced_tags(
    raw_tags: list[str] | tuple[str, ...],
    *,
    default_namespace: str = "tag",
    aliases: dict[str, str] | None = None,
) -> list[str]:
    seen: set[str] = set()
    result: list[str] = []
    for item in raw_tags:
        norm = normalize_namespaced_tag(item, default_namespace=default_namespace, aliases=aliases)
        if norm and norm not in seen:
            seen.add(norm)
            result.append(norm)
    return result


def group_tags_by_namespace(tags: list[str]) -> dict[str, list[str]]:
    grouped: dict[str, list[str]] = {}
    for t in tags:
        if ":" in t:
            ns, val = t.split(":", 1)
        else:
            ns, val = "tag", t
        grouped.setdefault(ns, []).append(val)
    return grouped


@dataclass(frozen=True)
class ObservedPalette:
    """Objective color statistics extracted directly from the rendered pixels."""

    dominant_hex: list[str] = field(default_factory=list)
    mean_luminance: float = 0.5  # 0.0 (black) .. 1.0 (white)
    warmth: float = 0.0  # -1.0 (cool) .. +1.0 (warm)
    saturation: float = 0.0  # 0.0 .. 1.0
    observed_polarity: str = "light-warm"

    def to_dict(self) -> dict[str, Any]:
        return {
            "dominant_hex": list(self.dominant_hex),
            "mean_luminance": round(float(self.mean_luminance), 4),
            "warmth": round(float(self.warmth), 4),
            "saturation": round(float(self.saturation), 4),
            "observed_polarity": self.observed_polarity,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "ObservedPalette":
        if not isinstance(data, dict):
            return cls()
        hexes = [str(h).strip().upper() for h in (data.get("dominant_hex") or []) if str(h).strip()]
        return cls(
            dominant_hex=hexes[:8],
            mean_luminance=float(data.get("mean_luminance", 0.5) or 0.5),
            warmth=float(data.get("warmth", 0.0) or 0.0),
            saturation=float(data.get("saturation", 0.0) or 0.0),
            observed_polarity=str(data.get("observed_polarity", "light-warm")).strip() or "light-warm",
        )


@dataclass
class AnnotationProvenance:
    source: AnnotationSource = AnnotationSource.AUTO_PIXEL
    annotated_at: str = ""
    schema_version: str = "1.0"
    model_or_actor: str = ""

    @staticmethod
    def now_iso() -> str:
        return datetime.now(timezone.utc).isoformat(timespec="seconds")

    def to_dict(self) -> dict[str, Any]:
        return {
            "source": self.source.value,
            "annotated_at": self.annotated_at,
            "schema_version": self.schema_version,
            "model_or_actor": self.model_or_actor,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "AnnotationProvenance":
        if not isinstance(data, dict):
            return cls()
        raw_src = str(data.get("source", AnnotationSource.AUTO_PIXEL.value)).strip().lower()
        try:
            src = AnnotationSource(raw_src)
        except ValueError:
            src = AnnotationSource.AUTO_PIXEL
        return cls(
            source=src,
            annotated_at=str(data.get("annotated_at", "")).strip(),
            schema_version=str(data.get("schema_version", "1.0")).strip() or "1.0",
            model_or_actor=str(data.get("model_or_actor", "")).strip(),
        )


@dataclass
class ArtifactAnnotation:
    """Post-generation semantic interpretation of a rendered artifact (distinct from input prompt)."""

    visual_summary: str = ""
    tags: list[str] = field(default_factory=list)
    facets: dict[str, Any] = field(default_factory=dict)
    palette: ObservedPalette | None = None
    reuse_hints: list[str] = field(default_factory=list)
    provenance: AnnotationProvenance = field(default_factory=AnnotationProvenance)

    def can_overwrite_by(self, incoming_source: AnnotationSource, *, force: bool = False) -> bool:
        if force:
            return True
        return incoming_source.priority >= self.provenance.source.priority

    def merge_from(
        self,
        incoming: "ArtifactAnnotation",
        *,
        force: bool = False,
        aliases: dict[str, str] | None = None,
    ) -> "ArtifactAnnotation":
        """Merge incoming annotation while protecting higher-priority human/agent edits."""
        allow_text = self.can_overwrite_by(incoming.provenance.source, force=force)
        summary = incoming.visual_summary if (allow_text and incoming.visual_summary) else (self.visual_summary or incoming.visual_summary)
        merged_tags = dedupe_namespaced_tags(
            [*self.tags, *incoming.tags] if not force else incoming.tags,
            aliases=aliases,
        )
        merged_facets = {**self.facets, **incoming.facets} if allow_text else {**incoming.facets, **self.facets}
        merged_hints = list(dict.fromkeys([*(self.reuse_hints if not allow_text else []), *incoming.reuse_hints, *self.reuse_hints]))
        palette = incoming.palette if incoming.palette is not None else self.palette
        prov = incoming.provenance if allow_text else self.provenance
        return ArtifactAnnotation(
            visual_summary=summary,
            tags=merged_tags,
            facets=merged_facets,
            palette=palette,
            reuse_hints=merged_hints,
            provenance=prov,
        )

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "visual_summary": self.visual_summary,
            "tags": list(self.tags),
            "facets": dict(self.facets),
            "reuse_hints": list(self.reuse_hints),
            "provenance": self.provenance.to_dict(),
        }
        if self.palette is not None:
            data["palette"] = self.palette.to_dict()
        return data

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "ArtifactAnnotation | None":
        if not isinstance(data, dict):
            return None
        palette_raw = data.get("palette")
        hints_raw = data.get("reuse_hints") or []
        valid_hints = {h.value for h in ReuseHint}
        hints = [str(h).strip().lower() for h in hints_raw if str(h).strip().lower() in valid_hints]
        return cls(
            visual_summary=str(data.get("visual_summary", "")).strip(),
            tags=dedupe_namespaced_tags([str(t) for t in (data.get("tags") or []) if str(t).strip()]),
            facets=dict(data.get("facets") or {}),
            palette=ObservedPalette.from_dict(palette_raw) if isinstance(palette_raw, dict) else None,
            reuse_hints=list(dict.fromkeys(hints)),
            provenance=AnnotationProvenance.from_dict(data.get("provenance")),
        )


@dataclass
class StyleFamily:
    """Top-level foundational design style family; ConceptWorlds attach to a family as scene variants."""

    id: str
    name: str
    lineage: str
    manifesto: str
    core_materials: list[str] = field(default_factory=list)
    typography_dna: str = ""
    color_dna: str = ""
    anti_patterns: list[str] = field(default_factory=list)
    signature_elements: list[str] = field(default_factory=list)
    emotions: list[str] = field(default_factory=list)
    hero_specimen: str = ""
    source: str = "builtin"  # builtin | user-global | local

    def validate(self) -> None:
        if not re.match(r"^[a-z0-9][a-z0-9_-]{1,63}$", self.id):
            raise ValueError(f"StyleFamily.id 必须为 slug: {self.id}")
        if not self.name.strip():
            raise ValueError(f"StyleFamily {self.id} 必须提供 name")
        if not self.lineage.strip():
            raise ValueError(f"StyleFamily {self.id} 必须提供 lineage")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "lineage": self.lineage,
            "manifesto": self.manifesto,
            "core_materials": list(self.core_materials),
            "typography_dna": self.typography_dna,
            "color_dna": self.color_dna,
            "anti_patterns": list(self.anti_patterns),
            "signature_elements": list(self.signature_elements),
            "emotions": list(self.emotions),
            "hero_specimen": self.hero_specimen,
            "source": self.source,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "StyleFamily":
        fam = cls(
            id=str(data.get("id", "")).strip().lower(),
            name=str(data.get("name", "")).strip(),
            lineage=str(data.get("lineage", "")).strip().lower(),
            manifesto=str(data.get("manifesto", "")).strip(),
            core_materials=[str(x).strip().lower() for x in (data.get("core_materials") or []) if str(x).strip()],
            typography_dna=str(data.get("typography_dna", "")).strip(),
            color_dna=str(data.get("color_dna", "")).strip(),
            anti_patterns=[str(x).strip() for x in (data.get("anti_patterns") or []) if str(x).strip()],
            signature_elements=[str(x).strip() for x in (data.get("signature_elements") or []) if str(x).strip()],
            emotions=[str(x).strip().lower() for x in (data.get("emotions") or []) if str(x).strip()],
            hero_specimen=str(data.get("hero_specimen", "")).strip(),
            source=str(data.get("source", "builtin")).strip() or "builtin",
        )
        fam.validate()
        return fam
