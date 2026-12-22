"""First-class Human-Agent collaboration primitives for V4 Product Design Workbench (ADR-016).

Defines structured lifecycle states, actor references, polymorphic discussion threads,
design decision records, executable agent change proposals, and computed next actions.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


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


class LifecycleStatus(str, Enum):
    """Review & convergence lifecycle for ConceptSpace and ScreenNode specs."""

    DRAFT = "draft"
    PROPOSED = "proposed"
    APPROVED = "approved"
    ARCHIVED = "archived"


VALID_LIFECYCLE_STATUSES = frozenset(s.value for s in LifecycleStatus)
VALID_ACTOR_KINDS = frozenset({"human", "agent"})
VALID_THREAD_KINDS = frozenset({"question", "issue", "note"})
VALID_THREAD_STATUSES = frozenset({"open", "resolved"})
VALID_DECISION_STATUSES = frozenset({"proposed", "accepted", "superseded"})
VALID_PROPOSAL_STAGES = frozenset({"concept", "features", "architecture", "flow", "system", "verify"})
VALID_PROPOSAL_PATCH_TYPES = frozenset({"concept", "features", "architecture", "flow", "screen", "meta", "changeset"})
VALID_PROPOSAL_STATUSES = frozenset({"pending", "applied", "rejected"})
VALID_NEXT_ACTION_PRIORITIES = frozenset({"p0", "p1", "p2"})
VALID_NEXT_ACTION_STAGES = frozenset({"concept", "features", "architecture", "flow", "system", "verify", "collab"})


@dataclass
class ActorRef:
    """Identifies a human designer or collaborating agent."""

    kind: str = "human"
    name: str = "designer"

    def validate(self) -> None:
        if self.kind not in VALID_ACTOR_KINDS:
            raise ValueError(f"无效的 ActorRef.kind: {self.kind}（可选：human, agent）")
        if not self.name.strip():
            raise ValueError("ActorRef.name 不能为空")

    def to_dict(self) -> dict[str, str]:
        return {"kind": self.kind, "name": self.name}

    @classmethod
    def from_dict(cls, data: Any, *, default_kind: str = "human", lenient: bool = False) -> "ActorRef":
        if isinstance(data, cls):
            return data
        if data is None:
            return cls(kind=default_kind, name="agent" if default_kind == "agent" else "designer")
        if isinstance(data, str):
            name = data.strip() or default_kind
            kind = "agent" if default_kind == "agent" else "human"
            return cls(kind=kind, name=name)
        if not isinstance(data, dict):
            if lenient:
                return cls(kind=default_kind, name=default_kind)
            raise ValueError("ActorRef 必须是对象")
        kind = str(data.get("kind") or default_kind).strip().lower()
        if lenient and kind not in VALID_ACTOR_KINDS:
            kind = default_kind
        name = str(data.get("name") or ("agent" if kind == "agent" else "designer")).strip()
        actor = cls(kind=kind, name=name)
        if not lenient:
            actor.validate()
        return actor


@dataclass
class ThreadMessage:
    """One markdown message inside a CollabThread."""

    message_id: str = field(default_factory=lambda: f"msg-{uuid.uuid4().hex[:8]}")
    author: ActorRef = field(default_factory=ActorRef)
    body_md: str = ""
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.message_id.strip():
            raise ValueError("ThreadMessage.message_id 不能为空")
        self.author.validate()
        if not self.body_md.strip():
            raise ValueError("ThreadMessage.body_md 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "message_id": self.message_id,
            "author": self.author.to_dict(),
            "body_md": self.body_md,
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ThreadMessage":
        if not isinstance(data, dict):
            raise ValueError("ThreadMessage 必须是对象")
        msg = cls(
            message_id=str(data.get("message_id") or f"msg-{uuid.uuid4().hex[:8]}").strip(),
            author=ActorRef.from_dict(data.get("author"), lenient=lenient),
            body_md=str(data.get("body_md") or data.get("body") or ""),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        if not lenient:
            msg.validate()
        return msg


@dataclass
class CollabThread:
    """Polymorphic discussion thread anchored to any product concept, screen, edge, slot, or system."""

    thread_id: str = field(default_factory=lambda: f"thr-{uuid.uuid4().hex[:8]}")
    target_ref: str = "concept"
    kind: str = "question"
    status: str = "open"
    title: str = ""
    messages: list[ThreadMessage] = field(default_factory=list)
    created_at: str = field(default_factory=_now_iso)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.thread_id.strip():
            raise ValueError("CollabThread.thread_id 不能为空")
        if not self.target_ref.strip():
            raise ValueError("CollabThread.target_ref 不能为空")
        if self.kind not in VALID_THREAD_KINDS:
            raise ValueError(f"无效的 CollabThread.kind: {self.kind}（可选：question, issue, note）")
        if self.status not in VALID_THREAD_STATUSES:
            raise ValueError(f"无效的 CollabThread.status: {self.status}（可选：open, resolved）")
        if not self.title.strip():
            raise ValueError("CollabThread.title 不能为空")
        for msg in self.messages:
            msg.validate()

    def add_message(self, author: ActorRef, body_md: str) -> ThreadMessage:
        msg = ThreadMessage(author=author, body_md=body_md)
        msg.validate()
        self.messages.append(msg)
        self.updated_at = _now_iso()
        return msg

    def set_status(self, status: str) -> None:
        st = status.strip().lower()
        if st not in VALID_THREAD_STATUSES:
            raise ValueError(f"无效的 CollabThread.status: {st}（可选：open, resolved）")
        self.status = st
        self.updated_at = _now_iso()

    def to_dict(self) -> dict[str, Any]:
        return {
            "thread_id": self.thread_id,
            "target_ref": self.target_ref,
            "kind": self.kind,
            "status": self.status,
            "title": self.title,
            "messages": [m.to_dict() for m in self.messages],
            "created_at": self.created_at,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "CollabThread":
        if not isinstance(data, dict):
            raise ValueError("CollabThread 必须是对象")
        kind = str(data.get("kind") or "question").strip().lower()
        if lenient and kind not in VALID_THREAD_KINDS:
            kind = "question"
        status = str(data.get("status") or "open").strip().lower()
        if lenient and status not in VALID_THREAD_STATUSES:
            status = "open"
        raw_msgs = data.get("messages") or []
        messages: list[ThreadMessage] = []
        for item in raw_msgs:
            if isinstance(item, dict):
                messages.append(ThreadMessage.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("messages 元素必须是对象")
        if not messages and str(data.get("body_md") or data.get("body") or "").strip():
            messages.append(
                ThreadMessage(
                    author=ActorRef.from_dict(data.get("author"), lenient=lenient),
                    body_md=str(data.get("body_md") or data.get("body") or ""),
                )
            )
        thread = cls(
            thread_id=str(data.get("thread_id") or f"thr-{uuid.uuid4().hex[:8]}").strip(),
            target_ref=str(data.get("target_ref") or "concept").strip(),
            kind=kind,
            status=status,
            title=str(data.get("title") or "").strip(),
            messages=messages,
            created_at=str(data.get("created_at") or _now_iso()),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            thread.validate()
        return thread


@dataclass
class DesignDecision:
    """Recorded product or visual design decision with rationale and affected refs."""

    decision_id: str = field(default_factory=lambda: f"dec-{uuid.uuid4().hex[:8]}")
    title: str = ""
    status: str = "accepted"
    rationale_md: str = ""
    affected_refs: list[str] = field(default_factory=list)
    created_by: ActorRef = field(default_factory=ActorRef)
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.decision_id.strip():
            raise ValueError("DesignDecision.decision_id 不能为空")
        if not self.title.strip():
            raise ValueError("DesignDecision.title 不能为空")
        if self.status not in VALID_DECISION_STATUSES:
            raise ValueError(f"无效的 DesignDecision.status: {self.status}（可选：proposed, accepted, superseded）")
        self.created_by.validate()

    def to_dict(self) -> dict[str, Any]:
        return {
            "decision_id": self.decision_id,
            "title": self.title,
            "status": self.status,
            "rationale_md": self.rationale_md,
            "affected_refs": list(self.affected_refs),
            "created_by": self.created_by.to_dict(),
            "created_at": self.created_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "DesignDecision":
        if not isinstance(data, dict):
            raise ValueError("DesignDecision 必须是对象")
        status = str(data.get("status") or "accepted").strip().lower()
        if lenient and status not in VALID_DECISION_STATUSES:
            status = "accepted"
        dec = cls(
            decision_id=str(data.get("decision_id") or f"dec-{uuid.uuid4().hex[:8]}").strip(),
            title=str(data.get("title") or "").strip(),
            status=status,
            rationale_md=str(data.get("rationale_md") or data.get("rationale") or ""),
            affected_refs=_clean_str_list(data.get("affected_refs")),
            created_by=ActorRef.from_dict(data.get("created_by") or data.get("author"), lenient=lenient),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        if not lenient:
            dec.validate()
        return dec


@dataclass
class AgentProposal:
    """Structured change proposal submitted by an Agent (or human) for review & one-click apply."""

    proposal_id: str = field(default_factory=lambda: f"prop-{uuid.uuid4().hex[:8]}")
    title: str = ""
    rationale_md: str = ""
    author: ActorRef = field(default_factory=lambda: ActorRef(kind="agent", name="agent"))
    target_stage: str = "concept"
    patch_type: str = "concept"
    patch_payload: dict[str, Any] = field(default_factory=dict)
    status: str = "pending"
    created_at: str = field(default_factory=_now_iso)
    resolved_at: str = ""

    def validate(self) -> None:
        if not self.proposal_id.strip():
            raise ValueError("AgentProposal.proposal_id 不能为空")
        if not self.title.strip():
            raise ValueError("AgentProposal.title 不能为空")
        self.author.validate()
        if self.target_stage not in VALID_PROPOSAL_STAGES:
            raise ValueError(f"无效的 AgentProposal.target_stage: {self.target_stage}")
        if self.patch_type not in VALID_PROPOSAL_PATCH_TYPES:
            raise ValueError(f"无效的 AgentProposal.patch_type: {self.patch_type}")
        if not isinstance(self.patch_payload, dict):
            raise ValueError("AgentProposal.patch_payload 必须是对象")
        if self.status not in VALID_PROPOSAL_STATUSES:
            raise ValueError(f"无效的 AgentProposal.status: {self.status}")

    def to_dict(self) -> dict[str, Any]:
        return {
            "proposal_id": self.proposal_id,
            "title": self.title,
            "rationale_md": self.rationale_md,
            "author": self.author.to_dict(),
            "target_stage": self.target_stage,
            "patch_type": self.patch_type,
            "patch_payload": dict(self.patch_payload),
            "status": self.status,
            "created_at": self.created_at,
            "resolved_at": self.resolved_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "AgentProposal":
        if not isinstance(data, dict):
            raise ValueError("AgentProposal 必须是对象")
        target_stage = str(data.get("target_stage") or "concept").strip().lower()
        if lenient and target_stage not in VALID_PROPOSAL_STAGES:
            target_stage = "concept"
        patch_type = str(data.get("patch_type") or "concept").strip().lower()
        if lenient and patch_type not in VALID_PROPOSAL_PATCH_TYPES:
            patch_type = "concept"
        status = str(data.get("status") or "pending").strip().lower()
        if lenient and status not in VALID_PROPOSAL_STATUSES:
            status = "pending"
        raw_patch = data.get("patch_payload")
        patch_payload = dict(raw_patch) if isinstance(raw_patch, dict) else {}
        prop = cls(
            proposal_id=str(data.get("proposal_id") or f"prop-{uuid.uuid4().hex[:8]}").strip(),
            title=str(data.get("title") or "").strip(),
            rationale_md=str(data.get("rationale_md") or data.get("rationale") or ""),
            author=ActorRef.from_dict(data.get("author"), default_kind="agent", lenient=lenient),
            target_stage=target_stage,
            patch_type=patch_type,
            patch_payload=patch_payload,
            status=status,
            created_at=str(data.get("created_at") or _now_iso()),
            resolved_at=str(data.get("resolved_at") or "").strip(),
        )
        if not lenient:
            prop.validate()
        return prop


@dataclass
class NextAction:
    """Actionable next step computed dynamically from real product gaps."""

    id: str
    stage: str
    priority: str = "p1"
    title: str = ""
    reason: str = ""
    owner: str = "agent"
    cli_command: str = ""
    prompt_hint: str = ""

    def validate(self) -> None:
        if not self.id.strip():
            raise ValueError("NextAction.id 不能为空")
        if self.stage not in VALID_NEXT_ACTION_STAGES:
            raise ValueError(f"无效的 NextAction.stage: {self.stage}")
        if self.priority not in VALID_NEXT_ACTION_PRIORITIES:
            raise ValueError(f"无效的 NextAction.priority: {self.priority}")
        if self.owner not in VALID_ACTOR_KINDS:
            raise ValueError(f"无效的 NextAction.owner: {self.owner}")
        if not self.title.strip():
            raise ValueError("NextAction.title 不能为空")

    def to_dict(self) -> dict[str, str]:
        return {
            "id": self.id,
            "stage": self.stage,
            "priority": self.priority,
            "title": self.title,
            "reason": self.reason,
            "owner": self.owner,
            "cli_command": self.cli_command,
            "prompt_hint": self.prompt_hint,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "NextAction":
        if not isinstance(data, dict):
            raise ValueError("NextAction 必须是对象")
        stage = str(data.get("stage") or "concept").strip().lower()
        if lenient and stage not in VALID_NEXT_ACTION_STAGES:
            stage = "concept"
        priority = str(data.get("priority") or "p1").strip().lower()
        if lenient and priority not in VALID_NEXT_ACTION_PRIORITIES:
            priority = "p1"
        owner = str(data.get("owner") or "agent").strip().lower()
        if lenient and owner not in VALID_ACTOR_KINDS:
            owner = "agent"
        act = cls(
            id=str(data.get("id") or f"act-{uuid.uuid4().hex[:6]}").strip(),
            stage=stage,
            priority=priority,
            title=str(data.get("title") or "").strip(),
            reason=str(data.get("reason") or "").strip(),
            owner=owner,
            cli_command=str(data.get("cli_command") or "").strip(),
            prompt_hint=str(data.get("prompt_hint") or "").strip(),
        )
        if not lenient:
            act.validate()
        return act
