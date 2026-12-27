"""Comprehensive tests for V4 Unified Product Domain, Hybrid Markdown, Collaboration Primitives, REST, CLI, and Schemas (ADR-016)."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

import pytest

from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts import (
    ActorRef,
    AgentProposal,
    CollabThread,
    ComponentSpec,
    DesignDecision,
    DesignSystemSpec,
    PrdEntity,
    PrdScreenSpec,
    ProductPRD,
    ProductProject,
    ScreenRole,
    VisualBinding,
    VisualRegion,
    VisualRole,
    VisualScope,
    get_schema_document,
)
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.contracts.token_export import CodeRecipe
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import (
    ProductProjectStore,
    build_hydrated_product_project,
    build_resource_catalog,
    sync_project_to_design_store,
)
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore


def _json_req(url: str, *, method: str = "GET", body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def test_zero_image_project_has_empty_recipes_and_no_write_on_get(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")

    # Seed a local recipe in catalog
    cstore.add_recipe(
        CodeRecipe(
            id="darkroom-card",
            title="Darkroom Card",
            family_id="editorial",
            world_id="songkeep-darkroom",
            framework="react-vite",
            verification_evidence={"probe_hard_defects": 0},
        ),
        scope="local",
    )

    # Seed a legacy PRD bundle — list_projects() MUST NOT write to _products/
    dstore.save_prd(
        ProductPRD(
            group="LegacyOnly",
            summary="Legacy summary",
            screens=[PrdScreenSpec(screen_id="home", title="Home", route="/", role=ScreenRole.ANCHOR)],
        )
    )
    listed = pstore.list_projects(design_store=dstore, reference_store=rstore)
    assert len(listed) == 1
    assert not (tmp_path / "_products" / f"{listed[0].id}.json").exists()
    assert not (tmp_path / "_products").exists()

    # Zero-image project with no visual_group gets recipes == []
    created = pstore.create_project(
        title="Fresh Idea",
        tagline="Start from zero",
        concept_md="# Fresh Idea\n\nFreeform markdown narrative.",
    )
    assert created.concept.body_md.startswith("# Fresh Idea")
    assert created.concept.content_hash == created.concept.compute_hash()

    hydrated = build_hydrated_product_project(
        created,
        wstore=wstore,
        design_store=dstore,
        reference_store=rstore,
        catalog_store=cstore,
    )
    assert hydrated["recipes"] == []
    assert hydrated["concept"]["body_md"] == "# Fresh Idea\n\nFreeform markdown narrative."
    assert hydrated["collab"] == {"threads": [], "decisions": [], "proposals": []}

    # Explicitly referencing a recipe_id in components includes ONLY that recipe
    created.components.append(ComponentSpec(component_id="card", name="Card", recipe_id="darkroom-card"))
    hydrated2 = build_hydrated_product_project(
        created,
        wstore=wstore,
        design_store=dstore,
        reference_store=rstore,
        catalog_store=cstore,
    )
    assert [r["id"] for r in hydrated2["recipes"]] == ["darkroom-card"]


def test_bidirectional_prd_sync_and_stale_propagation(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)

    # Create PRD with 1 screen and an adopted revision
    dstore.save_prd(
        ProductPRD(
            group="SyncApp",
            summary="Initial summary",
            entities=[PrdEntity(name="Song", fields=["id", "title"], invariants=["title non-empty"])],
            journeys=["User opens home and edits song"],
            screens=[PrdScreenSpec(screen_id="home", title="Home", route="/", role=ScreenRole.ANCHOR, key_blocks=["Nav"])],
        )
    )
    img = tmp_path / "home.png"
    img.write_bytes(b"fake-png")
    dstore.append_screen_revision("SyncApp", "home", "web", "default", path=str(img), adopt=True)

    # Add a baseline binding with region
    dstore.upsert_binding(
        "SyncApp",
        VisualBinding(
            binding_id="home-baseline",
            role=VisualRole.BASELINE,
            path=str(img),
            label="Home Baseline",
            scope=VisualScope(scene="home", region="hero", viewport="1440x900"),
            decision_ref="ADR-001",
            criteria=["Match hero hierarchy"],
            regions=[VisualRegion(id="hero", kind="plate", bbox=(0.0, 0.0, 1.0, 0.5))],
        ),
    )

    proj = pstore.get_project("syncapp", design_store=dstore, reference_store=rstore)
    assert proj is not None

    # Edit home screen + add new screen -> sync to DesignSystemStore
    proj.apply_screen_patch("home", {"key_blocks": ["Nav", "New Hero Stage"], "spec_md": "## Home Spec"})
    proj.apply_flow_patch(
        {
            "add_node": {"screen_id": "library", "title": "Library", "route": "/library", "role": "companion"},
            "add_edge": {"from_screen": "home", "to_screen": "library", "trigger": "Open Library", "kind": "primary"},
        }
    )
    saved = pstore.save(proj)
    sync_project_to_design_store(saved, dstore)

    # Verify PRD now has both screens, preserves entities/journeys/revisions, and marks home slot stale
    bundle = dstore.load_bundle("SyncApp")
    assert bundle.prd is not None
    assert [s.screen_id for s in bundle.prd.screens] == ["home", "library"]
    assert len(bundle.prd.entities) == 1
    assert bundle.prd.journeys == ["User opens home and edits song"]

    hydrated = build_hydrated_product_project(
        saved, wstore=wstore, design_store=dstore, reference_store=rstore
    )
    assert len(hydrated["entities"]) == 1
    assert hydrated["journeys"] == ["User opens home and edits song"]
    assert len(hydrated["baseline_regions"]) == 1
    assert hydrated["baseline_regions"][0]["binding_id"] == "home-baseline"
    assert len(hydrated["todos"]["stale_slots"]) == 1
    assert hydrated["todos"]["stale_slots"][0]["screen_id"] == "home"
    # Next actions should surface stale slot as P0
    assert any(a["id"] == "slots-stale" and a["priority"] == "p0" for a in hydrated["next_actions"])


def test_processed_asset_path_priority_and_route_scoped_audit(tmp_path: Path, live_probe_metadata: dict) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)

    # Create a run with raw PNG and processed WebP tile
    run_id = "run_tex_01"
    run_dir = wstore.runs_dir / run_id
    (run_dir / "raw").mkdir(parents=True)
    (run_dir / "processed").mkdir(parents=True)
    raw_png = run_dir / "raw" / "grain.png"
    proc_webp = run_dir / "processed" / "grain_tile_1024.webp"
    raw_png.write_bytes(b"raw")
    proc_webp.write_bytes(b"webp")

    manifest = RunManifest(
        run_id=run_id,
        mode=GenerationModeKind.STANDARD,
        prompt="grain",
        context="",
        created_at="2026-12-22T00:00:00Z",
        model="gpt-image-2.6-flare",
        image_size="4K",
        aspect_ratio="1:1",
        input_fidelity="high",
        mode_config={},
        title="A" * 100,
        group="TexApp",
        artifacts=[
            ArtifactRecord(id="art1", kind=ArtifactKind.RAW, path="raw/grain.png", label="B" * 95),
        ],
    )
    wstore.save_manifest(run_dir, manifest)

    # Bind asset with run_id/artifact_id pointing to raw AND path pointing to processed WebP
    dstore.upsert_binding(
        "TexApp",
        VisualBinding(
            binding_id="songkeep-darkroom-grain",
            role=VisualRole.ASSET,
            run_id=run_id,
            artifact_id="art1",
            path=str(proc_webp),
            label="Darkroom Grain",
        ),
    )

    # Create project dir with probe ONLY for root route "/"
    app_dir = tmp_path / "demo_app"
    exp_dir = app_dir / ".pm" / "experiments"
    exp_dir.mkdir(parents=True)
    sg_path = app_dir / ".pm" / "ux-scene-graph.yaml"
    sg_path.write_text("scenes: []\n", encoding="utf-8")
    (exp_dir / "root-probe.json").write_text(
        json.dumps(
            {
                **live_probe_metadata,
                "target": "http://127.0.0.1:5173/",
                "summary": {"hard_defect_count": 0, "advisory_count": 2, "p2": 2},
                "advisory": [
                    {"rule": "contrast", "severity": "P2", "category": "a11y", "message": "Low contrast", "viewport": "1440x900"},
                    {"rule": "spacing", "severity": "P2", "category": "layout", "message": "Tight gap", "viewport": "1440x900"},
                ],
            }
        ),
        encoding="utf-8",
    )

    dstore.save_prd(
        ProductPRD(
            group="TexApp",
            ux_scene_graph_path=str(sg_path),
            screens=[
                PrdScreenSpec(screen_id="home", title="Home", route="/", role=ScreenRole.ANCHOR),
                PrdScreenSpec(screen_id="settings", title="Settings", route="/settings", role=ScreenRole.COMPANION),
            ],
        )
    )

    proj = pstore.get_project("texapp", design_store=dstore, reference_store=rstore)
    assert proj is not None
    proj.live_base_url = "http://127.0.0.1:5173"
    hydrated = build_hydrated_product_project(
        proj, wstore=wstore, design_store=dstore, reference_store=rstore
    )

    # Processed asset path priority (P1)
    grain_asset = next(a for a in hydrated["assets"] if a["asset_id"] == "songkeep-darkroom-grain")
    assert grain_asset["abs_path"].endswith("grain_tile_1024.webp")
    assert grain_asset["file_url"] == f"/files/{run_id}/processed/grain_tile_1024.webp"

    # Route-scoped audit isolation (P1)
    nodes_by_id = {n["screen_id"]: n for n in hydrated["flow"]["nodes"]}
    assert nodes_by_id["home"]["screen_audit"]["audited"] is True
    assert nodes_by_id["home"]["screen_audit"]["advisory_count"] == 2
    assert len(nodes_by_id["home"]["screen_audit"]["findings"]) == 2
    assert nodes_by_id["home"]["representation_flags"]["audit"] is True

    assert nodes_by_id["settings"]["screen_audit"]["audited"] is False
    assert nodes_by_id["settings"]["screen_audit"]["advisory_count"] == 0
    assert nodes_by_id["settings"]["screen_audit"]["findings"] == []
    assert nodes_by_id["settings"]["representation_flags"]["audit"] is False

    # Next actions should include unaudited routes and P2 advisories
    action_ids = {a["id"] for a in hydrated["next_actions"]}
    assert "routes-unaudited" in action_ids
    assert "audit-advisories" in action_ids

    # Resource catalog pagination and title truncation <= 72 chars
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    cat = build_resource_catalog(
        wstore=wstore, reference_store=rstore, catalog_store=cstore, provider="genimages", limit=1, offset=0
    )
    assert cat["limit"] == 1
    assert cat["offset"] == 0
    assert len(cat["items"]) == 1
    assert len(cat["items"][0]["title"]) <= 72
    assert cat["items"][0]["title"].endswith("…")


def test_v4_collab_rest_cli_and_schemas_roundtrip(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    # Schemas check
    pp_schema = get_schema_document("product-project")
    assert "body_md" in pp_schema["properties"]["concept"]["properties"]
    assert "spec_md" in pp_schema["properties"]["flow"]["properties"]["nodes"]["items"]["properties"]
    assert "collab" in pp_schema["properties"]
    assert get_schema_document("design-system")["title"] == "DesignSystemSpec"
    assert get_schema_document("collab")["title"] == "CollabPrimitives"

    # CLI create with --concept-md, show with --id AND positional
    assert (
        cli_main(
            [
                "product",
                "create",
                "--title",
                "Pulse Studio",
                "--tagline",
                "Audio craft",
                "--concept-md",
                "# Pulse\nInitial draft",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    created_cli = json.loads(capsys.readouterr().out)
    assert created_cli["id"] == "pulse-studio"
    assert created_cli["concept"]["body_md"] == "# Pulse\nInitial draft"

    assert cli_main(["product", "show", "--id", "pulse-studio", "--dir", str(tmp_path)]) == 0
    shown = json.loads(capsys.readouterr().out)
    assert shown["id"] == "pulse-studio"

    # CLI thread add / reply / resolve
    assert (
        cli_main(
            [
                "product",
                "thread",
                "--id",
                "pulse-studio",
                "--add",
                "--title",
                "Waveform density",
                "--target",
                "screen:home#spec",
                "--kind",
                "question",
                "--body",
                "Should we default to 2x zoom?",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    thr_out = json.loads(capsys.readouterr().out)["thread"]
    tid = thr_out["thread_id"]
    assert len(thr_out["messages"]) == 1

    assert (
        cli_main(
            [
                "product",
                "thread",
                "pulse-studio",
                "--reply",
                tid,
                "--body",
                "Yes, 2x zoom is clearer.",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    thr_reply = json.loads(capsys.readouterr().out)["thread"]
    assert len(thr_reply["messages"]) == 2

    assert cli_main(["product", "thread", "pulse-studio", "--resolve", tid, "--dir", str(tmp_path)]) == 0
    assert json.loads(capsys.readouterr().out)["thread"]["status"] == "resolved"

    # CLI decision add
    assert (
        cli_main(
            [
                "product",
                "decision",
                "pulse-studio",
                "--add",
                "--title",
                "Default 2x waveform zoom",
                "--rationale",
                "Improves beat alignment accuracy",
                "--affected",
                "screen:home#spec",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    dec_out = json.loads(capsys.readouterr().out)["decision"]
    assert dec_out["title"] == "Default 2x waveform zoom"

    # CLI proposal add & apply
    assert (
        cli_main(
            [
                "product",
                "proposal",
                "pulse-studio",
                "--add",
                "--title",
                "Update concept vision",
                "--stage",
                "concept",
                "--patch-type",
                "concept",
                "--json",
                json.dumps({"vision": "Precision audio craft", "status": "proposed"}),
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    prop_out = json.loads(capsys.readouterr().out)["proposal"]
    prop_id = prop_out["proposal_id"]
    assert prop_out["status"] == "pending"

    assert cli_main(["product", "proposal", "pulse-studio", "--apply", prop_id, "--dir", str(tmp_path)]) == 0
    assert json.loads(capsys.readouterr().out)["proposal"]["status"] == "applied"

    # REST server roundtrip for threads, decisions, proposals (apply + reject), and /api workbenches
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0, lan_ip="127.0.0.1")
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        api_idx = _json_req(f"{base}/api")
        assert "workbenches" in api_idx
        assert "bootstrap" in api_idx
        assert "POST /api/products/<id>/proposals" in api_idx["endpoints"]

        # Create thread via REST
        p1 = _json_req(
            f"{base}/api/products/pulse-studio/threads",
            method="POST",
            body={
                "title": "Darkroom contrast",
                "target_ref": "system",
                "kind": "issue",
                "body_md": "Check muted text contrast",
                "author": {"kind": "human", "name": "lead"},
            },
        )
        rest_tid = p1["collab"]["threads"][-1]["thread_id"]
        assert p1["stats"]["open_threads"] == 1

        # Reply + resolve via REST
        p2 = _json_req(
            f"{base}/api/products/pulse-studio/threads/{rest_tid}/messages",
            method="POST",
            body={"author": {"kind": "agent", "name": "gemini"}, "body_md": "Raised muted text to #A8A29E"},
        )
        assert len(p2["collab"]["threads"][-1]["messages"]) == 2

        p3 = _json_req(
            f"{base}/api/products/pulse-studio/threads/{rest_tid}",
            method="PATCH",
            body={"status": "resolved"},
        )
        assert p3["stats"]["open_threads"] == 0

        # Decision via REST
        p4 = _json_req(
            f"{base}/api/products/pulse-studio/decisions",
            method="POST",
            body={"title": "Use warm zinc text", "rationale_md": "AA compliant", "affected_refs": ["system"]},
        )
        assert p4["stats"]["decisions_count"] == 2

        # Proposal create + apply (screen patch) via REST
        p5 = _json_req(
            f"{base}/api/products/pulse-studio/proposals",
            method="POST",
            body={
                "title": "Enrich home spec",
                "rationale_md": "Clarify primary CTA",
                "target_stage": "flow",
                "patch_type": "screen",
                "patch_payload": {"screen_id": "home", "spec_md": "# Home\nPrimary CTA starts recording."},
            },
        )
        pid_apply = p5["collab"]["proposals"][-1]["proposal_id"]
        assert p5["stats"]["pending_proposals"] == 1

        p6 = _json_req(f"{base}/api/products/pulse-studio/proposals/{pid_apply}/apply", method="POST", body={})
        assert p6["stats"]["pending_proposals"] == 0
        home_node = next(n for n in p6["flow"]["nodes"] if n["screen_id"] == "home")
        assert "Primary CTA starts recording." in home_node["spec_md"]

        # Proposal create + reject via REST
        p7 = _json_req(
            f"{base}/api/products/pulse-studio/proposals",
            method="POST",
            body={
                "title": "Bad rename",
                "target_stage": "concept",
                "patch_type": "meta",
                "patch_payload": {"title": "Wrong Name"},
            },
        )
        pid_reject = p7["collab"]["proposals"][-1]["proposal_id"]
        p8 = _json_req(f"{base}/api/products/pulse-studio/proposals/{pid_reject}/reject", method="POST", body={})
        assert p8["title"] == "Pulse Studio"
        rejected = next(pr for pr in p8["collab"]["proposals"] if pr["proposal_id"] == pid_reject)
        assert rejected["status"] == "rejected"
    finally:
        server.close()
        t.join(timeout=2)
