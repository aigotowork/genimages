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

from .asset_brief import AssetBrief
from .collab import (
    VALID_LIFECYCLE_STATUSES,
    ActorRef,
    AgentProposal,
    CollabThread,
    DesignDecision,
)
from .domain_model import BusinessRule, DomainArchitecture, DomainEntity, UserJourney
from .feature_space import ExplorationTopic, FeatureSpace, FeatureSpec
from .feedback import FeedbackItem
from .iteration import Iteration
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


class RevisionConflictError(ValueError):
    """Raised when optimistic concurrency check fails (expected_rev != current_rev)."""

    def __init__(self, expected_rev: int, current_rev: int, target: str = "product") -> None:
        self.expected_rev = int(expected_rev)
        self.current_rev = int(current_rev)
        self.actual_rev = self.current_rev
        self.target = target
        super().__init__(
            f"版本冲突（{target}）：期望 rev={self.expected_rev}，但当前 rev={self.current_rev}，请先刷新最新状态后重试"
        )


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
    prototype_html: str = ""
    status: str = "draft"
    rev: int = 1
    content_hash: str = ""
    ux_scene_id: str = ""
    platforms: list[str] = field(default_factory=lambda: ["web"])
    states: list[str] = field(default_factory=lambda: ["default"])
    key_blocks: list[str] = field(default_factory=list)
    wireframe: list[WireframeBlock] = field(default_factory=list)
    live_path: str = ""
    implements_features: list[str] = field(default_factory=list)
    touches_entities: list[str] = field(default_factory=list)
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
                "prototype_html_hash": _short_sha256(self.prototype_html) if self.prototype_html.strip() else "",
                "platforms": list(self.platforms),
                "states": list(self.states),
                "key_blocks": list(self.key_blocks),
                "implements_features": list(self.implements_features),
                "touches_entities": list(self.touches_entities),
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
            "prototype_html": self.prototype_html,
            "status": self.status,
            "rev": self.rev,
            "content_hash": chash,
            "ux_scene_id": self.ux_scene_id,
            "platforms": list(self.platforms),
            "states": list(self.states),
            "key_blocks": list(self.key_blocks),
            "wireframe": [wb.to_dict() for wb in self.wireframe],
            "live_path": self.live_path,
            "implements_features": list(self.implements_features),
            "touches_entities": list(self.touches_entities),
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
            prototype_html=str(data.get("prototype_html") or ""),
            status=status,
            rev=rev,
            content_hash=str(data.get("content_hash") or "").strip(),
            ux_scene_id=str(data.get("ux_scene_id") or "").strip(),
            platforms=_clean_list(data.get("platforms")) or ["web"],
            states=_clean_list(data.get("states")) or ["default"],
            key_blocks=_clean_list(data.get("key_blocks")),
            wireframe=wf,
            live_path=str(data.get("live_path") or "").strip(),
            implements_features=_clean_list(data.get("implements_features")),
            touches_entities=_clean_list(data.get("touches_entities")),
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
    props_ts: str = ""
    states: list[str] = field(default_factory=lambda: ["default", "hover", "disabled"])
    a11y_rules: list[str] = field(default_factory=list)
    visual_crop_url: str = ""
    region_bindings: list[str] = field(default_factory=list)
    code_snippet: str = ""
    preview_html: str = ""
    recipe_id: str = ""
    used_by_screens: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "component_id": self.component_id,
            "name": self.name,
            "purpose": self.purpose,
            "props_ts": self.props_ts,
            "states": list(self.states),
            "a11y_rules": list(self.a11y_rules),
            "visual_crop_url": self.visual_crop_url,
            "region_bindings": list(self.region_bindings),
            "code_snippet": self.code_snippet,
            "preview_html": self.preview_html,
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
            props_ts=str(data.get("props_ts") or "").strip(),
            states=_clean_list(data.get("states")) or ["default", "hover", "disabled"],
            a11y_rules=_clean_list(data.get("a11y_rules")),
            visual_crop_url=str(data.get("visual_crop_url") or "").strip(),
            region_bindings=_clean_list(data.get("region_bindings")),
            code_snippet=str(data.get("code_snippet") or ""),
            preview_html=str(data.get("preview_html") or ""),
            recipe_id=str(data.get("recipe_id") or "").strip(),
            used_by_screens=_clean_list(data.get("used_by_screens")),
        )


