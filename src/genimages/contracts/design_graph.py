"""Unified TypedRef, DesignLink graph index, and transactional ChangeSet contracts (ADR-018 Wave A)."""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from .product_project import ProductProject

VALID_CHANGESET_OPS = frozenset(
    {
        "set_meta",
        "set_brief",
        "upsert_iteration",
        "upsert_feedback",
        "upsert_exploration",
        "upsert_feature",
        "upsert_entity",
        "upsert_rule",
        "upsert_journey",
        "upsert_thread",
        "upsert_screen",
        "upsert_edge",
        "upsert_component",
        "delete_screen",
        "delete_feature",
        "delete_entity",
        "delete_component",
        "link_screen",
    }
)


@dataclass(frozen=True)
class TypedRef:
    """Canonical typed reference across all product design layers (e.g. `screen:home#spec`)."""

    kind: str
    id: str = ""
    fragment: str = ""

    def __post_init__(self) -> None:
        if not str(self.kind or "").strip():
            raise ValueError("TypedRef.kind 不能为空")

    @classmethod
    def parse(cls, raw: str) -> "TypedRef":
        text = str(raw or "").strip()
        if not text:
            raise ValueError("TypedRef 不能为空")
        if "#" in text:
            base, frag = text.split("#", 1)
            frag = frag.strip()
        else:
            base, frag = text, ""
        if ":" in base:
            kind, rid = base.split(":", 1)
            kind = kind.strip().lower()
            rid = rid.strip()
        else:
            kind = base.strip().lower()
            rid = ""
        if not kind:
            raise ValueError(f"无效的 TypedRef：{raw}")
        return cls(kind=kind, id=rid, fragment=frag)

    def to_str(self) -> str:
        base = f"{self.kind}:{self.id}" if self.id else self.kind
        return f"{base}#{self.fragment}" if self.fragment else base

    def to_dict(self) -> dict[str, str]:
        return {
            "kind": self.kind,
            "id": self.id,
            "fragment": self.fragment,
            "ref": self.to_str(),
        }

    @classmethod
    def from_dict(cls, data: Any) -> "TypedRef":
        if isinstance(data, cls):
            return data
        if isinstance(data, str):
            return cls.parse(data)
        if isinstance(data, dict):
            if data.get("ref"):
                return cls.parse(str(data["ref"]))
            return cls(
                kind=str(data.get("kind") or "").strip().lower(),
                id=str(data.get("id") or "").strip(),
                fragment=str(data.get("fragment") or "").strip(),
            )
        raise ValueError("TypedRef 必须是字符串或对象")

    def __str__(self) -> str:
        return self.to_str()


