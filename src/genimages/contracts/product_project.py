"""Product-centric domain contracts for the V3.2 Product Design Workbench (ADR-015).

Defines `ProductProject` as an independent aggregate root (decoupled from image
generation Groups) spanning the 4 design convergence stages:
  1. ConceptSpace (vision, personas, moodboard references)
  2. FlowGraph (positioned ScreenNodes with specs/wireframes + typed FlowEdges)
  3. DesignSystemLink & ComponentSpecs (tokens, visual system, components)
  4. Verification / Live Prototype link (live_base_url + walkthrough evidence)
"""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .product_workbench import (
    Persona,
    ProductBrief,
    ResourceRef,
    WireframeBlock,
    derive_default_wireframe,
    validate_safe_url,
)

VALID_FLOW_EDGE_KINDS = frozenset({"primary", "branch", "modal", "error"})
VALID_SCREEN_ROLES = frozenset({"anchor", "companion", "modal", "edge-state"})
VALID_MOODBOARD_PROVIDERS = frozenset({"references", "genimages", "catalog", "components", "external"})
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _clean_list(items: Any) -> list[str]:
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


def slugify_product_id(raw: str) -> str:
    cleaned = _SLUG_RE.sub("-", str(raw or "").strip().lower()).strip("-")
    return cleaned or f"product-{uuid.uuid4().hex[:6]}"


