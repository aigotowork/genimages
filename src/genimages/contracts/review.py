"""Domain contracts for structured human review, spatially pinned comments, Copy-for-Agent packets, and win-rate feedback."""

from __future__ import annotations

import re
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from typing import Any

DEFAULT_REASON_TAGS: tuple[str, ...] = (
    "layout-drift",
    "marketing-hero-leak",
    "text-garble",
    "low-contrast",
    "off-brand-style",
    "wrong-aspect",
    "cluttered-hierarchy",
    "weak-creativity",
    "missing-key-element",
    "great-composition",
    "great-palette",
    "shippable-primitive",
)


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _slug_reason(raw: str) -> str:
    cleaned = re.sub(r"[^a-zA-Z0-9\u4e00-\u9fff_-]+", "-", raw.strip().lower()).strip("-_")
    return cleaned[:48]


def normalize_reason_tags(tags: list[str] | tuple[str, ...] | None) -> list[str]:
    out: list[str] = []
    seen: set[str] = set()
    for raw in tags or ():
        slug = _slug_reason(str(raw))
        if slug and slug not in seen:
            seen.add(slug)
            out.append(slug)
    return out


def _validate_score(val: int | None, label: str) -> int | None:
    if val is None:
        return None
    if isinstance(val, bool) or not isinstance(val, int):
        try:
            val = int(val)
        except (TypeError, ValueError) as exc:
            raise ValueError(f"{label} 必须为 1..5 的整数") from exc
    if val < 1 or val > 5:
        raise ValueError(f"{label} 必须在 1..5 之间，收到：{val}")
    return val


def _validate_bbox(raw: Any) -> tuple[float, float, float, float] | None:
    if raw is None:
        return None
    if not isinstance(raw, (list, tuple)) or len(raw) != 4:
        raise ValueError("bbox 必须是长度 4 的归一化数组 [x, y, w, h]")
    x, y, w, h = (round(float(v), 4) for v in raw)
    if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0 and 0.0 < w <= 1.0 and 0.0 < h <= 1.0):
        raise ValueError(f"bbox 归一化坐标越界：{[x, y, w, h]}")
    if x + w > 1.0001 or y + h > 1.0001:
        raise ValueError(f"bbox 超出画布边界（x+w={x + w:.4f}, y+h={y + h:.4f}，必须 <= 1.0）：{[x, y, w, h]}")
    return (x, y, w, h)


def _validate_point(raw: Any) -> tuple[float, float] | None:
    if raw is None:
        return None
    if not isinstance(raw, (list, tuple)) or len(raw) != 2:
        raise ValueError("point 必须是长度 2 的归一化数组 [x, y]")
    x, y = (round(float(v), 4) for v in raw)
    if not (0.0 <= x <= 1.0 and 0.0 <= y <= 1.0):
        raise ValueError(f"point 归一化坐标越界：{[x, y]}")
    return (x, y)


class ReviewDecision(str, Enum):
    ADOPT = "adopt"
    REVISE = "revise"
    REJECT = "reject"

    def to_legacy_status(self) -> str:
        if self == ReviewDecision.ADOPT:
            return "approved"
        if self == ReviewDecision.REJECT:
            return "rejected"
        return "pending"


class CommentSeverity(str, Enum):
    ISSUE = "issue"
    SUGGESTION = "suggestion"
    PRAISE = "praise"


