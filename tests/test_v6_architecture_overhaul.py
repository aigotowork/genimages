"""T-59 (ADR-018 Wave A) tests: Directory-Backed Aggregate, TypedRef/DesignLink, ResourceProviderRegistry, and 3 Intent-Level Agent Primitives."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path
from typing import Any

import pytest

from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts import (
    ChangeSet,
    ChangeSetOp,
    ComponentSpec,
    ConceptSpace,
    DesignDecision,
    DesignLink,
    DomainArchitecture,
    DomainEntity,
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
    ProductProject,
    RevisionConflictError,
    ScreenNode,
    StateTransition,
    TypedRef,
    UserJourney,
    WireframeBlock,
    derive_design_links,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_lint import lint_product_project
from genimages.suite.product_service import ProductService
from genimages.suite.resource_providers import ResourceProviderRegistry, build_default_resource_registry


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


def _build_songkeep_scale_project(project_id: str = "songkeep-v6") -> ProductProject:
    screens = [
        ScreenNode(
            screen_id="home",
            title="首页入口",
            route="/",
            role="anchor",
            summary="暗房唱片机与赠歌开场",
            user_goal="3 秒内感受暗房仪式感并进入赠歌创作",
            states=["default", "loading", "empty", "error"],
            spec_md="# 首页规约\n\n- 保持克制的暗房仪式感\n- 3 秒内触发试听与赠歌",
            implements_features=["feat-gift-play", "feat-create-gift"],
            touches_entities=["song-gift"],
        ),
        ScreenNode(
            screen_id="compose",
            title="创作赠歌页",
            route="/compose",
            role="companion",
            summary="写下歌词、选择唱片封套并封缄",
            user_goal="完成歌词创作、选封套与火漆封缄",
            states=["default", "loading", "error"],
            spec_md="# 创作页规约\n\n- 支持试听与火漆封缄预览\n- 自动保存草稿",
            implements_features=["feat-create-gift", "feat-wax-seal"],
            touches_entities=["song-gift", "wax-seal"],
        ),
        ScreenNode(
            screen_id="unwrap",
            title="拆封听歌页",
            route="/gift/:id",
            role="companion",
            summary="收礼人撕开火漆并聆听定制歌曲",
            user_goal="收礼人无摩擦撕开火漆信封并完整听歌",
            states=["default", "loading", "error"],
            spec_md="# 拆封页规约\n\n- 先展示火漆信封再展开唱片动画",
            implements_features=["feat-gift-play", "feat-wax-seal"],
            touches_entities=["song-gift", "wax-seal"],
        ),
    ]
    for idx in range(4, 9):
        screens.append(
            ScreenNode(
                screen_id=f"sub-{idx}",
                title=f"辅助页 {idx}",
                route=f"/sub-{idx}",
                role="companion",
                summary=f"辅助视图 {idx}",
                user_goal=f"查看辅助视图 {idx} 并返回首页",
                spec_md=f"# 辅助页 {idx}\n\n" + ("详细交互说明与微文案约束。" * 15),
            )
        )
    edges = [
        FlowEdge(edge_id="e-home-compose", from_screen="home", to_screen="compose", trigger="点击开始创作", kind="primary"),
        FlowEdge(edge_id="e-compose-unwrap", from_screen="compose", to_screen="unwrap", trigger="生成分享链接", kind="primary"),
        FlowEdge(edge_id="e-unwrap-home", from_screen="unwrap", to_screen="home", trigger="返回首页", kind="branch"),
    ] + [
        FlowEdge(edge_id=f"e-home-sub-{idx}", from_screen="home", to_screen=f"sub-{idx}", trigger="入口", kind="branch")
        for idx in range(4, 9)
    ] + [
        FlowEdge(edge_id=f"e-sub-{idx}-home", from_screen=f"sub-{idx}", to_screen="home", trigger="返回首页", kind="branch")
        for idx in range(4, 9)
    ]
    return ProductProject(
        id=project_id,
        title="Songkeep 留声信笺",
        tagline="把一首定制的歌封进火漆信封送给重要的人",
        active_iteration_id="iter-v1",
        iterations=[
            Iteration(iteration_id="iter-v1", title="V1 核心赠歌闭环", status="active", goal_md="跑通创作 -> 封缄 -> 拆封听歌"),
        ],
        feedbacks=[
            FeedbackItem(
                feedback_id="fb-1",
                title="拆封页首屏节奏偏慢",
                severity="p1",
                status="exploring",
                target_ref="screen:unwrap",
                promoted_to=["topic:top-unwrap"],
                body_md="用户反馈拆封动画超过 2.5s 会流失。",
            )
        ],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-unwrap",
                    title="拆封动画时长与交互形式",
                    status="decided",
                    chosen_option_id="opt-tap",
                    decision_id="dec-1",
                    source_feedback_ids=["fb-1"],
                    options=[
                        ExplorationOption(option_id="opt-tap", title="单击破封 0.8s"),
                        ExplorationOption(option_id="opt-drag", title="长按撕开 1.8s"),
                    ],
                )
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-gift-play",
                    title="唱片试听与拆封播放",
                    scope="mvp",
                    priority="p0",
                    acceptance_criteria=["点击播放 300ms 内出声"],
                ),
                FeatureSpec(
                    feature_id="feat-create-gift",
                    title="定制歌词与封套创作",
                    scope="mvp",
                    priority="p0",
                    acceptance_criteria=["草稿自动保存不丢失"],
                ),
                FeatureSpec(
                    feature_id="feat-wax-seal",
                    title="火漆封缄与拆封仪式",
                    scope="mvp",
                    priority="p1",
                    topic_id="top-unwrap",
                    acceptance_criteria=["破封动画 <= 800ms"],
                ),
            ],
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="song-gift",
                    name="SongGift",
                    summary="一封可分享的音乐礼物",
                    relations=[EntityRelation(target_entity="wax-seal", kind="owns", label="封缄印章")],
                    state_machine=EntityStateMachine(
                        states=["draft", "sealed", "unwrapped"],
                        initial="draft",
                        transitions=[
                            StateTransition(from_state="draft", to_state="sealed", trigger="seal"),
                            StateTransition(from_state="sealed", to_state="unwrapped", trigger="open"),
                        ],
                    ),
                ),
                DomainEntity(entity_id="wax-seal", name="WaxSeal", summary="火漆印章样式与落款"),
            ]
        ),
        concept=ConceptSpace(anti_goals=["不做公开社交信息流"]),
        nodes=screens,
        edges=edges,
        components=[ComponentSpec(component_id="vinyl-player", name="VinylPlayer", used_by_screens=["home", "unwrap"])],
        decisions=[
            DesignDecision(
                decision_id="dec-1",
                title="拍板：拆封交互采用单击破封 0.8s",
                status="accepted",
                rationale_md="兼顾仪式感与首屏响应速度",
                affected_refs=["topic:top-unwrap", "screen:unwrap"],
            )
        ],
    )


def test_directory_backed_aggregate_persistence(tmp_path: Path) -> None:
    pstore = ProductProjectStore(tmp_path)

    # 1. Persist directly as a Git-native directory aggregate (no single-file JSON)
    proj = _build_songkeep_scale_project("songkeep-dir")
    proj.concept.body_md = "# Songkeep Brief\n\nHuman-readable Markdown!"
    pstore.save(proj)

    pdir = tmp_path / "_products" / "songkeep-dir"
    assert not (tmp_path / "_products" / "songkeep-dir.json").exists()
    assert (pdir / "meta.json").is_file()
    assert (pdir / "brief.md").is_file()
    assert (pdir / "graph.json").is_file()
    assert (pdir / "stream.json").is_file()
    assert (pdir / "screens" / "home.md").is_file()
    assert (pdir / "screens" / "compose.md").is_file()

    # brief.md and screens/*.md contain raw unescaped Markdown; meta.json & graph.json strip them
    assert (pdir / "brief.md").read_text(encoding="utf-8") == "# Songkeep Brief\n\nHuman-readable Markdown!"
    assert (pdir / "screens" / "home.md").read_text(encoding="utf-8").startswith("# 首页规约")
    meta_json = json.loads((pdir / "meta.json").read_text(encoding="utf-8"))
    assert "body_md" not in meta_json["concept"]
    graph_json = json.loads((pdir / "graph.json").read_text(encoding="utf-8"))
    assert all("spec_md" not in n for n in graph_json["nodes"])
    assert len(graph_json["links"]) > 0

    # Round-trip reload restores body_md and spec_md intact
    reloaded = pstore.load_raw("songkeep-dir")
    assert reloaded is not None
    assert reloaded.concept.body_md == "# Songkeep Brief\n\nHuman-readable Markdown!"
    home = reloaded.get_node("home")
    assert home is not None and home.spec_md.startswith("# 首页规约")

    # Stray top-level legacy .json files are ignored (directory-backed aggregate is the sole format)
    stray_file = tmp_path / "_products" / "stray-legacy.json"
    stray_file.write_text(json.dumps(proj.to_dict(), ensure_ascii=False), encoding="utf-8")
    assert pstore.load_raw("stray-legacy") is None
    assert [p.id for p in pstore.list_projects()] == ["songkeep-dir"]

    # Deleting a screen removes its stale screens/<sid>.md file
    pstore.mutate("songkeep-dir", lambda p: p.delete_screen("compose"))
    assert not (pdir / "screens" / "compose.md").exists()
    assert (pdir / "screens" / "home.md").exists()

    # delete removes directory and lock file cleanly
    assert pstore.delete("songkeep-dir") is True
    assert not pdir.exists()
    assert not (tmp_path / "_products" / ".songkeep-dir.lock").exists()
    assert pstore.load_raw("songkeep-dir") is None


def test_typed_ref_and_design_links_derivation() -> None:
    ref = TypedRef.parse("screen:home#spec")
    assert ref == TypedRef(kind="screen", id="home", fragment="spec")
    assert ref.to_str() == "screen:home#spec"
    assert TypedRef.parse("brief").to_str() == "brief"

    proj = _build_songkeep_scale_project()
    links = derive_design_links(proj)
    triples = {(l.from_ref, l.to_ref, l.relation) for l in links}
    # Deduplicated & canonical cross-layer links
    assert len(links) == len(triples)
    assert ("feedback:fb-1", "topic:top-unwrap", "promoted_to") in triples
    assert ("topic:top-unwrap", "decision:dec-1", "decided_by") in triples
    assert ("feature:feat-gift-play", "screen:home", "implemented_by") in triples
    assert ("screen:home", "entity:song-gift", "touches_entity") in triples
    assert ("entity:song-gift", "entity:wax-seal", "relates_to:owns") in triples
    assert ("screen:home", "screen:compose", "flow:primary") in triples
    assert ("screen:home", "component:vinyl-player", "uses_component") in triples


def test_resource_provider_registry_and_custom_plugin(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    registry = build_default_resource_registry(wstore=wstore, reference_store=rstore, catalog_store=cstore)
    assert set(registry.list_providers()) == {"references", "catalog", "genimages", "components"}

    class LiveSnapshotProvider:
        provider_id = "snapshots"

        def list_items(self, q: str = "") -> list[dict[str, Any]]:
            return [
                {
                    "provider": "snapshots",
                    "kind": "webpage_snapshot",
                    "resource_id": "snap-home-1",
                    "title": "Songkeep Live Home Snapshot",
                    "subtitle": "http://localhost:3000/",
                    "url": "http://localhost:3000/",
                    "image_url": "",
                    "tags": ["live", "songkeep"],
                    "note": "captured at 1440x900",
                }
            ]

    registry.register(LiveSnapshotProvider())
    res = registry.query(provider="snapshots", q="songkeep")
    assert res["total"] == 1
    assert res["items"][0]["resource_id"] == "snap-home-1"

    # Empty query across custom registry
    empty_reg = ResourceProviderRegistry()
    assert empty_reg.query() == {"total": 0, "limit": 60, "offset": 0, "items": []}


def test_intent_primitives_context_propose_verify_and_rest_cli_parity(
    tmp_path: Path, capsys: pytest.CaptureFixture[str]
) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)

    proj = _build_songkeep_scale_project("songkeep")
    proj.concept.body_md = "# Songkeep 产品说明书\n\n用一首歌封缄记忆。"
    proj.concept.vision = "让每份心意都能被听见"
    pstore.save(proj)

    # 1. Context payload size (<8 KB across all focus modes)
    for focus in ("", "brief", "screen:home", "feature:feat-gift-play", "entity:song-gift"):
        ctx = svc.get_focused_context("songkeep", focus=focus)
        encoded_bytes = len(json.dumps(ctx, ensure_ascii=False).encode("utf-8"))
        assert encoded_bytes < 8192, f"focus={focus!r} payload too large: {encoded_bytes} bytes"
        assert ctx["id"] == "songkeep"
        assert len(ctx["locked_decisions"]) == 1

    ctx_screen = svc.get_focused_context("songkeep", focus="screen:home")
    assert ctx_screen["focus_data"]["screen_id"] == "home"
    assert len(ctx_screen["focus_data"]["implements_features"]) == 2
    assert ctx_screen["focus_data"]["touches_entities"][0]["state_machine"]["initial"] == "draft"

    # 2. ChangeSet propose (apply=False) -> human apply_proposal executes all ops atomically
    cs = ChangeSet.from_dict(
        {
            "title": "新增收藏夹功能与页面",
            "rationale_md": "补齐复听留存闭环",
            "ops": [
                {
                    "op": "upsert_feature",
                    "data": {
                        "feature_id": "feat-vault",
                        "title": "唱片收藏架",
                        "scope": "mvp",
                        "acceptance_criteria": ["支持按日期浏览已收到的歌"],
                    },
                },
                {
                    "op": "upsert_screen",
                    "data": {
                        "screen_id": "vault",
                        "title": "收藏架",
                        "route": "/vault",
                        "role": "companion",
                        "user_goal": "回听并管理全部收到的声音唱片",
                        "states": ["default", "loading", "empty", "error"],
                        "spec_md": "# 收藏架规约\n\n展示全部收到的唱片。",
                    },
                },
                {
                    "op": "link_screen",
                    "data": {
                        "screen_id": "vault",
                        "implements_features": ["feat-vault"],
                        "touches_entities": ["song-gift"],
                    },
                },
                {
                    "op": "upsert_edge",
                    "data": {"from_screen": "home", "to_screen": "vault", "trigger": "进入收藏架", "kind": "primary"},
                },
                {
                    "op": "upsert_edge",
                    "data": {"from_screen": "vault", "to_screen": "home", "trigger": "返回首页", "kind": "branch"},
                },
            ],
        }
    )
    proposed = svc.propose_changeset(
        "songkeep",
        cs.title,
        cs.rationale_md,
        [o.to_dict() for o in cs.ops],
        apply=False,
    )
    assert proposed["applied"] is False
    assert proposed["proposal"]["patch_type"] == "changeset"
    assert proposed["lint_after"]["error_count"] == 0
    # Not yet mutated on disk
    assert pstore.load_raw("songkeep").get_node("vault") is None

    # Human adopts the proposal
    pid_prop = proposed["proposal"]["proposal_id"]
    saved_after, applied_prop = svc.apply_proposal("songkeep", pid_prop)
    assert applied_prop.status == "applied"
    assert saved_after.get_node("vault") is not None
    assert "feat-vault" in saved_after.get_node("vault").implements_features
    assert (tmp_path / "_products" / "songkeep" / "screens" / "vault.md").is_file()

    # 3. ChangeSet direct apply=True with expected_rev conflict guard
    with pytest.raises(RevisionConflictError):
        svc.propose_changeset(
            "songkeep",
            "Stale update",
            "",
            [{"op": "set_brief", "data": {"vision": "stale"}}],
            apply=True,
            expected_rev=1,
        )

    applied_direct = svc.propose_changeset(
        "songkeep",
        "更新愿景",
        "细化愿景文案",
        [{"op": "set_brief", "data": {"vision": "把每段重要关系写成一首歌"}}],
        apply=True,
        expected_rev=saved_after.rev,
    )
    assert applied_direct["applied"] is True
    assert applied_direct["rev"] == saved_after.rev + 1
    assert applied_direct["product"]["concept"]["vision"] == "把每段重要关系写成一首歌"

    # 4. Unified verify gate
    ver = svc.verify_project("songkeep")
    assert ver["passed"] is True
    assert ver["gate_status"] == "ready"
    assert ver["structural"]["error_count"] == 0
    assert ver["runtime"]["hard_defect_count"] == 0

    # 5. REST + CLI parity
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        code, api_idx = _http_json(f"{base}/api")
        assert code == 200
        assert any("/context" in ep for ep in api_idx["endpoints"])
        assert any("/changeset" in ep for ep in api_idx["endpoints"])
        assert any("/verify" in ep for ep in api_idx["endpoints"])

        code, ctx_http = _http_json(f"{base}/api/products/songkeep/context?focus=brief")
        assert code == 200
        assert ctx_http["focus"] == "brief"

        code, ver_http = _http_json(f"{base}/api/products/songkeep/verify")
        assert code == 200
        assert ver_http["passed"] is True

        code, conflict = _http_json(
            f"{base}/api/products/songkeep/changeset",
            method="POST",
            body={
                "title": "Conflict",
                "ops": [{"op": "set_brief", "data": {"vision": "x"}}],
                "apply": True,
                "expected_rev": 1,
            },
        )
        assert code == 409
        assert conflict["code"] == "revision_conflict"

        code, cs_http = _http_json(
            f"{base}/api/products/songkeep/changeset",
            method="POST",
            body={
                "title": "REST ChangeSet",
                "ops": [{"op": "upsert_entity", "data": {"entity_id": "playlist", "name": "Playlist"}}],
                "apply": False,
            },
        )
        assert code == 201
        assert cs_http["applied"] is False
    finally:
        server.close()

    # CLI parity: context, propose --file --apply, verify
    assert cli_main(["product", "context", "songkeep", "--focus", "screen:vault", "--dir", str(tmp_path)]) == 0
    cli_ctx = json.loads(capsys.readouterr().out)
    assert cli_ctx["focus_data"]["screen_id"] == "vault"

    cs_file = tmp_path / "cs.json"
    cs_file.write_text(
        json.dumps(
            {
                "title": "CLI ChangeSet",
                "rationale_md": "via cli",
                "ops": [{"op": "set_brief", "data": {"body_md": "# CLI Updated Brief"}}],
            }
        ),
        encoding="utf-8",
    )
    assert cli_main(["product", "propose", "songkeep", "--file", str(cs_file), "--apply", "--dir", str(tmp_path)]) == 0
    cli_prop = json.loads(capsys.readouterr().out)
    assert cli_prop["applied"] is True
    assert (tmp_path / "_products" / "songkeep" / "brief.md").read_text(encoding="utf-8") == "# CLI Updated Brief"

    assert cli_main(["product", "verify", "songkeep", "--dir", str(tmp_path)]) == 0
    cli_ver = json.loads(capsys.readouterr().out)
    assert cli_ver["passed"] is True


def test_lint_methodology_gates_011_to_016() -> None:
    """T-64: Verify LINT-011..LINT-016 trigger accurately as non-blocking warnings and clear when fixed."""
    # 1. Cold-start blank project (1 blank anchor screen, 0 features) should NOT trigger LINT-011..016
    cold_start = ProductProject(
        id="cold-start",
        title="Cold Start",
        nodes=[ScreenNode(screen_id="home", title="Home", role="anchor")],
    )
    cold_report = lint_product_project(cold_start)
    assert cold_report["valid"] is True
    assert cold_report["warning_count"] == 0
    assert cold_report["score"] == 100

    # 2. Project intentionally violating LINT-011..LINT-016
    proj = ProductProject(
        id="lint-gates-demo",
        title="Lint Gates Demo",
        concept=ConceptSpace(anti_goals=[]),  # LINT-013 (MVP exists, no anti_goals)
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-single",
                    title="Single Idea Topic",
                    status="exploring",
                    options=[ExplorationOption(option_id="opt-only", title="Only Option")],
                ),  # LINT-011 (< 2 options)
                ExplorationTopic(
                    topic_id="top-parked",
                    title="Parked Single",
                    status="parked",
                    options=[],
                ),  # parked -> should NOT trigger LINT-011
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-mvp",
                    title="Core MVP",
                    scope="mvp",
                    acceptance_criteria=["Works end to end"],
                ),
            ],
        ),
        architecture=DomainArchitecture(
            entities=[DomainEntity(entity_id="item", name="Item")],
            journeys=[
                UserJourney(
                    journey_id="jrn-empty",
                    title="Empty Journey",
                    steps=[],
                ),  # LINT-014 (0 steps)
                UserJourney(
                    journey_id="jrn-long",
                    title="Over-Budget Journey",
                    steps=[JourneyStep(screen_id="home", action=f"Step {i}") for i in range(7)],
                ),  # LINT-014 (> 6 steps)
            ],
        ),
        nodes=[
            ScreenNode(
                screen_id="home",
                title="Home",
                role="anchor",
                user_goal="",  # LINT-014
                states=["default"],  # LINT-015 (touches_entities non-empty)
                spec_md="",  # LINT-016 (implements MVP, no spec_md and no wireframe)
                wireframe=[],
                implements_features=["feat-mvp"],
                touches_entities=["item"],
            ),
            ScreenNode(
                screen_id="dead-end",
                title="Dead End Page",
                role="companion",
                user_goal="Review summary",
            ),  # LINT-012 (0 outgoing edges in multi-screen flow)
            ScreenNode(
                screen_id="confirm-modal",
                title="Confirm Modal",
                role="modal",
                user_goal="",
            ),  # modal -> should NOT trigger LINT-012 or LINT-014
        ],
        edges=[
            FlowEdge(from_screen="home", to_screen="dead-end", trigger="Open"),
            FlowEdge(from_screen="home", to_screen="confirm-modal", trigger="Confirm", kind="modal"),
        ],
    )
    report = lint_product_project(proj)
    assert report["valid"] is True  # All LINT-011..016 are non-blocking warnings
    assert report["error_count"] == 0
    by_rule: dict[str, list[dict[str, str]]] = {}
    for iss in report["issues"]:
        assert iss["severity"] == "warning"
        by_rule.setdefault(iss["rule_id"], []).append(iss)

    for code in ("LINT-011", "LINT-012", "LINT-013", "LINT-014", "LINT-015", "LINT-016"):
        assert code in by_rule, f"Expected {code} in {set(by_rule)}"

    assert [i["target_ref"] for i in by_rule["LINT-011"]] == ["topic:top-single"]
    assert [i["target_ref"] for i in by_rule["LINT-012"]] == ["screen:dead-end"]
    assert [i["target_ref"] for i in by_rule["LINT-013"]] == ["concept"]
    assert set(i["target_ref"] for i in by_rule["LINT-014"]) == {
        "screen:home",
        "journey:jrn-empty",
        "journey:jrn-long",
    }
    assert [i["target_ref"] for i in by_rule["LINT-015"]] == ["screen:home#spec"]
    assert [i["target_ref"] for i in by_rule["LINT-016"]] == ["screen:home#spec"]

    # 3. Fix every warning -> 100/100 clean (verify wireframe alone also satisfies LINT-016)
    proj.feature_space.topics[0].options.append(ExplorationOption(option_id="opt-b", title="Option B"))
    proj.edges.append(FlowEdge(from_screen="dead-end", to_screen="home", trigger="Back"))
    proj.concept.anti_goals = ["No social feed"]
    proj.nodes[0].user_goal = "Browse and act on core items"
    proj.nodes[0].states = ["default", "loading", "empty", "error"]
    proj.nodes[0].wireframe = [WireframeBlock(id="hero", label="Hero", kind="stage", span=12)]
    proj.architecture.journeys = [
        UserJourney(
            journey_id="jrn-clean",
            title="Clean Journey",
            steps=[
                JourneyStep(screen_id="home", action="Start"),
                JourneyStep(screen_id="dead-end", action="Finish"),
            ],
        )
    ]
    clean_report = lint_product_project(proj)
    assert clean_report["valid"] is True
    assert clean_report["error_count"] == 0
    assert clean_report["warning_count"] == 0
    assert clean_report["score"] == 100
    assert clean_report["issues"] == []


def test_v61_changeset_schema_extended_ops_and_context_budget(tmp_path: Path) -> None:
    """Verify T-65 fixes: changeset schema, upsert_rule/journey/thread in ChangeSet, and <8KB screen context."""
    from genimages.contracts.schemas import get_schema_document

    cs_schema = get_schema_document("changeset")
    ops_enum = set(cs_schema["properties"]["ops"]["items"]["properties"]["op"]["enum"])
    assert {"upsert_rule", "upsert_journey", "upsert_thread"}.issubset(ops_enum)

    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)
    pstore.save(ProductProject(id="roast-check", title="RoastCheck", tagline="B2B wholesale"))
    long_spec = "# Order Board\n\n" + ("Detailed state behavior and copy rules. " * 80)
    long_rationale = "Selected standing-order rollover.\n- **Pros**: zero re-entry.\n- **Risk**: " + ("detail " * 60)
    res = svc.propose_changeset(
        "roast-check",
        "Complete 0->1 ChangeSet",
        "Single-shot transaction",
        [
            {
                "op": "upsert_entity",
                "data": {
                    "entity_id": "order",
                    "name": "WholesaleOrder",
                    "state_machine": {
                        "initial": "draft",
                        "states": ["draft", "locked", "roasted"],
                        "transitions": [{"from_state": "draft", "to_state": "locked", "trigger": "cutoff"}],
                    },
                },
            },
            {
                "op": "upsert_rule",
                "data": {"rule_id": "rule-cutoff", "title": "Cutoff Lock", "severity": "must", "rule_md": "The order shall lock at 18:00."},
            },
            {
                "op": "upsert_screen",
                "data": {
                    "screen_id": "home",
                    "title": "Order Board",
                    "role": "anchor",
                    "user_goal": "Triage wholesale orders",
                    "states": ["default", "loading", "empty", "error"],
                    "spec_md": long_spec,
                    "touches_entities": ["order"],
                },
            },
            {
                "op": "upsert_journey",
                "data": {
                    "journey_id": "jrn-main",
                    "title": "Cutoff to Roast",
                    "steps": [{"screen_id": "home", "action": "Review orders"}],
                },
            },
            {
                "op": "upsert_thread",
                "data": {"title": "[ASSUMPTION] Sunday cutoff", "kind": "question", "target_ref": "concept"},
            },
        ],
        apply=True,
    )
    assert res["applied"] is True
    proj = svc.get_project("roast-check")
    proj.add_decision({"title": "Standing Order", "rationale_md": long_rationale, "affected_refs": ["screen:home"]})
    pstore.save(proj)
    assert len(proj.architecture.rules) == 1
    assert len(proj.architecture.journeys) == 1
    assert len(proj.threads) == 1

    ctx = svc.get_focused_context("roast-check", focus="screen:home")
    ctx_bytes = len(json.dumps(ctx, ensure_ascii=False, indent=2).encode("utf-8"))
    assert ctx_bytes < 8192, f"pretty-printed screen context exceeded 8KB: {ctx_bytes}"
    assert ctx["locked_decisions"][0]["rationale_md"].endswith("…")
    assert ctx["focus_data"]["spec_md"].endswith("…")
