"""Feature exploration and scoping domain contracts for V5 Iterative Design Graph (ADR-017)."""

from __future__ import annotations

import hashlib
import json
import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Any

from .collab import VALID_LIFECYCLE_STATUSES
from .product_workbench import RepresentationKind, ResourceRef

VALID_TOPIC_STATUSES = frozenset({"exploring", "decided", "parked"})
VALID_FEATURE_SCOPES = frozenset({"mvp", "v2", "later", "out"})
VALID_PRIORITIES = frozenset({"p0", "p1", "p2"})
_SLUG_RE = re.compile(r"[^a-z0-9-]+")


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _short_sha256(payload: Any) -> str:
    raw = json.dumps(payload, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")
    return hashlib.sha256(raw).hexdigest()[:12]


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


def _parse_resource_refs(items: Any) -> list[ResourceRef]:
    if not isinstance(items, list):
        return []
    out: list[ResourceRef] = []
    for entry in items:
        if isinstance(entry, ResourceRef):
            out.append(entry)
            continue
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
                role=str(entry.get("role") or "inspiration").strip(),
                uri=str(entry.get("uri") or "").strip(),
                title=str(entry.get("title") or "").strip(),
                version=str(entry.get("version") or "").strip(),
                source_hash=str(entry.get("source_hash") or "").strip(),
                metadata=dict(entry.get("metadata") or {}) if isinstance(entry.get("metadata"), dict) else {},
            )
        )
    return out


@dataclass
class ExplorationOption:
    """One candidate design or product option inside an ExplorationTopic."""

    option_id: str = field(default_factory=lambda: f"opt-{uuid.uuid4().hex[:6]}")
    title: str = ""
    summary: str = ""
    pros: list[str] = field(default_factory=list)
    cons: list[str] = field(default_factory=list)
    rationale_md: str = ""
    attachments: list[ResourceRef] = field(default_factory=list)

    def validate(self) -> None:
        if not self.option_id.strip():
            raise ValueError("ExplorationOption.option_id 不能为空")
        if not self.title.strip():
            raise ValueError("ExplorationOption.title 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "option_id": self.option_id,
            "title": self.title,
            "summary": self.summary,
            "pros": list(self.pros),
            "cons": list(self.cons),
            "rationale_md": self.rationale_md,
            "attachments": [a.to_dict() for a in self.attachments],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ExplorationOption":
        if not isinstance(data, dict):
            raise ValueError("ExplorationOption 必须是对象")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("option_id") or data.get("id") or "").strip()
        opt_id = _slugify(raw_id or title, "opt") if (raw_id or title) else f"opt-{uuid.uuid4().hex[:6]}"
        opt = cls(
            option_id=opt_id,
            title=title or (opt_id if lenient else ""),
            summary=str(data.get("summary") or "").strip(),
            pros=_clean_str_list(data.get("pros")),
            cons=_clean_str_list(data.get("cons")),
            rationale_md=str(data.get("rationale_md") or data.get("rationale") or ""),
            attachments=_parse_resource_refs(data.get("attachments")),
        )
        if not lenient:
            opt.validate()
        return opt