@dataclass(frozen=True)
class ReviewScores:
    """Optional 1..5 sub-dimension scores."""

    aesthetics: int | None = None
    creativity: int | None = None
    usability: int | None = None
    fidelity: int | None = None

    def validate(self) -> None:
        _validate_score(self.aesthetics, "dimensions.aesthetics")
        _validate_score(self.creativity, "dimensions.creativity")
        _validate_score(self.usability, "dimensions.usability")
        _validate_score(self.fidelity, "dimensions.fidelity")

    def is_empty(self) -> bool:
        return all(v is None for v in (self.aesthetics, self.creativity, self.usability, self.fidelity))

    def to_dict(self) -> dict[str, int]:
        out: dict[str, int] = {}
        for k in ("aesthetics", "creativity", "usability", "fidelity"):
            val = getattr(self, k)
            if val is not None:
                out[k] = val
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "ReviewScores":
        if not isinstance(data, dict):
            return cls()
        obj = cls(
            aesthetics=_validate_score(data.get("aesthetics"), "dimensions.aesthetics"),
            creativity=_validate_score(data.get("creativity"), "dimensions.creativity"),
            usability=_validate_score(data.get("usability"), "dimensions.usability"),
            fidelity=_validate_score(data.get("fidelity"), "dimensions.fidelity"),
        )
        return obj


@dataclass
class PinnedComment:
    """Whole-image or spatially pinned human review comment."""

    text: str
    id: str = field(default_factory=lambda: f"cmt_{uuid.uuid4().hex[:6]}")
    bbox: tuple[float, float, float, float] | None = None
    point: tuple[float, float] | None = None
    severity: CommentSeverity = CommentSeverity.ISSUE
    resolved: bool = False
    author: str = "human"
    created_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.text or not self.text.strip():
            raise ValueError("PinnedComment.text 不能为空")
        if self.bbox is not None:
            _validate_bbox(self.bbox)
        if self.point is not None:
            _validate_point(self.point)

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "id": self.id,
            "text": self.text.strip(),
            "severity": self.severity.value,
            "resolved": bool(self.resolved),
            "author": self.author or "human",
            "created_at": self.created_at,
        }
        if self.bbox is not None:
            out["bbox"] = [round(v, 4) for v in self.bbox]
        if self.point is not None:
            out["point"] = [round(v, 4) for v in self.point]
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PinnedComment":
        raw_sev = str(data.get("severity", CommentSeverity.ISSUE.value)).strip().lower()
        try:
            sev = CommentSeverity(raw_sev)
        except ValueError as exc:
            raise ValueError(f"无效的 severity：{raw_sev}（可选：issue, suggestion, praise）") from exc
        obj = cls(
            id=str(data.get("id") or f"cmt_{uuid.uuid4().hex[:6]}").strip(),
            text=str(data.get("text") or "").strip(),
            bbox=_validate_bbox(data.get("bbox")),
            point=_validate_point(data.get("point")),
            severity=sev,
            resolved=bool(data.get("resolved", False)),
            author=str(data.get("author") or "human").strip(),
            created_at=str(data.get("created_at") or _now_iso()),
        )
        obj.validate()
        return obj