@dataclass(frozen=True)
class DesignLink:
    """Typed directed relationship between two product design nodes."""

    from_ref: str
    to_ref: str
    relation: str
    label: str = ""

    def validate(self) -> None:
        if not str(self.from_ref or "").strip():
            raise ValueError("DesignLink.from_ref 不能为空")
        if not str(self.to_ref or "").strip():
            raise ValueError("DesignLink.to_ref 不能为空")
        if not str(self.relation or "").strip():
            raise ValueError("DesignLink.relation 不能为空")

    def to_dict(self) -> dict[str, str]:
        return {
            "from_ref": self.from_ref,
            "to_ref": self.to_ref,
            "relation": self.relation,
            "label": self.label,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "DesignLink":
        if not isinstance(data, dict):
            raise ValueError("DesignLink 必须是对象")
        link = cls(
            from_ref=str(data.get("from_ref") or "").strip(),
            to_ref=str(data.get("to_ref") or "").strip(),
            relation=str(data.get("relation") or "").strip(),
            label=str(data.get("label") or "").strip(),
        )
        link.validate()
        return link


def derive_design_links(project: "ProductProject") -> list[DesignLink]:
    """Derive the canonical, deduplicated cross-layer DesignLink graph from a ProductProject."""
    links: list[DesignLink] = []
    seen: set[tuple[str, str, str]] = set()

    def _add(from_ref: str, to_ref: str, relation: str, label: str = "") -> None:
        f_ref = str(from_ref or "").strip()
        t_ref = str(to_ref or "").strip()
        rel = str(relation or "").strip()
        if not f_ref or not t_ref or not rel:
            return
        key = (f_ref, t_ref, rel)
        if key in seen:
            return
        seen.add(key)
        links.append(DesignLink(from_ref=f_ref, to_ref=t_ref, relation=rel, label=str(label or "").strip()))

    # 1. Feedback -> target_ref & promoted_to (topic / feature)
    for fb in project.feedbacks:
        fb_ref = f"feedback:{fb.feedback_id}"
        if fb.target_ref:
            _add(fb_ref, fb.target_ref, "targets", fb.title)
        for pref in fb.promoted_to:
            _add(fb_ref, pref, "promoted_to", fb.title)

    # 2. Topic <- source_feedback_ids & Topic -> Decision
    for topic in project.feature_space.topics:
        t_ref = f"topic:{topic.topic_id}"
        for fb_id in topic.source_feedback_ids:
            _add(f"feedback:{fb_id}", t_ref, "promoted_to", topic.title)
        if topic.decision_id:
            _add(t_ref, f"decision:{topic.decision_id}", "decided_by", topic.title)

    # 3. Feature <- source_feedback_ids & Topic -> Feature
    for feat in project.feature_space.features:
        f_ref = f"feature:{feat.feature_id}"
        for fb_id in feat.source_feedback_ids:
            _add(f"feedback:{fb_id}", f_ref, "promoted_to", feat.title)
        if feat.topic_id:
            _add(f"topic:{feat.topic_id}", f_ref, "spawns_feature", feat.title)

    # 4. Decision -> affected_refs
    for dec in project.decisions:
        d_ref = f"decision:{dec.decision_id}"
        for aref in dec.affected_refs:
            _add(d_ref, aref, "governs", dec.title)

    # 5. Feature -> Screen, Screen -> Entity, Screen -> Component
    for node in project.nodes:
        s_ref = f"screen:{node.screen_id}"
        for fid in node.implements_features:
            _add(f"feature:{fid}", s_ref, "implemented_by", node.title)
        for eid in node.touches_entities:
            _add(s_ref, f"entity:{eid}", "touches_entity", node.title)
        for comp_ref in node.bound_components:
            if comp_ref.resource_id:
                _add(s_ref, f"component:{comp_ref.resource_id}", "uses_component", comp_ref.title or comp_ref.resource_id)

    # 6. Component.used_by_screens normalized to Screen -> Component
    for comp in project.components:
        c_ref = f"component:{comp.component_id}"
        for sid in comp.used_by_screens:
            _add(f"screen:{sid}", c_ref, "uses_component", comp.name)

    # 7. Entity -> Entity relations
    for ent in project.architecture.entities:
        e_ref = f"entity:{ent.entity_id}"
        for rel in ent.relations:
            _add(e_ref, f"entity:{rel.target_entity}", f"relates_to:{rel.kind}", rel.label or rel.kind)

    # 8. Screen -> Screen flow edges
    for edge in project.edges:
        _add(
            f"screen:{edge.from_screen}",
            f"screen:{edge.to_screen}",
            f"flow:{edge.kind}",
            edge.trigger,
        )

    # 9. Journey -> Feature / Screen & BusinessRule -> linked_refs
    for jrn in project.architecture.journeys:
        j_ref = f"journey:{jrn.journey_id}"
        for fid in jrn.linked_feature_ids:
            _add(j_ref, f"feature:{fid}", "covers_feature", jrn.title)
        for step in jrn.steps:
            if step.screen_id:
                _add(j_ref, f"screen:{step.screen_id}", "visits_screen", step.action or jrn.title)

    for rule in project.architecture.rules:
        r_ref = f"rule:{rule.rule_id}"
        for lref in rule.linked_refs:
            _add(r_ref, lref, "constrains", rule.title)

    return links


@dataclass
class ChangeSetOp:
    """A single typed operation inside a transactional ChangeSet."""

    op: str
    data: dict[str, Any] = field(default_factory=dict)

    def validate(self) -> None:
        op_name = str(self.op or "").strip().lower()
        if op_name not in VALID_CHANGESET_OPS:
            raise ValueError(
                f"不支持的 ChangeSetOp.op: {self.op}（可选：{', '.join(sorted(VALID_CHANGESET_OPS))}）"
            )
        if not isinstance(self.data, dict):
            raise ValueError("ChangeSetOp.data 必须是对象")

    def to_dict(self) -> dict[str, Any]:
        return {
            "op": self.op,
            "data": dict(self.data),
        }

    @classmethod
    def from_dict(cls, raw: Any) -> "ChangeSetOp":
        if isinstance(raw, cls):
            raw.validate()
            return raw
        if not isinstance(raw, dict):
            raise ValueError("ChangeSetOp 必须是对象")
        op_name = str(raw.get("op") or "").strip().lower()
        if "data" in raw and isinstance(raw["data"], dict):
            data = dict(raw["data"])
        else:
            data = {k: v for k, v in raw.items() if k != "op"}
        item = cls(op=op_name, data=data)
        item.validate()
        return item


@dataclass
class ChangeSet:
    """Transactional multi-layer change bundle proposed or applied atomically."""

    title: str
    rationale_md: str = ""
    ops: list[ChangeSetOp] = field(default_factory=list)
    author_name: str = "Agent"
    author_kind: str = "agent"

    def validate(self) -> None:
        if not str(self.title or "").strip():
            raise ValueError("ChangeSet.title 不能为空")
        if not self.ops:
            raise ValueError("ChangeSet.ops 不能为空")
        for op in self.ops:
            op.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "title": self.title,
            "rationale_md": self.rationale_md,
            "ops": [op.to_dict() for op in self.ops],
            "author_name": self.author_name,
            "author_kind": self.author_kind,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "ChangeSet":
        if not isinstance(data, dict):
            raise ValueError("ChangeSet 必须是对象")
        raw_ops = data.get("ops")
        if not isinstance(raw_ops, list):
            raise ValueError("ChangeSet.ops 必须是数组")
        cs = cls(
            title=str(data.get("title") or "").strip(),
            rationale_md=str(data.get("rationale_md") or data.get("rationale") or ""),
            ops=[ChangeSetOp.from_dict(item) for item in raw_ops],
            author_name=str(data.get("author_name") or "Agent").strip() or "Agent",
            author_kind=str(data.get("author_kind") or "agent").strip().lower() or "agent",
        )
        cs.validate()
        return cs
