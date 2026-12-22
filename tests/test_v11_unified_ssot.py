"""T-88 (ADR-023) V11 Zero-Drift Read Reconciliation & SSOT Live Projection Tests."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

from genimages.contracts.design_system import DesignSystemSpec, DesignTokens, VisualBinding, VisualRole
from genimages.contracts.domain_model import DomainArchitecture, DomainEntity, EntityAttribute, UserJourney
from genimages.contracts.product_project import ConceptSpace, FlowEdge, ProductProject, ScreenNode
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import (
    ProductProjectStore,
    overlay_product_onto_bundle,
    sync_project_to_design_store,
)
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.workspace_graph import build_product_workspace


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


def test_git_direct_disk_edit_reconciles_live_without_write_and_preserves_visual_data(
    tmp_path: Path,
) -> None:
    group = "darkroom-ui"
    pstore = ProductProjectStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    wstore = WorkspaceStore(tmp_path)
    rstore = ReferenceStore(tmp_path)

    project = ProductProject(
        id="darkroom",
        title="Darkroom Studio",
        tagline="Analog-grade film editing",
        visual_group=group,
        ux_scene_graph_path=".pm/ux-scene-graph.yaml",
        concept=ConceptSpace(
            vision="",
            value_proposition="Tactile contact sheet",
            body_md="# Initial Brief Vision\nDetails here.",
        ),
        architecture=DomainArchitecture(
            entities=[
                DomainEntity(
                    entity_id="roll",
                    name="FilmRoll",
                    attributes=[EntityAttribute(name="roll_id")],
                    invariants=["frame_count > 0"],
                )
            ],
            journeys=[UserJourney(journey_id="j1", title="Import and grade a roll")],
        ),
        nodes=[
            ScreenNode(
                screen_id="home",
                title="Contact Sheet",
                route="/",
                role="anchor",
                summary="Browse film rolls",
                ux_scene_id="scene-home",
                platforms=["web"],
                states=["default"],
                key_blocks=["Top Rail", "Filmstrip Grid"],
            )
        ],
        edges=[],
    )
    pstore.save(project)
    sync_project_to_design_store(project, dstore)

    # Populate visual-engine-owned data in _design/<slug>.json
    dstore.save_design_system(
        DesignSystemSpec(
            group=group,
            world_name="Amber Darkroom",
            tokens=DesignTokens(colors={"bg": "#12100E", "accent": "#D97706"}),
        )
    )
    dstore.upsert_binding(
        group,
        VisualBinding(
            binding_id="hero-plate",
            role=VisualRole.ASSET,
            path="/tmp/hero.png",
            label="Hero Plate",
        ),
    )
    _, rev = dstore.append_screen_revision(
        group,
        "home",
        platform="web",
        state="default",
        run_id="run-001",
        artifact_id="art-001",
        path="/tmp/home-v1.png",
        adopt=True,
        notes="Adopted initial comp",
    )

    design_file = dstore._bundle_path(group)
    raw_before = design_file.read_text(encoding="utf-8")
    mtime_before = design_file.stat().st_mtime_ns

    # Simulate an external Git edit directly to output/_products/<id>/brief.md and graph.json
    pdir = tmp_path / "_products" / "darkroom"
    (pdir / "brief.md").write_text("# Live Git Brief Vision\nEdited directly on disk.", encoding="utf-8")

    graph_path = pdir / "graph.json"
    graph_data = json.loads(graph_path.read_text(encoding="utf-8"))
    graph_data["nodes"][0]["title"] = "Contact Sheet v2 (Git Edited)"
    graph_data["nodes"].append(
        {
            "screen_id": "loupe",
            "title": "Loupe Inspector",
            "route": "/loupe",
            "role": "companion",
            "summary": "1:1 grain inspection",
            "platforms": ["web"],
            "states": ["default"],
            "key_blocks": ["Loupe Canvas"],
        }
    )
    graph_data["edges"].append(
        {
            "edge_id": "edge-home-loupe",
            "from_screen": "home",
            "to_screen": "loupe",
            "trigger": "Inspect frame",
            "kind": "primary",
        }
    )
    graph_path.write_text(json.dumps(graph_data, ensure_ascii=False, indent=2), encoding="utf-8")

    # Read via load_bundle without calling sync_project_to_design_store
    loaded = dstore.load_bundle(group)

    # Zero disk writes on read
    assert design_file.read_text(encoding="utf-8") == raw_before
    assert design_file.stat().st_mtime_ns == mtime_before

    # Product SSOT edits are immediately reflected
    assert loaded.brief is not None
    assert loaded.brief.vision == "Live Git Brief Vision"
    assert loaded.prd is not None
    assert loaded.prd.summary == "Live Git Brief Vision"
    assert [s.screen_id for s in loaded.prd.screens] == ["home", "loupe"]
    home_screen = loaded.prd.get_screen("home")
    assert home_screen is not None
    assert home_screen.title == "Contact Sheet v2 (Git Edited)"
    assert home_screen.transitions_to == ["loupe"]
    assert home_screen.ux_scene_id == "scene-home"

    # Visual-engine data is strictly preserved
    assert loaded.design_system.world_name == "Amber Darkroom"
    assert loaded.design_system.tokens.colors["accent"] == "#D97706"
    binding_ids = {b.binding_id for b in loaded.visual_contract.bindings}
    assert "hero-plate" in binding_ids
    assert home_screen.binding_ids.get("web:default")
    adopted = home_screen.adopted_revision("web", "default")
    assert adopted is not None
    assert adopted.revision_id == rev.revision_id

    # build_product_workspace reflects both the live Git edits and preserved visual revisions
    workspace = build_product_workspace(loaded, wstore, reference_store=rstore)
    assert workspace["brief"]["vision"] == "Live Git Brief Vision"
    assert [s["screen_id"] for s in workspace["screens"]] == ["home", "loupe"]
    assert any(e["from"] == "home" and e["to"] == "loupe" for e in workspace["flow_edges"])
    ws_home = next(s for s in workspace["screens"] if s["screen_id"] == "home")
    assert ws_home["title"] == "Contact Sheet v2 (Git Edited)"
    assert ws_home["slots"][0]["active_revision"]["revision_id"] == rev.revision_id

    # Pure function check: overlay_product_onto_bundle does not mutate the input bundle
    raw_bundle = dstore.load_bundle(group, reconcile_product=False)
    assert raw_bundle.prd is not None
    assert [s.screen_id for s in raw_bundle.prd.screens] == ["home"]
    reloaded_proj = pstore.load("darkroom")
    assert reloaded_proj is not None
    projected = overlay_product_onto_bundle(raw_bundle, reloaded_proj)
    assert [s.screen_id for s in projected.prd.screens] == ["home", "loupe"]
    assert [s.screen_id for s in raw_bundle.prd.screens] == ["home"]


def test_find_linked_product_id_matching_and_unlinked(tmp_path: Path) -> None:
    pstore = ProductProjectStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)

    # Gracefully returns None when _products does not exist yet
    assert dstore.find_linked_product_id("missing-group") is None

    pstore.create_project(
        title="Chronicle Reader",
        project_id="chronicle",
        visual_group="Chronicle Web",
    )
    assert dstore.find_linked_product_id("Chronicle Web") == "chronicle"
    assert dstore.find_linked_product_id("chronicle web") == "chronicle"
    assert dstore.find_linked_product_id("chronicle-web") == "chronicle"
    assert dstore.find_linked_product_id("unlinked-group") is None


def test_rest_design_endpoints_expose_ssot_product_id(tmp_path: Path) -> None:
    pstore = ProductProjectStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)

    proj = pstore.create_project(
        title="Pulse Studio",
        project_id="pulse-studio",
        visual_group="pulse-visual",
    )
    sync_project_to_design_store(proj, dstore)
    dstore.save_design_system(DesignSystemSpec(group="standalone-visual", world_name="Standalone"))

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"

        code, listing = _http_json(f"{base}/api/design")
        assert code == 200
        by_group = {g["group"]: g for g in listing["groups"]}
        assert by_group["pulse-visual"]["ssot_product_id"] == "pulse-studio"
        assert by_group["standalone-visual"]["ssot_product_id"] is None

        code, linked = _http_json(f"{base}/api/design/pulse-visual")
        assert code == 200
        assert linked["ssot_product_id"] == "pulse-studio"

        code, unlinked = _http_json(f"{base}/api/design/standalone-visual")
        assert code == 200
        assert unlinked["ssot_product_id"] is None
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()