@dataclass
class ArtifactReview:
    """Structured human review attached to a single ArtifactRecord."""

    score: int | None = None
    dimensions: ReviewScores = field(default_factory=ReviewScores)
    decision: ReviewDecision | None = None
    reason_tags: list[str] = field(default_factory=list)
    summary: str = ""
    comments: list[PinnedComment] = field(default_factory=list)
    world_id: str = ""
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        _validate_score(self.score, "review.score")
        self.dimensions.validate()
        for c in self.comments:
            c.validate()

    def is_empty(self) -> bool:
        return (
            self.score is None
            and self.dimensions.is_empty()
            and self.decision is None
            and not self.reason_tags
            and not self.summary.strip()
            and not self.comments
        )

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "updated_at": self.updated_at,
        }
        if self.score is not None:
            out["score"] = self.score
        if not self.dimensions.is_empty():
            out["dimensions"] = self.dimensions.to_dict()
        if self.decision is not None:
            out["decision"] = self.decision.value
        if self.reason_tags:
            out["reason_tags"] = list(self.reason_tags)
        if self.summary.strip():
            out["summary"] = self.summary.strip()
        if self.comments:
            out["comments"] = [c.to_dict() for c in self.comments]
        if self.world_id.strip():
            out["world_id"] = self.world_id.strip()
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "ArtifactReview | None":
        if not isinstance(data, dict) or not data:
            return None
        raw_dec = data.get("decision")
        dec: ReviewDecision | None = None
        if raw_dec is not None and str(raw_dec).strip():
            try:
                dec = ReviewDecision(str(raw_dec).strip().lower())
            except ValueError as exc:
                raise ValueError(f"无效的 review.decision：{raw_dec}（可选：adopt, revise, reject）") from exc
        comments = [
            PinnedComment.from_dict(c)
            for c in (data.get("comments") or [])
            if isinstance(c, dict) and str(c.get("text") or "").strip()
        ]
        obj = cls(
            score=_validate_score(data.get("score"), "review.score"),
            dimensions=ReviewScores.from_dict(data.get("dimensions")),
            decision=dec,
            reason_tags=normalize_reason_tags(data.get("reason_tags")),
            summary=str(data.get("summary") or "").strip(),
            comments=comments,
            world_id=str(data.get("world_id") or "").strip(),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        obj.validate()
        return obj


@dataclass
class RunReview:
    """Structured human review attached to a RunManifest."""

    score: int | None = None
    decision: ReviewDecision | None = None
    reason_tags: list[str] = field(default_factory=list)
    summary: str = ""
    comments: list[PinnedComment] = field(default_factory=list)
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        _validate_score(self.score, "run_review.score")
        for c in self.comments:
            c.validate()

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {"updated_at": self.updated_at}
        if self.score is not None:
            out["score"] = self.score
        if self.decision is not None:
            out["decision"] = self.decision.value
        if self.reason_tags:
            out["reason_tags"] = list(self.reason_tags)
        if self.summary.strip():
            out["summary"] = self.summary.strip()
        if self.comments:
            out["comments"] = [c.to_dict() for c in self.comments]
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "RunReview | None":
        if not isinstance(data, dict) or not data:
            return None
        raw_dec = data.get("decision")
        dec: ReviewDecision | None = None
        if raw_dec is not None and str(raw_dec).strip():
            try:
                dec = ReviewDecision(str(raw_dec).strip().lower())
            except ValueError as exc:
                raise ValueError(f"无效的 run_review.decision：{raw_dec}（可选：adopt, revise, reject）") from exc
        comments = [
            PinnedComment.from_dict(c)
            for c in (data.get("comments") or [])
            if isinstance(c, dict) and str(c.get("text") or "").strip()
        ]
        obj = cls(
            score=_validate_score(data.get("score"), "run_review.score"),
            decision=dec,
            reason_tags=normalize_reason_tags(data.get("reason_tags")),
            summary=str(data.get("summary") or "").strip(),
            comments=comments,
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        obj.validate()
        return obj


@dataclass(frozen=True)
class WorldFeedbackStats:
    """Aggregated human win/reject/score telemetry for one ConceptWorld."""

    use_count: int = 0
    win_count: int = 0
    reject_count: int = 0
    revise_count: int = 0
    score_sum: int = 0
    score_count: int = 0
    recent_reasons: tuple[str, ...] = ()

    @property
    def bayesian_win_rate(self) -> float:
        """Laplace-smoothed win rate in (0, 1); prior is 0.5 with zero samples."""
        return (self.win_count + 1.0) / (self.win_count + self.reject_count + 2.0)

    @property
    def average_score(self) -> float | None:
        if self.score_count <= 0:
            return None
        return self.score_sum / self.score_count

    @classmethod
    def from_usage_entry(cls, entry: dict[str, Any] | None) -> "WorldFeedbackStats":
        if not isinstance(entry, dict):
            return cls()
        reasons = entry.get("recent_reasons")
        return cls(
            use_count=int(entry.get("use_count", 0) or 0),
            win_count=int(entry.get("win_count", 0) or 0),
            reject_count=int(entry.get("reject_count", 0) or 0),
            revise_count=int(entry.get("revise_count", 0) or 0),
            score_sum=int(entry.get("score_sum", 0) or 0),
            score_count=int(entry.get("score_count", 0) or 0),
            recent_reasons=tuple(str(r) for r in (reasons or []) if str(r).strip())[:5],
        )


def compute_world_feedback_weight(stats: WorldFeedbackStats) -> float:
    """Compute bounded [-0.6, +0.6] preference weight from win rate & scores."""
    # Win rate centered at 0.5 -> [-0.4, +0.4]
    wr_term = (stats.bayesian_win_rate - 0.5) * 0.8
    # Average score centered at 3.0 -> [-0.3, +0.3]
    avg = stats.average_score
    score_term = ((avg - 3.0) * 0.15) if avg is not None else 0.0
    # Gentle extra penalty when repeatedly rejected with zero wins
    streak_penalty = -0.15 if (stats.reject_count >= 2 and stats.win_count == 0) else 0.0
    raw = wr_term + score_term + streak_penalty
    return round(max(-0.6, min(0.6, raw)), 4)


def _format_spatial_loc(c: PinnedComment, width: int = 0, height: int = 0) -> str:
    if c.bbox is not None:
        x, y, w, h = c.bbox
        norm = f"bbox=[{x:.3f}, {y:.3f}, {w:.3f}, {h:.3f}]"
        if width > 0 and height > 0:
            px = (int(round(x * width)), int(round(y * height)), int(round(w * width)), int(round(h * height)))
            return f"{norm} (px: {px[0]},{px[1]} {px[2]}×{px[3]})"
        return norm
    if c.point is not None:
        x, y = c.point
        norm = f"point=({x:.3f}, {y:.3f})"
        if width > 0 and height > 0:
            return f"{norm} (px: {int(round(x * width))},{int(round(y * height))})"
        return norm
    return "whole-image"


def build_agent_feedback_packet(
    *,
    run_id: str,
    title: str,
    group: str = "",
    artifact_id: str = "",
    artifact_label: str = "",
    abs_path: str = "",
    width: int = 0,
    height: int = 0,
    prompt: str = "",
    artifact_review: ArtifactReview | None = None,
    run_review: RunReview | None = None,
    annotation_summary: str = "",
    annotation_tags: list[str] | None = None,
    workspace_dir: str = "output",
    reviewed_artifacts_hint: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """Build a machine- and human-readable feedback packet ready to paste to any collaborating Agent."""
    active_review = artifact_review or run_review
    comments = list(active_review.comments) if active_review else []
    serialized_comments: list[dict[str, Any]] = []
    for c in comments:
        item = c.to_dict()
        item["location_text"] = _format_spatial_loc(c, width=width, height=height)
        serialized_comments.append(item)

    decision = active_review.decision.value if (active_review and active_review.decision) else "unreviewed"
    score = active_review.score if active_review else None
    reasons = list(active_review.reason_tags) if active_review else []
    summary = active_review.summary if active_review else ""
    world_id = artifact_review.world_id if artifact_review else ""

    suggested_commands: list[str] = []
    if abs_path:
        suggested_commands.append(f"# 1. Inspect image directly: read('{abs_path}')")
    if decision == ReviewDecision.REVISE.value:
        ref_flag = f"--image '{abs_path}'" if abs_path else f"--ref-run {run_id}"
        group_flag = f" --group {group}" if group else ""
        suggested_commands.append(
            f"genimages gen -p '<revised prompt>' {ref_flag}{group_flag} --image-size 4K --dir {workspace_dir}"
        )
    elif decision == ReviewDecision.REJECT.value and group:
        suggested_commands.append(
            f"genimages design explore --group {group} --no-refs --image-size 4K --dir {workspace_dir}"
        )
    elif decision == ReviewDecision.ADOPT.value and group and artifact_id:
        vp = f"{width}x{height}" if (width and height) else "1440x900"
        suggested_commands.append(
            f"genimages contract add --group {group} --id <binding-id> --role baseline "
            f"--run-id {run_id} --artifact-id {artifact_id} "
            f"--scene <scene> --region <region> --viewport {vp} --variant default "
            f"--decision-ref <ADR-id> --criteria '<criteria>' --dir {workspace_dir}"
        )

    packet: dict[str, Any] = {
        "schema_version": "1.0",
        "run_id": run_id,
        "title": title,
        "group": group,
        "artifact_id": artifact_id,
        "artifact_label": artifact_label,
        "abs_path": abs_path,
        "dimensions": {"width": width, "height": height} if (width and height) else None,
        "world_id": world_id,
        "review": {
            "decision": decision,
            "score": score,
            "dimensions": artifact_review.dimensions.to_dict() if artifact_review else {},
            "reason_tags": reasons,
            "summary": summary,
            "comments": serialized_comments,
        },
        "annotation_summary": annotation_summary,
        "annotation_tags": list(annotation_tags or [])[:12],
        "prompt_excerpt": prompt[:280] if prompt else "",
        "suggested_commands": suggested_commands,
    }
    if reviewed_artifacts_hint:
        packet["reviewed_artifacts"] = list(reviewed_artifacts_hint)
    packet["markdown"] = format_agent_feedback_markdown(packet)
    return packet


def format_agent_feedback_markdown(packet: dict[str, Any]) -> str:
    """Format a feedback packet into crisp Markdown for one-click Copy-for-Agent."""
    rev = packet.get("review") or {}
    title = packet.get("artifact_label") or packet.get("title") or packet.get("run_id")
    lines = [f"### Agent Feedback — {title}"]
    meta_parts = [f"`run_id`: `{packet.get('run_id')}`"]
    if packet.get("artifact_id"):
        meta_parts.append(f"`artifact_id`: `{packet['artifact_id']}`")
    if packet.get("group"):
        meta_parts.append(f"`group`: `{packet['group']}`")
    if packet.get("world_id"):
        meta_parts.append(f"`world_id`: `{packet['world_id']}`")
    lines.append("- " + " | ".join(meta_parts))
    if packet.get("abs_path"):
        dims = packet.get("dimensions")
        dim_str = f" ({dims['width']}×{dims['height']})" if isinstance(dims, dict) and dims.get("width") else ""
        lines.append(f"- `image_path`: `{packet['abs_path']}`{dim_str}")

    verdict_parts = [f"**Decision**: `{rev.get('decision', 'unreviewed')}`"]
    if rev.get("score") is not None:
        verdict_parts.append(f"**Score**: `{rev['score']}/5`")
    dims_scores = rev.get("dimensions") or {}
    if dims_scores:
        sub = ", ".join(f"{k}={v}/5" for k, v in dims_scores.items())
        verdict_parts.append(f"**Sub-scores**: {sub}")
    lines.append("- " + " | ".join(verdict_parts))

    if rev.get("reason_tags"):
        lines.append("- **Reasons**: " + ", ".join(f"`{t}`" for t in rev["reason_tags"]))
    if rev.get("summary"):
        lines.append(f"- **Verdict / Direction**: {rev['summary']}")

    comments = rev.get("comments") or []
    if comments:
        lines.append("\n#### Pinned Comments")
        for idx, c in enumerate(comments, 1):
            status = "[resolved] " if c.get("resolved") else ""
            sev = c.get("severity", "issue")
            loc = c.get("location_text", "whole-image")
            lines.append(f"{idx}. {status}[{sev}] `{loc}` — {c.get('text', '')}")

    if packet.get("annotation_summary"):
        lines.append(f"\n- **Observed Visual**: {packet['annotation_summary']}")

    rev_arts = packet.get("reviewed_artifacts") or []
    if rev_arts and not packet.get("artifact_id"):
        lines.append("\n#### Reviewed Artifacts in This Run")
        for ra in rev_arts:
            lines.append(
                f"- `{ra.get('artifact_id')}`: decision=`{ra.get('decision', 'unreviewed')}` "
                f"score=`{ra.get('score')}` comments=`{ra.get('comments_count', 0)}` "
                f"(pass `--artifact {ra.get('artifact_id')}` for full detail)"
            )

    cmds = packet.get("suggested_commands") or []
    if cmds:
        lines.append("\n#### Next Step")
        lines.append("```bash")
        lines.extend(cmds)
        lines.append("```")
    return "\n".join(lines) + "\n"