@dataclass
class ExplorationTopic:
    """A polymorphic product/UX exploration topic comparing options until decided."""

    topic_id: str = field(default_factory=lambda: f"top-{uuid.uuid4().hex[:6]}")
    title: str = ""
    problem_md: str = ""
    status: str = "exploring"
    iteration_id: str = ""
    source_feedback_ids: list[str] = field(default_factory=list)
    options: list[ExplorationOption] = field(default_factory=list)
    chosen_option_id: str = ""
    decision_id: str = ""
    rev: int = 1
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.topic_id.strip():
            raise ValueError("ExplorationTopic.topic_id 不能为空")
        if not self.title.strip():
            raise ValueError("ExplorationTopic.title 不能为空")
        if self.status not in VALID_TOPIC_STATUSES:
            raise ValueError(
                f"无效的 ExplorationTopic.status: {self.status}（可选：{', '.join(sorted(VALID_TOPIC_STATUSES))}）"
            )
        if self.rev < 1:
            raise ValueError(f"ExplorationTopic.rev 必须 >= 1，收到：{self.rev}")
        seen_opts: set[str] = set()
        for opt in self.options:
            opt.validate()
            if opt.option_id in seen_opts:
                raise ValueError(f"重复的 option_id: {opt.option_id}")
            seen_opts.add(opt.option_id)

    def to_dict(self) -> dict[str, Any]:
        return {
            "topic_id": self.topic_id,
            "title": self.title,
            "problem_md": self.problem_md,
            "status": self.status,
            "iteration_id": self.iteration_id,
            "source_feedback_ids": list(self.source_feedback_ids),
            "options": [o.to_dict() for o in self.options],
            "chosen_option_id": self.chosen_option_id,
            "decision_id": self.decision_id,
            "rev": self.rev,
            "updated_at": self.updated_at,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "ExplorationTopic":
        if not isinstance(data, dict):
            raise ValueError("ExplorationTopic 必须是对象")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("topic_id") or data.get("id") or "").strip()
        tid = _slugify(raw_id or title, "top") if (raw_id or title) else f"top-{uuid.uuid4().hex[:6]}"
        status = str(data.get("status") or "exploring").strip().lower()
        if lenient and status not in VALID_TOPIC_STATUSES:
            status = "exploring"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        raw_opts = data.get("options") or []
        options: list[ExplorationOption] = []
        for item in raw_opts:
            if isinstance(item, dict):
                options.append(ExplorationOption.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("options 元素必须是对象")
        topic = cls(
            topic_id=tid,
            title=title or (tid if lenient else ""),
            problem_md=str(data.get("problem_md") or data.get("problem") or ""),
            status=status,
            iteration_id=str(data.get("iteration_id") or "").strip(),
            source_feedback_ids=_clean_str_list(data.get("source_feedback_ids")),
            options=options,
            chosen_option_id=str(data.get("chosen_option_id") or "").strip(),
            decision_id=str(data.get("decision_id") or "").strip(),
            rev=rev,
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        if not lenient:
            topic.validate()
        return topic


@dataclass
class FeatureSpec:
    """A scoped product feature specification with acceptance criteria and causal links."""

    feature_id: str = field(default_factory=lambda: f"feat-{uuid.uuid4().hex[:6]}")
    title: str = ""
    category: str = "Core"
    scope: str = "mvp"
    priority: str = "p1"
    status: str = "draft"
    iteration_id: str = ""
    summary: str = ""
    description_md: str = ""
    persona_ids: list[str] = field(default_factory=list)
    topic_id: str = ""
    source_feedback_ids: list[str] = field(default_factory=list)
    acceptance_criteria: list[str] = field(default_factory=list)
    rev: int = 1
    content_hash: str = ""

    def compute_hash(self) -> str:
        return _short_sha256(
            {
                "feature_id": self.feature_id,
                "title": self.title,
                "category": self.category,
                "scope": self.scope,
                "priority": self.priority,
                "status": self.status,
                "iteration_id": self.iteration_id,
                "summary": self.summary,
                "description_md": self.description_md,
                "persona_ids": list(self.persona_ids),
                "topic_id": self.topic_id,
                "source_feedback_ids": list(self.source_feedback_ids),
                "acceptance_criteria": list(self.acceptance_criteria),
            }
        )

    def refresh_hash(self, *, bump_rev: bool = False) -> str:
        new_hash = self.compute_hash()
        if bump_rev and self.content_hash and new_hash != self.content_hash:
            self.rev += 1
        self.content_hash = new_hash
        return new_hash

    def validate(self) -> None:
        if not self.feature_id.strip():
            raise ValueError("FeatureSpec.feature_id 不能为空")
        if not self.title.strip():
            raise ValueError("FeatureSpec.title 不能为空")
        if self.scope not in VALID_FEATURE_SCOPES:
            raise ValueError(
                f"无效的 FeatureSpec.scope: {self.scope}（可选：{', '.join(sorted(VALID_FEATURE_SCOPES))}）"
            )
        if self.priority not in VALID_PRIORITIES:
            raise ValueError(
                f"无效的 FeatureSpec.priority: {self.priority}（可选：{', '.join(sorted(VALID_PRIORITIES))}）"
            )
        if self.status not in VALID_LIFECYCLE_STATUSES:
            raise ValueError(
                f"无效的 FeatureSpec.status: {self.status}（可选：{', '.join(sorted(VALID_LIFECYCLE_STATUSES))}）"
            )
        if self.rev < 1:
            raise ValueError(f"FeatureSpec.rev 必须 >= 1，收到：{self.rev}")

    def to_dict(self) -> dict[str, Any]:
        chash = self.content_hash or self.compute_hash()
        return {
            "feature_id": self.feature_id,
            "title": self.title,
            "category": self.category,
            "scope": self.scope,
            "priority": self.priority,
            "status": self.status,
            "iteration_id": self.iteration_id,
            "summary": self.summary,
            "description_md": self.description_md,
            "persona_ids": list(self.persona_ids),
            "topic_id": self.topic_id,
            "source_feedback_ids": list(self.source_feedback_ids),
            "acceptance_criteria": list(self.acceptance_criteria),
            "rev": self.rev,
            "content_hash": chash,
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any], *, lenient: bool = False) -> "FeatureSpec":
        if not isinstance(data, dict):
            raise ValueError("FeatureSpec 必须是对象")
        title = str(data.get("title") or "").strip()
        raw_id = str(data.get("feature_id") or data.get("id") or "").strip()
        fid = _slugify(raw_id or title, "feat") if (raw_id or title) else f"feat-{uuid.uuid4().hex[:6]}"
        scope = str(data.get("scope") or "mvp").strip().lower()
        if lenient and scope not in VALID_FEATURE_SCOPES:
            scope = "mvp"
        priority = str(data.get("priority") or "p1").strip().lower()
        if lenient and priority not in VALID_PRIORITIES:
            priority = "p1"
        status = str(data.get("status") or "draft").strip().lower()
        if lenient and status not in VALID_LIFECYCLE_STATUSES:
            status = "draft"
        rev = int(data.get("rev") or 1)
        if lenient and rev < 1:
            rev = 1
        feat = cls(
            feature_id=fid,
            title=title or (fid if lenient else ""),
            category=str(data.get("category") or "Core").strip() or "Core",
            scope=scope,
            priority=priority,
            status=status,
            iteration_id=str(data.get("iteration_id") or "").strip(),
            summary=str(data.get("summary") or "").strip(),
            description_md=str(data.get("description_md") or data.get("description") or ""),
            persona_ids=_clean_str_list(data.get("persona_ids")),
            topic_id=str(data.get("topic_id") or "").strip(),
            source_feedback_ids=_clean_str_list(data.get("source_feedback_ids")),
            acceptance_criteria=_clean_str_list(data.get("acceptance_criteria")),
            rev=rev,
            content_hash=str(data.get("content_hash") or "").strip(),
        )
        if not feat.content_hash:
            feat.content_hash = feat.compute_hash()
        if not lenient:
            feat.validate()
        return feat


@dataclass
class FeatureSpace:
    """Stage 02 aggregate: product exploration topics and scoped feature matrix."""

    overview_md: str = ""
    topics: list[ExplorationTopic] = field(default_factory=list)
    features: list[FeatureSpec] = field(default_factory=list)

    def validate(self) -> None:
        seen_topics: set[str] = set()
        for t in self.topics:
            t.validate()
            if t.topic_id in seen_topics:
                raise ValueError(f"重复的 topic_id: {t.topic_id}")
            seen_topics.add(t.topic_id)
        seen_feats: set[str] = set()
        for f in self.features:
            f.validate()
            if f.feature_id in seen_feats:
                raise ValueError(f"重复的 feature_id: {f.feature_id}")
            seen_feats.add(f.feature_id)

    def to_dict(self) -> dict[str, Any]:
        return {
            "overview_md": self.overview_md,
            "topics": [t.to_dict() for t in self.topics],
            "features": [f.to_dict() for f in self.features],
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None, *, lenient: bool = False) -> "FeatureSpace":
        if not isinstance(data, dict) or not data:
            return cls()
        raw_topics = data.get("topics") or []
        topics: list[ExplorationTopic] = []
        for item in raw_topics:
            if isinstance(item, dict):
                topics.append(ExplorationTopic.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("topics 元素必须是对象")
        raw_feats = data.get("features") or []
        features: list[FeatureSpec] = []
        for item in raw_feats:
            if isinstance(item, dict):
                features.append(FeatureSpec.from_dict(item, lenient=lenient))
            elif not lenient:
                raise ValueError("features 元素必须是对象")
        space = cls(
            overview_md=str(data.get("overview_md") or ""),
            topics=topics,
            features=features,
        )
        if not lenient:
            space.validate()
        return space
