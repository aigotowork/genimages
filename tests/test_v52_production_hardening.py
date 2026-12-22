"""T-57 Production-Grade Backend Hardening tests for V5 Product Design Workbench."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from genimages.cli import main as cli_main
from genimages.contracts import (
    BusinessRule,
    ComponentSpec,
    DomainArchitecture,
    DomainEntity,
    EntityRelation,
    ExplorationOption,
    ExplorationTopic,
    FeatureSpace,
    FeatureSpec,
    FeedbackItem,
    FlowEdge,
    Iteration,
    JourneyStep,
    ProductProject,
    RevisionConflictError,
    ScreenNode,
    UserJourney,
)
from genimages.contracts.schemas import COLLAB_SCHEMA
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import (
    ProductProjectStore,
    build_hydrated_product_project,
)
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_lint import analyze_product_impact, lint_product_project
from genimages.suite.product_service import ProductService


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


def test_transactional_mutate_lock_hashes_and_structured_409(tmp_path: Path) -> None:
    pstore = ProductProjectStore(tmp_path)
    proj = pstore.create_project(title="Lock Demo", project_id="lock-demo")
    assert proj.rev == 1

    # Concurrent mutations through mutate() serialize cleanly via flock and never lose updates
    errors: list[Exception] = []

    def _worker(idx: int) -> None:
        try:
            pstore.mutate(
                "lock-demo",
                lambda p: p.upsert_feature({"feature_id": f"feat-{idx}", "title": f"Feature {idx}"}),
            )
        except Exception as exc:  # noqa: BLE001
            errors.append(exc)

    threads = [threading.Thread(target=_worker, args=(i,)) for i in range(6)]
    for t in threads:
        t.start()
    for t in threads:
        t.join()
    assert errors == []
    reloaded = pstore.load_raw("lock-demo")
    assert reloaded is not None
    assert len(reloaded.feature_space.features) == 6
    assert reloaded.rev == 7
    # FeatureSpec.content_hash is refreshed during mutate/save
    for f in reloaded.feature_space.features:
        assert f.content_hash == f.compute_hash()

    # RevisionConflictError exposes expected_rev & current_rev
    with pytest.raises(RevisionConflictError) as ei:
        pstore.mutate("lock-demo", lambda p: p.apply_meta_patch({"tagline": "x"}), expected_rev=2)
    assert ei.value.expected_rev == 2
    assert ei.value.current_rev == 7

    # Server returns HTTP 409 with structured expected_rev & current_rev
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        code, err = _http_json(
            f"{base}/api/products/lock-demo/meta",
            method="PATCH",
            body={"tagline": "stale", "expected_rev": 3},
        )
        assert code == 409
        assert err["code"] == "revision_conflict"
        assert err["expected_rev"] == 3
        assert err["current_rev"] == 7
    finally:
        server.close()


def test_cascade_referential_integrity_all_6_deletes_zero_lint_errors() -> None:
    proj = ProductProject(
        id="cascade-demo",
        title="Cascade Demo",
        active_iteration_id="iter-1",
        iterations=[Iteration(iteration_id="iter-1", title="V1")],
        feedbacks=[
            FeedbackItem(
                feedback_id="fb-1",
                title="Slow flow",
                status="planned",
                iteration_id="iter-1",
                promoted_to=["topic:top-1", "feature:feat-1"],
            )
        ],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-1",
                    title="Nav Style",
                    status="decided",
                    chosen_option_id="opt-a",
                    iteration_id="iter-1",
                    source_feedback_ids=["fb-1"],
                    options=[ExplorationOption(option_id="opt-a", title="Top Rail")],
                )
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-1",
                    title="Core Creation",
                    scope="mvp",
                    iteration_id="iter-1",
                    topic_id="top-1",
                    source_feedback_ids=["fb-1"],
                    acceptance_criteria=["Works fast"],
                )
            ],
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="ent-a",
                    name="EntityA",
                    relations=[EntityRelation(target_entity="ent-b", kind="1:N")],
                ),
                DomainEntity(entity_id="ent-b", name="EntityB"),
            ],
            rules=[
                BusinessRule(
                    rule_id="rule-1",
                    title="Must link",
                    linked_refs=["feature:feat-1", "entity:ent-b"],
                )
            ],
            journeys=[
                UserJourney(
                    journey_id="jrn-1",
                    title="Main Journey",
                    linked_feature_ids=["feat-1"],
                    steps=[
                        JourneyStep(screen_id="home", action="Open"),
                        JourneyStep(screen_id="studio", action="Create"),
                    ],
                )
            ],
        ),
        nodes=[
            ScreenNode(screen_id="home", title="Home", role="anchor", touches_entities=["ent-a"]),
            ScreenNode(
                screen_id="studio",
                title="Studio",
                role="companion",
                implements_features=["feat-1"],
                touches_entities=["ent-b"],
            ),
        ],
        edges=[FlowEdge(edge_id="e1", from_screen="home", to_screen="studio", trigger="Go")],
        components=[
            ComponentSpec(component_id="cmp-1", name="Card", used_by_screens=["home", "studio"])
        ],
    )
    assert lint_product_project(proj)["error_count"] == 0

    # 1. delete_iteration
    proj.delete_iteration("iter-1")
    assert proj.active_iteration_id == ""
    assert proj.feedbacks[0].iteration_id == ""
    assert proj.feature_space.topics[0].iteration_id == ""
    assert proj.feature_space.features[0].iteration_id == ""
    assert lint_product_project(proj)["error_count"] == 0

    # 2. delete_feedback
    proj.delete_feedback("fb-1")
    assert proj.feature_space.topics[0].source_feedback_ids == []
    assert proj.feature_space.features[0].source_feedback_ids == []
    assert lint_product_project(proj)["error_count"] == 0

    # 3. delete_exploration
    proj.upsert_feedback({"feedback_id": "fb-2", "title": "Another", "status": "triaged", "promoted_to": ["topic:top-1", "feature:feat-1"]})
    proj.delete_exploration("top-1")
    assert proj.feature_space.features[0].topic_id == ""
    assert "topic:top-1" not in proj.get_feedback("fb-2").promoted_to
    assert lint_product_project(proj)["error_count"] == 0

    # 4. delete_feature
    proj.delete_feature("feat-1")
    assert proj.get_node("studio").implements_features == []
    assert proj.architecture.journeys[0].linked_feature_ids == []
    assert "feature:feat-1" not in proj.get_feedback("fb-2").promoted_to
    assert "feature:feat-1" not in proj.architecture.rules[0].linked_refs
    assert lint_product_project(proj)["error_count"] == 0

    # 5. delete_entity
    proj.delete_entity("ent-b")
    assert proj.get_node("studio").touches_entities == []
    assert proj.get_entity("ent-a").relations == []
    assert "entity:ent-b" not in proj.architecture.rules[0].linked_refs
    assert lint_product_project(proj)["error_count"] == 0

    # 6. delete_screen & apply_flow_patch(remove_node_id=...)
    proj.delete_screen("studio")
    assert proj.get_node("studio") is None
    assert proj.edges == []
    assert [s.screen_id for s in proj.architecture.journeys[0].steps] == ["home"]
    assert proj.components[0].used_by_screens == ["home"]
    assert lint_product_project(proj)["error_count"] == 0

    # Also verify apply_flow_patch(remove_node_id=...) cascades identically
    proj.upsert_screen({"screen_id": "detail", "title": "Detail", "role": "companion"})
    proj.architecture.journeys[0].steps.append(JourneyStep(screen_id="detail", action="View"))
    proj.components[0].used_by_screens.append("detail")
    proj.apply_flow_patch({"remove_node_id": "detail"})
    assert [s.screen_id for s in proj.architecture.journeys[0].steps] == ["home"]
    assert proj.components[0].used_by_screens == ["home"]
    assert lint_product_project(proj)["error_count"] == 0

    # active_iteration_id validation in apply_meta_patch
    with pytest.raises(ValueError, match="active_iteration_id"):
        proj.apply_meta_patch({"active_iteration_id": "nonexistent-iter"})


def test_summary_view_slim_sections_and_iteration_filtering(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    svc = ProductService(pstore, wstore, dstore, rstore)

    proj = svc.create_project(
        title="Songkeep-Like Heavy",
        project_id="heavy-app",
        concept_md="# Concept\n" + ("Long markdown narrative. " * 400),
    )
    svc.upsert_iteration("heavy-app", {"iteration_id": "iter-1", "title": "V1"}, set_active=True)
    svc.upsert_iteration("heavy-app", {"iteration_id": "iter-2", "title": "V2"})
    svc.upsert_feedback("heavy-app", {"feedback_id": "fb-v1", "title": "V1 FB", "iteration_id": "iter-1", "body_md": "x" * 5000})
    svc.upsert_feedback("heavy-app", {"feedback_id": "fb-v2", "title": "V2 FB", "iteration_id": "iter-2"})
    svc.upsert_exploration("heavy-app", {"topic_id": "top-v1", "title": "T1", "iteration_id": "iter-1", "problem_md": "y" * 5000})
    svc.upsert_exploration("heavy-app", {"topic_id": "top-v2", "title": "T2", "iteration_id": "iter-2"})
    svc.upsert_feature("heavy-app", {"feature_id": "feat-v1", "title": "F1", "iteration_id": "iter-1", "description_md": "z" * 5000})
    svc.upsert_feature("heavy-app", {"feature_id": "feat-v2", "title": "F2", "iteration_id": "iter-2"})
    svc.patch_screen("heavy-app", "home", {"spec_md": "s" * 6000})

    # Verify stage_progress.architecture is True when nodes exist even without entities
    full_payload = svc.show("heavy-app", view="full")
    assert full_payload["stage_progress"]["architecture"] is True

    # Summary view must be genuinely slim (< 15 KB) and omit redundant/heavy keys
    summary = svc.show("heavy-app", view="summary")
    summary_bytes = len(json.dumps(summary, ensure_ascii=False).encode("utf-8"))
    assert summary_bytes < 15_000, f"summary too large: {summary_bytes} bytes"
    assert "entities" not in summary
    assert "journeys" not in summary
    assert "assets" not in summary
    assert "baseline_regions" not in summary
    assert "assets_count" in summary
    assert "baseline_regions_count" in summary
    assert "findings" not in summary["flow"]["nodes"][0]["screen_audit"]
    assert "spec_md" not in summary["flow"]["nodes"][0]

    # Iteration filter actually filters feedbacks, topics, features
    iter1 = svc.show("heavy-app", view="summary", iteration="iter-1")
    assert [f["feedback_id"] for f in iter1["feedbacks"]] == ["fb-v1"]
    assert [t["topic_id"] for t in iter1["feature_space"]["topics"]] == ["top-v1"]
    assert [f["feature_id"] for f in iter1["feature_space"]["features"]] == ["feat-v1"]
    assert iter1["iteration_filter"]["iteration_id"] == "iter-1"

    # Sections slicing returns only requested slices + envelope
    sliced = svc.show("heavy-app", view="summary", sections="concept,features")
    assert sliced["sections"] == ["concept", "features"]
    assert "concept" in sliced
    assert "feature_space" in sliced
    assert "architecture" not in sliced
    assert "flow" not in sliced
    assert "collab" not in sliced

    # PATCH /meta syncs to DesignSystemStore when visual_group is set
    svc.patch_meta("heavy-app", {"visual_group": "HeavyVisual"})
    bundle = dstore.load_bundle("HeavyVisual")
    assert bundle.prd is not None
    assert any(s.screen_id == "home" for s in bundle.prd.screens)


def test_atomic_rest_and_cli_parity_and_collab_revs(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    # Schema & API discovery checks
    target_ref_desc = COLLAB_SCHEMA["properties"]["threads"]["items"]["properties"]["target_ref"]["description"]
    assert "feature:<id>" in target_ref_desc
    assert "entity:<id>" in target_ref_desc

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        code, api_doc = _http_json(f"{base}/api")
        assert code == 200
        # Deduplicated catalog endpoint & new atomic routes registered
        catalog_eps = [e for e in api_doc["endpoints"] if "/api/resources/catalog" in e]
        assert len(catalog_eps) == 1
        for ep in (
            "POST /api/products/<id>/screens",
            "DELETE /api/products/<id>/screens/<screen_id>",
            "POST /api/products/<id>/rules",
            "PATCH /api/products/<id>/rules/<rule_id>",
            "DELETE /api/products/<id>/rules/<rule_id>",
            "POST /api/products/<id>/journeys",
            "PATCH /api/products/<id>/journeys/<journey_id>",
            "DELETE /api/products/<id>/journeys/<journey_id>",
        ):
            assert ep in api_doc["endpoints"], f"Missing {ep}"

        # REST atomic screens / rules / journeys / decide with actor_kind=agent
        code, p = _http_json(f"{base}/api/products", method="POST", body={"id": "rest-p", "title": "REST P"})
        assert code == 201
        code, p = _http_json(
            f"{base}/api/products/rest-p/screens",
            method="POST",
            body={"screen_id": "editor", "title": "Editor", "route": "/editor"},
        )
        assert code == 201
        assert any(n["screen_id"] == "editor" for n in p["flow"]["nodes"])

        code, p = _http_json(
            f"{base}/api/products/rest-p/rules",
            method="POST",
            body={"rule_id": "r-1", "title": "Rule One", "severity": "must"},
        )
        assert code == 201
        code, p = _http_json(
            f"{base}/api/products/rest-p/rules/r-1",
            method="PATCH",
            body={"title": "Rule One Updated"},
        )
        assert code == 200
        assert p["architecture"]["rules"][0]["title"] == "Rule One Updated"

        code, p = _http_json(
            f"{base}/api/products/rest-p/journeys",
            method="POST",
            body={"journey_id": "j-1", "title": "Journey One", "steps": [{"screen_id": "editor", "action": "Edit"}]},
        )
        assert code == 201
        code, p = _http_json(
            f"{base}/api/products/rest-p/journeys/j-1",
            method="PATCH",
            body={"goal": "Ship fast"},
        )
        assert code == 200
        assert p["architecture"]["journeys"][0]["goal"] == "Ship fast"

        # Feedback impact resolves human-readable titles
        _http_json(
            f"{base}/api/products/rest-p/feedbacks",
            method="POST",
            body={"feedback_id": "fb-1", "title": "Editor lag", "target_ref": "screen:editor"},
        )
        code, imp = _http_json(f"{base}/api/products/rest-p/impact?ref=feedback:fb-1")
        assert code == 200
        assert any(u["label"] == "Editor" for u in imp["upstream"])

        # Explore decide with actor_kind=agent
        _http_json(
            f"{base}/api/products/rest-p/explorations",
            method="POST",
            body={"topic_id": "top-1", "title": "Theme", "options": [{"option_id": "opt-1", "title": "Light"}]},
        )
        code, decided = _http_json(
            f"{base}/api/products/rest-p/explorations/top-1/decide",
            method="POST",
            body={"option_id": "opt-1", "actor_name": "DesignBot", "actor_kind": "agent"},
        )
        assert code == 200
        assert decided["decision"]["created_by"] == {"kind": "agent", "name": "DesignBot"}

        # REST DELETE atomic screens / rules / journeys
        code, p = _http_json(f"{base}/api/products/rest-p/screens/editor", method="DELETE")
        assert code == 200
        assert all(n["screen_id"] != "editor" for n in p["flow"]["nodes"])
        code, p = _http_json(f"{base}/api/products/rest-p/rules/r-1", method="DELETE")
        assert code == 200
        assert p["architecture"]["rules"] == []
        code, p = _http_json(f"{base}/api/products/rest-p/journeys/j-1", method="DELETE")
        assert code == 200
        assert p["architecture"]["journeys"] == []
    finally:
        server.close()

    # CLI parity: create, screen, rule, journey, explore --update & --decide --actor-kind agent, feature --topic-id/--source-feedback-id, thread/decision/proposal rev + --expected-rev conflict JSON, delete
    d = str(tmp_path)
    assert cli_main(["product", "create", "--id", "cli-h", "--title", "CLI Hard", "--dir", d]) == 0
    created = json.loads(capsys.readouterr().out)
    rev = created["rev"]

    assert cli_main(["product", "screen", "cli-h", "--add", "--screen-id", "dash", "--title", "Dashboard", "--route", "/dash", "--expected-rev", str(rev), "--dir", d]) == 0
    out = json.loads(capsys.readouterr().out)
    rev = out["rev"]
    assert out["screen"]["screen_id"] == "dash"

    assert cli_main(["product", "rule", "cli-h", "--add", "--rule-id", "r-1", "--title", "No empty", "--expected-rev", str(rev), "--dir", d]) == 0
    out = json.loads(capsys.readouterr().out)
    rev = out["rev"]
    assert out["rule"]["rule_id"] == "r-1"

    assert cli_main(["product", "journey", "cli-h", "--add", "--journey-id", "j-1", "--title", "Onboard", "--expected-rev", str(rev), "--dir", d]) == 0
    out = json.loads(capsys.readouterr().out)
    rev = out["rev"]
    assert out["journey"]["journey_id"] == "j-1"

    assert cli_main(["product", "explore", "cli-h", "--add", "--topic-id", "top-x", "--title", "Init", "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "explore", "cli-h", "--update", "top-x", "--json", '{"options":[{"option_id":"opt-a","title":"Alpha"}]}', "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "explore", "cli-h", "--decide", "top-x", "--option", "opt-a", "--actor", "AgentX", "--actor-kind", "agent", "--dir", d]) == 0
    dec_out = json.loads(capsys.readouterr().out)
    assert dec_out["decision"]["created_by"] == {"kind": "agent", "name": "AgentX"}

    assert cli_main(["product", "feedback", "cli-h", "--add", "--feedback-id", "fb-x", "--title", "FB X", "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "feature", "cli-h", "--add", "--feature-id", "feat-x", "--title", "Feat X", "--topic-id", "top-x", "--source-feedback-id", "fb-x", "--dir", d]) == 0
    feat_out = json.loads(capsys.readouterr().out)
    assert feat_out["feature"]["topic_id"] == "top-x"
    assert feat_out["feature"]["source_feedback_ids"] == ["fb-x"]
    rev = feat_out["rev"]

    # thread / decision / proposal all return rev and enforce --expected-rev
    assert cli_main(["product", "thread", "cli-h", "--add", "--title", "T1", "--body", "Hello", "--expected-rev", str(rev), "--dir", d]) == 0
    thr_out = json.loads(capsys.readouterr().out)
    assert thr_out["rev"] == rev + 1
    rev = thr_out["rev"]

    assert cli_main(["product", "decision", "cli-h", "--add", "--title", "D1", "--expected-rev", str(rev), "--dir", d]) == 0
    d_out = json.loads(capsys.readouterr().out)
    assert d_out["rev"] == rev + 1
    rev = d_out["rev"]

    assert cli_main(["product", "proposal", "cli-h", "--add", "--title", "P1", "--patch-type", "meta", "--json", '{"tagline":"New Tag"}', "--expected-rev", str(rev), "--dir", d]) == 0
    p_out = json.loads(capsys.readouterr().out)
    assert p_out["rev"] == rev + 1
    pid = p_out["proposal"]["proposal_id"]
    rev = p_out["rev"]

    # Stale expected-rev -> exit 1 with structured JSON on stdout
    assert cli_main(["product", "proposal", "cli-h", "--apply", pid, "--expected-rev", "1", "--dir", d]) == 1
    err_out = json.loads(capsys.readouterr().out)
    assert err_out["code"] == "revision_conflict"
    assert err_out["expected_rev"] == 1
    assert err_out["current_rev"] == rev

    assert cli_main(["product", "proposal", "cli-h", "--apply", pid, "--expected-rev", str(rev), "--dir", d]) == 0
    app_out = json.loads(capsys.readouterr().out)
    assert app_out["rev"] == rev + 1

    # CLI --sections and delete
    assert cli_main(["product", "show", "cli-h", "--view", "summary", "--sections", "concept,collab", "--dir", d]) == 0
    s_out = json.loads(capsys.readouterr().out)
    assert s_out["sections"] == ["concept", "collab"]
    assert "flow" not in s_out

    assert cli_main(["product", "screen", "cli-h", "--delete", "dash", "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "rule", "cli-h", "--delete", "r-1", "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "journey", "cli-h", "--delete", "j-1", "--dir", d]) == 0
    capsys.readouterr()
    assert cli_main(["product", "delete", "cli-h", "--dir", d]) == 0
    del_out = json.loads(capsys.readouterr().out)
    assert del_out == {"deleted": "cli-h"}
