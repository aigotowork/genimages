"""Domain architecture, entity state machines, business rules, and user journeys (V5 · ADR-017)."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from typing import Any

VALID_RELATION_KINDS = frozenset({"1:1", "1:N", "N:M", "owns", "references"})
VALID_RULE_SEVERITIES = frozenset({"must", "should"})
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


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


def _slugify(raw: str, prefix: str) -> str:
    cleaned = _SLUG_RE.sub("-", str(raw or "").strip().lower()).strip("-")
    return cleaned or f"{prefix}-{uuid.uuid4().hex[:6]}"


@dataclass
class EntityAttribute:
    """Typed attribute on a DomainEntity."""

    name: str
    type: str = "string"
    required: bool = True
    note: str = ""

    def validate(self) -> None:
        if not self.name.strip():
            raise ValueError("EntityAttribute.name 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name,
            "type": self.type,
            "required": bool(self.required),
            "note": self.note,
        }

    @classmethod
    def from_dict(cls, data: Any, *, lenient: bool = False) -> "EntityAttribute":
        if isinstance(data, str):
            parts = [p.strip() for p in data.split(":", 1)]
            attr = cls(name=parts[0], type=parts[1] if len(parts) > 1 and parts[1] else "string")
            if not lenient:
                attr.validate()
            return attr
        if not isinstance(data, dict):
            raise ValueError("EntityAttribute 必须是对象或字符串")
        attr = cls(
            name=str(data.get("name") or "").strip(),
            type=str(data.get("type") or "string").strip() or "string",
            required=bool(data.get("required", True)),
            note=str(data.get("note") or "").strip(),
        )
        if not lenient:
            attr.validate()
        return attr


@dataclass
class EntityRelation:
    """Directed typed relationship from one DomainEntity to another."""

    target_entity: str
    kind: str = "1:N"
    label: str = ""

    def validate(self) -> None:
        if not self.target_entity.strip():
            raise ValueError("EntityRelation.target_entity 不能为空")
        if self.kind not in VALID_RELATION_KINDS:
            raise ValueError(
                f"无效的 EntityRelation.kind: {self.kind}（可选：{', '.join(sorted(VALID_RELATION_KINDS))}）"
            )

    def to_dict(self) -> dict[str, Any]:
        return {
            "target_entity": self.target_entity,
            "kind": self.kind,
            "label": self.label,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "EntityRelation":
        if not isinstance(data, dict):
            raise ValueError("EntityRelation 必须是对象")
        kind = str(data.get("kind") or "1:N").strip()
        if lenient and kind not in VALID_RELATION_KINDS:
            kind = "1:N"
        rel = cls(
            target_entity=str(data.get("target_entity") or data.get("target") or "").strip().lower(),
            kind=kind,
            label=str(data.get("label") or "").strip(),
        )
        if not lenient:
            rel.validate()
        return rel


@dataclass
class StateTransition:
    """A guarded transition between two states in an EntityStateMachine."""

    from_state: str
    to_state: str
    trigger: str
    guard: str = ""

    def validate(self) -> None:
        if not self.from_state.strip() or not self.to_state.strip():
            raise ValueError("StateTransition.from_state 和 to_state 不能为空")
        if not self.trigger.strip():
            raise ValueError("StateTransition.trigger 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "from_state": self.from_state,
            "to_state": self.to_state,
            "trigger": self.trigger,
            "guard": self.guard,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "StateTransition":
        if not isinstance(data, dict):
            raise ValueError("StateTransition 必须是对象")
        tr = cls(
            from_state=str(data.get("from_state") or data.get("from") or "").strip(),
            to_state=str(data.get("to_state") or data.get("to") or "").strip(),
            trigger=str(data.get("trigger") or "").strip(),
            guard=str(data.get("guard") or "").strip(),
        )
        if not lenient:
            tr.validate()
        return tr


@dataclass
class EntityStateMachine:
    """Finite state machine defining lifecycle transitions of a DomainEntity."""

    initial: str = ""
    states: list[str] = field(default_factory=list)
    transitions: list[StateTransition] = field(default_factory=list)

    def validate(self) -> None:
        for tr in self.transitions:
            tr.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "initial": self.initial,
            "states": list(self.states),
            "transitions": [t.to_dict() for t in self.transitions],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "EntityStateMachine | None":
        if not isinstance(data, dict) or not data:
            return None
        raw_trs = data.get("transitions") or []
        transitions: list[StateTransition] = []
        for item in raw_trs:
            if isinstance(item, dict):
                transitions.append(StateTransition.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("transitions 元素必须是对象")
        sm = cls(
            initial=str(data.get("initial") or "").strip(),
            states=_clean_str_list(data.get("states")),
            transitions=transitions,
        )
        if not lenient:
            sm.validate()
        return sm


@dataclass
class DomainEntity:
    """A core domain entity with attributes, invariants, relations, and optional state machine."""

    entity_id: str = field(default_factory=lambda: f"ent-{uuid.uuid4().hex[:6]}")
    name: str = ""
    summary: str = ""
    notes_md: str = ""
    attributes: list[EntityAttribute] = field(default_factory=list)
    invariants: list[str] = field(default_factory=list)
    relations: list[EntityRelation] = field(default_factory=list)
    state_machine: EntityStateMachine | None = None
    rev: int = 1

    def validate(self) -> None:
        if not self.entity_id.strip():
            raise ValueError("DomainEntity.entity_id 不能为空")
        if not self.name.strip():
            raise ValueError("DomainEntity.name 不能为空")
        if self.rev < 1:
            raise ValueError(f"DomainEntity.rev 必须 >= 1，收到：{self.rev}")
        for a in self.attributes:
            a.validate()
        for r in self.relations:
            r.validate()
        if self.state_machine is not None:
            self.state_machine.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "entity_id": self.entity_id,
            "name": self.name,
            "summary": self.summary,
            "notes_md": self.notes_md,
            "attributes": [a.to_dict() for a in self.attributes],
            "invariants": list(self.invariants),
            "relations": [r.to_dict() for r in self.relations],
            "state_machine": self.state_machine.to_dict() if self.state_machine is not None else None,
            "rev": self.rev,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "DomainEntity":
        if not isinstance(data, dict):
            raise ValueError("DomainEntity 必须是对象")
        name = str(data.get("name") or "").strip()
        raw_id = str(data.get("entity_id") or data.get("id") or "").strip()
        eid = _slugify(raw_id or name, "ent") if (raw_id or name) else f"ent-{uuid.uuid4().hex[:6]}"
        raw_attrs = data.get("attributes")
        if raw_attrs is None and isinstance(data.get("fields"), list):
            raw_attrs = data.get("fields")
        attributes: list[EntityAttribute] = []
        for item in raw_attrs or []:
            if isinstance(item, (dict, str)):
                attributes.append(EntityAttribute.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("attributes 元素必须是对象或字符串")
        relations: list[EntityRelation] = []
        for item in data.get("relations") or []:
            if isinstance(item, dict):
                relations.append(EntityRelation.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("relations 元素必须是对象")
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        ent = cls(
            entity_id=eid,
            name=name or (eid if lenient else ""),
            summary=str(data.get("summary") or "").strip(),
            notes_md=str(data.get("notes_md") or ""),
            attributes=attributes,
            invariants=_clean_str_list(data.get("invariants")),
            relations=relations,
            state_machine=EntityStateMachine.from_dict(data.get("state_machine"), lenient=lenient),
            rev=rev,
        )
        if not lenient:
            ent.validate()
        return ent


@dataclass
class BusinessRule:
    """A cross-cutting or scoped business invariant/rule."""

    rule_id: str = field(default_factory=lambda: f"rule-{uuid.uuid4().hex[:6]}")
    title: str = ""
    scope: str = "global"
    severity: str = "must"
    rule_md: str = ""
    linked_refs: list[str] = field(default_factory=list)

    def validate(self) -> None:
        if not self.rule_id.strip():
            raise ValueError("BusinessRule.rule_id 不能为空")
        if not self.title.strip():
            raise ValueError("BusinessRule.title 不能为空")
        if self.severity not in VALID_RULE_SEVERITIES:
            raise ValueError(
                f"无效的 BusinessRule.severity: {self.severity}（可选：{', '.join(sorted(VALID_RULE_SEVERITIES))}）"
            )

    def to_dict(self) -> dict[str, Any]:
        return {
            "rule_id": self.rule_id,
            "title": self.title,
            "scope": self.scope,
            "severity": self.severity,
            "rule_md": self.rule_md,
            "linked_refs": list(self.linked_refs),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "BusinessRule":
        if not isinstance(data, dict):
            raise ValueError("BusinessRule 必须是对象")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("rule_id") or data.get("id") or "").strip()
        rid = _slugify(raw_id or title, "rule") if (raw_id or title) else f"rule-{uuid.uuid4().hex[:6]}"
        severity = str(data.get("severity") or "must").strip().lower()
        if lenient and severity not in VALID_RULE_SEVERITIES:
            severity = "must"
        rule = cls(
            rule_id=rid,
            title=title or (rid if lenient else ""),
            scope=str(data.get("scope") or "global").strip() or "global",
            severity=severity,
            rule_md=str(data.get("rule_md") or data.get("rule") or ""),
            linked_refs=_clean_str_list(data.get("linked_refs")),
        )
        if not lenient:
            rule.validate()
        return rule


@dataclass
class JourneyStep:
    """One ordered step in a UserJourney anchored to a ScreenNode."""

    screen_id: str
    action: str
    outcome: str = ""
    edge_case: str = ""

    def validate(self) -> None:
        if not self.screen_id.strip():
            raise ValueError("JourneyStep.screen_id 不能为空")
        if not self.action.strip():
            raise ValueError("JourneyStep.action 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "screen_id": self.screen_id,
            "action": self.action,
            "outcome": self.outcome,
            "edge_case": self.edge_case,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "JourneyStep":
        if not isinstance(data, dict):
            raise ValueError("JourneyStep 必须是对象")
        step = cls(
            screen_id=str(data.get("screen_id") or "").strip().lower(),
            action=str(data.get("action") or "").strip(),
            outcome=str(data.get("outcome") or "").strip(),
            edge_case=str(data.get("edge_case") or "").strip(),
        )
        if not lenient:
            step.validate()
        return step


@dataclass
class UserJourney:
    """End-to-end structured user journey across screens and features."""

    journey_id: str = field(default_factory=lambda: f"jrn-{uuid.uuid4().hex[:6]}")
    title: str = ""
    persona_id: str = ""
    goal: str = ""
    narrative_md: str = ""
    linked_feature_ids: list[str] = field(default_factory=list)
    steps: list[JourneyStep] = field(default_factory=list)

    def validate(self) -> None:
        if not self.journey_id.strip():
            raise ValueError("UserJourney.journey_id 不能为空")
        if not self.title.strip():
            raise ValueError("UserJourney.title 不能为空")
        for step in self.steps:
            step.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "journey_id": self.journey_id,
            "title": self.title,
            "persona_id": self.persona_id,
            "goal": self.goal,
            "narrative_md": self.narrative_md,
            "linked_feature_ids": list(self.linked_feature_ids),
            "steps": [s.to_dict() for s in self.steps],
        }

    @classmethod
    def from_dict(cls, data: Any, *, lenient: bool = False) -> "UserJourney":
        if isinstance(data, str):
            title = data.strip()
            jrn = cls(journey_id=_slugify(title, "jrn"), title=title or ("journey" if lenient else ""))
            if not lenient:
                jrn.validate()
            return jrn
        if not isinstance(data, dict):
            raise ValueError("UserJourney 必须是对象或字符串")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("journey_id") or data.get("id") or "").strip()
        jid = _slugify(raw_id or title, "jrn") if (raw_id or title) else f"jrn-{uuid.uuid4().hex[:6]}"
        steps: list[JourneyStep] = []
        for item in data.get("steps") or []:
            if isinstance(item, dict):
                steps.append(JourneyStep.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("steps 元素必须是对象")
        jrn = cls(
            journey_id=jid,
            title=title or (jid if lenient else ""),
            persona_id=str(data.get("persona_id") or "").strip(),
            goal=str(data.get("goal") or "").strip(),
            narrative_md=str(data.get("narrative_md") or data.get("narrative") or ""),
            linked_feature_ids=_clean_str_list(data.get("linked_feature_ids")),
            steps=steps,
        )
        if not lenient:
            jrn.validate()
        return jrn


@dataclass
class DomainArchitecture:
    """Stage 03 domain architecture aggregate: entities, business rules, and user journeys."""

    overview_md: str = ""
    entities: list[DomainEntity] = field(default_factory=list)
    rules: list[BusinessRule] = field(default_factory=list)
    journeys: list[UserJourney] = field(default_factory=list)

    def validate(self) -> None:
        seen_entities: set[str] = set()
        for e in self.entities:
            e.validate()
            if e.entity_id in seen_entities:
                raise ValueError(f"重复的 entity_id: {e.entity_id}")
            seen_entities.add(e.entity_id)
        seen_rules: set[str] = set()
        for r in self.rules:
            r.validate()
            if r.rule_id in seen_rules:
                raise ValueError(f"重复的 rule_id: {r.rule_id}")
            seen_rules.add(r.rule_id)
        seen_journeys: set[str] = set()
        for j in self.journeys:
            j.validate()
            if j.journey_id in seen_journeys:
                raise ValueError(f"重复的 journey_id: {j.journey_id}")
            seen_journeys.add(j.journey_id)

    def to_dict(self) -> dict[str, Any]:
        return {
            "overview_md": self.overview_md,
            "entities": [e.to_dict() for e in self.entities],
            "rules": [r.to_dict() for r in self.rules],
            "journeys": [j.to_dict() for j in self.journeys],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "DomainArchitecture":
        if not isinstance(data, dict) or not data:
            return cls()
        entities: list[DomainEntity] = []
        for item in data.get("entities") or []:
            if isinstance(item, dict):
                entities.append(DomainEntity.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("entities 元素必须是对象")
        rules: list[BusinessRule] = []
        for item in data.get("rules") or []:
            if isinstance(item, dict):
                rules.append(BusinessRule.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("rules 元素必须是对象")
        journeys: list[UserJourney] = []
        for item in data.get("journeys") or []:
            if isinstance(item, (dict, str)):
                journeys.append(UserJourney.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("journeys 元素必须是对象或字符串")
        arch = cls(
            overview_md=str(data.get("overview_md") or ""),
            entities=entities,
            rules=rules,
            journeys=journeys,
        )
        if not lenient:
            arch.validate()
        return arch
