"""Contract tests for M19 structured human review, pinned comments, Copy-for-Agent, and win-rate weights."""

from __future__ import annotations

import pytest

from genimages.contracts.review import (
    ArtifactReview,
    CommentSeverity,
    PinnedComment,
    ReviewDecision,
    ReviewScores,
    RunReview,
    WorldFeedbackStats,
    build_agent_feedback_packet,
    compute_world_feedback_weight,
)


def test_artifact_review_roundtrip_and_legacy_status() -> None:
    rev = ArtifactReview(
        score=4,
        dimensions=ReviewScores(aesthetics=5, creativity=4, usability=4, fidelity=3),
        decision=ReviewDecision.REVISE,
        reason_tags=["Layout-Drift", "low contrast", "layout-drift"],
        summary="Keep warm gold palette, tighten top nav spacing.",
        comments=[
            PinnedComment(
                text="Top nav shifts right on 1440px",
                bbox=(0.02, 0.01, 0.96, 0.08),
                severity=CommentSeverity.ISSUE,
            ),
            PinnedComment(
                text="Love this wax seal highlight",
                point=(0.72, 0.44),
                severity=CommentSeverity.PRAISE,
            ),
        ],
        world_id="a24-cinema-contact-sheet",
    )
    raw = rev.to_dict()
    restored = ArtifactReview.from_dict(raw)
    assert restored is not None
    assert restored.score == 4
    assert restored.dimensions.aesthetics == 5
    assert restored.decision == ReviewDecision.REVISE
    assert restored.decision.to_legacy_status() == "pending"
    assert ReviewDecision.ADOPT.to_legacy_status() == "approved"
    assert ReviewDecision.REJECT.to_legacy_status() == "rejected"
    assert restored.reason_tags == ["layout-drift", "low-contrast"]
    assert len(restored.comments) == 2
    assert restored.comments[0].bbox == (0.02, 0.01, 0.96, 0.08)
    assert restored.comments[1].point == (0.72, 0.44)


def test_review_validation_rejects_out_of_range() -> None:
    with pytest.raises(ValueError, match="1..5"):
        ArtifactReview.from_dict({"score": 6})
    with pytest.raises(ValueError, match="bbox"):
        PinnedComment.from_dict({"text": "bad", "bbox": [0.1, 0.2, 0.0, 0.3]})
    with pytest.raises(ValueError, match="超出画布边界"):
        PinnedComment.from_dict({"text": "overflow", "bbox": [0.8, 0.8, 0.5, 0.5]})
    with pytest.raises(ValueError, match="decision"):
        RunReview.from_dict({"decision": "maybe"})


def test_agent_feedback_packet_contains_spatial_pixel_and_normalized_coords() -> None:
    rev = ArtifactReview(
        score=3,
        decision=ReviewDecision.REVISE,
        reason_tags=["marketing-hero-leak"],
        summary="Remove marketing CTA button; show real workbench directly.",
        comments=[
            PinnedComment(text="Delete Start Designing button", bbox=(0.05, 0.50, 0.20, 0.10)),
        ],
    )
    pkt = build_agent_feedback_packet(
        run_id="run-001",
        title="Wedding Explore",
        group="Seating-Wedding",
        artifact_id="frame_01",
        artifact_label="v1-botanical",
        abs_path="/tmp/v1.png",
        width=3840,
        height=2160,
        artifact_review=rev,
    )
    md = pkt["markdown"]
    assert "run-001" in md
    assert "frame_01" in md
    assert "/tmp/v1.png" in md
    assert "3840×2160" in md
    assert "bbox=[0.050, 0.500, 0.200, 0.100]" in md
    assert "px: 192,1080 768×216" in md
    assert "marketing-hero-leak" in md
    assert "--mode" not in md and "--ref " not in md
    assert "--image '/tmp/v1.png'" in md

    adopt_pkt = build_agent_feedback_packet(
        run_id="run-001",
        title="Wedding Explore",
        group="Seating-Wedding",
        artifact_id="frame_01",
        width=3840,
        height=2160,
        artifact_review=ArtifactReview(score=5, decision=ReviewDecision.ADOPT),
    )
    adopt_md = adopt_pkt["markdown"]
    for flag in ("--scene", "--region", "--viewport 3840x2160", "--variant default", "--decision-ref", "--criteria"):
        assert flag in adopt_md


def test_win_rate_feedback_weight_bounded_and_directional() -> None:
    neutral = compute_world_feedback_weight(WorldFeedbackStats())
    assert neutral == 0.0
    winner = compute_world_feedback_weight(
        WorldFeedbackStats(use_count=5, win_count=4, reject_count=0, score_sum=19, score_count=4)
    )
    loser = compute_world_feedback_weight(
        WorldFeedbackStats(use_count=5, win_count=0, reject_count=4, score_sum=6, score_count=4)
    )
    assert 0.0 < winner <= 0.6
    assert -0.6 <= loser < 0.0