@dataclass
class ProductProject:
    """Unified V5 iterative product design aggregate root (ADR-017)."""

    id: str
    title: str
    tagline: str = ""
    visual_group: str = ""
    live_base_url: str = ""
    ux_scene_graph_path: str = ""
    rev: int = 1
    active_iteration_id: str = ""
    iterations: list[Iteration] = field(default_factory=list)
    feedbacks: list[FeedbackItem] = field(default_factory=list)
    feature_space: FeatureSpace = field(default_factory=FeatureSpace)
    architecture: DomainArchitecture = field(default_factory=DomainArchitecture)
    concept: ConceptSpace = field(default_factory=ConceptSpace)
    nodes: list[ScreenNode] = field(default_factory=list)
    edges: list[FlowEdge] = field(default_factory=list)
    components: list[ComponentSpec] = field(default_factory=list)
    asset_briefs: list[AssetBrief] = field(default_factory=list)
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
        if self.rev < 1:
            raise ValueError(f"ProductProject.rev 必须 >= 1，收到：{self.rev}")
        if self.live_base_url:
            validate_safe_url(self.live_base_url, field_name="ProductProject.live_base_url", allow_local_media=False)
        self.concept.validate()
        seen_iters: set[str] = set()
        for it in self.iterations:
            it.validate()
            if it.iteration_id in seen_iters:
                raise ValueError(f"重复的 iteration_id: {it.iteration_id}")
            seen_iters.add(it.iteration_id)
        seen_fbs: set[str] = set()
        for fb in self.feedbacks:
            fb.validate()
            if fb.feedback_id in seen_fbs:
                raise ValueError(f"重复的 feedback_id: {fb.feedback_id}")
            seen_fbs.add(fb.feedback_id)
        self.feature_space.validate()
        self.architecture.validate()
        seen_ids: set[str] = set()
        for n in self.nodes:
            n.validate()
            if n.screen_id in seen_ids:
                raise ValueError(f"重复的 screen_id: {n.screen_id}")
            seen_ids.add(n.screen_id)
        for e in self.edges:
            e.validate()
        seen_briefs: set[str] = set()
        for b in self.asset_briefs:
            b.validate()
            if b.brief_id in seen_briefs:
                raise ValueError(f"重复的 brief_id: {b.brief_id}")
            seen_briefs.add(b.brief_id)
        for t in self.threads:
            t.validate()
        for d in self.decisions:
            d.validate()
        for p in self.proposals:
            p.validate()

    def check_rev(self, expected_rev: int | None) -> None:
        """Enforce optimistic concurrency when expected_rev is provided."""
        if expected_rev is None:
            return
        exp = int(expected_rev)
        if exp != self.rev:
            raise RevisionConflictError(exp, self.rev, target=f"product:{self.id}")

    def _bump_rev(self) -> int:
        self.rev = max(1, int(self.rev)) + 1
        self.updated_at = _now_iso()
        return self.rev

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

    def get_iteration(self, iteration_id: str) -> Iteration | None:
        target = iteration_id.strip().lower()
        for it in self.iterations:
            if it.iteration_id.lower() == target:
                return it
        return None

    def get_feedback(self, feedback_id: str) -> FeedbackItem | None:
        target = feedback_id.strip().lower()
        for fb in self.feedbacks:
            if fb.feedback_id.lower() == target:
                return fb
        return None

    def get_exploration(self, topic_id: str) -> ExplorationTopic | None:
        target = topic_id.strip().lower()
        for t in self.feature_space.topics:
            if t.topic_id.lower() == target:
                return t
        return None

    def get_feature(self, feature_id: str) -> FeatureSpec | None:
        target = feature_id.strip().lower()
        for f in self.feature_space.features:
            if f.feature_id.lower() == target:
                return f
        return None

    def get_entity(self, entity_id: str) -> DomainEntity | None:
        target = entity_id.strip().lower()
        for e in self.architecture.entities:
            if e.entity_id.lower() == target:
                return e
        return None

    def get_rule(self, rule_id: str) -> BusinessRule | None:
        target = rule_id.strip().lower()
        for r in self.architecture.rules:
            if r.rule_id.lower() == target:
                return r
        return None

    def get_journey(self, journey_id: str) -> UserJourney | None:
        target = journey_id.strip().lower()
        for j in self.architecture.journeys:
            if j.journey_id.lower() == target:
                return j
        return None

    def get_component(self, component_id: str) -> ComponentSpec | None:
        target = component_id.strip().lower()
        for c in self.components:
            if c.component_id.lower() == target:
                return c
        return None

    def get_brief(self, brief_id: str) -> AssetBrief | None:
        target = str(brief_id or "").strip().lower()
        for b in self.asset_briefs:
            if b.brief_id.lower() == target:
                return b
        return None

    # ---- Asset Briefs (T-92 · ADR-025) ----

    def upsert_brief(
        self,
        data: dict[str, Any],
        *,
        brief_id: str = "",
        expected_rev: int | None = None,
    ) -> AssetBrief:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (brief_id or str(data.get("brief_id") or data.get("id") or "")).strip()
        existing = self.get_brief(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "brief_id": existing.brief_id, "product_id": self.id}
            merged.pop("expected_rev", None)
            if isinstance(data.get("provenance"), dict):
                merged["provenance"] = {**existing.provenance.to_dict(), **data["provenance"]}
            updated = AssetBrief.from_dict(merged, lenient=False)
            updated.created_at = existing.created_at
            updated.updated_at = _now_iso()
            idx = self.asset_briefs.index(existing)
            self.asset_briefs[idx] = updated
            result = updated
        else:
            payload = dict(data)
            payload.pop("expected_rev", None)
            payload["product_id"] = self.id
            if target_id:
                payload["brief_id"] = target_id
            result = AssetBrief.from_dict(payload, lenient=False)
            if self.get_brief(result.brief_id) is not None:
                raise ValueError(f"重复的 brief_id: {result.brief_id}")
            self.asset_briefs.insert(0, result)
        self._bump_rev()
        return result

    def delete_brief(self, brief_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_brief(brief_id)
        if existing is None:
            raise FileNotFoundError(f"产品 {self.id} 中未找到简报：{brief_id}")
        self.asset_briefs = [b for b in self.asset_briefs if b.brief_id != existing.brief_id]
        self._bump_rev()
        return True

    def reconcile_brief_on_artifact(
        self,
        *,
        brief_id: str = "",
        kind: str = "",
        screen_id: str = "",
        gen_run_id: str = "",
        artifact_id: str = "",
        agent_run_id: str = "",
        promoted_to_screen_id: str = "",
        target_status: str = "ready",
    ) -> AssetBrief | None:
        """Advance matching AssetBrief and populate AssetProvenance when an artifact lands."""
        target: AssetBrief | None = None
        if brief_id.strip():
            target = self.get_brief(brief_id.strip())
        if target is None and screen_id.strip():
            sid = screen_id.strip().lower()
            for br in self.asset_briefs:
                if br.status not in ("in_progress", "open"):
                    continue
                if br.screen_id == sid and (not kind or br.kind == kind):
                    target = br
                    break
        if target is None and kind:
            for br in self.asset_briefs:
                if br.status == "in_progress" and br.kind == kind:
                    target = br
                    break
        if target is None:
            return None
        if gen_run_id:
            target.provenance.gen_run_id = gen_run_id
        if artifact_id:
            target.provenance.artifact_id = artifact_id
        if agent_run_id:
            target.provenance.agent_run_id = agent_run_id
        if promoted_to_screen_id:
            target.provenance.promoted_to_screen_id = promoted_to_screen_id
        if target_status in ("ready", "adopted") and target.status != "adopted":
            target.status = target_status
        target.updated_at = _now_iso()
        return target

    def reconcile_brief_on_run_terminal(
        self,
        brief_id: str,
        *,
        run_id: str,
        run_status: str,
        produced_changes: bool = False,
        gen_run_id: str = "",
        artifact_id: str = "",
    ) -> AssetBrief | None:
        """Reconcile an AssetBrief when its dispatched OpenCode Agent run reaches a terminal state."""
        br = self.get_brief(brief_id)
        if br is None:
            return None
        if run_id and not br.provenance.agent_run_id:
            br.provenance.agent_run_id = run_id
        if gen_run_id:
            br.provenance.gen_run_id = gen_run_id
        if artifact_id:
            br.provenance.artifact_id = artifact_id
        st = str(run_status or "").strip().lower()
        if st in ("failed", "interrupted"):
            if br.status == "in_progress":
                br.status = "open"
                br.updated_at = _now_iso()
                self._bump_rev()
                return br
            return None
        if st == "completed":
            has_artifact = produced_changes or bool(gen_run_id or artifact_id)
            if not has_artifact and br.kind == "prototype" and br.screen_id:
                node = self.get_node(br.screen_id)
                has_artifact = bool(node and node.prototype_html.strip())
            if not has_artifact and br.kind == "component":
                has_artifact = any(bool(c.preview_html.strip()) for c in self.components)
            if br.status == "in_progress" and has_artifact:
                br.status = "ready"
                if br.screen_id and not br.provenance.promoted_to_screen_id:
                    br.provenance.promoted_to_screen_id = br.screen_id
                br.updated_at = _now_iso()
                self._bump_rev()
                return br
        return None

    # ---- Components ----

    def upsert_component(
        self,
        data: dict[str, Any],
        component_id: str = "",
        expected_rev: int | None = None,
    ) -> ComponentSpec:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        raw_id = (component_id or str(data.get("component_id") or data.get("id") or "")).strip()
        target_id = slugify_product_id(raw_id) if raw_id else ""
        existing = self.get_component(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "component_id": existing.component_id}
            merged.pop("expected_rev", None)
            updated = ComponentSpec.from_dict(merged)
            idx = self.components.index(existing)
            self.components[idx] = updated
            result = updated
        else:
            payload = dict(data)
            payload.pop("expected_rev", None)
            if target_id:
                payload["component_id"] = target_id
            if not str(payload.get("name") or "").strip() and not str(payload.get("component_id") or "").strip():
                raise ValueError("ComponentSpec.name 或 component_id 不能为空")
            candidate = ComponentSpec.from_dict(payload)
            existing_by_slug = self.get_component(candidate.component_id)
            if existing_by_slug is not None:
                merged = {**existing_by_slug.to_dict(), **payload, "component_id": existing_by_slug.component_id}
                updated = ComponentSpec.from_dict(merged)
                self.components[self.components.index(existing_by_slug)] = updated
                result = updated
            else:
                self.components.append(candidate)
                result = candidate
        if result.preview_html.strip():
            self.reconcile_brief_on_artifact(
                brief_id=str(data.get("brief_id") or ""),
                kind="component",
                target_status="ready",
            )
        self._bump_rev()
        return result

    def delete_component(self, component_id: str, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_component(component_id)
        if existing is None:
            raise FileNotFoundError(f"产品 {self.id} 中未找到组件：{component_id}")
        cid = existing.component_id
        cid_lower = cid.lower()
        self.components = [c for c in self.components if c.component_id.lower() != cid_lower]
        for node in self.nodes:
            if any(ref.resource_id.strip().lower() == cid_lower for ref in node.bound_components):
                node.bound_components = [
                    ref for ref in node.bound_components if ref.resource_id.strip().lower() != cid_lower
                ]
        self._bump_rev()
        return True

    # ---- Iterations ----

    def upsert_iteration(
        self,
        data: dict[str, Any],
        *,
        iteration_id: str = "",
        set_active: bool = False,
        expected_rev: int | None = None,
    ) -> Iteration:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (iteration_id or str(data.get("iteration_id") or data.get("id") or "")).strip()
        existing = self.get_iteration(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "iteration_id": existing.iteration_id}
            updated = Iteration.from_dict(merged, lenient=False)
            updated.rev = existing.rev + 1
            updated.created_at = existing.created_at
            updated.updated_at = _now_iso()
            idx = self.iterations.index(existing)
            self.iterations[idx] = updated
            result = updated
        else:
            payload = dict(data)
            if target_id:
                payload["iteration_id"] = target_id
            result = Iteration.from_dict(payload, lenient=False)
            self.iterations.append(result)
        if set_active or bool(data.get("set_active")) or not self.active_iteration_id:
            self.active_iteration_id = result.iteration_id
        self._bump_rev()
        return result

    def delete_iteration(self, iteration_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_iteration(iteration_id)
        if existing is None:
            raise FileNotFoundError(f"未找到迭代：{iteration_id}")
        iid = existing.iteration_id
        self.iterations = [it for it in self.iterations if it.iteration_id != iid]
        if self.active_iteration_id == iid:
            self.active_iteration_id = ""
        for fb in self.feedbacks:
            if fb.iteration_id == iid:
                fb.iteration_id = ""
        for topic in self.feature_space.topics:
            if topic.iteration_id == iid:
                topic.iteration_id = ""
        for feat in self.feature_space.features:
            if feat.iteration_id == iid:
                feat.iteration_id = ""
        self._bump_rev()
        return True

    def set_active_iteration(self, iteration_id: str, *, expected_rev: int | None = None) -> Iteration:
        self.check_rev(expected_rev)
        existing = self.get_iteration(iteration_id)
        if existing is None:
            raise FileNotFoundError(f"未找到迭代：{iteration_id}")
        self.active_iteration_id = existing.iteration_id
        self._bump_rev()
        return existing

    # ---- Feedbacks ----

    def upsert_feedback(
        self,
        data: dict[str, Any],
        *,
        feedback_id: str = "",
        expected_rev: int | None = None,
    ) -> FeedbackItem:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (feedback_id or str(data.get("feedback_id") or data.get("id") or "")).strip()
        existing = self.get_feedback(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "feedback_id": existing.feedback_id}
            updated = FeedbackItem.from_dict(merged, lenient=False)
            updated.rev = existing.rev + 1
            updated.created_at = existing.created_at
            updated.updated_at = _now_iso()
            idx = self.feedbacks.index(existing)
            self.feedbacks[idx] = updated
            result = updated
        else:
            payload = dict(data)
            if target_id:
                payload["feedback_id"] = target_id
            if not payload.get("iteration_id") and self.active_iteration_id:
                payload["iteration_id"] = self.active_iteration_id
            result = FeedbackItem.from_dict(payload, lenient=False)
            self.feedbacks.append(result)
        self._bump_rev()
        return result

    def delete_feedback(self, feedback_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_feedback(feedback_id)
        if existing is None:
            raise FileNotFoundError(f"未找到反馈：{feedback_id}")
        fb_id = existing.feedback_id
        self.feedbacks = [fb for fb in self.feedbacks if fb.feedback_id != fb_id]
        for topic in self.feature_space.topics:
            if fb_id in topic.source_feedback_ids:
                topic.source_feedback_ids = [x for x in topic.source_feedback_ids if x != fb_id]
        for feat in self.feature_space.features:
            if fb_id in feat.source_feedback_ids:
                feat.source_feedback_ids = [x for x in feat.source_feedback_ids if x != fb_id]
        self._bump_rev()
        return True

    def promote_feedback(
        self,
        feedback_id: str,
        *,
        target: str = "topic",
        title: str = "",
        scope: str = "mvp",
        iteration_id: str = "",
        expected_rev: int | None = None,
    ) -> str:
        """Promote a FeedbackItem into an ExplorationTopic or FeatureSpec, closing the feedback loop."""
        self.check_rev(expected_rev)
        fb = self.get_feedback(feedback_id)
        if fb is None:
            raise FileNotFoundError(f"未找到反馈：{feedback_id}")
        kind = str(target or "topic").strip().lower()
        eff_title = title.strip() or fb.title
        eff_iter = iteration_id.strip() or fb.iteration_id or self.active_iteration_id
        if kind == "topic":
            topic = ExplorationTopic.from_dict(
                {
                    "title": eff_title,
                    "problem_md": fb.body_md or f"源自反馈 `{fb.feedback_id}`：{fb.title}",
                    "status": "exploring",
                    "iteration_id": eff_iter,
                    "source_feedback_ids": [fb.feedback_id],
                },
                lenient=False,
            )
            self.feature_space.topics.append(topic)
            created_ref = f"topic:{topic.topic_id}"
            fb.status = "exploring"
        elif kind == "feature":
            feat = FeatureSpec.from_dict(
                {
                    "title": eff_title,
                    "scope": scope or "mvp",
                    "priority": fb.severity if fb.severity in ("p0", "p1", "p2") else "p1",
                    "status": "draft",
                    "iteration_id": eff_iter,
                    "summary": fb.title,
                    "description_md": fb.body_md,
                    "source_feedback_ids": [fb.feedback_id],
                },
                lenient=False,
            )
            self.feature_space.features.append(feat)
            created_ref = f"feature:{feat.feature_id}"
            fb.status = "planned"
        else:
            raise ValueError(f"无效的 promote target: {target}（可选：topic, feature）")
        if created_ref not in fb.promoted_to:
            fb.promoted_to.append(created_ref)
        fb.rev += 1
        fb.updated_at = _now_iso()
        self._bump_rev()
        return created_ref

    # ---- Explorations & Features ----

    def upsert_exploration(
        self,
        data: dict[str, Any],
        *,
        topic_id: str = "",
        expected_rev: int | None = None,
    ) -> ExplorationTopic:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (topic_id or str(data.get("topic_id") or data.get("id") or "")).strip()
        existing = self.get_exploration(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "topic_id": existing.topic_id}
            updated = ExplorationTopic.from_dict(merged, lenient=False)
            updated.rev = existing.rev + 1
            updated.updated_at = _now_iso()
            idx = self.feature_space.topics.index(existing)
            self.feature_space.topics[idx] = updated
            result = updated
        else:
            payload = dict(data)
            if target_id:
                payload["topic_id"] = target_id
            if not payload.get("iteration_id") and self.active_iteration_id:
                payload["iteration_id"] = self.active_iteration_id
            result = ExplorationTopic.from_dict(payload, lenient=False)
            self.feature_space.topics.append(result)
        self._bump_rev()
        return result

    def delete_exploration(self, topic_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_exploration(topic_id)
        if existing is None:
            raise FileNotFoundError(f"未找到探索议题：{topic_id}")
        tid = existing.topic_id
        self.feature_space.topics = [t for t in self.feature_space.topics if t.topic_id != tid]
        for feat in self.feature_space.features:
            if feat.topic_id == tid:
                feat.topic_id = ""
        ref_str = f"topic:{tid}"
        for fb in self.feedbacks:
            if ref_str in fb.promoted_to:
                fb.promoted_to = [r for r in fb.promoted_to if r != ref_str]
        self._bump_rev()
        return True

    def decide_exploration(
        self,
        topic_id: str,
        option_id: str,
        *,
        rationale_md: str = "",
        actor_name: str = "Product Lead",
        actor_kind: str = "human",
        promote_to_screen_id: str = "",
        expected_rev: int | None = None,
    ) -> DesignDecision:
        """Lock an ExplorationTopic to a chosen option, record a linked DesignDecision, and optionally promote attachments."""
        self.check_rev(expected_rev)
        topic = self.get_exploration(topic_id)
        if topic is None:
            raise FileNotFoundError(f"未找到探索议题：{topic_id}")
        chosen = next((o for o in topic.options if o.option_id == option_id.strip()), None)
        if chosen is None:
            raise ValueError(f"探索议题 {topic.topic_id} 中不存在候选方案：{option_id}")
        eff_kind = str(actor_kind or "human").strip().lower()
        eff_name = actor_name.strip() or ("agent" if eff_kind == "agent" else "Product Lead")
        actor = ActorRef(kind=eff_kind, name=eff_name)
        actor.validate()
        topic.chosen_option_id = chosen.option_id
        topic.status = "decided"
        eff_rationale = rationale_md.strip() or chosen.rationale_md or chosen.summary or f"采纳方案「{chosen.title}」"

        # Resolve target screen for visual promotion (explicit > topic.affected_refs > source feedbacks > linked features)
        target_sid = str(promote_to_screen_id or "").strip().lower()
        target_node: ScreenNode | None = None
        if target_sid:
            target_node = self.get_node(target_sid)
            if target_node is None:
                raise FileNotFoundError(f"产品 {self.id} 中未找到晋升目标页面：{promote_to_screen_id}")
        elif chosen.attachments:
            candidate_sids: list[str] = []
            for raw_ref in getattr(topic, "affected_refs", None) or []:
                r = str(raw_ref or "").strip().lower()
                if r.startswith("screen:"):
                    candidate_sids.append(r.split(":", 1)[1].split("#", 1)[0])
            for fb_id in topic.source_feedback_ids:
                fb = self.get_feedback(fb_id)
                if fb and fb.target_ref.lower().startswith("screen:"):
                    candidate_sids.append(fb.target_ref.lower().split(":", 1)[1].split("#", 1)[0])
            for feat in self.feature_space.features:
                if feat.topic_id == topic.topic_id:
                    for n in self.nodes:
                        if feat.feature_id in n.implements_features:
                            candidate_sids.append(n.screen_id)
            for csid in candidate_sids:
                node = self.get_node(csid)
                if node is not None:
                    target_node = node
                    break

        promoted_screen_id = ""
        promoted_count = 0
        affected_refs = [f"topic:{topic.topic_id}"]
        if target_node is not None:
            promoted_screen_id = target_node.screen_id
            existing_keys = {(a.provider, a.resource_id, a.uri) for a in target_node.bound_assets}
            for att in chosen.attachments:
                key = (att.provider, att.resource_id, att.uri)
                if key in existing_keys:
                    continue
                existing_keys.add(key)
                target_node.bound_assets.append(att)
                promoted_count += 1
            if promoted_count > 0:
                target_node.refresh_hash(bump_rev=True)
            screen_ref = f"screen:{target_node.screen_id}"
            if screen_ref not in affected_refs:
                affected_refs.append(screen_ref)

        if promoted_screen_id:
            for br in self.asset_briefs:
                if br.status in ("open", "in_progress", "ready") and (
                    (br.topic_id and br.topic_id == topic.topic_id)
                    or (br.screen_id and br.screen_id == promoted_screen_id and br.kind in ("exploration", "comp"))
                ):
                    br.status = "adopted"
                    br.provenance.promoted_to_screen_id = promoted_screen_id
                    br.updated_at = _now_iso()

        decision = DesignDecision(
            title=f"拍板：{topic.title} → {chosen.title}",
            status="accepted",
            rationale_md=eff_rationale,
            affected_refs=affected_refs,
            created_by=actor,
        )
        decision.validate()
        # Attach transient promotion summary for service/route callers without altering serialized DesignDecision schema
        decision._promotion_info = {  # type: ignore[attr-defined]
            "promoted_screen_id": promoted_screen_id,
            "promoted_attachments_count": promoted_count,
        }
        self.decisions.append(decision)
        topic.decision_id = decision.decision_id
        topic.rev += 1
        topic.updated_at = _now_iso()
        self._bump_rev()
        return decision

    def upsert_feature(
        self,
        data: dict[str, Any],
        *,
        feature_id: str = "",
        expected_rev: int | None = None,
    ) -> FeatureSpec:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (feature_id or str(data.get("feature_id") or data.get("id") or "")).strip()
        existing = self.get_feature(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "feature_id": existing.feature_id}
            merged.pop("content_hash", None)
            updated = FeatureSpec.from_dict(merged, lenient=False)
            updated.rev = existing.rev + 1
            updated.content_hash = updated.compute_hash()
            idx = self.feature_space.features.index(existing)
            self.feature_space.features[idx] = updated
            result = updated
        else:
            payload = dict(data)
            if target_id:
                payload["feature_id"] = target_id
            if (
                "iteration_id" not in payload
                and str(payload.get("scope") or "mvp").strip().lower() == "mvp"
                and self.active_iteration_id
            ):
                payload["iteration_id"] = self.active_iteration_id
            payload.pop("content_hash", None)
            result = FeatureSpec.from_dict(payload, lenient=False)
            self.feature_space.features.append(result)
        self._bump_rev()
        return result

    def delete_feature(self, feature_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_feature(feature_id)
        if existing is None:
            raise FileNotFoundError(f"未找到功能规格：{feature_id}")
        fid = existing.feature_id
        ref_str = f"feature:{fid}"
        self.feature_space.features = [f for f in self.feature_space.features if f.feature_id != fid]
        for node in self.nodes:
            if fid in node.implements_features:
                node.implements_features = [x for x in node.implements_features if x != fid]
        for jrn in self.architecture.journeys:
            if fid in jrn.linked_feature_ids:
                jrn.linked_feature_ids = [x for x in jrn.linked_feature_ids if x != fid]
        for fb in self.feedbacks:
            if ref_str in fb.promoted_to:
                fb.promoted_to = [r for r in fb.promoted_to if r != ref_str]
        for rule in self.architecture.rules:
            if ref_str in rule.linked_refs:
                rule.linked_refs = [r for r in rule.linked_refs if r != ref_str]
        self._bump_rev()
        return True

    def apply_features_patch(self, body: dict[str, Any], *, expected_rev: int | None = None) -> FeatureSpace:
        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
        if "overview_md" in body:
            self.feature_space.overview_md = str(body.get("overview_md") or "")
        if "topics" in body:
            raw_topics = body.get("topics")
            if not isinstance(raw_topics, list):
                raise ValueError("topics 必须是数组")
            self.feature_space.topics = [ExplorationTopic.from_dict(t, lenient=False) for t in raw_topics]
        if "features" in body:
            raw_feats = body.get("features")
            if not isinstance(raw_feats, list):
                raise ValueError("features 必须是数组")
            self.feature_space.features = [FeatureSpec.from_dict(f, lenient=False) for f in raw_feats]
        self.feature_space.validate()
        self._bump_rev()
        return self.feature_space

    # ---- Domain Architecture ----

    def upsert_entity(
        self,
        data: dict[str, Any],
        *,
        entity_id: str = "",
        expected_rev: int | None = None,
    ) -> DomainEntity:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (entity_id or str(data.get("entity_id") or data.get("id") or "")).strip()
        existing = self.get_entity(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "entity_id": existing.entity_id}
            updated = DomainEntity.from_dict(merged, lenient=False)
            updated.rev = existing.rev + 1
            idx = self.architecture.entities.index(existing)
            self.architecture.entities[idx] = updated
            result = updated
        else:
            payload = dict(data)
            if target_id:
                payload["entity_id"] = target_id
            result = DomainEntity.from_dict(payload, lenient=False)
            self.architecture.entities.append(result)
        self._bump_rev()
        return result

    def delete_entity(self, entity_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_entity(entity_id)
        if existing is None:
            raise FileNotFoundError(f"未找到领域实体：{entity_id}")
        eid = existing.entity_id
        ref_str = f"entity:{eid}"
        self.architecture.entities = [e for e in self.architecture.entities if e.entity_id != eid]
        for node in self.nodes:
            if eid in node.touches_entities:
                node.touches_entities = [x for x in node.touches_entities if x != eid]
        for other in self.architecture.entities:
            if any(rel.target_entity == eid for rel in other.relations):
                other.relations = [rel for rel in other.relations if rel.target_entity != eid]
        for rule in self.architecture.rules:
            if ref_str in rule.linked_refs:
                rule.linked_refs = [r for r in rule.linked_refs if r != ref_str]
        self._bump_rev()
        return True

    def upsert_rule(
        self,
        data: dict[str, Any],
        *,
        rule_id: str = "",
        expected_rev: int | None = None,
    ) -> BusinessRule:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (rule_id or str(data.get("rule_id") or data.get("id") or "")).strip()
        existing = self.get_rule(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "rule_id": existing.rule_id}
            merged.pop("expected_rev", None)
            updated = BusinessRule.from_dict(merged, lenient=False)
            idx = self.architecture.rules.index(existing)
            self.architecture.rules[idx] = updated
            result = updated
        else:
            payload = dict(data)
            payload.pop("expected_rev", None)
            if target_id:
                payload["rule_id"] = target_id
            result = BusinessRule.from_dict(payload, lenient=False)
            if self.get_rule(result.rule_id) is not None:
                raise ValueError(f"重复的 rule_id: {result.rule_id}")
            self.architecture.rules.append(result)
        self.architecture.validate()
        self._bump_rev()
        return result

    def delete_rule(self, rule_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_rule(rule_id)
        if existing is None:
            raise FileNotFoundError(f"未找到业务规则：{rule_id}")
        self.architecture.rules = [r for r in self.architecture.rules if r.rule_id != existing.rule_id]
        self._bump_rev()
        return True

    def upsert_journey(
        self,
        data: dict[str, Any],
        *,
        journey_id: str = "",
        expected_rev: int | None = None,
    ) -> UserJourney:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        target_id = (journey_id or str(data.get("journey_id") or data.get("id") or "")).strip()
        existing = self.get_journey(target_id) if target_id else None
        if existing is not None:
            merged = {**existing.to_dict(), **data, "journey_id": existing.journey_id}
            merged.pop("expected_rev", None)
            updated = UserJourney.from_dict(merged, lenient=False)
            idx = self.architecture.journeys.index(existing)
            self.architecture.journeys[idx] = updated
            result = updated
        else:
            payload = dict(data)
            payload.pop("expected_rev", None)
            if target_id:
                payload["journey_id"] = target_id
            result = UserJourney.from_dict(payload, lenient=False)
            if self.get_journey(result.journey_id) is not None:
                raise ValueError(f"重复的 journey_id: {result.journey_id}")
            self.architecture.journeys.append(result)
        self.architecture.validate()
        self._bump_rev()
        return result

    def delete_journey(self, journey_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_journey(journey_id)
        if existing is None:
            raise FileNotFoundError(f"未找到用户旅程：{journey_id}")
        self.architecture.journeys = [j for j in self.architecture.journeys if j.journey_id != existing.journey_id]
        self._bump_rev()
        return True

    def apply_architecture_patch(
        self, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> DomainArchitecture:
        from .domain_model import BusinessRule, UserJourney

        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
        if "overview_md" in body:
            self.architecture.overview_md = str(body.get("overview_md") or "")
        if "entities" in body:
            raw_entities = body.get("entities")
            if not isinstance(raw_entities, list):
                raise ValueError("entities 必须是数组")
            self.architecture.entities = [DomainEntity.from_dict(e, lenient=False) for e in raw_entities]
        if "rules" in body:
            raw_rules = body.get("rules")
            if not isinstance(raw_rules, list):
                raise ValueError("rules 必须是数组")
            self.architecture.rules = [BusinessRule.from_dict(r, lenient=False) for r in raw_rules]
        if "journeys" in body:
            raw_journeys = body.get("journeys")
            if not isinstance(raw_journeys, list):
                raise ValueError("journeys 必须是数组")
            self.architecture.journeys = [UserJourney.from_dict(j, lenient=False) for j in raw_journeys]
        self.architecture.validate()
        self._bump_rev()
        return self.architecture

    def _cascade_remove_screen(self, sid: str) -> None:
        self.nodes = [n for n in self.nodes if n.screen_id != sid]
        self.edges = [e for e in self.edges if e.from_screen != sid and e.to_screen != sid]
        for jrn in self.architecture.journeys:
            if any(s.screen_id == sid for s in jrn.steps):
                jrn.steps = [s for s in jrn.steps if s.screen_id != sid]
        for comp in self.components:
            if sid in comp.used_by_screens:
                comp.used_by_screens = [x for x in comp.used_by_screens if x != sid]

    def upsert_screen(
        self,
        data: dict[str, Any],
        *,
        screen_id: str = "",
        expected_rev: int | None = None,
    ) -> ScreenNode:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        raw_id = (screen_id or str(data.get("screen_id") or data.get("id") or "")).strip()
        target_id = slugify_product_id(raw_id) if raw_id else ""
        existing = self.get_node(target_id) if target_id else None
        if existing is not None:
            return self.apply_screen_patch(existing.screen_id, data, expected_rev=None)
        payload = dict(data)
        payload.pop("expected_rev", None)
        payload.pop("content_hash", None)
        if target_id:
            payload["screen_id"] = target_id
        node = ScreenNode.from_dict(payload, lenient=False)
        if self.get_node(node.screen_id) is not None:
            raise ValueError(f"页面已存在：{node.screen_id}")
        # Auto-place newly added screens without explicit coordinates so Flow Map nodes never stack at (0, 0).
        if "x" not in payload and "y" not in payload and node.x == 0.0 and node.y == 0.0:
            idx = len(self.nodes)
            node.x = float(80 + (idx % 3) * 360)
            node.y = float(80 + (idx // 3) * 280)
        self.nodes.append(node)
        self.validate()
        self._bump_rev()
        return node

    def delete_screen(self, screen_id: str, *, expected_rev: int | None = None) -> bool:
        self.check_rev(expected_rev)
        existing = self.get_node(screen_id)
        if existing is None:
            raise FileNotFoundError(f"产品 {self.id} 中未找到页面：{screen_id}")
        self._cascade_remove_screen(existing.screen_id)
        self._bump_rev()
        return True

    def apply_flow_patch(self, body: dict[str, Any], *, expected_rev: int | None = None) -> None:
        """Apply a full or targeted flow patch (nodes, edges, positions, add/remove)."""
        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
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
            self._cascade_remove_screen(rid)
        if isinstance(body.get("add_edge"), dict):
            new_edge = FlowEdge.from_dict(body["add_edge"], lenient=False)
            self.edges.append(new_edge)
        if body.get("remove_edge_id"):
            eid = str(body["remove_edge_id"]).strip()
            self.edges = [e for e in self.edges if e.edge_id != eid]
        self.validate()
        self._bump_rev()

    def apply_screen_patch(
        self, screen_id: str, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> ScreenNode:
        """Apply targeted updates to an existing ScreenNode and refresh its rev/hash."""
        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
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
        if "prototype_html" in body:
            node.prototype_html = str(body.get("prototype_html") or "")
            if node.prototype_html.strip():
                self.reconcile_brief_on_artifact(
                    brief_id=str(body.get("brief_id") or ""),
                    kind="prototype",
                    screen_id=node.screen_id,
                    promoted_to_screen_id=node.screen_id,
                    target_status="ready",
                )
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
        if "implements_features" in body:
            if not isinstance(body["implements_features"], list):
                raise ValueError("implements_features 必须是数组")
            node.implements_features = _clean_list(body["implements_features"])
        if "touches_entities" in body:
            if not isinstance(body["touches_entities"], list):
                raise ValueError("touches_entities 必须是数组")
            node.touches_entities = _clean_list(body["touches_entities"])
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
        self._bump_rev()
        return node

    def apply_meta_patch(self, body: dict[str, Any], *, expected_rev: int | None = None) -> None:
        """Apply targeted updates to product metadata and components."""
        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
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
        if "active_iteration_id" in body:
            aid = str(body.get("active_iteration_id") or "").strip()
            if aid and self.get_iteration(aid) is None:
                raise ValueError(f"active_iteration_id 指向不存在的迭代：{aid}")
            self.active_iteration_id = aid
        if "components" in body:
            raw_comps = body.get("components")
            if not isinstance(raw_comps, list):
                raise ValueError("components 必须是数组")
            self.components = [ComponentSpec.from_dict(c) for c in raw_comps if isinstance(c, dict)]
        self._bump_rev()

    def apply_concept_patch(
        self, body: dict[str, Any], *, merge: bool = False, expected_rev: int | None = None
    ) -> ConceptSpace:
        """Replace or merge ConceptSpace, refreshing rev & content_hash."""
        self.check_rev(expected_rev if expected_rev is not None else body.get("expected_rev"))
        prev_hash = self.concept.content_hash or self.concept.compute_hash()
        prev_rev = self.concept.rev
        if merge:
            merged = {**self.concept.to_dict(), **body}
            merged.pop("content_hash", None)
            merged.pop("expected_rev", None)
            concept = ConceptSpace.from_dict(merged, lenient=False)
        else:
            payload = dict(body)
            payload.pop("content_hash", None)
            payload.pop("expected_rev", None)
            concept = ConceptSpace.from_dict(payload, lenient=False)
        concept.rev = prev_rev + 1 if concept.compute_hash() != prev_hash else prev_rev
        concept.content_hash = concept.compute_hash()
        concept.updated_at = _now_iso()
        self.concept = concept
        self._bump_rev()
        return concept

    # ---- Collab (Threads, Decisions, Proposals) ----

    def add_thread(self, data: dict[str, Any], *, expected_rev: int | None = None) -> CollabThread:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        payload = dict(data)
        payload.pop("expected_rev", None)
        thread = CollabThread.from_dict(payload, lenient=False)
        self.threads.append(thread)
        self._bump_rev()
        return thread

    def reply_thread(
        self,
        thread_id: str,
        *,
        author: ActorRef | dict[str, Any] | str,
        body_md: str,
        expected_rev: int | None = None,
    ) -> CollabThread:
        self.check_rev(expected_rev)
        thread = self.get_thread(thread_id)
        if thread is None:
            raise FileNotFoundError(f"未找到讨论线程：{thread_id}")
        actor = author if isinstance(author, ActorRef) else ActorRef.from_dict(author, lenient=False)
        thread.add_message(actor, body_md)
        self._bump_rev()
        return thread

    def toggle_thread(
        self,
        thread_id: str,
        *,
        status: str | None = None,
        title: str | None = None,
        expected_rev: int | None = None,
    ) -> CollabThread:
        self.check_rev(expected_rev)
        thread = self.get_thread(thread_id)
        if thread is None:
            raise FileNotFoundError(f"未找到讨论线程：{thread_id}")
        if status is not None:
            thread.set_status(str(status))
        elif title is None:
            thread.set_status("open" if thread.status == "resolved" else "resolved")
        if title is not None:
            t = str(title).strip()
            if not t:
                raise ValueError("CollabThread.title 不能为空")
            thread.title = t
            thread.updated_at = _now_iso()
        self._bump_rev()
        return thread

    def add_decision(self, data: dict[str, Any], *, expected_rev: int | None = None) -> DesignDecision:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        payload = dict(data)
        payload.pop("expected_rev", None)
        decision = DesignDecision.from_dict(payload, lenient=False)
        self.decisions.append(decision)
        self._bump_rev()
        return decision

    def add_proposal(self, data: dict[str, Any], *, expected_rev: int | None = None) -> AgentProposal:
        self.check_rev(expected_rev if expected_rev is not None else data.get("expected_rev"))
        payload = dict(data)
        payload.pop("expected_rev", None)
        proposal = AgentProposal.from_dict(payload, lenient=False)
        self.proposals.append(proposal)
        self._bump_rev()
        return proposal

    def apply_changeset(
        self,
        ops: list[Any],
        *,
        expected_rev: int | None = None,
    ) -> list[dict[str, Any]]:
        """Execute a transactional list of ChangeSetOps atomically with a single revision bump."""
        from .design_graph import ChangeSetOp

        self.check_rev(expected_rev)
        if not isinstance(ops, list) or not ops:
            raise ValueError("ops 必须是非空数组")
        parsed_ops = [ChangeSetOp.from_dict(raw) for raw in ops]
        start_rev = max(1, int(self.rev))
        summary: list[dict[str, Any]] = []

        for item in parsed_ops:
            op = item.op
            d = dict(item.data)
            d.pop("expected_rev", None)
            if op == "set_meta":
                self.apply_meta_patch(d, expected_rev=None)
                summary.append({"op": op, "target": "meta", "status": "ok"})
            elif op == "set_brief":
                self.apply_concept_patch(d, merge=True, expected_rev=None)
                summary.append({"op": op, "target": "concept", "status": "ok"})
            elif op == "upsert_iteration":
                it = self.upsert_iteration(d, set_active=bool(d.get("set_active")), expected_rev=None)
                summary.append({"op": op, "target": f"iteration:{it.iteration_id}", "status": "ok"})
            elif op == "upsert_feedback":
                fb = self.upsert_feedback(d, expected_rev=None)
                summary.append({"op": op, "target": f"feedback:{fb.feedback_id}", "status": "ok"})
            elif op == "upsert_exploration":
                topic = self.upsert_exploration(d, expected_rev=None)
                summary.append({"op": op, "target": f"topic:{topic.topic_id}", "status": "ok"})
            elif op == "upsert_feature":
                feat = self.upsert_feature(d, expected_rev=None)
                summary.append({"op": op, "target": f"feature:{feat.feature_id}", "status": "ok"})
            elif op == "upsert_entity":
                ent = self.upsert_entity(d, expected_rev=None)
                summary.append({"op": op, "target": f"entity:{ent.entity_id}", "status": "ok"})
            elif op == "upsert_rule":
                rule = self.upsert_rule(d, expected_rev=None)
                summary.append({"op": op, "target": f"rule:{rule.rule_id}", "status": "ok"})
            elif op == "upsert_journey":
                jrn = self.upsert_journey(d, expected_rev=None)
                summary.append({"op": op, "target": f"journey:{jrn.journey_id}", "status": "ok"})
            elif op == "upsert_thread":
                thr = self.add_thread(d, expected_rev=None)
                summary.append({"op": op, "target": f"thread:{thr.thread_id}", "status": "ok"})
            elif op == "upsert_screen":
                node = self.upsert_screen(d, expected_rev=None)
                summary.append({"op": op, "target": f"screen:{node.screen_id}", "status": "ok"})
            elif op == "upsert_edge":
                edge = FlowEdge.from_dict(d, lenient=False)
                existing_idx = next(
                    (
                        idx
                        for idx, e in enumerate(self.edges)
                        if e.edge_id == edge.edge_id
                        or (e.from_screen == edge.from_screen and e.to_screen == edge.to_screen)
                    ),
                    None,
                )
                if existing_idx is not None:
                    self.edges[existing_idx] = edge
                else:
                    self.edges.append(edge)
                summary.append({
                    "op": op,
                    "target": f"edge:{edge.from_screen}->{edge.to_screen}",
                    "status": "ok",
                })
            elif op == "delete_screen":
                sid = str(d.get("screen_id") or d.get("id") or "").strip()
                self.delete_screen(sid, expected_rev=None)
                summary.append({"op": op, "target": f"screen:{sid}", "status": "ok"})
            elif op == "delete_feature":
                fid = str(d.get("feature_id") or d.get("id") or "").strip()
                self.delete_feature(fid, expected_rev=None)
                summary.append({"op": op, "target": f"feature:{fid}", "status": "ok"})
            elif op == "delete_entity":
                eid = str(d.get("entity_id") or d.get("id") or "").strip()
                self.delete_entity(eid, expected_rev=None)
                summary.append({"op": op, "target": f"entity:{eid}", "status": "ok"})
            elif op == "upsert_component":
                comp = self.upsert_component(d, expected_rev=None)
                summary.append({"op": op, "target": f"component:{comp.component_id}", "status": "ok"})
            elif op == "delete_component":
                cid = str(d.get("component_id") or d.get("id") or "").strip()
                self.delete_component(cid, expected_rev=None)
                summary.append({"op": op, "target": f"component:{cid}", "status": "ok"})
            elif op == "link_screen":
                sid = str(d.get("screen_id") or d.get("id") or "").strip()
                node = self.get_node(sid)
                if node is None:
                    raise FileNotFoundError(f"产品 {self.id} 中未找到页面：{sid}")
                mode = str(d.get("mode") or "merge").strip().lower()
                patch: dict[str, Any] = {}
                if "implements_features" in d:
                    raw_feats = d.get("implements_features") or []
                    if not isinstance(raw_feats, list):
                        raise ValueError("implements_features 必须是数组")
                    if mode == "replace":
                        patch["implements_features"] = _clean_list(raw_feats)
                    else:
                        patch["implements_features"] = _clean_list(list(node.implements_features) + list(raw_feats))
                if "touches_entities" in d:
                    raw_ents = d.get("touches_entities") or []
                    if not isinstance(raw_ents, list):
                        raise ValueError("touches_entities 必须是数组")
                    if mode == "replace":
                        patch["touches_entities"] = _clean_list(raw_ents)
                    else:
                        patch["touches_entities"] = _clean_list(list(node.touches_entities) + list(raw_ents))
                if patch:
                    self.apply_screen_patch(node.screen_id, patch, expected_rev=None)
                summary.append({"op": op, "target": f"screen:{node.screen_id}", "status": "ok"})
            else:
                raise ValueError(f"不支持的 ChangeSetOp.op: {op}")

        self.rev = start_rev + 1
        self.updated_at = _now_iso()
        self.validate()
        return summary

    def apply_proposal(self, proposal_id: str, *, expected_rev: int | None = None) -> AgentProposal:
        """Adopt an AgentProposal, executing its patch_payload atomically on this aggregate."""
        self.check_rev(expected_rev)
        prop = self.get_proposal(proposal_id)
        if prop is None:
            raise FileNotFoundError(f"未找到提案：{proposal_id}")
        if prop.status != "pending":
            raise ValueError(f"提案 {proposal_id} 当前状态为 {prop.status}，无法重复采纳")
        payload = prop.patch_payload
        if prop.patch_type == "concept":
            self.apply_concept_patch(payload, merge=True)
        elif prop.patch_type == "features":
            self.apply_features_patch(payload)
        elif prop.patch_type == "architecture":
            self.apply_architecture_patch(payload)
        elif prop.patch_type == "flow":
            self.apply_flow_patch(payload)
        elif prop.patch_type == "screen":
            sid = str(payload.get("screen_id") or "").strip().lower()
            if not sid:
                raise ValueError("screen 类型提案的 patch_payload 必须包含 screen_id")
            self.apply_screen_patch(sid, payload)
        elif prop.patch_type == "meta":
            self.apply_meta_patch(payload)
        elif prop.patch_type == "changeset":
            ops = payload.get("ops")
            if not isinstance(ops, list) or not ops:
                raise ValueError("changeset 类型提案的 patch_payload 必须包含非空 ops 数组")
            self.apply_changeset(ops, expected_rev=None)
        else:
            raise ValueError(f"不支持的 patch_type: {prop.patch_type}")
        prop.status = "applied"
        prop.resolved_at = _now_iso()
        self.validate()
        return prop

    def reject_proposal(self, proposal_id: str, *, expected_rev: int | None = None) -> AgentProposal:
        """Reject a pending AgentProposal."""
        self.check_rev(expected_rev)
        prop = self.get_proposal(proposal_id)
        if prop is None:
            raise FileNotFoundError(f"未找到提案：{proposal_id}")
        if prop.status != "pending":
            raise ValueError(f"提案 {proposal_id} 当前状态为 {prop.status}，无法驳回")
        prop.status = "rejected"
        prop.resolved_at = _now_iso()
        self._bump_rev()
        return prop

    def to_dict(self) -> dict[str, Any]:
        return {
            "schema_version": "5.0",
            "id": self.id,
            "title": self.title,
            "tagline": self.tagline,
            "visual_group": self.visual_group,
            "live_base_url": self.live_base_url,
            "ux_scene_graph_path": self.ux_scene_graph_path,
            "rev": self.rev,
            "active_iteration_id": self.active_iteration_id,
            "iterations": [it.to_dict() for it in self.iterations],
            "feedbacks": [fb.to_dict() for fb in self.feedbacks],
            "feature_space": self.feature_space.to_dict(),
            "architecture": self.architecture.to_dict(),
            "concept": self.concept.to_dict(),
            "flow": {
                "nodes": [n.to_dict() for n in self.nodes],
                "edges": [e.to_dict() for e in self.edges],
            },
            "components": [c.to_dict() for c in self.components],
            "asset_briefs": [b.to_dict() for b in self.asset_briefs],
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
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        title = str(data.get("title") or data.get("id") or "").strip()
        pid = slugify_product_id(str(data.get("id") or title))
        proj = cls(
            id=pid,
            title=title or pid,
            tagline=str(data.get("tagline") or "").strip(),
            visual_group=str(data.get("visual_group") or "").strip(),
            live_base_url=str(data.get("live_base_url") or "").strip(),
            ux_scene_graph_path=str(data.get("ux_scene_graph_path") or "").strip(),
            rev=rev,
            active_iteration_id=str(data.get("active_iteration_id") or "").strip(),
            iterations=[
                Iteration.from_dict(it, lenient=lenient)
                for it in (data.get("iterations") or [])
                if isinstance(it, dict)
            ],
            feedbacks=[
                FeedbackItem.from_dict(fb, lenient=lenient)
                for fb in (data.get("feedbacks") or [])
                if isinstance(fb, dict)
            ],
            feature_space=FeatureSpace.from_dict(data.get("feature_space"), lenient=lenient),
            architecture=DomainArchitecture.from_dict(data.get("architecture"), lenient=lenient),
            concept=ConceptSpace.from_dict(data.get("concept"), lenient=lenient),
            nodes=[ScreenNode.from_dict(n, lenient=lenient) for n in raw_nodes if isinstance(n, dict)],
            edges=[FlowEdge.from_dict(e, lenient=lenient) for e in raw_edges if isinstance(e, dict)],
            components=[ComponentSpec.from_dict(c) for c in (data.get("components") or []) if isinstance(c, dict)],
            asset_briefs=[
                AssetBrief.from_dict(b, lenient=lenient)
                for b in (data.get("asset_briefs") or [])
                if isinstance(b, dict)
            ],
            threads=[CollabThread.from_dict(t, lenient=lenient) for t in raw_threads if isinstance(t, dict)],
            decisions=[DesignDecision.from_dict(d, lenient=lenient) for d in raw_decisions if isinstance(d, dict)],
            proposals=[AgentProposal.from_dict(p, lenient=lenient) for p in raw_proposals if isinstance(p, dict)],
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            proj.validate()
        return proj