@dataclass
class MoodboardItem:
    """A curated inspiration reference pinned to a product's Stage 1 moodboard."""

    item_id: str = field(default_factory=lambda: f"mb-{uuid.uuid4().hex[:8]}")
    provider: str = "references"
    resource_id: str = ""
    title: str = ""
    url: str = ""
    image_url: str = ""
    note: str = ""
    tags: list[str] = field(default_factory=list)

    def validate(self) -> None:
        if not self.title.strip():
            raise ValueError("MoodboardItem.title 不能为空")
        if self.provider not in VALID_MOODBOARD_PROVIDERS:
            raise ValueError(f"无效的 MoodboardItem.provider: {self.provider}")
        if self.url:
            validate_safe_url(self.url, field_name="MoodboardItem.url", allow_local_media=False)
        if self.image_url:
            validate_safe_url(self.image_url, field_name="MoodboardItem.image_url", allow_local_media=True)

    def to_dict(self) -> dict[str, Any]:
        return {
            "item_id": self.item_id,
            "provider": self.provider,
            "resource_id": self.resource_id,
            "title": self.title,
            "url": self.url,
            "image_url": self.image_url,
            "note": self.note,
            "tags": list(self.tags),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "MoodboardItem":
        if not isinstance(data, dict):
            raise ValueError("MoodboardItem 必须是对象")
        provider = str(data.get("provider") or "references").strip().lower()
        if lenient and provider not in VALID_MOODBOARD_PROVIDERS:
            provider = "references"
        item = cls(
            item_id=str(data.get("item_id") or f"mb-{uuid.uuid4().hex[:8]}").strip(),
            provider=provider,
            resource_id=str(data.get("resource_id") or "").strip(),
            title=str(data.get("title") or "").strip(),
            url=str(data.get("url") or "").strip(),
            image_url=str(data.get("image_url") or "").strip(),
            note=str(data.get("note") or "").strip(),
            tags=_clean_list(data.get("tags")),
        )
        if not lenient:
            item.validate()
        return item


@dataclass
class ConceptSpace:
    """Stage 1: Product vision, audience, personas, and curated visual moodboard."""

    vision: str = ""
    value_proposition: str = ""
    audience: str = ""
    experience_principles: list[str] = field(default_factory=list)
    anti_goals: list[str] = field(default_factory=list)
    personas: list[Persona] = field(default_factory=list)
    moodboard: list[MoodboardItem] = field(default_factory=list)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        for p in self.personas:
            p.validate()
        for m in self.moodboard:
            m.validate()

    def to_brief(self) -> ProductBrief:
        return ProductBrief(
            vision=self.vision,
            value_proposition=self.value_proposition,
            experience_principles=list(self.experience_principles),
            personas=list(self.personas),
            anti_goals=list(self.anti_goals),
            updated_at=self.updated_at,
        )

    def to_dict(self) -> dict[str, Any]:
        return {
            "vision": self.vision,
            "value_proposition": self.value_proposition,
            "audience": self.audience,
            "experience_principles": list(self.experience_principles),
            "anti_goals": list(self.anti_goals),
            "personas": [p.to_dict() for p in self.personas],
            "moodboard": [m.to_dict() for m in self.moodboard],
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "ConceptSpace":
        if not isinstance(data, dict) or not data:
            return cls()
        raw_personas = data.get("personas") or []
        personas: list[Persona] = []
        for p in raw_personas:
            if not isinstance(p, dict):
                if lenient:
                    continue
                raise ValueError("personas 元素必须是对象")
            if lenient and not str(p.get("name") or "").strip():
                continue
            personas.append(Persona.from_dict(p))
        raw_mb = data.get("moodboard") or []
        moodboard: list[MoodboardItem] = []
        for m in raw_mb:
            if not isinstance(m, dict):
                if lenient:
                    continue
                raise ValueError("moodboard 元素必须是对象")
            if lenient and not str(m.get("title") or "").strip():
                continue
            moodboard.append(MoodboardItem.from_dict(m, lenient=lenient))
        c = cls(
            vision=str(data.get("vision") or "").strip(),
            value_proposition=str(data.get("value_proposition") or "").strip(),
            audience=str(data.get("audience") or "").strip(),
            experience_principles=_clean_list(data.get("experience_principles")),
            anti_goals=_clean_list(data.get("anti_goals")),
            personas=personas,
            moodboard=moodboard,
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            c.validate()
        return c


@dataclass
class FlowEdge:
    """Typed directed transition between two ScreenNodes in Stage 2 FlowCanvas."""

    edge_id: str = field(default_factory=lambda: f"edge-{uuid.uuid4().hex[:8]}")
    from_screen: str = ""
    to_screen: str = ""
    trigger: str = ""
    kind: str = "primary"

    def validate(self) -> None:
        if not self.from_screen.strip() or not self.to_screen.strip():
            raise ValueError("FlowEdge.from_screen 和 to_screen 不能为空")
        if self.kind not in VALID_FLOW_EDGE_KINDS:
            raise ValueError(f"无效的 FlowEdge.kind: {self.kind}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "edge_id": self.edge_id,
            "from_screen": self.from_screen,
            "to_screen": self.to_screen,
            "trigger": self.trigger,
            "kind": self.kind,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "FlowEdge":
        if not isinstance(data, dict):
            raise ValueError("FlowEdge 必须是对象")
        kind = str(data.get("kind") or "primary").strip().lower()
        if lenient and kind not in VALID_FLOW_EDGE_KINDS:
            kind = "primary"
        edge = cls(
            edge_id=str(data.get("edge_id") or f"edge-{uuid.uuid4().hex[:8]}").strip(),
            from_screen=str(data.get("from_screen") or "").strip().lower(),
            to_screen=str(data.get("to_screen") or "").strip().lower(),
            trigger=str(data.get("trigger") or "").strip(),
            kind=kind,
        )
        if not lenient:
            edge.validate()
        return edge


@dataclass
class ScreenNode:
    """First-class screen entity on the Stage 2 interactive FlowCanvas."""

    screen_id: str
    title: str
    route: str = "/"
    role: str = "companion"
    x: float = 0.0
    y: float = 0.0
    summary: str = ""
    user_goal: str = ""
    ux_scene_id: str = ""
    platforms: list[str] = field(default_factory=lambda: ["web"])
    states: list[str] = field(default_factory=lambda: ["default"])
    key_blocks: list[str] = field(default_factory=list)
    wireframe: list[WireframeBlock] = field(default_factory=list)
    live_path: str = ""
    bound_assets: list[ResourceRef] = field(default_factory=list)
    bound_components: list[ResourceRef] = field(default_factory=list)

    def validate(self) -> None:
        if not self.screen_id.strip():
            raise ValueError("ScreenNode.screen_id 不能为空")
        if not self.title.strip():
            raise ValueError("ScreenNode.title 不能为空")
        if self.role not in VALID_SCREEN_ROLES:
            raise ValueError(f"无效的 ScreenNode.role: {self.role}")
        for wb in self.wireframe:
            wb.validate()

    def effective_wireframe(self) -> tuple[list[WireframeBlock], bool]:
        if self.wireframe:
            return list(self.wireframe), True
        return derive_default_wireframe(self.screen_id, self.key_blocks, title=self.title), False

    def to_dict(self) -> dict[str, Any]:
        return {
            "screen_id": self.screen_id,
            "title": self.title,
            "route": self.route,
            "role": self.role,
            "x": round(float(self.x), 1),
            "y": round(float(self.y), 1),
            "summary": self.summary,
            "user_goal": self.user_goal,
            "ux_scene_id": self.ux_scene_id,
            "platforms": list(self.platforms),
            "states": list(self.states),
            "key_blocks": list(self.key_blocks),
            "wireframe": [wb.to_dict() for wb in self.wireframe],
            "live_path": self.live_path,
            "bound_assets": [a.to_dict() for a in self.bound_assets],
            "bound_components": [c.to_dict() for c in self.bound_components],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ScreenNode":
        if not isinstance(data, dict):
            raise ValueError("ScreenNode 必须是对象")
        role = str(data.get("role") or "companion").strip().lower()
        if lenient and role not in VALID_SCREEN_ROLES:
            role = "companion"
        raw_wf = data.get("wireframe") or data.get("wireframe_blocks") or []
        wf: list[WireframeBlock] = []
        for item in raw_wf:
            if isinstance(item, dict):
                wf.append(WireframeBlock.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("wireframe 元素必须是对象")
        node = cls(
            screen_id=slugify_product_id(str(data.get("screen_id") or data.get("title") or "")),
            title=str(data.get("title") or "").strip(),
            route=str(data.get("route") or "/").strip() or "/",
            role=role,
            x=float(data.get("x") or 0.0),
            y=float(data.get("y") or 0.0),
            summary=str(data.get("summary") or "").strip(),
            user_goal=str(data.get("user_goal") or "").strip(),
            ux_scene_id=str(data.get("ux_scene_id") or "").strip(),
            platforms=_clean_list(data.get("platforms")) or ["web"],
            states=_clean_list(data.get("states")) or ["default"],
            key_blocks=_clean_list(data.get("key_blocks")),
            wireframe=wf,
            live_path=str(data.get("live_path") or "").strip(),
            bound_assets=_parse_resource_refs(data.get("bound_assets")),
            bound_components=_parse_resource_refs(data.get("bound_components")),
        )
        if not lenient:
            node.validate()
        return node


def _parse_resource_refs(items: Any) -> list[ResourceRef]:
    from .product_workbench import RepresentationKind

    if not isinstance(items, list):
        return []
    out: list[ResourceRef] = []
    for entry in items:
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
                role=str(entry.get("role") or "asset").strip(),
                uri=str(entry.get("uri") or "").strip(),
                title=str(entry.get("title") or "").strip(),
                version=str(entry.get("version") or "").strip(),
                source_hash=str(entry.get("source_hash") or "").strip(),
                metadata=dict(entry.get("metadata") or {}) if isinstance(entry.get("metadata"), dict) else {},
            )
        )
    return out


@dataclass
class ComponentSpec:
    """A product-level UI component definition linked to optional CodeRecipes."""

    component_id: str
    name: str
    purpose: str = ""
    states: list[str] = field(default_factory=lambda: ["default", "hover", "disabled"])
    recipe_id: str = ""
    used_by_screens: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "component_id": self.component_id,
            "name": self.name,
            "purpose": self.purpose,
            "states": list(self.states),
            "recipe_id": self.recipe_id,
            "used_by_screens": list(self.used_by_screens),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ComponentSpec":
        name = str(data.get("name") or "").strip()
        cid = slugify_product_id(str(data.get("component_id") or name))
        return cls(
            component_id=cid,
            name=name or cid,
            purpose=str(data.get("purpose") or "").strip(),
            states=_clean_list(data.get("states")) or ["default", "hover", "disabled"],
            recipe_id=str(data.get("recipe_id") or "").strip(),
            used_by_screens=_clean_list(data.get("used_by_screens")),
        )


@dataclass
class ProductProject:
    """Independent V3.2 product design aggregate root."""

    id: str
    title: str
    tagline: str = ""
    visual_group: str = ""
    live_base_url: str = ""
    ux_scene_graph_path: str = ""
    concept: ConceptSpace = field(default_factory=ConceptSpace)
    nodes: list[ScreenNode] = field(default_factory=list)
    edges: list[FlowEdge] = field(default_factory=list)
    components: list[ComponentSpec] = field(default_factory=list)
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.id.strip():
            raise ValueError("ProductProject.id 不能为空")
        if not self.title.strip():
            raise ValueError("ProductProject.title 不能为空")
        if self.live_base_url:
            validate_safe_url(self.live_base_url, field_name="ProductProject.live_base_url", allow_local_media=False)
        self.concept.validate()
        seen_ids: set[str] = set()
        for n in self.nodes:
            n.validate()
            if n.screen_id in seen_ids:
                raise ValueError(f"重复的 screen_id: {n.screen_id}")
            seen_ids.add(n.screen_id)
        for e in self.edges:
            e.validate()

    def get_node(self, screen_id: str) -> ScreenNode | None:
        target = screen_id.strip().lower()
        for n in self.nodes:
            if n.screen_id == target:
                return n
        return None

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": "3.2",
            "id": self.id,
            "title": self.title,
            "tagline": self.tagline,
            "visual_group": self.visual_group,
            "live_base_url": self.live_base_url,
            "ux_scene_graph_path": self.ux_scene_graph_path,
            "concept": self.concept.to_dict(),
            "flow": {
                "nodes": [n.to_dict() for n in self.nodes],
                "edges": [e.to_dict() for e in self.edges],
            },
            "components": [c.to_dict() for c in self.components],
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ProductProject":
        flow_raw = data.get("flow") if isinstance(data.get("flow"), dict) else {}
        raw_nodes = flow_raw.get("nodes") if isinstance(flow_raw.get("nodes"), list) else (data.get("nodes") or [])
        raw_edges = flow_raw.get("edges") if isinstance(flow_raw.get("edges"), list) else (data.get("edges") or [])
        title = str(data.get("title") or data.get("id") or "").strip()
        pid = slugify_product_id(str(data.get("id") or title))
        proj = cls(
            id=pid,
            title=title or pid,
            tagline=str(data.get("tagline") or "").strip(),
            visual_group=str(data.get("visual_group") or "").strip(),
            live_base_url=str(data.get("live_base_url") or "").strip(),
            ux_scene_graph_path=str(data.get("ux_scene_graph_path") or "").strip(),
            concept=ConceptSpace.from_dict(data.get("concept"), lenient=lenient),
            nodes=[ScreenNode.from_dict(n, lenient=lenient) for n in raw_nodes if isinstance(n, dict)],
            edges=[FlowEdge.from_dict(e, lenient=lenient) for e in raw_edges if isinstance(e, dict)],
            components=[ComponentSpec.from_dict(c) for c in (data.get("components") or []) if isinstance(c, dict)],
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            proj.validate()
        return proj
