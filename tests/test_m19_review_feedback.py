"""End-to-end backend tests for M19 human review, spatial comments, Copy-for-Agent, SQLite migration, CLI, REST, and win-rate engine."""

from __future__ import annotations

import json
import sqlite3
import threading
import urllib.request
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from genimages.catalog.store import StyleCatalogStore, _select_diverse
from genimages.cli import main as cli_main
from genimages.contracts.annotation import AnnotationProvenance, AnnotationSource, ArtifactAnnotation
from genimages.contracts.design_system import ConceptWorld, CreativeRegister, StyleFacets, SurfaceMode
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.gallery.server import GalleryServer
from genimages.storage.asset_index import AssetIndex
from genimages.storage.workspace import WorkspaceStore


def _seed_run(
    ws: WorkspaceStore,
    run_id: str,
    *,
    group: str = "Wedding-Studio",
    world_id: str = "",
    created_at: str = "2026-12-21T00:00:00+00:00",
) -> tuple[Path, RunManifest]:
    run_dir = ws.runs_dir / run_id
    (run_dir / "raw").mkdir(parents=True, exist_ok=True)
    img_path = run_dir / "raw" / "frame_01.png"
    Image.new("RGB", (1600, 900), (245, 240, 232)).save(img_path, format="PNG")
    img2_path = run_dir / "raw" / "frame_02.png"
    Image.new("RGB", (1600, 900), (30, 35, 45)).save(img2_path, format="PNG")

    art1 = ArtifactRecord(
        id="frame_01",
        kind=ArtifactKind.PROTO_FRAME,
        path="raw/frame_01.png",
        width=1600,
        height=900,
        label="Botanical Seating Canvas",
        annotation=ArtifactAnnotation(
            visual_summary="Warm cotton paper seating workbench with circular banquet tables",
            tags=["element:wax-seal", "scene:wedding-seating"],
            provenance=AnnotationProvenance(source=AnnotationSource.AGENT_REVIEWED),
        ),
        metadata={"world_id": world_id} if world_id else {},
    )
    art2 = ArtifactRecord(
        id="frame_02",
        kind=ArtifactKind.PROTO_FRAME,
        path="raw/frame_02.png",
        width=1600,
        height=900,
        label="Dark Slate Variant",
    )
    manifest = RunManifest(
        run_id=run_id,
        mode=GenerationModeKind.APP_PROTO,
        title=f"Explore {run_id}",
        prompt="Design a serene botanical wedding seating workspace with tactile table cards.",
        context="Desktop 16:9",
        created_at=created_at,
        model="gpt-image-2.6-flare",
        image_size="4K",
        aspect_ratio="16:9",
        input_fidelity="high",
        mode_config={},
        group=group,
        artifacts=[art1, art2],
    )
    ws.save_manifest(run_dir, manifest)
    return run_dir, manifest


