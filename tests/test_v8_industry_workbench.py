"""T-72 (ADR-020) V8 Industry-Standard Product Design Workbench Backend Tests."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

from genimages.catalog import StyleCatalogStore
from genimages.contracts import (
    BusinessRule,
    ComponentSpec,
    DesignDecision,
    DomainArchitecture,
    DomainEntity,
    EntityAttribute,
    EntityStateMachine,
    ExplorationOption,
    ExplorationTopic,
    ExternalReference,
    FeatureSpace,
    FeatureSpec,
    FlowEdge,
    Iteration,
    JourneyStep,
    MoodboardItem,
    ProductProject,
    RepresentationKind,
    ResourceRef,
    ScreenNode,
    UserJourney,
    VisualBinding,
    VisualRegion,
    VisualRole,
    VisualScope,
    WireframeBlock,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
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


def test_reference_annotations_patch_and_pillow_crop_rest(tmp_path: Path) -> None:
    rstore = ReferenceStore(tmp_path)
    rstore.ensure_dirs()

    # Create a deterministic 200x100 PNG asset
    src_img = rstore.assets_dir / "ref-demo.png"
    Image.new("RGB", (200, 100), color=(24, 20, 18)).save(src_img, format="PNG")

    ref = ExternalReference(
        ref_id="ref-demo",
        kind="website",
        pattern_type="visual",
        title="Darkroom Reference",
        url="https://example.com",
        image_url="/api/references/assets/ref-demo.png",
        product_groups=["Demo-Group"],
    )
    rstore.upsert_reference(ref)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"

        # PATCH pattern_type + annotations
        code, patched = _http_json(
            f"{base}/api/references/ref-demo",
            method="PATCH",
            body={
                "pattern_type": "component",
                "annotations": [
                    {
                        "id": "ann-header",
                        "bbox": [0.0, 0.0, 1.0, 0.15],
                        "label": "Minimal hairline nav",
                        "takeaway": "64px height with 1px hairline border",
                    }
                ],
            },
        )
        assert code == 200
        assert patched["pattern_type"] == "component"
        assert len(patched["annotations"]) == 1
        assert patched["annotations"][0]["label"] == "Minimal hairline nav"

        # POST /api/references/ref-demo/crop with save_as_new=True
        code, cropped = _http_json(
            f"{base}/api/references/ref-demo/crop",
            method="POST",
            body={
                "bbox": [0.1, 0.2, 0.5, 0.4],
                "label": "Sprocket Scrubber Crop",
                "takeaway": "Tactile playhead with warm gold glow",
                "save_as_new": True,
            },
        )
        assert code == 201
        assert cropped["width"] == 100
        assert cropped["height"] == 40
        assert cropped["crop_url"].startswith("/api/references/assets/ref-demo-crop-")
        assert cropped["crop_url"].endswith(".png")
        assert cropped["annotation"]["label"] == "Sprocket Scrubber Crop"
        assert "new_reference" in cropped
        assert cropped["new_reference"]["image_url"] == cropped["crop_url"]

        # Verify cropped PNG is persisted and servable via GET /api/references/assets/...
        with urllib.request.urlopen(f"{base}{cropped['crop_url']}", timeout=5) as resp:
            assert resp.status == 200
            raw_bytes = resp.read()
            assert raw_bytes[:8] == b"\x89PNG\r\n\x1a\n"

        # Original reference now has both the patched annotation and the crop annotation
        reloaded = rstore.get_reference("ref-demo")
        assert reloaded is not None
        assert len(reloaded.annotations) == 2
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_living_prototype_sibling_persistence_and_hydration(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)

    svc.create_project(title="Proto App", project_id="proto-app")
    proto_html = "<!DOCTYPE html><html><body><button>Break Seal</button></body></html>"

    # Update prototype_html via upsert_screen / patch_screen
    svc.upsert_screen(
        "proto-app",
        {
            "screen_id": "premiere",
            "title": "Premiere",
            "route": "/premiere",
            "prototype_html": proto_html,
        },
    )

    # Sibling file exists and graph.json does NOT contain prototype_html
    proto_file = tmp_path / "_products" / "proto-app" / "screens" / "premiere.prototype.html"
    assert proto_file.is_file()
    assert proto_file.read_text(encoding="utf-8") == proto_html

    graph_raw = json.loads((tmp_path / "_products" / "proto-app" / "graph.json").read_text(encoding="utf-8"))
    prem_graph_node = next(n for n in graph_raw["nodes"] if n["screen_id"] == "premiere")
    assert "prototype_html" not in prem_graph_node

    # Reload restores prototype_html
    loaded = pstore.load_raw("proto-app")
    assert loaded is not None
    loaded_node = loaded.get_node("premiere")
    assert loaded_node is not None
    assert loaded_node.prototype_html == proto_html

    # Full hydration includes has_prototype & prototype_html; summary omits raw HTML
    full = svc.show("proto-app", view="full")
    full_node = next(n for n in full["flow"]["nodes"] if n["screen_id"] == "premiere")
    assert full_node["has_prototype"] is True
    assert full_node["prototype_html"] == proto_html

    summary = svc.show("proto-app", view="summary")
    sum_node = next(n for n in summary["flow"]["nodes"] if n["screen_id"] == "premiere")
    assert sum_node["has_prototype"] is True
    assert "prototype_html" not in sum_node

    # Clearing prototype_html removes sibling file cleanly
    svc.patch_screen("proto-app", "premiere", {"prototype_html": ""})
    assert not proto_file.exists()


def test_exploration_visual_promotion_explicit_and_deduped(tmp_path: Path) -> None:
    pstore = ProductProjectStore(tmp_path)
    att_a = ResourceRef(
        resource_id="comp-mobile-a",
        provider="genimages",
        kind=RepresentationKind.VISUAL_COMP,
        role="option_comp",
        uri="/files/mobile-a.png",
        title="Mobile Top Filmstrip Comp",
    )
    att_b = ResourceRef(
        resource_id="ref-crop-1",
        provider="references",
        kind=RepresentationKind.EXTERNAL_REF,
        role="pattern_crop",
        uri="/api/references/assets/crop-1.png",
        title="Tactile Scrubber Crop",
    )
    proj = ProductProject(
        id="promo-app",
        title="Promo App",
        nodes=[
            ScreenNode(
                screen_id="create-studio",
                title="Create Studio",
                route="/create",
                role="anchor",
                bound_assets=[att_a],  # pre-existing to test deduplication
            )
        ],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-mobile",
                    title="Mobile Layout",
                    options=[
                        ExplorationOption(
                            option_id="opt-a",
                            title="Option A",
                            attachments=[att_a, att_b],
                        ),
                        ExplorationOption(
                            option_id="opt-b",
                            title="Option B",
                        ),
                    ],
                )
            ]
        ),
    )
    pstore.save(proj)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"
        code, resp = _http_json(
            f"{base}/api/products/promo-app/explorations/top-mobile/decide",
            method="POST",
            body={
                "option_id": "opt-a",
                "promote_to_screen_id": "create-studio",
                "rationale_md": "Best thumb ergonomics",
            },
        )
        assert code == 200
        assert resp["topic"]["chosen_option_id"] == "opt-a"
        assert resp["decision"]["status"] == "accepted"
        assert resp["promoted_screen_id"] == "create-studio"
        # att_a already existed, so only att_b is newly added
        assert resp["promoted_attachments_count"] == 1
        node = next(n for n in resp["product"]["flow"]["nodes"] if n["screen_id"] == "create-studio")
        assert [a["resource_id"] for a in node["bound_assets"]] == ["comp-mobile-a", "ref-crop-1"]
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_vertical_slice_context_pack_iteration_and_journey(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    svc = ProductService(pstore, wstore, dstore, rstore, cstore)

    dstore.upsert_binding(
        "Slice-Group",
        VisualBinding(
            binding_id="slice-create-baseline",
            role=VisualRole.BASELINE,
            run_id="run-1",
            artifact_id="raw_01",
            label="Create Baseline",
            scope=VisualScope(scene="create_studio", region="full_stage", viewport="1440x810"),
            decision_ref="ADR-1",
            criteria=["composer_hierarchy"],
            regions=[VisualRegion(id="step_composer", kind="text", bbox=[0.03, 0.13, 0.54, 0.82])],
        ),
    )
    rstore.upsert_reference(
        ExternalReference(
            ref_id="ref-tactile",
            kind="snippet",
            pattern_type="component",
            title="Tactile Controls",
            url="https://example.com",
            product_groups=["Slice-Group"],
            annotations=[
                {
                    "id": "ann-1",
                    "bbox": [0.1, 0.2, 0.3, 0.2],
                    "label": "Step progress rail",
                    "takeaway": "44px compact filmstrip on mobile",
                }
            ],
        )
    )

    proj = ProductProject(
        id="slice-app",
        title="Slice App",
        visual_group="Slice-Group",
        active_iteration_id="iter-v1-1",
        iterations=[
            Iteration(iteration_id="iter-v1-1", title="V1.1 Mobile Polish", status="active", goal_md="Polish mobile flow")
        ],
        feature_space=FeatureSpace(
            topics=[
                ExplorationTopic(
                    topic_id="top-mobile",
                    title="Mobile Composer",
                    iteration_id="iter-v1-1",
                    options=[ExplorationOption(option_id="opt-a", title="Top Filmstrip")],
                )
            ],
            features=[
                FeatureSpec(
                    feature_id="feat-create",
                    title="5-Step Composer",
                    scope="mvp",
                    iteration_id="iter-v1-1",
                    topic_id="top-mobile",
                    acceptance_criteria=["Draft auto-saves"],
                ),
                FeatureSpec(
                    feature_id="feat-unrelated",
                    title="Billing Settings",
                    scope="v2",
                    iteration_id="iter-v2",
                ),
            ],
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="song-gift",
                    name="SongGift",
                    summary="35mm song keepsake",
                    attributes=[EntityAttribute(name="gift_id", type="string", required=True)],
                    commands=[{"name": "sealWax", "method": "POST", "endpoint": "/api/gifts/:id/seal"}],
                    state_machine=EntityStateMachine(initial="draft", states=["draft", "sealed"]),
                )
            ],
            rules=[
                BusinessRule(
                    rule_id="rule-audio-mutex",
                    title="Audio Mutex",
                    scope="screen:create-studio",
                    severity="must",
                    rule_md="Song and voice note never overlap.",
                )
            ],
            journeys=[
                UserJourney(
                    journey_id="journey-gift-creation",
                    title="Gift Creation",
                    linked_feature_ids=["feat-create"],
                    steps=[JourneyStep(screen_id="create-studio", action="Fill 5 steps", outcome="Sealed")],
                )
            ],
        ),
        nodes=[
            ScreenNode(
                screen_id="create-studio",
                title="Create Studio",
                route="/create",
                role="anchor",
                ux_scene_id="create_studio",
                prototype_html="<html><body>Composer</body></html>",
                wireframe=[WireframeBlock(id="b1", label="5-Step Rail", kind="nav", span=12)],
                implements_features=["feat-create"],
                touches_entities=["song-gift"],
            ),
            ScreenNode(
                screen_id="billing",
                title="Billing",
                route="/billing",
                role="companion",
                implements_features=["feat-unrelated"],
            ),
        ],
        edges=[FlowEdge(from_screen="create-studio", to_screen="billing", trigger="Upgrade", kind="branch")],
        components=[
            ComponentSpec(
                component_id="filmstrip-scrubber",
                name="Filmstrip Scrubber",
                props_ts="interface ScrubberProps { durationSec: number }",
                states=["default", "playing"],
                region_bindings=["create-studio#step_composer"],
                used_by_screens=["create-studio"],
            )
        ],
        decisions=[
            DesignDecision(
                decision_id="ADR-1",
                title="Lock Create Studio",
                status="accepted",
                affected_refs=["screen:create-studio"],
            )
        ],
    )
    proj.concept.moodboard = [
        MoodboardItem(provider="references", resource_id="ref-tactile", title="Tactile Controls")
    ]
    pstore.save(proj)

    # 1. Slice by iteration
    ctx_iter = svc.get_focused_context("slice-app", focus="slice:iter-v1-1")
    fd = ctx_iter["focus_data"]
    assert fd["kind"] == "slice"
    assert fd["slice_kind"] == "iteration"
    assert [s["screen_id"] for s in fd["screens"]] == ["create-studio"]
    sc = fd["screens"][0]
    assert sc["has_prototype"] is True
    assert sc["breadboard"]["affordances"] == ["5-Step Rail"]
    assert sc["breadboard"]["outgoing_edges"][0]["to_screen"] == "billing"
    assert sc["regions"][0]["id"] == "step_composer"
    assert sc["effective_components"][0]["component_id"] == "filmstrip-scrubber"
    assert [f["feature_id"] for f in fd["features"]] == ["feat-create"]
    assert [e["entity_id"] for e in fd["entities"]] == ["song-gift"]
    assert fd["entities"][0]["commands"][0]["name"] == "sealWax"
    assert [r["rule_id"] for r in fd["rules"]] == ["rule-audio-mutex"]
    assert [t["topic_id"] for t in fd["explorations"]] == ["top-mobile"]
    assert fd["reference_annotations"][0]["ref_id"] == "ref-tactile"
    assert len(json.dumps(ctx_iter, ensure_ascii=False).encode("utf-8")) < 12 * 1024

    # 2. Slice by journey
    ctx_jrn = svc.get_focused_context("slice-app", focus="slice:journey-gift-creation")
    assert ctx_jrn["focus_data"]["slice_kind"] == "journey"
    assert [s["screen_id"] for s in ctx_jrn["focus_data"]["screens"]] == ["create-studio"]
    assert len(json.dumps(ctx_jrn, ensure_ascii=False).encode("utf-8")) < 12 * 1024


def test_v92_slice_isolation_v2_feature_scoping_and_schema_parity(tmp_path: Path) -> None:
    from genimages.contracts.schemas import DOMAIN_ARCHITECTURE_SCHEMA, PRODUCT_PROJECT_SCHEMA

    pstore = ProductProjectStore(tmp_path)
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    svc = ProductService(pstore, wstore, dstore, rstore)

    # Unrelated global reference from another product must NOT leak into a clean 0-group product
    rstore.upsert_reference(
        ExternalReference(
            ref_id="ref-other-product",
            kind="website",
            pattern_type="visual",
            title="Other Product Ref",
            url="https://other.example.com",
            product_groups=["Other-Group"],
            annotations=[{"id": "a1", "bbox": [0.1, 0.1, 0.2, 0.2], "label": "Leak", "takeaway": "Should not leak"}],
        )
    )

    proj = svc.create_project(title="Clean App", project_id="clean-app")
    proj, _ = svc.upsert_iteration("clean-app", {"iteration_id": "iter-1", "title": "V1", "status": "active", "set_active": True})
    proj, f_mvp = svc.upsert_feature("clean-app", {"feature_id": "f-mvp", "title": "Core", "scope": "mvp"})
    proj, f_v2 = svc.upsert_feature("clean-app", {"feature_id": "f-v2", "title": "Later", "scope": "v2"})
    assert f_mvp.iteration_id == "iter-1"
    assert f_v2.iteration_id == ""

    long_ears = "WHEN a canary rollout breaches the error budget threshold for 2 consecutive intervals THE SYSTEM SHALL automatically pause traffic shifting and emit a rollback alert."
    proj, _ = svc.upsert_rule(
        "clean-app",
        {"rule_id": "r-ears", "title": "Auto Pause", "scope": "global", "severity": "must", "rule_md": long_ears},
    )
    proj, _ = svc.upsert_entity(
        "clean-app",
        {
            "entity_id": "release",
            "name": "Release",
            "attributes": [{"name": "release_id", "type": "string", "required": True}],
            "commands": [{"name": "pauseCanary", "method": "POST", "endpoint": "/api/releases/:id/pause"}],
            "state_machine": {
                "initial": "canary",
                "states": ["canary", "paused"],
                "transitions": [{"from_state": "canary", "to_state": "paused", "trigger": "breach"}],
            },
        },
    )
    proj, _ = svc.patch_screen(
        "clean-app",
        "home",
        {
            "user_goal": "Inspect active canary health",
            "states": ["default", "loading", "empty", "error"],
            "implements_features": ["f-mvp"],
            "touches_entities": ["release"],
        },
    )

    ctx = svc.get_focused_context("clean-app", focus="slice:iter-1")
    fd = ctx["focus_data"]
    assert fd["reference_annotations"] == []
    assert [f["feature_id"] for f in fd["features"]] == ["f-mvp"]
    assert "THE SYSTEM SHALL" in fd["rules"][0]["rule_md"]
    assert "release_id:string" in fd["entities"][0]["attributes"]
    assert "canary->paused (breach)" in fd["entities"][0]["state_machine"]["transitions"]
    assert fd["screens"][0]["user_goal"] == "Inspect active canary health"
    assert "loading" in fd["screens"][0]["states"]

    # Schema parity checks
    ent_props = DOMAIN_ARCHITECTURE_SCHEMA["properties"]["entities"]["items"]["properties"]
    assert "commands" in ent_props
    node_props = PRODUCT_PROJECT_SCHEMA["properties"]["flow"]["properties"]["nodes"]["items"]["properties"]
    assert "prototype_html" in node_props
