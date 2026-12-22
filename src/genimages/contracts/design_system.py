"""Unified product design, visual world, style catalog, and visual contract domain models.

These models are group-scoped (multi-project native) and form the shared SSOT
between `genimages` (visual production & asset management) and `ui-ux-walkthrough`
(interaction ontology, probes & visual fidelity verification).
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any

from .prd import ProductPRD
from .product_workbench import ProductBrief

DESIGN_SCHEMA_VERSION = "1.0"
VIEWPORT_RE = re.compile(r"^[1-9]\d{2,4}x[1-9]\d{2,4}$")
SLUG_ID_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

# Anti-bland & anti-imitation guards distilled for local style catalog quality.
BLAND_FORM_RE = re.compile(
    r"\b(?:generic dashboard|admin console|control room|management console|web portal|app portal|data hub)\b",
    re.IGNORECASE,
)
IMITATION_RE = re.compile(
    r"\b(?:in the style of|styled like|copy of|clone of)\b",
    re.IGNORECASE,
)


class SurfaceMode(str, Enum):
    """Primary purpose of a product surface, governing Comp-led vs Code-led routing."""

    PERSUADE = "persuade"      # Landing pages, brand showcases -> Comp-led default
    EXPERIENCE = "experience"  # Immersive narratives, interactive exhibitions -> Comp-led default
    OPERATE = "operate"        # Workbenches, editors, dashboards -> Code-led default
    READ = "read"              # Docs, editorial, knowledge bases -> Code-led default

    @property
    def default_build_path(self) -> str:
        if self in {SurfaceMode.OPERATE, SurfaceMode.READ}:
            return "code-led"
        return "comp-led"


class ColorStrategy(str, Enum):
    RESTRAINED = "restrained"
    COMMITTED = "committed"
    FULL_PALETTE = "full_palette"


class VisualRole(str, Enum):
    """Explicit semantic role of a visual asset; `approved` never implies `baseline`."""

    INSPIRATION = "inspiration"  # Mood/direction exploration only; never a fidelity baseline
    ASSET = "asset"              # Production illustration/icon/texture/plate; not a layout baseline
    BASELINE = "baseline"        # Approved region baseline; eligible for visual fidelity diff


class ComparisonEligibility(str, Enum):
    COMPARABLE = "comparable"
    UNASSESSED = "unassessed"
    OUT_OF_SCOPE = "out-of-scope"


class CreativeRegister(str, Enum):
    """Exploration register governing divergence radius and axiom-breaking rules."""

    GROUNDED = "grounded"            # High-usability verified/canonical directions
    WIDE_SPECTRUM = "wide-spectrum"  # Orthogonal cross-domain lineages & topologies (default)
    MOONSHOT = "moonshot"            # Anti-conventional 10x axiom-inversion & medium shift


class WorldLifecycle(str, Enum):
    CANDIDATE = "candidate"
    VERIFIED = "verified"
    CANONICAL = "canonical"
    DEPRECATED = "deprecated"


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clean_str_list(items: Any) -> list[str]:
    if not isinstance(items, (list, tuple)):
        return []
    out: list[str] = []
    for item in items:
        s = str(item).strip()
        if s and s not in out:
            out.append(s)
    return out


@dataclass
class ProductProfile:
    """Per-group product context (replaces single repo-root PRODUCT.md)."""

    group: str
    title: str = ""
    surface_mode: SurfaceMode = SurfaceMode.OPERATE
    platform: str = "web"
    audience: str = ""
    core_jobs: list[str] = field(default_factory=list)
    constraints: list[str] = field(default_factory=list)
    non_goals: list[str] = field(default_factory=list)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.group.strip():
            raise ValueError("ProductProfile.group 不能为空")
        if self.platform not in {"web", "ios", "android", "adaptive", "desktop"}:
            raise ValueError(f"不支持的 platform: {self.platform}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "group": self.group,
            "title": self.title,
            "surface_mode": self.surface_mode.value,
            "default_build_path": self.surface_mode.default_build_path,
            "platform": self.platform,
            "audience": self.audience,
            "core_jobs": list(self.core_jobs),
            "constraints": list(self.constraints),
            "non_goals": list(self.non_goals),
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ProductProfile":
        raw_mode = str(data.get("surface_mode", SurfaceMode.OPERATE.value)).strip().lower()
        profile = cls(
            group=str(data.get("group", "")).strip(),
            title=str(data.get("title", "")).strip(),
            surface_mode=SurfaceMode(raw_mode),
            platform=str(data.get("platform", "web")).strip().lower(),
            audience=str(data.get("audience", "")).strip(),
            core_jobs=_clean_str_list(data.get("core_jobs")),
            constraints=_clean_str_list(data.get("constraints")),
            non_goals=_clean_str_list(data.get("non_goals")),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        profile.validate()
        return profile


@dataclass
class VisualGrammar:
    """5-dimension visual world grammar."""

    palette_material: str = ""
    type_composition: str = ""
    topology_navigation: str = ""
    controls_state: str = ""
    responsive_motion: str = ""

    def to_dict(self) -> dict[str, str]:
        return {
            "palette_material": self.palette_material,
            "type_composition": self.type_composition,
            "topology_navigation": self.topology_navigation,
            "controls_state": self.controls_state,
            "responsive_motion": self.responsive_motion,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "VisualGrammar":
        if not isinstance(data, dict):
            return cls()
        return cls(
            palette_material=str(data.get("palette_material", "")).strip(),
            type_composition=str(data.get("type_composition", "")).strip(),
            topology_navigation=str(data.get("topology_navigation", "")).strip(),
            controls_state=str(data.get("controls_state", "")).strip(),
            responsive_motion=str(data.get("responsive_motion", "")).strip(),
        )


@dataclass
class DesignTokens:
    """Structured design tokens used for frontend binding & drift detection."""

    colors: dict[str, str] = field(default_factory=dict)
    fonts: dict[str, str] = field(default_factory=dict)
    font_sizes: dict[str, str] = field(default_factory=dict)
    radii: dict[str, str] = field(default_factory=dict)
    spacing: dict[str, str] = field(default_factory=dict)
    motion: dict[str, str] = field(default_factory=dict)

    def to_dict(self) -> dict[str, dict[str, str]]:
        out: dict[str, dict[str, str]] = {
            "colors": dict(self.colors),
            "fonts": dict(self.fonts),
            "font_sizes": dict(self.font_sizes),
            "radii": dict(self.radii),
            "spacing": dict(self.spacing),
        }
        if self.motion:
            out["motion"] = dict(self.motion)
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "DesignTokens":
        if not isinstance(data, dict):
            return cls()
        def _map(k: str) -> dict[str, str]:
            raw = data.get(k)
            if not isinstance(raw, dict):
                return {}
            return {str(key).strip(): str(val).strip() for key, val in raw.items() if str(key).strip()}
        return cls(
            colors=_map("colors"),
            fonts=_map("fonts"),
            font_sizes=_map("font_sizes"),
            radii=_map("radii"),
            spacing=_map("spacing"),
            motion=_map("motion"),
        )


@dataclass
class DesignSystemSpec:
    """Per-group visual design system specification (projects to DESIGN.md on demand)."""

    group: str
    world_id: str = ""
    world_name: str = ""
    color_strategy: ColorStrategy = ColorStrategy.RESTRAINED
    grammar: VisualGrammar = field(default_factory=VisualGrammar)
    tokens: DesignTokens = field(default_factory=DesignTokens)
    anchor_refs: list[str] = field(default_factory=list)
    notes: str = ""
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.group.strip():
            raise ValueError("DesignSystemSpec.group 不能为空")
        if self.world_id and not SLUG_ID_RE.match(self.world_id):
            raise ValueError(f"world_id 必须为小写连字符 slug: {self.world_id}")

    def project_design_md(self) -> str:
        """Project this group's design spec to standard DESIGN.md text for internal engine use."""
        lines: list[str] = ["---"]
        if self.world_id:
            lines.append(f'world: "{self.world_id}"')
        lines.append(f'group: "{self.group}"')
        lines.append(f'color_strategy: "{self.color_strategy.value}"')
        if self.tokens.colors:
            lines.append("colors:")
            for k, v in self.tokens.colors.items():
                lines.append(f'  {k}: "{v}"')
        if self.tokens.fonts:
            lines.append("typography:")
            for k, v in self.tokens.fonts.items():
                lines.append(f'  {k}: "{v}"')
        if self.tokens.radii:
            lines.append("radii:")
            for k, v in self.tokens.radii.items():
                lines.append(f'  {k}: "{v}"')
        lines.append("---")
        lines.append("")
        heading = self.world_name or self.group
        lines.append(f"# Design System — {heading}")
        lines.append("")
        lines.append("## Visual Grammar")
        for label, val in [
            ("Palette/material", self.grammar.palette_material),
            ("Type/composition", self.grammar.type_composition),
            ("Topology/navigation", self.grammar.topology_navigation),
            ("Controls/state", self.grammar.controls_state),
            ("Responsive/motion", self.grammar.responsive_motion),
        ]:
            if val:
                lines.append(f"- **{label}:** {val}")
        if self.tokens.colors:
            lines.append("")
            lines.append("## Colors")
            for k, v in self.tokens.colors.items():
                lines.append(f"- `{k}`: `{v}`")
        if self.tokens.fonts:
            lines.append("")
            lines.append("## Typography")
            for k, v in self.tokens.fonts.items():
                lines.append(f"- `{k}`: `{v}`")
        if self.tokens.font_sizes:
            lines.append("")
            lines.append("## Font Sizes")
            for k, v in self.tokens.font_sizes.items():
                lines.append(f"- `{k}`: `{v}`")
        if self.tokens.radii:
            lines.append("")
            lines.append("## Border Radius")
            for k, v in self.tokens.radii.items():
                lines.append(f"- `{k}`: `{v}`")
        if self.notes:
            lines.append("")
            lines.append("## Notes")
            lines.append(self.notes)
        return "\n".join(lines).rstrip() + "\n"

    def to_prompt_context(self, *, include_topology: bool = True) -> str:
        """Distill locked visual world grammar & key tokens into concise art-direction context."""
        parts: list[str] = []
        title = self.world_name or self.world_id or self.group
        if title:
            parts.append(f"Visual World: {title} (color strategy: {self.color_strategy.value}).")
        grammar_items = [
            ("Palette & material", self.grammar.palette_material),
            ("Typography & composition", self.grammar.type_composition),
        ]
        if include_topology:
            grammar_items.append(("Navigation & layout", self.grammar.topology_navigation))
        grammar_items.append(("Controls & states", self.grammar.controls_state))
        for label, val in grammar_items:
            if val:
                parts.append(f"{label}: {val}.")
        if self.tokens.colors:
            color_pairs = ", ".join(f"{k}={v}" for k, v in list(self.tokens.colors.items())[:6])
            parts.append(f"Key palette tokens: {color_pairs}.")
        if self.tokens.fonts:
            font_pairs = ", ".join(f"{k}={v}" for k, v in list(self.tokens.fonts.items())[:3])
            parts.append(f"Typography tokens: {font_pairs}.")
        return " ".join(parts).strip()

    def resolve_anchor_paths(self) -> list[str]:
        """Return existing local file paths referenced in anchor_refs."""
        from pathlib import Path

        resolved: list[str] = []
        for ref in self.anchor_refs:
            raw = ref.strip()
            if not raw:
                continue
            p = Path(raw).expanduser()
            if p.is_file():
                s = str(p.resolve())
                if s not in resolved:
                    resolved.append(s)
        return resolved

    def to_dict(self) -> dict[str, Any]:
        return {
            "group": self.group,
            "world_id": self.world_id,
            "world_name": self.world_name,
            "color_strategy": self.color_strategy.value,
            "grammar": self.grammar.to_dict(),
            "tokens": self.tokens.to_dict(),
            "anchor_refs": list(self.anchor_refs),
            "notes": self.notes,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DesignSystemSpec":
        raw_strategy = str(data.get("color_strategy", ColorStrategy.RESTRAINED.value)).strip().lower()
        spec = cls(
            group=str(data.get("group", "")).strip(),
            world_id=str(data.get("world_id", "")).strip(),
            world_name=str(data.get("world_name", "")).strip(),
            color_strategy=ColorStrategy(raw_strategy),
            grammar=VisualGrammar.from_dict(data.get("grammar")),
            tokens=DesignTokens.from_dict(data.get("tokens")),
            anchor_refs=_clean_str_list(data.get("anchor_refs")),
            notes=str(data.get("notes", "")).strip(),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        spec.validate()
        return spec


@dataclass(frozen=True)
class VisualScope:
    """Exact comparison scope required before any baseline fidelity evaluation."""

    scene: str
    region: str
    viewport: str
    variant: str = "default"

    def validate(self) -> None:
        if not self.scene.strip():
            raise ValueError("VisualScope.scene 不能为空")
        if not self.region.strip():
            raise ValueError("VisualScope.region 不能为空")
        if not VIEWPORT_RE.match(self.viewport.strip()):
            raise ValueError(f"VisualScope.viewport 格式须为 WxH（如 1440x900），收到: {self.viewport}")
        if not self.variant.strip():
            raise ValueError("VisualScope.variant 不能为空")

    def key(self) -> str:
        return f"{self.scene}::{self.region}::{self.viewport}::{self.variant}"

    def to_dict(self) -> dict[str, str]:
        return {
            "scene": self.scene,
            "region": self.region,
            "viewport": self.viewport,
            "variant": self.variant,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "VisualScope":
        scope = cls(
            scene=str(data.get("scene", "")).strip(),
            region=str(data.get("region", "")).strip(),
            viewport=str(data.get("viewport", "")).strip(),
            variant=str(data.get("variant", "default")).strip() or "default",
        )
        scope.validate()
        return scope


VALID_REGION_KINDS = frozenset({"plate", "image", "texture", "text", "control", "chrome"})


@dataclass(frozen=True)
class VisualRegion:
    """Normalized region box [x, y, w, h] inside a baseline comp for region-level fidelity diff."""

    id: str
    kind: str  # plate | image | texture | text | control | chrome
    bbox: tuple[float, float, float, float]  # x, y, w, h in [0..1]
    note: str = ""

    def validate(self) -> None:
        if not self.id.strip():
            raise ValueError("VisualRegion.id 不能为空")
        if self.kind not in VALID_REGION_KINDS:
            raise ValueError(f"VisualRegion.kind 必须为 {sorted(VALID_REGION_KINDS)} 之一: {self.kind}")
        if len(self.bbox) != 4:
            raise ValueError(f"VisualRegion.bbox 必须为 4 元组 [x, y, w, h]: {self.bbox}")
        x, y, w, h = self.bbox
        if not (0.0 <= x < 1.0 and 0.0 <= y < 1.0 and w > 0.0 and h > 0.0 and x + w <= 1.001 and y + h <= 1.001):
            raise ValueError(f"VisualRegion.bbox 越界: {self.bbox}")

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": self.id,
            "kind": self.kind,
            "bbox": [round(v, 4) for v in self.bbox],
        }
        if self.note:
            out["note"] = self.note
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "VisualRegion":
        raw_box = data.get("bbox")
        if isinstance(raw_box, (list, tuple)) and len(raw_box) == 4:
            bbox = (float(raw_box[0]), float(raw_box[1]), float(raw_box[2]), float(raw_box[3]))
        elif isinstance(data.get("box"), dict):
            b = data["box"]
            bbox = (float(b["x"]), float(b["y"]), float(b["w"]), float(b["h"]))
        else:
            raise ValueError(f"VisualRegion 缺少合法 bbox: {data}")
        reg = cls(
            id=str(data.get("id", "")).strip(),
            kind=str(data.get("kind", "plate")).strip().lower(),
            bbox=bbox,
            note=str(data.get("note", "")).strip(),
        )
        reg.validate()
        return reg


@dataclass
class VisualBinding:
    """One semantic asset binding inside a VisualContract."""

    binding_id: str
    role: VisualRole
    run_id: str = ""
    artifact_id: str = ""
    path: str = ""
    label: str = ""
    scope: VisualScope | None = None
    decision_ref: str = ""
    criteria: list[str] = field(default_factory=list)
    regions: list[VisualRegion] = field(default_factory=list)
    notes: str = ""
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.binding_id.strip():
            raise ValueError("VisualBinding.binding_id 不能为空")
        has_run_ref = bool(self.run_id.strip() and self.artifact_id.strip())
        has_path = bool(self.path.strip())
        if not has_run_ref and not has_path:
            raise ValueError("VisualBinding 必须提供 (run_id + artifact_id) 或 path")
        for reg in self.regions:
            reg.validate()
        if self.role == VisualRole.BASELINE:
            if self.scope is None:
                raise ValueError("baseline 角色必须提供完整的 scope (scene, region, viewport, variant)")
            self.scope.validate()
            if not self.decision_ref.strip():
                raise ValueError("baseline 角色必须提供 decision_ref（批准决策依据）")
            if not self.criteria:
                raise ValueError("baseline 角色必须提供至少一条 criteria 验收条件")

    def to_dict(self) -> dict[str, Any]:
        data: dict[str, Any] = {
            "binding_id": self.binding_id,
            "role": self.role.value,
            "source": (
                {"run_id": self.run_id, "artifact_id": self.artifact_id, **({"path": self.path} if self.path else {})}
                if self.run_id and self.artifact_id
                else {"path": self.path}
            ),
            "label": self.label,
            "created_at": self.created_at,
        }
        if self.scope is not None:
            data["scope"] = self.scope.to_dict()
        if self.decision_ref:
            data["decision_ref"] = self.decision_ref
        if self.criteria:
            data["criteria"] = list(self.criteria)
        if self.regions:
            data["regions"] = [r.to_dict() for r in self.regions]
        if self.notes:
            data["notes"] = self.notes
        return data

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "VisualBinding":
        src = data.get("source") if isinstance(data.get("source"), dict) else {}
        raw_scope = data.get("scope")
        raw_regions = data.get("regions") or []
        binding = cls(
            binding_id=str(data.get("binding_id", "")).strip(),
            role=VisualRole(str(data.get("role", VisualRole.INSPIRATION.value)).strip().lower()),
            run_id=str(src.get("run_id") or data.get("run_id") or "").strip(),
            artifact_id=str(src.get("artifact_id") or data.get("artifact_id") or "").strip(),
            path=str(src.get("path") or data.get("path") or "").strip(),
            label=str(data.get("label", "")).strip(),
            scope=VisualScope.from_dict(raw_scope) if isinstance(raw_scope, dict) else None,
            decision_ref=str(data.get("decision_ref", "")).strip(),
            criteria=_clean_str_list(data.get("criteria")),
            regions=[VisualRegion.from_dict(r) for r in raw_regions if isinstance(r, dict)],
            notes=str(data.get("notes", "")).strip(),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        binding.validate()
        return binding


def comparison_eligibility(
    binding: VisualBinding | None,
    observed_scope: VisualScope,
) -> ComparisonEligibility:
    """Determine whether a visual binding is eligible to judge an observed screenshot.

    Invariants:
    - Only explicit `baseline` bindings with non-empty `decision_ref` are eligible.
    - Exact match on (scene, region, viewport, variant) is required.
    """
    observed_scope.validate()
    if binding is None or binding.role != VisualRole.BASELINE:
        return ComparisonEligibility.UNASSESSED
    if binding.scope is None or not binding.decision_ref.strip() or not binding.criteria:
        return ComparisonEligibility.UNASSESSED
    if binding.scope == observed_scope:
        return ComparisonEligibility.COMPARABLE
    return ComparisonEligibility.OUT_OF_SCOPE


@dataclass
class VisualContract:
    """Group-scoped visual contract exported by genimages and consumed by ui-ux-walkthrough."""

    group: str
    schema_version: str = DESIGN_SCHEMA_VERSION
    bindings: list[VisualBinding] = field(default_factory=list)
    updated_at: str = field(default_factory=_now_iso)

    def add_or_replace(self, binding: VisualBinding) -> None:
        binding.validate()
        self.bindings = [b for b in self.bindings if b.binding_id != binding.binding_id]
        self.bindings.append(binding)
        self.updated_at = _now_iso()

    def remove(self, binding_id: str) -> bool:
        before = len(self.bindings)
        self.bindings = [b for b in self.bindings if b.binding_id != binding_id]
        if len(self.bindings) != before:
            self.updated_at = _now_iso()
            return True
        return False

    def baselines(self) -> list[VisualBinding]:
        return [b for b in self.bindings if b.role == VisualRole.BASELINE]

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": self.schema_version,
            "group": self.group,
            "updated_at": self.updated_at,
            "bindings": [b.to_dict() for b in self.bindings],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "VisualContract":
        raw_bindings = data.get("bindings") or []
        return cls(
            group=str(data.get("group", "")).strip(),
            schema_version=str(data.get("schema_version", DESIGN_SCHEMA_VERSION)),
            bindings=[VisualBinding.from_dict(b) for b in raw_bindings if isinstance(b, dict)],
            updated_at=str(data.get("updated_at") or _now_iso()),
        )


@dataclass(frozen=True)
class StyleFacets:
    """5 orthogonal controlled dimensions for non-convergent retrieval, roll, and synthesis."""

    lineage: str = "editorial-monograph"
    medium: list[str] = field(default_factory=lambda: ["cotton-paper"])
    emotion: list[str] = field(default_factory=lambda: ["serene-editorial"])
    polarity: str = "light-warm"
    topology: str = "editorial-folio"

    def to_dict(self) -> dict[str, Any]:
        return {
            "lineage": self.lineage,
            "medium": list(self.medium),
            "emotion": list(self.emotion),
            "polarity": self.polarity,
            "topology": self.topology,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "StyleFacets":
        if not isinstance(data, dict):
            return cls()
        lineage = str(data.get("lineage", "")).strip().lower() or "editorial-monograph"
        medium = _clean_str_list(data.get("medium")) or ["cotton-paper"]
        emotion = _clean_str_list(data.get("emotion")) or ["serene-editorial"]
        polarity = str(data.get("polarity", "")).strip().lower() or "light-warm"
        topology = str(data.get("topology", "")).strip().lower() or "editorial-folio"
        return cls(
            lineage=lineage,
            medium=[m.lower() for m in medium],
            emotion=[e.lower() for e in emotion],
            polarity=polarity,
            topology=topology,
        )


@dataclass
class WorldSpecimens:
    """Separates human-browsable aesthetic specimens from explore-time reference images."""

    mood_card: str = ""
    hero_sample: str = ""
    allow_as_explore_ref: bool = False

    def to_dict(self) -> dict[str, Any]:
        return {
            "mood_card": self.mood_card,
            "hero_sample": self.hero_sample,
            "allow_as_explore_ref": self.allow_as_explore_ref,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, fallback_ref: str = "", fallback_hero: str = "") -> "WorldSpecimens":
        if not isinstance(data, dict):
            return cls(mood_card=fallback_ref, hero_sample=fallback_hero, allow_as_explore_ref=False)
        return cls(
            mood_card=str(data.get("mood_card") or fallback_ref or "").strip(),
            hero_sample=str(data.get("hero_sample") or fallback_hero or "").strip(),
            allow_as_explore_ref=bool(data.get("allow_as_explore_ref", False)),
        )


@dataclass
class WorldGovernance:
    """Lifecycle, usage cooldown, and synthesis lineage for compounding catalog health."""

    lifecycle: WorldLifecycle = WorldLifecycle.CANDIDATE
    use_count: int = 0
    win_count: int = 0
    last_used_at: str = ""
    derived_from: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "lifecycle": self.lifecycle.value,
            "use_count": self.use_count,
            "win_count": self.win_count,
            "last_used_at": self.last_used_at,
            "derived_from": list(self.derived_from),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, default_lifecycle: WorldLifecycle = WorldLifecycle.CANDIDATE) -> "WorldGovernance":
        if not isinstance(data, dict):
            return cls(lifecycle=default_lifecycle)
        raw_lc = str(data.get("lifecycle", default_lifecycle.value)).strip().lower()
        try:
            lc = WorldLifecycle(raw_lc)
        except ValueError:
            lc = default_lifecycle
        return cls(
            lifecycle=lc,
            use_count=max(0, int(data.get("use_count", 0) or 0)),
            win_count=max(0, int(data.get("win_count", 0) or 0)),
            last_used_at=str(data.get("last_used_at", "")).strip(),
            derived_from=_clean_str_list(data.get("derived_from")),
        )


def _has_keyword(blob: str, kw: str) -> bool:
    """Match ASCII keywords on word boundaries to prevent substring pollution (e.g. 'desk' in 'desktop', 'slate' in 'translate')."""
    if kw.isascii():
        return re.search(rf"(?<![a-z0-9]){re.escape(kw)}(?![a-z0-9])", blob) is not None
    return kw in blob


def _any_keyword(blob: str, kws: tuple[str, ...]) -> bool:
    return any(_has_keyword(blob, k) for k in kws)


def infer_style_facets(
    *,
    world_id: str = "",
    form: str = "",
    palette_material: str = "",
    topology_navigation: str = "",
    tags: list[str] | None = None,
    bg_hex: str = "",
) -> StyleFacets:
    """Deterministically infer 5-axis StyleFacets from textual metadata & tokens (for migration and --auto-tag)."""
    blob = f"{world_id} {form} {palette_material} {topology_navigation} {' '.join(tags or [])}".lower()

    # 1. Polarity
    polarity = "light-warm"
    clean_hex = bg_hex.strip().lstrip("#")
    if len(clean_hex) == 6:
        try:
            r, g, b = int(clean_hex[0:2], 16), int(clean_hex[2:4], 16), int(clean_hex[4:6], 16)
            lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255.0
            sat = (max(r, g, b) - min(r, g, b)) / 255.0
            warm = r >= b
            if lum < 0.32:
                polarity = "dark-warm" if warm else "dark-cool"
            elif sat > 0.35:
                polarity = "chromatic-bold"
            else:
                polarity = "light-warm" if warm else "light-cool"
        except ValueError:
            pass
    else:
        if _any_keyword(blob, ("obsidian", "candle", "velvet", "espresso", "amber", "safelight")):
            polarity = "dark-warm"
        elif _any_keyword(blob, ("midnight", "abyssal", "nocturnal", "phosphor", "dark", "cobalt", "navy", "black", "noir")):
            polarity = "dark-cool"
        elif _any_keyword(blob, ("bauhaus", "risograph", "vermilion", "goldenrod", "neon", "chromatic", "saturated", "yellow")):
            polarity = "chromatic-bold"
        elif _any_keyword(blob, ("porcelain", "clinical", "ice", "cool", "blueprint")):
            polarity = "light-cool"

    # 2. Lineage
    lineage_rules = [
        ("jazz-vinyl", ("vinyl", "blue note", "turntable", "jazz")),
        ("indie-cinema", ("35mm", "cinema", "film", "a24", "letterbox", "contact sheet")),
        ("industrial-hardware", ("synth", "synthesizer", "rams", "teenage engineering", "knob", "hardware", "nixie", "console", "oscilloscope")),
        ("haute-perfumery", ("perfume", "flacon", "art deco", "jewel", "couture")),
        ("celestial-automaton", ("celestial", "star-chart", "star chart", "constellation", "music-box", "music box", "observatory", "astronomy")),
        ("wabi-sabi-print", ("washi", "wabi", "wabi-sabi", "kyoto", "celadon", "indigo ink", "indigo book", "woodblock", "bookbinding")),
        ("botanical-herbarium", ("botanical", "herbarium", "pressed flower", "pressed-flower", "tuscan", "garden", "linen atelier")),
        ("risograph-zine", ("risograph", "riso", "zine", "cassette", "mixtape", "j-card")),
        ("bauhaus-pavilion", ("bauhaus", "pavilion", "primary-color")),
        ("brutalist-kinetic", ("brutalist", "kinetic", "poster", "metro")),
        ("swiss-poster", ("swiss", "monograph", "crouwel", "grid-specimen")),
        ("architectural-blueprint", ("blueprint", "drafting", "cad", "architectural")),
        ("stained-glass-atelier", ("stained-glass", "stained glass", "glasshouse", "conservatory", "glazier")),
        ("tactile-chalkboard", ("chalkboard", "blackboard", "chalk tray", "chalk-drawn", "slate-green", "classroom")),
        ("optical-instrument", ("optical", "telemetry", "hud", "lens", "reticle")),
        ("nordic-craft", ("nordic", "montessori", "birch", "terracotta", "almanac")),
        ("archival-stationery", ("wax-seal", "wax seal", "letterpress", "stationery", "escort", "parchment", "manuscript")),
        ("minimal-standard", ("standing-exit", "category-standard", "neutral")),
    ]
    lineage = "editorial-monograph"
    for lin, kws in lineage_rules:
        if _any_keyword(blob, kws):
            lineage = lin
            break

    # 3. Medium
    medium_rules = [
        ("washi-indigo", ("washi", "indigo ink", "indigo book", "woodblock")),
        ("35mm-film", ("35mm", "film", "cinema", "contact sheet")),
        ("anodized-metal", ("aluminum", "anodized", "synth", "synthesizer", "knob", "hardware")),
        ("vinyl-sleeve", ("vinyl", "turntable", "sleeve")),
        ("risograph-ink", ("risograph", "riso", "halftone")),
        ("stained-glass", ("stained glass", "stained-glass", "glasshouse", "mullion")),
        ("chalk-slate", ("chalkboard", "blackboard", "chalk tray", "chalk-drawn", "slate-green")),
        ("wax-seal", ("wax seal", "wax-seal", "letterpress")),
        ("brass-automaton", ("brass", "music-box", "automaton", "astrolabe")),
        ("linen-cloth", ("linen", "quilt", "denim", "fabric", "velvet")),
        ("optical-glass", ("optical", "crystal", "flacon", "glass")),
        ("architectural-vellum", ("vellum", "blueprint", "drafting", "graph-paper")),
        ("porcelain-enamel", ("porcelain", "celadon", "ceramic", "enamel")),
        ("terracotta-clay", ("terracotta", "clay", "cork")),
        ("phosphor-crt", ("phosphor", "terminal", "crt", "nixie")),
        ("concrete-stone", ("concrete", "travertine", "stone", "alabaster")),
    ]
    mediums = [m for m, kws in medium_rules if _any_keyword(blob, kws)][:2] or ["cotton-paper"]

    # 4. Emotion
    emotion_rules = [
        ("romantic", ("romantic", "wedding", "candle", "velvet", "botanical", "floral", "anniversary", "sweetheart", "perfume")),
        ("poetic", ("poetic", "wabi", "celestial", "star", "lullaby", "lyric", "gratitude", "folio")),
        ("tactile-warm", ("linen", "warm", "terracotta", "wax", "letterpress", "craft", "wood", "birch", "paper")),
        ("nocturnal-intimate", ("midnight", "nocturnal", "candlelit", "dark", "abyssal", "obsidian", "night")),
        ("playful-craft", ("risograph", "cassette", "mixtape", "cut-paper", "playful", "sticker")),
        ("bold-avant-garde", ("brutalist", "bauhaus", "kinetic", "vermilion", "poster", "metro", "bold")),
        ("clinical-crisp", ("porcelain", "clinical", "clean", "neutral", "minimal")),
        ("technical-precision", ("blueprint", "telemetry", "terminal", "optical", "console", "drafting", "swiss")),
        ("nostalgic-cinematic", ("35mm", "cinema", "vintage", "1960s", "90s", "vinyl", "jazz")),
        ("serene-editorial", ("editorial", "serene", "calm", "nordic", "reading", "monograph", "alabaster")),
    ]
    emotions = [e for e, kws in emotion_rules if _any_keyword(blob, kws)][:3] or ["serene-editorial"]

    # 5. Topology
    topology = "editorial-folio"
    if _any_keyword(blob, ("book-spine", "book spine", "spine", "spread", "two-page", "chapter")):
        topology = "book-spine-spread"
    elif _any_keyword(blob, ("constellation", "orbital", "graph", "star-chart")):
        topology = "constellation-graph"
    elif _any_keyword(blob, ("hardware", "synth", "synthesizer", "console", "deck", "knob", "instrument")):
        topology = "hardware-console"
    elif _any_keyword(blob, ("horizontal", "band", "tier", "panoramic", "letterbox", "slide-rack")):
        topology = "horizontal-bands"
    elif _any_keyword(blob, ("matrix", "mosaic", "tile", "grid", "escort-card", "pod")):
        topology = "card-matrix"
    elif _any_keyword(blob, ("workbench", "sidebar", "inspector", "3-pane", "split")):
        topology = "split-workbench"
    elif _any_keyword(blob, ("floorplan", "canvas", "full-bleed", "blueprint", "map", "pavilion")):
        topology = "full-bleed-canvas"

    return StyleFacets(
        lineage=lineage,
        medium=mediums,
        emotion=emotions,
        polarity=polarity,
        topology=topology,
    )


@dataclass
class ConceptWorld:
    """One visual world entry in the 4-layer StyleCatalog knowledge graph."""

    id: str
    name: str
    tier: str  # graphic | interaction | atmosphere
    modes: list[SurfaceMode]
    form: str
    grammar: VisualGrammar
    color_strategy: ColorStrategy = ColorStrategy.RESTRAINED
    tokens: DesignTokens = field(default_factory=DesignTokens)
    tags: list[str] = field(default_factory=list)
    facets: StyleFacets = field(default_factory=StyleFacets)
    specimens: WorldSpecimens = field(default_factory=WorldSpecimens)
    governance: WorldGovernance = field(default_factory=WorldGovernance)
    family_id: str = ""  # Links to StyleFamily.id; defaults to facets.lineage when empty
    scene_domain: str = ""  # Specific business scene (e.g. wedding-seating, gift-music, editorial-reading)
    reference_image: str = ""
    hero_image: str = ""
    spark: str = ""
    source: str = "local"  # builtin | upstream-cache | user-global | local | upstream
    standing_exit: bool = False

    def validate(self) -> None:
        if not SLUG_ID_RE.match(self.id):
            raise ValueError(f"ConceptWorld.id 必须为 slug: {self.id}")
        if self.tier not in {"graphic", "interaction", "atmosphere"}:
            raise ValueError(f"ConceptWorld.tier 必须为 graphic|interaction|atmosphere: {self.tier}")
        if not self.modes:
            raise ValueError(f"ConceptWorld {self.id} 必须至少适用一个 SurfaceMode")
        if not self.standing_exit:
            if BLAND_FORM_RE.search(self.form):
                raise ValueError(f"ConceptWorld {self.id} 包含平庸模板词: {self.form}")
            if IMITATION_RE.search(self.form):
                raise ValueError(f"ConceptWorld {self.id} 包含直接抄袭/仿风格描述: {self.form}")

    def to_dict(self) -> dict[str, Any]:
        ref_img = self.reference_image or self.specimens.mood_card
        hero_img = self.hero_image or self.specimens.hero_sample
        return {
            "id": self.id,
            "name": self.name,
            "tier": self.tier,
            "modes": [m.value for m in self.modes],
            "form": self.form,
            "color_strategy": self.color_strategy.value,
            "grammar": self.grammar.to_dict(),
            "tokens": self.tokens.to_dict(),
            "tags": list(self.tags),
            "facets": self.facets.to_dict(),
            "specimens": {
                "mood_card": self.specimens.mood_card or ref_img,
                "hero_sample": self.specimens.hero_sample or hero_img,
                "allow_as_explore_ref": self.specimens.allow_as_explore_ref,
            },
            "governance": self.governance.to_dict(),
            "family_id": self.family_id or self.facets.lineage,
            "scene_domain": self.scene_domain,
            "reference_image": ref_img,
            "hero_image": hero_img,
            "spark": self.spark,
            "source": self.source,
            "standing_exit": self.standing_exit,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ConceptWorld":
        grammar = VisualGrammar.from_dict(data.get("grammar"))
        tokens = DesignTokens.from_dict(data.get("tokens"))
        tags = _clean_str_list(data.get("tags"))
        wid = str(data.get("id", "")).strip()
        form = str(data.get("form", "")).strip()
        raw_facets = data.get("facets")
        if isinstance(raw_facets, dict) and raw_facets:
            facets = StyleFacets.from_dict(raw_facets)
        else:
            bg_hex = tokens.colors.get("bg") or tokens.colors.get("ground") or ""
            facets = infer_style_facets(
                world_id=wid,
                form=form,
                palette_material=grammar.palette_material,
                topology_navigation=grammar.topology_navigation,
                tags=tags,
                bg_hex=bg_hex,
            )
        ref_img = str(data.get("reference_image", "")).strip()
        hero_img = str(data.get("hero_image", "")).strip()
        specimens = WorldSpecimens.from_dict(data.get("specimens"), fallback_ref=ref_img, fallback_hero=hero_img)
        source = str(data.get("source", "local")).strip() or "local"
        default_lc = WorldLifecycle.CANONICAL if source == "builtin" else WorldLifecycle.CANDIDATE
        governance = WorldGovernance.from_dict(data.get("governance"), default_lifecycle=default_lc)
        world = cls(
            id=wid,
            name=str(data.get("name", "")).strip(),
            tier=str(data.get("tier", "graphic")).strip().lower(),
            modes=[SurfaceMode(str(m).strip().lower()) for m in (data.get("modes") or [])],
            form=form,
            color_strategy=ColorStrategy(str(data.get("color_strategy", "restrained")).strip().lower()),
            grammar=grammar,
            tokens=tokens,
            tags=tags,
            facets=facets,
            specimens=specimens,
            governance=governance,
            family_id=str(data.get("family_id", "")).strip().lower() or facets.lineage,
            scene_domain=str(data.get("scene_domain", "")).strip().lower(),
            reference_image=ref_img or specimens.mood_card,
            hero_image=hero_img or specimens.hero_sample,
            spark=str(data.get("spark", "")).strip(),
            source=source,
            standing_exit=bool(data.get("standing_exit", False)),
        )
        world.validate()
        return world


@dataclass
class CompositionPattern:
    """One layout & interaction staging pattern in the local StyleCatalog."""

    id: str
    name: str
    surface: SurfaceMode
    form: str
    grammar: list[str] = field(default_factory=list)
    spark: str = ""
    tags: list[str] = field(default_factory=list)

    def validate(self) -> None:
        if not SLUG_ID_RE.match(self.id):
            raise ValueError(f"CompositionPattern.id 必须为 slug: {self.id}")
        if not self.form.strip():
            raise ValueError(f"CompositionPattern {self.id} 缺少 form 描述")

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "surface": self.surface.value,
            "form": self.form,
            "grammar": list(self.grammar),
            "spark": self.spark,
            "tags": list(self.tags),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "CompositionPattern":
        comp = cls(
            id=str(data.get("id", "")).strip(),
            name=str(data.get("name", "")).strip(),
            surface=SurfaceMode(str(data.get("surface", "persuade")).strip().lower()),
            form=str(data.get("form", "")).strip(),
            grammar=_clean_str_list(data.get("grammar")),
            spark=str(data.get("spark", "")).strip(),
            tags=_clean_str_list(data.get("tags")),
        )
        comp.validate()
        return comp


@dataclass
class GroupDesignBundle:
    """Complete per-group design state persisted by genimages."""

    group: str
    product: ProductProfile
    design_system: DesignSystemSpec
    visual_contract: VisualContract
    prd: ProductPRD | None = None
    brief: ProductBrief | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "schema_version": DESIGN_SCHEMA_VERSION,
            "group": self.group,
            "product": self.product.to_dict(),
            "design_system": self.design_system.to_dict(),
            "visual_contract": self.visual_contract.to_dict(),
        }
        if self.prd is not None:
            payload["prd"] = self.prd.to_dict()
        if self.brief is not None:
            payload["brief"] = self.brief.to_dict()
        return payload

    @classmethod
    def empty(cls, group: str) -> "GroupDesignBundle":
        return cls(
            group=group,
            product=ProductProfile(group=group, title=group),
            design_system=DesignSystemSpec(group=group, world_name=group),
            visual_contract=VisualContract(group=group),
            prd=None,
            brief=None,
        )

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "GroupDesignBundle":
        group = str(data.get("group", "")).strip()
        prd = ProductPRD.from_dict(data.get("prd"))
        raw_brief = data.get("brief")
        brief = ProductBrief.from_dict(raw_brief, lenient=True) if isinstance(raw_brief, dict) else None
        if brief is None and prd is not None and prd.brief is not None:
            brief = prd.brief
        return cls(
            group=group,
            product=ProductProfile.from_dict(data.get("product") or {"group": group}),
            design_system=DesignSystemSpec.from_dict(data.get("design_system") or {"group": group}),
            visual_contract=VisualContract.from_dict(data.get("visual_contract") or {"group": group}),
            prd=prd,
            brief=brief,
        )