def _http_json(url: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if data is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read().decode("utf-8")
        ctype = resp.headers.get("Content-Type", "")
        if "application/json" in ctype:
            return resp.status, json.loads(raw)
        return resp.status, raw


def test_artifact_and_run_review_persistence_legacy_sync_and_comments(tmp_path: Path) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_run(ws, "run-m19-01", world_id="world-botanical")

    # Artifact review: adopt -> approved + dimensions + comment add
    manifest, art = ws.update_artifact_review(
        "run-m19-01",
        "frame_01",
        score=5,
        dimensions={"aesthetics": 5, "usability": 4},
        decision="adopt",
        reason_tags=["Great-Composition", "shippable-primitive"],
        summary="Clean tactile hierarchy ready for baseline.",
        add_comment={
            "text": "Wax seal badge in upper right is crisp",
            "point": [0.85, 0.12],
            "severity": "praise",
        },
        sync_catalog=False,
    )
    assert art.review is not None
    assert art.review.score == 5
    assert art.review.dimensions.aesthetics == 5
    assert art.review.dimensions.usability == 4
    assert art.review_status == "approved"
    assert art.review.world_id == "world-botanical"
    assert len(art.review.comments) == 1
    cid = art.review.comments[0].id

    # Toggle comment resolved, add bbox comment, switch decision to revise -> pending
    _, art = ws.update_artifact_review(
        "run-m19-01",
        "frame_01",
        decision="revise",
        add_reasons=["low-contrast"],
        add_comment={"text": "Boost header contrast", "bbox": [0.05, 0.02, 0.4, 0.08], "severity": "issue"},
        toggle_comment_id=cid,
        sync_catalog=False,
    )
    assert art.review_status == "pending"
    assert art.review is not None
    assert len(art.review.comments) == 2
    assert art.review.comments[0].resolved is True
    assert "low-contrast" in art.review.reason_tags

    # Delete first comment and reject -> rejected
    _, art = ws.update_artifact_review(
        "run-m19-01",
        "frame_01",
        decision="reject",
        delete_comment_id=cid,
        sync_catalog=False,
    )
    assert art.review_status == "rejected"
    assert art.review is not None
    assert len(art.review.comments) == 1

    # Reload from disk to verify persistence
    _, reloaded = ws.load_manifest("run-m19-01")
    r_art = next(a for a in reloaded.artifacts if a.id == "frame_01")
    assert r_art.review is not None
    assert r_art.review.score == 5
    assert r_art.review.decision is not None and r_art.review.decision.value == "reject"
    assert r_art.review_status == "rejected"
    assert len(r_art.review.comments) == 1

    # Build feedback packet resolves abs_path, dims, annotation, and coords
    pkt = ws.build_feedback_packet("run-m19-01", "frame_01", workspace_dir=str(tmp_path))
    assert pkt["run_id"] == "run-m19-01"
    assert pkt["artifact_id"] == "frame_01"
    assert pkt["dimensions"] == {"width": 1600, "height": 900}
    assert "frame_01.png" in pkt["abs_path"]
    assert "Boost header contrast" in pkt["markdown"]
    assert "px: 80,18 640×72" in pkt["markdown"]
    assert "Warm cotton paper" in pkt["markdown"]

    # Clear score & decision
    _, art = ws.update_artifact_review(
        "run-m19-01",
        "frame_01",
        clear_score=True,
        clear_decision=True,
        sync_catalog=False,
    )
    assert art.review is not None and art.review.score is None and art.review.decision is None
    assert art.review_status == "pending"

    # Run-level review persistence + legacy sync + comments
    m_run = ws.update_run_review(
        "run-m19-01",
        score=4,
        decision="adopt",
        reason_tags=["great-palette"],
        summary="Strong direction overall",
        add_comment={"text": "Use this palette across all screens", "severity": "suggestion"},
    )
    assert m_run.review is not None
    assert m_run.review.score == 4
    assert m_run.review_status == "approved"
    run_cid = m_run.review.comments[0].id
    m_run = ws.update_run_review("run-m19-01", toggle_comment_id=run_cid)
    assert m_run.review is not None and m_run.review.comments[0].resolved is True
    m_run = ws.update_run_review("run-m19-01", delete_comment_id=run_cid)
    assert m_run.review is not None and len(m_run.review.comments) == 0


def test_asset_index_migrates_legacy_db_and_lists_reviews(tmp_path: Path) -> None:
    # Pre-create a legacy assets.db WITHOUT the M19 review_* columns
    index_dir = tmp_path / "_index"
    index_dir.mkdir(parents=True, exist_ok=True)
    db_path = index_dir / "assets.db"
    with sqlite3.connect(str(db_path)) as conn:
        conn.executescript(
            """
            CREATE TABLE assets (
                run_id TEXT NOT NULL,
                artifact_id TEXT NOT NULL,
                group_name TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT '',
                kind TEXT NOT NULL DEFAULT '',
                path TEXT NOT NULL DEFAULT '',
                title TEXT NOT NULL DEFAULT '',
                label TEXT NOT NULL DEFAULT '',
                prompt TEXT NOT NULL DEFAULT '',
                width INTEGER NOT NULL DEFAULT 0,
                height INTEGER NOT NULL DEFAULT 0,
                starred INTEGER NOT NULL DEFAULT 0,
                review_status TEXT NOT NULL DEFAULT 'pending',
                visual_summary TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                facets_json TEXT NOT NULL DEFAULT '{}',
                palette_json TEXT NOT NULL DEFAULT '{}',
                reuse_hints_json TEXT NOT NULL DEFAULT '[]',
                source TEXT NOT NULL DEFAULT '',
                annotated_at TEXT NOT NULL DEFAULT '',
                polarity TEXT NOT NULL DEFAULT '',
                lineage TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT '',
                PRIMARY KEY (run_id, artifact_id)
            );
            CREATE TABLE asset_tags (
                run_id TEXT NOT NULL,
                artifact_id TEXT NOT NULL,
                tag TEXT NOT NULL,
                namespace TEXT NOT NULL,
                PRIMARY KEY (run_id, artifact_id, tag)
            );
            CREATE VIRTUAL TABLE assets_fts USING fts5(
                run_id UNINDEXED, artifact_id UNINDEXED, title, label, group_name,
                visual_summary, tags_text, prompt, tokenize='unicode61'
            );
            """
        )
        conn.execute(
            "INSERT INTO assets (run_id, artifact_id, group_name, title) VALUES ('legacy-run', 'old_01', 'Legacy', 'Old')"
        )
        conn.commit()

    ws = WorkspaceStore(tmp_path)
    _seed_run(ws, "run-idx-01", group="GroupA")
    _seed_run(ws, "run-idx-02", group="GroupB")

    ws.update_artifact_review(
        "run-idx-01",
        "frame_01",
        score=5,
        decision="adopt",
        reason_tags=["great-palette"],
        summary="Golden linen spotlight",
        add_comment={"text": "Fix chandelier_halo glow", "point": [0.5, 0.5]},
        sync_catalog=False,
    )
    ws.update_artifact_review(
        "run-idx-02",
        "frame_01",
        score=2,
        decision="revise",
        reason_tags=["layout-drift"],
        summary="Sidebar too cramped",
        sync_catalog=False,
    )

    idx = AssetIndex(tmp_path)
    # Verify FTS finds review comment text & reason_tags
    fts_hit = idx.search(q="chandelier_halo")
    assert fts_hit["total"] == 1
    assert fts_hit["items"][0]["run_id"] == "run-idx-01"
    assert fts_hit["items"][0]["review_score"] == 5

    fts_reason = idx.search(q="layout-drift")
    assert fts_reason["total"] == 1
    assert fts_reason["items"][0]["run_id"] == "run-idx-02"

    # Verify list_reviews filtering
    all_rev = idx.list_reviews()
    assert all_rev["total"] == 2
    adopted = idx.list_reviews(decision="adopt", min_score=4)
    assert adopted["total"] == 1
    assert adopted["items"][0]["run_id"] == "run-idx-01"
    grp_b = idx.list_reviews(group="GroupB")
    assert grp_b["total"] == 1
    assert grp_b["items"][0]["review_decision"] == "revise"


def test_cli_review_set_feedback_list_and_schema(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_run(ws, "run-cli-01", group="CLI-Group")

    # schema review
    rc = cli_main(["schema", "review"])
    assert rc == 0
    schema_doc = json.loads(capsys.readouterr().out)
    assert schema_doc["title"] == "review"
    assert "comments" in schema_doc["properties"]

    rc = cli_main(["schema"])
    assert rc == 0
    root_schema = json.loads(capsys.readouterr().out)
    assert "review" in root_schema["commands"]
    assert "review" in root_schema["modes"]

    # review set
    rc = cli_main(
        [
            "review",
            "set",
            "--run",
            "run-cli-01",
            "--artifact",
            "frame_01",
            "--score",
            "4",
            "--decision",
            "revise",
            "--reason",
            "low-contrast",
            "--summary",
            "Increase serif heading contrast",
            "--comment",
            "Title fades into ivory paper",
            "--bbox",
            "0.1,0.05,0.5,0.12",
            "--severity",
            "issue",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    set_out = json.loads(capsys.readouterr().out)
    assert set_out["artifact"]["review"]["score"] == 4
    assert set_out["artifact"]["review"]["decision"] == "revise"
    assert "Title fades into ivory paper" in set_out["feedback"]["markdown"]

    # review feedback (markdown + json)
    rc = cli_main(["review", "feedback", "--run", "run-cli-01", "--artifact", "frame_01", "--format", "markdown", "--dir", str(tmp_path)])
    assert rc == 0
    md_out = capsys.readouterr().out
    assert "### Agent Feedback" in md_out
    assert "bbox=[0.100, 0.050, 0.500, 0.120]" in md_out

    rc = cli_main(["review", "feedback", "--run", "run-cli-01", "--artifact", "frame_01", "--format", "json", "--dir", str(tmp_path)])
    assert rc == 0
    fb_json = json.loads(capsys.readouterr().out)
    assert fb_json["review"]["score"] == 4

    # review list
    rc = cli_main(["review", "list", "--group", "CLI-Group", "--decision", "revise", "--min-score", "4", "--dir", str(tmp_path)])
    assert rc == 0
    list_out = json.loads(capsys.readouterr().out)
    assert list_out["total"] == 1
    assert list_out["items"][0]["artifact_id"] == "frame_01"


def test_rest_api_review_endpoints(tmp_path: Path) -> None:
    ws = WorkspaceStore(tmp_path)
    _seed_run(ws, "run-api-01", group="API-Group")

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        # PATCH artifact review
        status, art_res = _http_json(
            f"{base}/api/runs/run-api-01/artifacts/frame_01/review",
            method="PATCH",
            body={
                "score": 5,
                "decision": "adopt",
                "reason_tags": ["great-composition"],
                "summary": "Ship as baseline",
                "add_comment": {"text": "Balanced top bar", "point": [0.5, 0.05], "severity": "praise"},
                "sync_catalog": False,
            },
        )
        assert status == 200
        assert art_res["artifact"]["review_status"] == "approved"
        assert art_res["artifact"]["review"]["score"] == 5
        assert "Balanced top bar" in art_res["feedback"]["markdown"]

        # PATCH run review
        status, run_res = _http_json(
            f"{base}/api/runs/run-api-01/review",
            method="PATCH",
            body={"score": 4, "decision": "revise", "summary": "Polish frame_02"},
        )
        assert status == 200
        assert run_res["run"]["review"]["score"] == 4
        assert run_res["run"]["review_status"] == "pending"

        # GET feedback JSON & Markdown
        status, fb_json = _http_json(f"{base}/api/runs/run-api-01/feedback?artifact_id=frame_01&format=json")
        assert status == 200
        assert fb_json["artifact_id"] == "frame_01"
        assert fb_json["review"]["decision"] == "adopt"

        status, fb_md = _http_json(f"{base}/api/runs/run-api-01/feedback?artifact_id=frame_01&format=markdown")
        assert status == 200
        assert isinstance(fb_md, str)
        assert "### Agent Feedback" in fb_md

        # GET /api/reviews
        status, rev_list = _http_json(f"{base}/api/reviews?group=API-Group&decision=adopt&min_score=5")
        assert status == 200
        assert rev_list["total"] == 1
        assert rev_list["items"][0]["run_id"] == "run-api-01"

        # Route ordering sanity: generic GET /api/runs/<id> still works
        status, run_doc = _http_json(f"{base}/api/runs/run-api-01")
        assert status == 200
        assert run_doc["run_id"] == "run-api-01"
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def _make_world(wid: str, lineage: str, topology: str, polarity: str) -> ConceptWorld:
    return ConceptWorld.from_dict(
        {
            "id": wid,
            "name": wid,
            "tier": "atmosphere",
            "modes": [SurfaceMode.EXPERIENCE.value],
            "form": f"Tactile {wid}",
            "facets": {
                "lineage": lineage,
                "medium": ["cotton-paper"],
                "emotion": ["calm"],
                "polarity": polarity,
                "topology": topology,
            },
        }
    )


def test_win_rate_feedback_engine_wildcard_and_moonshot(tmp_path: Path) -> None:
    cat_dir = tmp_path / "_catalog"
    global_dir = tmp_path / "global_catalog"
    store = StyleCatalogStore(custom_dir=cat_dir, global_dir=global_dir, include_global=True)

    # Pick two real experience worlds from builtin catalog
    exp_worlds = [w for w in store.load_worlds() if SurfaceMode.EXPERIENCE in w.modes and not w.standing_exit]
    assert len(exp_worlds) >= 4
    winner_id = exp_worlds[-1].id
    loser_id = exp_worlds[0].id

    # Record baseline moonshot roll BEFORE any feedback
    moon_before = store.roll(
        SurfaceMode.EXPERIENCE,
        seed="fixed-moon-seed",
        challenger_count=2,
        source="local",
        register=CreativeRegister.MOONSHOT,
    )

    # Feed strong positive signals for winner_id and negative signals for loser_id
    for _ in range(4):
        store.record_feedback(winner_id, decision="adopt", score=5, reasons=["great-composition"])
    for _ in range(4):
        store.record_feedback(loser_id, decision="reject", score=1, reasons=["cluttered-hierarchy"])
    store.record_feedback(winner_id, decision="revise")

    usage = json.loads((global_dir / "usage.json").read_text(encoding="utf-8"))
    assert usage[winner_id]["win_count"] == 4
    assert usage[winner_id]["revise_count"] == 1
    assert usage[winner_id]["score_sum"] == 20
    assert usage[winner_id]["score_count"] == 4
    assert usage[loser_id]["reject_count"] == 4
    assert "cluttered-hierarchy" in usage[loser_id]["recent_reasons"]

    # Wide-spectrum roll boosts winner_id to lead and avoids loser_id
    ws_roll = store.roll(
        SurfaceMode.EXPERIENCE,
        seed="fixed-ws-seed",
        challenger_count=2,
        source="local",
        register=CreativeRegister.WIDE_SPECTRUM,
    )
    assert ws_roll.lead.id == winner_id
    assert loser_id != ws_roll.lead.id

    # Moonshot roll completely ignores feedback weights (identical before vs after)
    moon_after = store.roll(
        SurfaceMode.EXPERIENCE,
        seed="fixed-moon-seed",
        challenger_count=2,
        source="local",
        register=CreativeRegister.MOONSHOT,
    )
    assert moon_after.lead.id == moon_before.lead.id
    assert [w.id for w in moon_after.challengers] == [w.id for w in moon_before.challengers]

    # Anti-echo-chamber wildcard verification on _select_diverse:
    # All 3 worlds have distinct axes; w_high has high preference + high usage,
    # w_fresh has 0 preference + 0 usage. On slot 2 (wildcard), w_fresh MUST win over w_high!
    w_lead = _make_world("w-lead", "lin-a", "top-a", "light-warm")
    w_high = _make_world("w-high", "lin-b", "top-b", "dark-cool")
    w_fresh = _make_world("w-fresh", "lin-c", "top-c", "dark-warm")
    pool = [w_lead, w_high, w_fresh]
    fb = {"w-lead": 0.55, "w-high": 0.50, "w-fresh": 0.0}
    usage_map = {"w-lead": 3, "w-high": 5, "w-fresh": 0}

    # Without wildcard: slot 2 picks w-high (higher feedback weight)
    no_wc = _select_diverse(pool, 2, usage_counts=usage_map, feedback_weights=fb, reserve_wildcard=False)
    assert [w.id for w in no_wc] == ["w-lead", "w-high"]

    # With wildcard: slot 2 ignores feedback_weights and picks w-fresh (lowest use_count + full axis dispersion)
    with_wc = _select_diverse(pool, 2, usage_counts=usage_map, feedback_weights=fb, reserve_wildcard=True)
    assert [w.id for w in with_wc] == ["w-lead", "w-fresh"]
