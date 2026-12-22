"""T-68 (ADR-019) V7 Production-Grade Product Workbench Backend Tests."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

from genimages.catalog import StyleCatalogStore
from genimages.contracts import (
    ComponentSpec,
    DesignDecision,
    DesignSystemSpec,
    DesignTokens,
    DomainArchitecture,
    DomainEntity,
    EntityAttribute,
    EntityStateMachine,
    FeatureSpace,
    FeatureSpec,
    FlowEdge,
    ProductProject,
    ScreenNode,
    StateTransition,
    VisualBinding,
    VisualRegion,
    VisualRole,
    VisualScope,
    WireframeBlock,
)
from genimages.contracts.domain_model import export_typescript_contracts
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_lint import lint_product_project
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


def test_component_spec_v7_fields_and_backward_compat() -> None:
    # Legacy minimal dict loads cleanly with defaults
    legacy = ComponentSpec.from_dict({"component_id": "btn", "name": "Primary Button"})
    assert legacy.component_id == "btn"
    assert legacy.props_ts == ""
    assert legacy.a11y_rules == []
    assert legacy.visual_crop_url == ""
    assert legacy.region_bindings == []
    assert legacy.code_snippet == ""
    assert legacy.states == ["default", "hover", "disabled"]

    # Full V7 ComponentSpec round-trips cleanly
    full = ComponentSpec(
        component_id="filmstrip-scrubber",
        name="35mm Filmstrip Scrubber",
        purpose="Tactile sprocket waveform scrubber",
        props_ts="export interface FilmstripScrubberProps { durationSec: number; isPlaying: boolean; }",
        states=["default", "playing", "scrubbing"],
        a11y_rules=["Space toggles playback", "Arrow keys seek +/-5s"],
        visual_crop_url="/files/crop.png",
        region_bindings=["home-showcase#cinema_player_stage"],
        code_snippet="<div role='slider' />",
        recipe_id="songkeep-a24-darkroom-v1",
        used_by_screens=["home-showcase"],
    )
    restored = ComponentSpec.from_dict(full.to_dict())
    assert restored == full


def test_domain_entity_commands_and_typescript_export_rest(tmp_path: Path) -> None:
    ent = DomainEntity.from_dict(
        {
            "entity_id": "song-gift",
            "name": "SongGift",
            "summary": "35mm song keepsake",
            "attributes": [
                {"name": "gift_id", "type": "string", "required": True},
                {"name": "status", "type": "enum", "required": True},
                {"name": "audio_url", "type": "string", "required": False},
            ],
            "commands": [
                {"name": "sealWax", "method": "POST", "endpoint": "/api/gifts/:id/seal", "summary": "Seal gift"},
            ],
            "state_machine": {
                "initial": "draft",
                "states": ["draft", "composing", "failed", "sealed"],
                "transitions": [
                    {"from_state": "composing", "to_state": "failed", "trigger": "generation_failed"},
                    {"from_state": "failed", "to_state": "composing", "trigger": "retry_compose"},
                ],
            },
        }
    )
    assert ent.commands == [
        {"name": "sealWax", "method": "POST", "endpoint": "/api/gifts/:id/seal", "summary": "Seal gift"}
    ]
    assert DomainEntity.from_dict(ent.to_dict()).commands == ent.commands

    proj = ProductProject(
        id="demo-ts",
        title="Demo TS",
        architecture=DomainArchitecture(entities=[ent]),
        components=[
            ComponentSpec(
                component_id="wax-seal",
                name="Wax Seal",
                props_ts="export interface WaxSealProps { color: string; }",
                states=["sealed", "opened"],
            )
        ],
    )
    ts = export_typescript_contracts(proj)
    assert 'export type SongGiftState = "draft" | "composing" | "failed" | "sealed";' in ts
    assert "export interface SongGift {" in ts
    assert "status: SongGiftState;" in ts
    assert "audio_url?: string;" in ts
    assert "export interface SongGiftCommands {" in ts
    assert "sealWax(payload?: Record<string, unknown>): Promise<SongGift>;" in ts
    assert "export interface WaxSealProps { color: string; }" in ts

    # Verify GET /api/products/<id>/export/types REST route
    pstore = ProductProjectStore(tmp_path)
    pstore.save(proj)
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"
        code, payload = _http_json(f"{base}/api/products/demo-ts/export/types")
        assert code == 200
        assert payload["project_id"] == "demo-ts"
        assert payload["filename"] == "demo-ts.contracts.ts"
        assert "export interface SongGift" in payload["typescript"]
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_hydrate_bidirectional_components_and_visual_regions(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)

    dstore.save_design_system(
        DesignSystemSpec(
            group="Demo-Group",
            world_id="demo-world",
            tokens=DesignTokens(
                colors={"bg": "#12100E", "accent": "#E6BA63"},
                fonts={"sans": "Inter"},
                font_sizes={"body": "16px"},
                spacing={"md": "16px"},
            ),
        )
    )
    dstore.upsert_binding(
        "Demo-Group",
        VisualBinding(
            binding_id="demo-home-baseline",
            role=VisualRole.BASELINE,
            run_id="run-1",
            artifact_id="raw_01",
            label="Home Baseline",
            scope=VisualScope(scene="home_showcase", region="full_stage", viewport="1440x810"),
            decision_ref="ADR-DEMO-001",
            criteria=["cinema_stage_ratio"],
            regions=[
                VisualRegion(id="cinema_player_stage", kind="plate", bbox=[0.24, 0.1, 0.55, 0.84]),
            ],
        ),
    )

    proj = ProductProject(
        id="hydrate-demo",
        title="Hydrate Demo",
        visual_group="Demo-Group",
        nodes=[
            ScreenNode(
                screen_id="home-showcase",
                title="Home",
                role="anchor",
                ux_scene_id="home_showcase",
                user_goal="Preview film",
            )
        ],
        components=[
            ComponentSpec(
                component_id="filmstrip-scrubber",
                name="Filmstrip Scrubber",
                region_bindings=["home-showcase#cinema_player_stage"],
                used_by_screens=["home-showcase"],
            )
        ],
    )
    pstore.save(proj)
    hydrated = svc.show("hydrate-demo")
    node = hydrated["flow"]["nodes"][0]
    assert [c["component_id"] for c in node["effective_components"]] == ["filmstrip-scrubber"]
    assert len(node["regions"]) == 1
    assert node["regions"][0]["id"] == "cinema_player_stage"
    assert node["regions"][0]["bbox"] == [0.24, 0.1, 0.55, 0.84]
    assert node["regions"][0]["bound_components"] == ["filmstrip-scrubber"]


def test_lint_017_018_019_warnings_and_clean_resolution() -> None:
    proj = ProductProject(
        id="lint-v7",
        title="Lint V7",
        feature_space=FeatureSpace(
            features=[
                FeatureSpec(
                    feature_id="feat-mvp",
                    title="Core MVP",
                    scope="mvp",
                    acceptance_criteria=["Works end to end"],
                )
            ]
        ),
        nodes=[
            ScreenNode(
                screen_id="home",
                title="Home",
                role="anchor",
                status="approved",
                user_goal="Main stage",
                spec_md="One-line stub.",  # LINT-017 (<80 chars & empty wireframe)
                wireframe=[],
                implements_features=["feat-mvp"],
            ),
            ScreenNode(
                screen_id="detail",
                title="Detail",
                role="companion",
                status="draft",
                user_goal="Inspect detail",
            ),
        ],
        edges=[
            FlowEdge(from_screen="home", to_screen="detail", trigger="Open"),
            FlowEdge(from_screen="detail", to_screen="home", trigger="Back"),
        ],
        decisions=[
            DesignDecision(
                decision_id="dec-unscoped",
                title="Unscoped decision",
                status="accepted",
                affected_refs=[],  # LINT-018
            ),
            DesignDecision(
                decision_id="dec-draft-target",
                title="Decision targeting draft screen",
                status="accepted",
                affected_refs=["screen:detail"],  # LINT-018
            ),
        ],
    )
    proj.concept.anti_goals = ["No bloat"]
    proj.concept.body_md = "Use warm charcoal #12100E and drifted gold #C89B54."

    # Without design_tokens -> LINT-019 does not fire (backward compatible)
    rep_no_tokens = lint_product_project(proj)
    rules_no_tokens = {i["rule_id"] for i in rep_no_tokens["issues"]}
    assert "LINT-017" in rules_no_tokens
    assert "LINT-018" in rules_no_tokens
    assert "LINT-019" not in rules_no_tokens
    assert rep_no_tokens["valid"] is True  # warnings only

    # With incomplete & drifted design_tokens -> LINT-019 fires
    rep_tokens = lint_product_project(
        proj,
        design_tokens={"colors": {"bg": "#12100E", "accent": "#E6BA63"}, "font_sizes": {}, "spacing": {}},
    )
    lint19 = [i for i in rep_tokens["issues"] if i["rule_id"] == "LINT-019"]
    assert len(lint19) == 2
    assert all(i["severity"] == "warning" and i["target_ref"] == "system" for i in lint19)

    # Fix all three -> 100/100
    proj.nodes[0].spec_md = "# Home Build Contract\n" + ("Detailed layout, states, and acceptance rules. " * 4)
    proj.nodes[0].wireframe = [WireframeBlock(id="nav", label="Nav", kind="nav", span=12)]
    proj.nodes[1].status = "approved"
    proj.decisions[0].affected_refs = ["screen:home"]
    proj.concept.body_md = "Use warm charcoal #12100E and locked gold #E6BA63."
    clean = lint_product_project(
        proj,
        design_tokens={
            "colors": {"bg": "#12100E", "accent": "#E6BA63"},
            "font_sizes": {"body": "16px"},
            "spacing": {"md": "16px"},
        },
    )
    assert clean["score"] == 100
    assert clean["error_count"] == 0
    assert clean["warning_count"] == 0


def test_songkeep_flagship_production_integrity() -> None:
    repo_root = Path(__file__).resolve().parents[1]
    output_dir = repo_root / "output"
    wstore = WorkspaceStore(output_dir)
    dstore = DesignSystemStore(output_dir)
    rstore = ReferenceStore(output_dir)
    pstore = ProductProjectStore(output_dir)
    cstore = StyleCatalogStore(output_dir / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)

    proj = svc.get_project("songkeep")
    lint = svc.lint("songkeep")
    assert lint["valid"] is True
    assert lint["error_count"] == 0
    assert lint["warning_count"] == 0, f"Unexpected warnings: {lint['issues']}"
    assert lint["score"] == 100

    # Zero contradictions & duplicate topic:5 removed
    topic_ids = [t.topic_id for t in proj.feature_space.topics]
    assert "5" not in topic_ids
    unwrap_topic = proj.get_exploration("top-unwrapping-gate")
    assert unwrap_topic is not None
    assert unwrap_topic.chosen_option_id == "opt-guest-unwrap"
    dec_by_id = {d.decision_id: d for d in proj.decisions}
    assert dec_by_id["dec-a1dc5799"].status == "superseded"
    assert dec_by_id["ADR-SONGKEEP-002"].status == "accepted"

    # All 4 screens have rich build contracts, real wireframes, bound_assets & bound_components
    assert len(proj.nodes) == 4
    for node in proj.nodes:
        assert len(node.spec_md.strip()) >= 400
        assert "## 4. State Matrix" in node.spec_md
        assert len(node.wireframe) >= 3
        assert len(node.bound_assets) >= 1
        assert len(node.bound_components) >= 1

    # All 3 components have first-class V7 specs
    assert len(proj.components) == 3
    for comp in proj.components:
        assert comp.props_ts.strip()
        assert len(comp.states) >= 3
        assert len(comp.a11y_rules) >= 2
        assert len(comp.region_bindings) >= 1
        assert comp.code_snippet.strip()

    # Entities have API commands & SongGift has failure/retry transitions
    song_gift = proj.get_entity("song-gift")
    assert song_gift is not None
    assert len(song_gift.commands) >= 4
    assert song_gift.state_machine is not None
    assert "failed" in song_gift.state_machine.states
    transitions = {(t.from_state, t.to_state) for t in song_gift.state_machine.transitions}
    assert ("composing", "failed") in transitions
    assert ("failed", "composing") in transitions

    # Design tokens in output/_design/gift-music-4k.json are complete
    raw_design = json.loads((output_dir / "_design" / "gift-music-4k.json").read_text(encoding="utf-8"))
    tokens = raw_design["design_system"]["tokens"]
    assert len(tokens["font_sizes"]) >= 6
    assert len(tokens["spacing"]) >= 6
    assert len(tokens["radii"]) >= 4
    assert len(tokens["motion"]) >= 4
    assert "#E6BA63" in proj.concept.body_md
    assert "#C89B54" not in proj.concept.body_md

    # Hydrated screens expose effective_components & regions with bbox, and TypeScript export works
    hydrated = svc.show("songkeep")
    for hnode in hydrated["flow"]["nodes"]:
        assert len(hnode["effective_components"]) >= 1
        assert len(hnode["regions"]) >= 2
        assert all(len(r["bbox"]) == 4 for r in hnode["regions"])
    ts_export = svc.export_typescript_types("songkeep")
    assert "export interface SongGift" in ts_export["typescript"]
    assert "export interface SongGiftCommands" in ts_export["typescript"]
    assert "export interface FilmstripScrubberProps" in ts_export["typescript"]
