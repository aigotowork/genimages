"""Product-centric domain contracts for the V4 Unified Product Design Workbench (ADR-015 / ADR-016).

Defines `ProductProject` as the single aggregate root spanning the 4 design convergence stages
plus first-class Human-Agent collaboration primitives:
  1. ConceptSpace (hybrid Markdown body_md + vision, personas, moodboard, lifecycle)
  2. FlowGraph (positioned ScreenNodes with spec_md/wireframes/lifecycle + typed FlowEdges)
  3. DesignSystemLink & ComponentSpecs (tokens, visual system, components)
  4. Verification / Live Prototype link (live_base_url + walkthrough evidence)
  5. Collaboration (CollabThread, DesignDecision, AgentProposal)
"""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .collab import (
    VALID_LIFECYCLE_STATUSES,
    AgentProposal,
    CollabThread,
    DesignDecision,
)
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


def _short_sha256(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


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
    """Stage 1: Hybrid Markdown narrative + structured vision, personas, moodboard, and lifecycle."""

    body_md: str = ""
    vision: str = ""
    value_proposition: str = ""
    audience: str = ""
    experience_principles: list[str] = field(default_factory=list)
    anti_goals: list[str] = field(default_factory=list)
    personas: list[Persona] = field(default_factory=list)
    moodboard: list[MoodboardItem] = field(default_factory=list)
    status: str = "draft"
    rev: int = 1
    content_hash: str = ""
    updated_at: str = field(default_factory=_now_iso)

    def compute_hash(self) -> str:
        return _short_sha256(
            {
                "body_md": self.body_md,
                "vision": self.vision,
                "value_proposition": self.value_proposition,
                "audience": self.audience,
                "experience_principles": list(self.experience_principles),
                "anti_goals": list(self.anti_goals),
                "personas": [p.to_dict() for p in self.personas],
                "moodboard": [m.to_dict() for m in self.moodboard],
            }
        )

    def refresh_hash(self, *, bump_rev: bool = False) -> str:
        new_hash = self.compute_hash()
        if bump_rev and self.content_hash and new_hash != self.content_hash:
            self.rev += 1
        self.content_hash = new_hash
        return new_hash

    def validate(self) -> None:
        if self.status not in VALID_LIFECYCLE_STATUSES:
            raise ValueError(f"无效的 ConceptSpace.status: {self.status}")
        if self.rev < 1:
            raise ValueError(f"ConceptSpace.rev 必须 >= 1，收到：{self.rev}")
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
        chash = self.content_hash or self.compute_hash()
        return {
            "body_md": self.body_md,
            "vision": self.vision,
            "value_proposition": self.value_proposition,
            "audience": self.audience,
            "experience_principles": list(self.experience_principles),
            "anti_goals": list(self.anti_goals),
            "personas": [p.to_dict() for p in self.personas],
            "moodboard": [m.to_dict() for m in self.moodboard],
            "status": self.status,
            "rev": self.rev,
            "content_hash": chash,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "ConceptSpace":
        if not isinstance(data, dict) or not data:
            c = cls()
            c.content_hash = c.compute_hash()
            return c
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
        status = str(data.get("status") or "draft").strip().lower()
        if lenient and status not in VALID_LIFECYCLE_STATUSES:
            status = "draft"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        c = cls(
            body_md=str(data.get("body_md") or ""),
            vision=str(data.get("vision") or "").strip(),
            value_proposition=str(data.get("value_proposition") or "").strip(),
            audience=str(data.get("audience") or "").strip(),
            experience_principles=_clean_list(data.get("experience_principles")),
            anti_goals=_clean_list(data.get("anti_goals")),
            personas=personas,
            moodboard=moodboard,
            status=status,
            rev=rev,
            content_hash=str(data.get("content_hash") or "").strip(),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not c.content_hash:
            c.content_hash = c.compute_hash()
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
    spec_md: str = ""
    status: str = "draft"
    rev: int = 1
    content_hash: str = ""
    ux_scene_id: str = ""
    platforms: list[str] = field(default_factory=lambda: ["web"])
    states: list[str] = field(default_factory=lambda: ["default"])
    key_blocks: list[str] = field(default_factory=list)
    wireframe: list[WireframeBlock] = field(default_factory=list)
    live_path: str = ""
    bound_assets: list[ResourceRef] = field(default_factory=list)
    bound_components: list[ResourceRef] = field(default_factory=list)

    def compute_hash(self) -> str:
        return _short_sha256(
            {
                "screen_id": self.screen_id,
                "title": self.title,
                "route": self.route,
                "role": self.role,
                "summary": self.summary,
                "user_goal": self.user_goal,
                "spec_md": self.spec_md,
                "platforms": list(self.platforms),
                "states": list(self.states),
                "key_blocks": list(self.key_blocks),
                "wireframe": [wb.to_dict() for wb in self.wireframe],
            }
        )

    def refresh_hash(self, *, bump_rev: bool = False) -> str:
        new_hash = self.compute_hash()
        if bump_rev and self.content_hash and new_hash != self.content_hash:
            self.rev += 1
        self.content_hash = new_hash
        return new_hash

    def validate(self) -> None:
        if not self.screen_id.strip():
            raise ValueError("ScreenNode.screen_id 不能为空")
        if not self.title.strip():
            raise ValueError("ScreenNode.title 不能为空")
        if self.role not in VALID_SCREEN_ROLES:
            raise ValueError(f"无效的 ScreenNode.role: {self.role}")
        if self.status not in VALID_LIFECYCLE_STATUSES:
            raise ValueError(f"无效的 ScreenNode.status: {self.status}")
        if self.rev < 1:
            raise ValueError(f"ScreenNode.rev 必须 >= 1，收到：{self.rev}")
        for wb in self.wireframe:
            wb.validate()

    def effective_wireframe(self) -> tuple[list[WireframeBlock], bool]:
        if self.wireframe:
            return list(self.wireframe), True
        return derive_default_wireframe(self.screen_id, self.key_blocks, title=self.title), False

    def to_dict(self) -> dict[str, Any]:
        chash = self.content_hash or self.compute_hash()
        return {
            "screen_id": self.screen_id,
            "title": self.title,
            "route": self.route,
            "role": self.role,
            "x": round(float(self.x), 1),
            "y": round(float(self.y), 1),
            "summary": self.summary,
            "user_goal": self.user_goal,
            "spec_md": self.spec_md,
            "status": self.status,
            "rev": self.rev,
            "content_hash": chash,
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
        status = str(data.get("status") or "draft").strip().lower()
        if lenient and status not in VALID_LIFECYCLE_STATUSES:
            status = "draft"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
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
            spec_md=str(data.get("spec_md") or ""),
            status=status,
            rev=rev,
            content_hash=str(data.get("content_hash") or "").strip(),
            ux_scene_id=str(data.get("ux_scene_id") or "").strip(),
            platforms=_clean_list(data.get("platforms")) or ["web"],
            states=_clean_list(data.get("states")) or ["default"],
            key_blocks=_clean_list(data.get("key_blocks")),
            wireframe=wf,
            live_path=str(data.get("live_path") or "").strip(),
            bound_assets=_parse_resource_refs(data.get("bound_assets")),
            bound_components=_parse_resource_refs(data.get("bound_components")),
        )
        if not node.content_hash:
            node.content_hash = node.compute_hash()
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
    """Unified V4 product design aggregate root."""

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
    threads: list[CollabThread] = field(default_factory=list)
    decisions: list[DesignDecision] = field(default_factory=list)
    proposals: list[AgentProposal] = field(default_factory=list)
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
        for t in self.threads:
            t.validate()
        for d in self.decisions:
            d.validate()
        for p in self.proposals:
            p.validate()

    def get_node(self, screen_id: str) -> ScreenNode | None:
        target = screen_id.strip().lower()
        for n in self.nodes:
            if n.screen_id == target:
                return n
        return None

    def get_thread(self, thread_id: str) -> CollabThread | None:
        target = thread_id.strip()
        for t in self.threads:
            if t.thread_id == target:
                return t
        return None

    def get_proposal(self, proposal_id: str) -> AgentProposal | None:
        target = proposal_id.strip()
        for p in self.proposals:
            if p.proposal_id == target:
                return p
        return None

    def apply_flow_patch(self, body: dict[str, Any]) -> None:
        """Apply a full or targeted flow patch (nodes, edges, positions, add/remove)."""
        if "nodes" in body:
            raw_nodes = body.get("nodes")
            if not isinstance(raw_nodes, list):
                raise ValueError("nodes 必须是数组")
            self.nodes = [ScreenNode.from_dict(n, lenient=False) for n in raw_nodes]
        if "edges" in body:
            raw_edges = body.get("edges")
            if not isinstance(raw_edges, list):
                raise ValueError("edges 必须是数组")
            self.edges = [FlowEdge.from_dict(e, lenient=False) for e in raw_edges]
        if isinstance(body.get("node_positions"), dict):
            pos_map = body["node_positions"]
            for node in self.nodes:
                if node.screen_id in pos_map and isinstance(pos_map[node.screen_id], dict):
                    pt = pos_map[node.screen_id]
                    if "x" in pt:
                        node.x = float(pt["x"])
                    if "y" in pt:
                        node.y = float(pt["y"])
        if isinstance(body.get("add_node"), dict):
            new_node = ScreenNode.from_dict(body["add_node"], lenient=False)
            if self.get_node(new_node.screen_id) is not None:
                raise ValueError(f"页面已存在：{new_node.screen_id}")
            self.nodes.append(new_node)
        if body.get("remove_node_id"):
            rid = str(body["remove_node_id"]).strip().lower()
            self.nodes = [n for n in self.nodes if n.screen_id != rid]
            self.edges = [e for e in self.edges if e.from_screen != rid and e.to_screen != rid]
        if isinstance(body.get("add_edge"), dict):
            new_edge = FlowEdge.from_dict(body["add_edge"], lenient=False)
            self.edges.append(new_edge)
        if body.get("remove_edge_id"):
            eid = str(body["remove_edge_id"]).strip()
            self.edges = [e for e in self.edges if e.edge_id != eid]

    def apply_screen_patch(self, screen_id: str, body: dict[str, Any]) -> ScreenNode:
        """Apply targeted updates to an existing ScreenNode and refresh its rev/hash."""
        node = self.get_node(screen_id)
        if node is None:
            raise FileNotFoundError(f"产品 {self.id} 中未找到页面：{screen_id}")
        if "title" in body:
            t = str(body.get("title") or "").strip()
            if not t:
                raise ValueError("页面标题不能为空")
            node.title = t
        if "route" in body:
            node.route = str(body.get("route") or "/").strip() or "/"
        if "role" in body:
            node.role = str(body.get("role") or "companion").strip().lower()
        if "summary" in body:
            node.summary = str(body.get("summary") or "").strip()
        if "user_goal" in body:
            node.user_goal = str(body.get("user_goal") or "").strip()
        if "spec_md" in body:
            node.spec_md = str(body.get("spec_md") or "")
        if "status" in body:
            node.status = str(body.get("status") or "draft").strip().lower()
        if "ux_scene_id" in body:
            node.ux_scene_id = str(body.get("ux_scene_id") or "").strip()
        if "live_path" in body:
            node.live_path = str(body.get("live_path") or "").strip()
        if "platforms" in body and isinstance(body["platforms"], list):
            node.platforms = _clean_list(body["platforms"]) or ["web"]
        if "states" in body and isinstance(body["states"], list):
            node.states = _clean_list(body["states"]) or ["default"]
        if "key_blocks" in body and isinstance(body["key_blocks"], list):
            node.key_blocks = _clean_list(body["key_blocks"])
        if "wireframe" in body or "wireframe_blocks" in body:
            raw_wf = body.get("wireframe") if "wireframe" in body else body.get("wireframe_blocks")
            if not isinstance(raw_wf, list):
                raise ValueError("wireframe 必须是数组")
            node.wireframe = [WireframeBlock.from_dict(item, lenient=False) for item in raw_wf]
        if "bound_assets" in body:
            node.bound_assets = _parse_resource_refs(body.get("bound_assets"))
        if "bound_components" in body:
            node.bound_components = _parse_resource_refs(body.get("bound_components"))
        node.refresh_hash(bump_rev=True)
        node.validate()
        return node

    def apply_meta_patch(self, body: dict[str, Any]) -> None:
        """Apply targeted updates to product metadata and components."""
        if "title" in body:
            t = str(body.get("title") or "").strip()
            if not t:
                raise ValueError("产品名称 title 不能为空")
            self.title = t
        if "tagline" in body:
            self.tagline = str(body.get("tagline") or "").strip()
        if "visual_group" in body:
            self.visual_group = str(body.get("visual_group") or "").strip()
        if "live_base_url" in body:
            raw_url = str(body.get("live_base_url") or "").strip()
            if raw_url:
                validate_safe_url(raw_url, field_name="live_base_url", allow_local_media=False)
            self.live_base_url = raw_url
        if "ux_scene_graph_path" in body:
            self.ux_scene_graph_path = str(body.get("ux_scene_graph_path") or "").strip()
        if "components" in body:
            raw_comps = body.get("components")
            if not isinstance(raw_comps, list):
                raise ValueError("components 必须是数组")
            self.components = [ComponentSpec.from_dict(c) for c in raw_comps if isinstance(c, dict)]

    def apply_concept_patch(self, body: dict[str, Any], *, merge: bool = False) -> ConceptSpace:
        """Replace or merge ConceptSpace, refreshing rev & content_hash."""
        prev_hash = self.concept.content_hash or self.concept.compute_hash()
        prev_rev = self.concept.rev
        if merge:
            merged = {**self.concept.to_dict(), **body}
            merged.pop("content_hash", None)
            concept = ConceptSpace.from_dict(merged, lenient=False)
        else:
            payload = dict(body)
            payload.pop("content_hash", None)
            concept = ConceptSpace.from_dict(payload, lenient=False)
        concept.rev = prev_rev + 1 if concept.compute_hash() != prev_hash else prev_rev
        concept.content_hash = concept.compute_hash()
        concept.updated_at = _now_iso()
        self.concept = concept
        return concept

    def apply_proposal(self, proposal_id: str) -> AgentProposal:
        """Adopt an AgentProposal, executing its patch_payload atomically on this aggregate."""
        prop = self.get_proposal(proposal_id)
        if prop is None:
            raise FileNotFoundError(f"未找到提案：{proposal_id}")
        if prop.status != "pending":
            raise ValueError(f"提案 {proposal_id} 当前状态为 {prop.status}，无法重复采纳")
        payload = prop.patch_payload
        if prop.patch_type == "concept":
            self.apply_concept_patch(payload, merge=True)
        elif prop.patch_type == "flow":
            self.apply_flow_patch(payload)
        elif prop.patch_type == "screen":
            sid = str(payload.get("screen_id") or "").strip().lower()
            if not sid:
                raise ValueError("screen 类型提案的 patch_payload 必须包含 screen_id")
            self.apply_screen_patch(sid, payload)
        elif prop.patch_type == "meta":
            self.apply_meta_patch(payload)
        else:
            raise ValueError(f"不支持的 patch_type: {prop.patch_type}")
        prop.status = "applied"
        prop.resolved_at = _now_iso()
        self.validate()
        return prop

    def reject_proposal(self, proposal_id: str) -> AgentProposal:
        """Reject a pending AgentProposal."""
        prop = self.get_proposal(proposal_id)
        if prop is None:
            raise FileNotFoundError(f"未找到提案：{proposal_id}")
        if prop.status != "pending":
            raise ValueError(f"提案 {proposal_id} 当前状态为 {prop.status}，无法驳回")
        prop.status = "rejected"
        prop.resolved_at = _now_iso()
        return prop

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": "4.0",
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
            "collab": {
                "threads": [t.to_dict() for t in self.threads],
                "decisions": [d.to_dict() for d in self.decisions],
                "proposals": [p.to_dict() for p in self.proposals],
            },
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ProductProject":
        flow_raw = data.get("flow") if isinstance(data.get("flow"), dict) else {}
        raw_nodes = flow_raw.get("nodes") if isinstance(flow_raw.get("nodes"), list) else (data.get("nodes") or [])
        raw_edges = flow_raw.get("edges") if isinstance(flow_raw.get("edges"), list) else (data.get("edges") or [])
        collab_raw = data.get("collab") if isinstance(data.get("collab"), dict) else {}
        raw_threads = (
            collab_raw.get("threads")
            if isinstance(collab_raw.get("threads"), list)
            else (data.get("threads") or [])
        )
        raw_decisions = (
            collab_raw.get("decisions")
            if isinstance(collab_raw.get("decisions"), list)
            else (data.get("decisions") or [])
        )
        raw_proposals = (
            collab_raw.get("proposals")
            if isinstance(collab_raw.get("proposals"), list)
            else (data.get("proposals") or [])
        )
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
            threads=[CollabThread.from_dict(t, lenient=lenient) for t in raw_threads if isinstance(t, dict)],
            decisions=[DesignDecision.from_dict(d, lenient=lenient) for d in raw_decisions if isinstance(d, dict)],
            proposals=[AgentProposal.from_dict(p, lenient=lenient) for p in raw_proposals if isinstance(p, dict)],
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            proj.validate()
        return proj
