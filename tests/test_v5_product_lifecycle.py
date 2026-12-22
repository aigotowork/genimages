"""Comprehensive tests for V5 Iterative Design Graph backend (T-54 · ADR-017)."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from genimages.cli import main as cli_main
from genimages.contracts import (
    SCHEMA_CATALOG,
    AgentProposal,
    BusinessRule,
    DomainArchitecture,
    DomainEntity,
    EntityAttribute,
    EntityRelation,
    EntityStateMachine,
    ExplorationOption,
    ExplorationTopic,
    FeatureSpace,
    FeatureSpec,
    FeedbackItem,
    FlowEdge,
    Iteration,
    JourneyStep,
    PrdEntity,
    PrdScreenSpec,
    ProductPRD,
    ProductProject,
    RevisionConflictError,
    ScreenNode,
    ScreenRole,
    StateTransition,
    UserJourney,
    get_schema_document,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import (
    ProductProjectStore,
    build_hydrated_product_project,
    sync_project_to_design_store,
)
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_lint import analyze_product_impact, lint_product_project


def _http_json(url: str, *, method: str = "GET", body: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


def test_all_10_lint_rules_and_clean_project() -> None:
    # Construct a project that intentionally triggers all 10 lint rules (LINT-001 .. LINT-010)
    proj = ProductProject(
        id="lint-demo",
        title="Lint Demo",
        feedbacks=[
            FeedbackItem(feedback_id="fb-p0", title="Critical crash", severity="p0", status="new"),  # LINT-010
        ],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-bad",
                    title="Bad Decided Topic",
                    status="decided",
                    chosen_option_id="nonexistent-opt",
                    options=[ExplorationOption(option_id="opt-a", title="Option A")],
                ),  # LINT-001
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-orphan",
                    title="Orphan MVP",
                    scope="mvp",
                    acceptance_criteria=[],
                ),  # LINT-005 + LINT-009
            ],
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="order",
                    name="Order",
                    relations=[EntityRelation(target_entity="ghost-entity", kind="1:N")],  # LINT-002
                    state_machine=EntityStateMachine(
                        initial="ghost_init",  # LINT-003
                        states=["draft", "paid"],
                        transitions=[StateTransition(from_state="draft", to_state="shipped", trigger="ship")],  # LINT-003
                    ),
                ),  # LINT-006 (untouched)
            ],
            journeys=[
                UserJourney(
                    journey_id="jrn-1",
                    title="Checkout",
                    steps=[JourneyStep(screen_id="missing-screen", action="Click pay")],  # LINT-008
                )
            ],
        ),
        nodes=[
            ScreenNode(
                screen_id="home",
                title="Home",
                role="anchor",
                implements_features=["ghost-feat"],  # LINT-004
                touches_entities=["ghost-ent"],  # LINT-004
            ),
            ScreenNode(
                screen_id="orphan-page",
                title="Orphan Page",
                role="companion",
            ),  # LINT-007 (no incoming edge)
        ],
    )
    report = lint_product_project(proj)
    rule_ids = {i["rule_id"] for i in report["issues"]}
    for idx in range(1, 11):
        assert f"LINT-{idx:03d}" in rule_ids, f"Missing LINT-{idx:03d} in {rule_ids}"
    assert report["valid"] is False
    assert report["error_count"] >= 5
    assert report["warning_count"] >= 6
    assert 0 <= report["score"] < 100

    # Now construct a completely clean project -> score == 100, valid == True, 0 issues
    clean = ProductProject(
        id="clean-demo",
        title="Clean Demo",
        feedbacks=[FeedbackItem(feedback_id="fb-1", title="Triaged", severity="p1", status="triaged")],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-1",
                    title="Nav Style",
                    status="decided",
                    chosen_option_id="opt-a",
                    options=[
                        ExplorationOption(option_id="opt-a", title="Top Rail"),
                        ExplorationOption(option_id="opt-b", title="Side Rail"),
                    ],
                )
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-1",
                    title="Core Creation",
                    scope="mvp",
                    acceptance_criteria=["Completes in < 3 steps"],
                )
            ],
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="song",
                    name="Song",
                    state_machine=EntityStateMachine(
                        initial="draft",
                        states=["draft", "ready"],
                        transitions=[StateTransition(from_state="draft", to_state="ready", trigger="render")],
                    ),
                )
            ],
            journeys=[
                UserJourney(
                    journey_id="jrn-1",
                    title="Create Song",
                    linked_feature_ids=["feat-1"],
                    steps=[JourneyStep(screen_id="home", action="Start"), JourneyStep(screen_id="studio", action="Finish")],
                )
            ],
        ),
        nodes=[
            ScreenNode(screen_id="home", title="Home", role="anchor", user_goal="Browse and start a song"),
            ScreenNode(
                screen_id="studio",
                title="Studio",
                role="companion",
                user_goal="Compose and preview song",
                states=["default", "loading", "empty", "error"],
                spec_md="# Studio\nCompose and render song.",
                implements_features=["feat-1"],
                touches_entities=["song"],
            ),
        ],
        edges=[
            FlowEdge(from_screen="home", to_screen="studio", trigger="Create"),
            FlowEdge(from_screen="studio", to_screen="home", trigger="Back"),
        ],
    )
    clean.concept.anti_goals = ["No public feed"]
    clean_report = lint_product_project(clean)
    assert clean_report["valid"] is True
    assert clean_report["score"] == 100
    assert clean_report["error_count"] == 0
    assert clean_report["warning_count"] == 0
    assert clean_report["issues"] == []


def test_impact_analysis_all_kinds_and_closed_loop() -> None:
    proj = ProductProject(id="impact-app", title="Impact App")
    it = proj.upsert_iteration({"iteration_id": "iter-v1", "title": "V1 Core"}, set_active=True)
    assert proj.active_iteration_id == "iter-v1"
    assert it.rev == 1

    fb = proj.upsert_feedback(
        {"feedback_id": "fb-01", "title": "Wizard too long", "severity": "p0", "target_ref": "screen:studio"}
    )
    topic_ref = proj.promote_feedback("fb-01", target="topic", title="Creation Flow Depth")
    assert topic_ref.startswith("topic:")
    topic_id = topic_ref.split(":", 1)[1]
    assert fb.status == "exploring"
    assert topic_ref in fb.promoted_to

    proj.upsert_exploration(
        {
            "options": [
                {"option_id": "opt-3step", "title": "3-Step Guided", "pros": ["Fast"]},
                {"option_id": "opt-5step", "title": "5-Step Deep", "cons": ["Long"]},
            ]
        },
        topic_id=topic_id,
    )
    dec = proj.decide_exploration(topic_id, "opt-3step", rationale_md="Faster completion", actor_name="Alice")
    topic = proj.get_exploration(topic_id)
    assert topic is not None
    assert topic.status == "decided"
    assert topic.chosen_option_id == "opt-3step"
    assert topic.decision_id == dec.decision_id
    assert any(d.decision_id == dec.decision_id for d in proj.decisions)

    feat = proj.upsert_feature(
        {
            "feature_id": "feat-3step",
            "title": "3-Step Creator",
            "topic_id": topic_id,
            "source_feedback_ids": ["fb-01"],
            "acceptance_criteria": ["<= 3 steps"],
        }
    )
    proj.upsert_entity({"entity_id": "song-gift", "name": "SongGift", "attributes": [{"name": "title"}]})
    proj.apply_architecture_patch(
        {
            "rules": [{"rule_id": "rule-1", "title": "Max 3 steps", "scope": "feature:feat-3step"}],
            "journeys": [
                {
                    "journey_id": "jrn-1",
                    "title": "Gift Journey",
                    "linked_feature_ids": ["feat-3step"],
                    "steps": [{"screen_id": "studio", "action": "Create"}],
                }
            ],
        }
    )
    proj.apply_flow_patch(
        {
            "nodes": [
                {
                    "screen_id": "studio",
                    "title": "Studio",
                    "role": "anchor",
                    "implements_features": ["feat-3step"],
                    "touches_entities": ["song-gift"],
                }
            ]
        }
    )

    feat_imp = analyze_product_impact(proj, f"feature:{feat.feature_id}")
    assert feat_imp["exists"] is True
    assert any(u["ref"] == f"topic:{topic_id}" for u in feat_imp["upstream"])
    assert any(u["ref"] == "feedback:fb-01" for u in feat_imp["upstream"])
    assert any(d["ref"] == "screen:studio" for d in feat_imp["downstream"])
    assert any(d["ref"] == "entity:song-gift" for d in feat_imp["downstream"])

    ent_imp = analyze_product_impact(proj, "entity:song-gift")
    assert ent_imp["exists"] is True
    assert any(d["ref"] == "screen:studio" for d in ent_imp["downstream"])
    assert any(d["ref"] == "feature:feat-3step" for d in ent_imp["downstream"])

    scr_imp = analyze_product_impact(proj, "screen:studio")
    assert scr_imp["exists"] is True
    assert any(u["ref"] == "feature:feat-3step" for u in scr_imp["upstream"])
    assert any(u["ref"] == "feedback:fb-01" for u in scr_imp["upstream"])
    assert any(d["ref"] == "entity:song-gift" for d in scr_imp["downstream"])

    fb_imp = analyze_product_impact(proj, "feedback:fb-01")
    assert fb_imp["exists"] is True
    assert any(d["ref"] == topic_ref for d in fb_imp["downstream"])

    top_imp = analyze_product_impact(proj, topic_ref)
    assert top_imp["exists"] is True
    assert any(d["ref"] == f"decision:{dec.decision_id}" for d in top_imp["downstream"])
    assert any(d["ref"] == "feature:feat-3step" for d in top_imp["downstream"])

    # Optimistic concurrency domain check
    with pytest.raises(RevisionConflictError):
        proj.upsert_feature({"title": "Should Fail"}, expected_rev=proj.rev - 1)

    # Proposal for features & architecture
    p_feat = AgentProposal(
        title="Update overview",
        target_stage="features",
        patch_type="features",
        patch_payload={"overview_md": "Updated feature overview"},
    )
    p_arch = AgentProposal(
        title="Update arch overview",
        target_stage="architecture",
        patch_type="architecture",
        patch_payload={"overview_md": "Updated arch overview"},
    )
    proj.proposals.extend([p_feat, p_arch])
    proj.apply_proposal(p_feat.proposal_id)
    proj.apply_proposal(p_arch.proposal_id)
    assert proj.feature_space.overview_md == "Updated feature overview"
    assert proj.architecture.overview_md == "Updated arch overview"


def test_legacy_migration_and_bidirectional_architecture_sync(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)

    dstore.save_prd(
        ProductPRD(
            group="LegacyV5",
            summary="Legacy app",
            entities=[PrdEntity(name="GiftOrder", fields=["id", "status"], invariants=["amount > 0"])],
            journeys=["Buyer creates gift"],
            screens=[PrdScreenSpec(screen_id="home", title="Home", route="/", role=ScreenRole.ANCHOR)],
        )
    )
    proj = pstore.get_project("legacyv5", design_store=dstore, reference_store=rstore)
    assert proj is not None
    assert len(proj.architecture.entities) == 1
    assert proj.architecture.entities[0].name == "GiftOrder"
    assert len(proj.architecture.journeys) == 1
    assert proj.architecture.journeys[0].title == "Buyer creates gift"

    # Add a new entity in V5 architecture -> sync back to DesignSystemStore PRD
    proj.upsert_entity({"entity_id": "recipient", "name": "Recipient", "attributes": [{"name": "email"}]})
    saved = pstore.save(proj)
    sync_project_to_design_store(saved, dstore)
    bundle = dstore.load_bundle("LegacyV5")
    assert bundle.prd is not None
    assert [e.name for e in bundle.prd.entities] == ["GiftOrder", "Recipient"]

    hydrated = build_hydrated_product_project(
        saved, wstore=wstore, design_store=dstore, reference_store=rstore, view="summary"
    )
    assert hydrated["view"] == "summary"
    assert "body_md" not in hydrated["concept"]
    assert "spec_md" not in hydrated["flow"]["nodes"][0]
    assert "lint" in hydrated


def test_rest_api_v5_crud_concurrency_and_views(tmp_path: Path) -> None:
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        # API discovery includes V5 routes
        code, api_doc = _http_json(f"{base}/api")
        assert code == 200
        assert "GET /api/products/<id>/lint" in api_doc["endpoints"]
        assert "POST /api/products/<id>/feedbacks/<fb_id>/promote" in api_doc["endpoints"]
        assert "POST /api/products/<id>/explorations/<topic_id>/decide" in api_doc["endpoints"]

        # Create product
        code, created = _http_json(
            f"{base}/api/products",
            method="POST",
            body={"id": "v5-app", "title": "V5 App", "concept_md": "# Long Concept Body"},
        )
        assert code == 201
        rev = created["rev"]

        # Create iteration & verify rev bump
        code, p1 = _http_json(
            f"{base}/api/products/v5-app/iterations",
            method="POST",
            body={"iteration_id": "iter-v1", "title": "V1 Launch", "set_active": True, "expected_rev": rev},
        )
        assert code == 201
        assert p1["active_iteration_id"] == "iter-v1"
        assert p1["rev"] == rev + 1

        # Optimistic concurrency conflict -> HTTP 409 Conflict with structured rev fields
        code, err = _http_json(
            f"{base}/api/products/v5-app/iterations/iter-v1",
            method="PATCH",
            body={"title": "Stale Edit", "expected_rev": rev},
        )
        assert code == 409
        assert err["code"] == "revision_conflict"
        assert err["expected_rev"] == rev
        assert err["current_rev"] == rev + 1

        # Create feedback -> promote to topic -> add options -> decide
        code, p2 = _http_json(
            f"{base}/api/products/v5-app/feedbacks",
            method="POST",
            body={"feedback_id": "fb-1", "title": "Nav unclear", "severity": "p0", "body_md": "Detailed notes"},
        )
        assert code == 201
        code, promoted = _http_json(
            f"{base}/api/products/v5-app/feedbacks/fb-1/promote",
            method="POST",
            body={"target": "topic", "title": "Navigation Architecture"},
        )
        assert code == 201
        topic_id = promoted["created_ref"].split(":", 1)[1]

        code, _ = _http_json(
            f"{base}/api/products/v5-app/explorations/{topic_id}",
            method="PATCH",
            body={
                "options": [
                    {"option_id": "opt-tabs", "title": "5-Stage Top Tabs"},
                    {"option_id": "opt-rail", "title": "Left Navigation Rail"},
                ]
            },
        )
        assert code == 200

        code, decided = _http_json(
            f"{base}/api/products/v5-app/explorations/{topic_id}/decide",
            method="POST",
            body={"option_id": "opt-tabs", "rationale_md": "Clearest mental model"},
        )
        assert code == 200
        assert decided["decision"]["status"] == "accepted"

        # Concept anti-goals + Feature + Entity + Screen causal linking
        code, _ = _http_json(
            f"{base}/api/products/v5-app/concept",
            method="PATCH",
            body={"anti_goals": ["No bloated mega-menu"]},
        )
        assert code == 200
        code, _ = _http_json(
            f"{base}/api/products/v5-app/features",
            method="POST",
            body={"feature_id": "feat-nav", "title": "Stage Nav", "scope": "mvp", "acceptance_criteria": ["1-click switch"]},
        )
        assert code == 201
        code, _ = _http_json(
            f"{base}/api/products/v5-app/entities",
            method="POST",
            body={"entity_id": "workspace", "name": "Workspace"},
        )
        assert code == 201
        code, _ = _http_json(
            f"{base}/api/products/v5-app/screens/home",
            method="PATCH",
            body={
                "user_goal": "Switch stages in one click",
                "states": ["default", "loading", "empty", "error"],
                "spec_md": "# Home\nStage navigation shell.",
                "implements_features": ["feat-nav"],
                "touches_entities": ["workspace"],
            },
        )
        assert code == 200

        # Lint & Impact REST endpoints
        code, lint_res = _http_json(f"{base}/api/products/v5-app/lint")
        assert code == 200
        assert lint_res["valid"] is True
        assert lint_res["score"] == 100

        code, impact_res = _http_json(f"{base}/api/products/v5-app/impact?ref=feature:feat-nav")
        assert code == 200
        assert impact_res["exists"] is True
        assert any(d["ref"] == "screen:home" for d in impact_res["downstream"])

        # ?view=summary & ?iteration=iter-v1
        code, summary = _http_json(f"{base}/api/products/v5-app?view=summary&iteration=iter-v1")
        assert code == 200
        assert summary["view"] == "summary"
        assert "body_md" not in summary["concept"]
        assert summary["iteration_filter"]["iteration_id"] == "iter-v1"
        assert "fb-1" in summary["iteration_filter"]["feedback_ids"]

        # Delete granular resources
        code, _ = _http_json(f"{base}/api/products/v5-app/features/feat-nav", method="DELETE")
        assert code == 200
        code, _ = _http_json(f"{base}/api/products/v5-app/entities/workspace", method="DELETE")
        assert code == 200
    finally:
        server.close()


def test_cli_parity_and_schemas(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    # Verify SCHEMA_CATALOG & get_schema_document
    for name in ("iteration", "feedback", "feature-space", "domain-architecture", "product-project"):
        assert name in SCHEMA_CATALOG
        doc = get_schema_document(name)
        assert doc["type"] == "object"
    assert "iterations" in SCHEMA_CATALOG["product-project"]["properties"]
    assert "architecture" in SCHEMA_CATALOG["product-project"]["properties"]

    d = str(tmp_path)
    assert cli_main(["product", "create", "--id", "cli-v5", "--title", "CLI V5", "--concept-md", "# Intro", "--dir", d]) == 0
    capsys.readouterr()

    assert cli_main(["product", "iteration", "cli-v5", "--add", "--iter-id", "v1", "--title", "V1", "--set-active", "--dir", d]) == 0
    out = json.loads(capsys.readouterr().out)
    assert out["active_iteration_id"] == "v1"

    assert cli_main(["product", "feedback", "cli-v5", "--add", "--feedback-id", "fb-1", "--title", "Slow load", "--severity", "p1", "--dir", d]) == 0
    capsys.readouterr()

    assert cli_main(["product", "feedback", "cli-v5", "--promote", "fb-1", "--target", "feature", "--scope", "mvp", "--dir", d]) == 0
    prom_out = json.loads(capsys.readouterr().out)
    assert prom_out["created_ref"].startswith("feature:")
    feat_id = prom_out["created_ref"].split(":", 1)[1]

    assert cli_main(["product", "entity", "cli-v5", "--add", "--entity-id", "song", "--name", "Song", "--dir", d]) == 0
    capsys.readouterr()

    assert cli_main(["product", "lint", "cli-v5", "--dir", d]) == 0
    lint_out = json.loads(capsys.readouterr().out)
    assert "score" in lint_out and "issues" in lint_out

    assert cli_main(["product", "impact", "cli-v5", "--ref", f"feature:{feat_id}", "--dir", d]) == 0
    imp_out = json.loads(capsys.readouterr().out)
    assert imp_out["exists"] is True

    assert cli_main(["product", "show", "cli-v5", "--view", "summary", "--dir", d]) == 0
    show_out = json.loads(capsys.readouterr().out)
    assert show_out["view"] == "summary"
    assert "body_md" not in show_out["concept"]
