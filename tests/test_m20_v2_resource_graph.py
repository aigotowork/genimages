"""Contract, store, workspace graph, CLI, and REST tests for M20-V2 Product Design Resource Graph (ADR-012)."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from genimages.cli import main as cli_main
from genimages.contracts.design_system import (
    ColorStrategy,
    DesignSystemSpec,
    DesignTokens,
    VisualBinding,
    VisualRole,
    VisualScope,
)
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.contracts.prd import PrdScreenSpec, ProductPRD, ScreenRole
from genimages.contracts.resource_graph import (
    DesignRevision,
    RevisionStatus,
    compute_design_hash,
    compute_screen_hash,
    evaluate_slot_freshness,
)
from genimages.contracts.review import ArtifactReview, PinnedComment, ReviewDecision
from genimages.contracts.schemas import SCHEMA_CATALOG, get_schema_document
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite import build_product_workspace


def _make_png(path: Path, rgb: tuple[int, int, int] = (24, 20, 18)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", (120, 80), rgb).save(path, format="PNG")
    return path


def _make_run_with_artifact(
    wstore: WorkspaceStore,
    *,
    group: str,
    title: str,
    artifact_id: str = "art_01",
    rel_path: str = "raw/screen.png",
    review: ArtifactReview | None = None,
) -> tuple[str, Path]:
    run_id, run_dir = wstore.create_run_dir("app_proto", title)
    img_path = _make_png(run_dir / rel_path)
    manifest = RunManifest(
        run_id=run_id,
        mode=GenerationModeKind.APP_PROTO,
        prompt=f"Test prompt for {title}",
        context="test",
        created_at="2026-12-21T00:00:00+00:00",
        model="gemini-3-pro-image-preview",
        image_size="4K",
        aspect_ratio="16:9",
        input_fidelity="high",
        mode_config={},
        group=group,
        title=title,
        artifacts=[
            ArtifactRecord(
                id=artifact_id,
                kind=ArtifactKind.PROTO_FRAME,
                path=rel_path,
                width=120,
                height=80,
                review=review,
            )
        ],
    )
    wstore.save_manifest(run_dir, manifest)
    return run_id, img_path


def _sample_prd(group: str = "songkeep") -> ProductPRD:
    prd = ProductPRD.from_dict(
        {
            "group": group,
            "version": "1.0",
            "summary": "A24-inspired gift song creation and listening vault.",
            "screens": [
                {
                    "screen_id": "home",
                    "title": "Darkroom Home",
                    "route": "/",
                    "role": "anchor",
                    "platforms": ["web"],
                    "states": ["default"],
                    "key_blocks": ["top_nav", "hero_player"],
                    "required_assets": ["wax-seal", "vinyl-plate"],
                    "transitions_to": ["create-studio", "missing-route"],
                },
                {
                    "screen_id": "create-studio",
                    "title": "Create Studio",
                    "route": "/create",
                    "role": "companion",
                    "platforms": ["web"],
                    "states": ["default", "empty"],
                    "key_blocks": ["4-step wizard"],
                    "required_assets": ["wax-seal"],
                    "transitions_to": ["home"],
                },
            ],
        }
    )
    assert prd is not None
    return prd


def _http_json(url: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def test_slot_revision_chain_single_adopted_invariant() -> None:
    screen = PrdScreenSpec(
        screen_id="create-studio",
        title="Create Studio",
        route="/create",
        role=ScreenRole.COMPANION,
        platforms=["web"],
        states=["default"],
        key_blocks=["4-step wizard"],
        transitions_to=["home", "my-songs"],
    )
    r1 = screen.append_revision("web", "default", DesignRevision(path="/tmp/v1.png"), adopt=True)
    assert r1.version == 1 and r1.status == RevisionStatus.ADOPTED

    r2 = screen.append_revision("web", "default", DesignRevision(path="/tmp/v2.png"), adopt=True)
    assert r2.version == 2 and r2.status == RevisionStatus.ADOPTED
    assert r1.status == RevisionStatus.SUPERSEDED
    assert screen.adopted_revision("web", "default") == r2

    # Roll back to r1
    screen.adopt_revision("web", "default", r1.revision_id)
    assert r1.status == RevisionStatus.ADOPTED
    assert r2.status == RevisionStatus.SUPERSEDED

    # Roundtrip preserves transitions_to and revisions
    restored = PrdScreenSpec.from_dict(screen.to_dict())
    assert restored.transitions_to == ["home", "my-songs"]
    assert len(restored.slot_revisions("web", "default")) == 2
    assert restored.adopted_revision("web", "default").revision_id == r1.revision_id

    # Violating single-adopted invariant raises
    bad_dict = restored.to_dict()
    for item in bad_dict["revisions"]["web:default"]:
        item["status"] = "adopted"
    with pytest.raises(ValueError, match="adopted"):
        PrdScreenSpec.from_dict(bad_dict)


def test_deterministic_hash_freshness_detects_prd_and_design_changes() -> None:
    screen = PrdScreenSpec(
        screen_id="create-studio",
        title="Create Studio",
        route="/create",
        key_blocks=["4-step wizard"],
    )
    ds = DesignSystemSpec(
        group="Songkeep",
        world_id="a24-cinema",
        color_strategy=ColorStrategy.COMMITTED,
        tokens=DesignTokens(colors={"bg": "#121110"}),
    )
    h_screen_v1 = compute_screen_hash(screen)
    h_design_v1 = compute_design_hash(ds)

    rev = DesignRevision(
        path="/tmp/v1.png",
        status=RevisionStatus.ADOPTED,
        prd_screen_hash=h_screen_v1,
        design_system_hash=h_design_v1,
    )
    stale, reasons = evaluate_slot_freshness(rev, current_screen_hash=h_screen_v1, current_design_hash=h_design_v1)
    assert stale is False and reasons == []

    # Mutate PRD key_blocks -> stale
    screen.key_blocks.append("Step 5: Wax Seal Preview")
    h_screen_v2 = compute_screen_hash(screen)
    assert h_screen_v2 != h_screen_v1
    stale, reasons = evaluate_slot_freshness(rev, current_screen_hash=h_screen_v2, current_design_hash=h_design_v1)
    assert stale is True and len(reasons) == 1

    # Also mutate DesignSystem token -> 2 stale reasons
    ds.tokens.colors["accent"] = "#E7B84F"
    h_design_v2 = compute_design_hash(ds)
    stale, reasons = evaluate_slot_freshness(rev, current_screen_hash=h_screen_v2, current_design_hash=h_design_v2)
    assert stale is True and len(reasons) == 2


def test_design_store_revision_append_adopt_and_contract_sync(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    dstore.save_design_system(
        DesignSystemSpec(
            group="songkeep",
            world_id="a24-darkroom",
            color_strategy=ColorStrategy.COMMITTED,
            tokens=DesignTokens(colors={"bg": "#12100E"}),
        )
    )
    dstore.save_prd(_sample_prd("songkeep"))

    img1 = _make_png(tmp_path / "home_v1.png")
    img2 = _make_png(tmp_path / "create_v1.png")
    img3 = _make_png(tmp_path / "create_v2.png")

    # Pre-existing baseline binding on home-web-default should keep its baseline role when synced
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(
            binding_id="home-web-default",
            role=VisualRole.BASELINE,
            path=str(img1),
            scope=VisualScope(scene="home", region="full-page", viewport="1440x900"),
            decision_ref="ADR-012",
            criteria=["palette-continuity"],
        ),
    )

    bundle, home_r1 = dstore.append_screen_revision(
        "songkeep",
        "home",
        "web",
        "default",
        path=str(img1),
        adopt=True,
        notes="Initial anchor",
    )
    assert home_r1.version == 1
    assert home_r1.status == RevisionStatus.ADOPTED
    assert home_r1.anchor_revision_id == ""  # anchor does not point to itself
    assert home_r1.binding_id == "home-web-default"
    home_binding = next(b for b in bundle.visual_contract.bindings if b.binding_id == "home-web-default")
    assert home_binding.role == VisualRole.BASELINE

    # Append candidate v1 and v2 on companion screen; anchor_revision_id should record home_r1
    _, c_r1 = dstore.append_screen_revision(
        "songkeep",
        "create-studio",
        "web",
        "default",
        path=str(img2),
        adopt=True,
    )
    assert c_r1.anchor_revision_id == home_r1.revision_id
    assert c_r1.binding_id == "create-studio-web-default"

    _, c_r2 = dstore.append_screen_revision(
        "songkeep",
        "create-studio",
        "web",
        "default",
        path=str(img3),
        adopt=False,
    )
    assert c_r2.version == 2
    assert c_r2.status == RevisionStatus.CANDIDATE

    # Adopt v2 -> v1 becomes superseded and VisualContract points to img3
    bundle, adopted = dstore.adopt_screen_revision("songkeep", "create-studio", "web", "default", c_r2.revision_id)
    assert adopted.revision_id == c_r2.revision_id
    assert adopted.status == RevisionStatus.ADOPTED
    create_binding = next(b for b in bundle.visual_contract.bindings if b.binding_id == "create-studio-web-default")
    assert create_binding.path == str(img3)
    assert bundle.prd is not None
    create_screen = bundle.prd.get_screen("create-studio")
    assert create_screen is not None
    assert create_screen.binding_ids["web:default"] == "create-studio-web-default"
    assert create_screen.slot_revisions("web", "default")[0].status == RevisionStatus.SUPERSEDED


def test_build_product_workspace_freshness_reviews_flows_assets_and_readiness(tmp_path: Path) -> None:
    wstore = WorkspaceStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    ds = DesignSystemSpec(
        group="songkeep",
        world_id="a24-darkroom",
        color_strategy=ColorStrategy.COMMITTED,
        tokens=DesignTokens(colors={"bg": "#12100E", "accent": "#E8A24A"}),
    )
    dstore.save_design_system(ds)
    prd = _sample_prd("songkeep")
    dstore.save_prd(prd)

    # Create runs with artifacts + a revise review on create-studio
    home_run_id, _ = _make_run_with_artifact(
        wstore,
        group="songkeep",
        title="home-v1",
        artifact_id="a_home",
        review=ArtifactReview(score=5, decision=ReviewDecision.ADOPT, summary="Locked anchor"),
    )
    create_run_id, _ = _make_run_with_artifact(
        wstore,
        group="songkeep",
        title="create-v1",
        artifact_id="a_create",
        review=ArtifactReview(
            score=3,
            decision=ReviewDecision.REVISE,
            summary="Tighten step spacing",
            comments=[PinnedComment(text="Increase contrast on step 2", point=(0.3, 0.4))],
        ),
    )
    asset_run_id, asset_img = _make_run_with_artifact(
        wstore,
        group="songkeep",
        title="wax-seal",
        artifact_id="a_seal",
    )

    dstore.append_screen_revision(
        "songkeep", "home", "web", "default", run_id=home_run_id, artifact_id="a_home", adopt=True
    )
    dstore.append_screen_revision(
        "songkeep", "create-studio", "web", "default", run_id=create_run_id, artifact_id="a_create", adopt=True
    )
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(
            binding_id="wax-seal",
            role=VisualRole.ASSET,
            run_id=asset_run_id,
            artifact_id="a_seal",
            path=str(asset_img),
            label="Crimson Wax Seal",
        ),
    )

    ws = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    assert ws["has_prd"] is True
    assert ws["group"] == "songkeep"
    assert ws["anchor_revision_id"] != ""

    # Hydrated URLs & review metadata
    screens_by_id = {s["screen_id"]: s for s in ws["screens"]}
    home_slot = screens_by_id["home"]["slots"][0]
    assert home_slot["status"] == "adopted"
    assert home_slot["stale"] is False
    assert home_slot["active_revision"]["thumb_url"] == f"/thumb/{home_run_id}/raw/screen.png?w=480"
    assert home_slot["active_revision"]["file_url"] == f"/files/{home_run_id}/raw/screen.png"
    assert home_slot["active_revision"]["review_score"] == 5
    assert home_slot["active_revision"]["review_decision"] == "adopt"

    # Revise requested + missing slot + missing asset
    assert len(ws["todos"]["revise_requested"]) == 1
    assert ws["todos"]["revise_requested"][0]["screen_id"] == "create-studio"
    assert ws["todos"]["revise_requested"][0]["review_comments_count"] == 1
    assert len(ws["todos"]["missing_slots"]) == 1
    assert ws["todos"]["missing_slots"][0]["cell_key"] == "web:empty"
    assert len(ws["todos"]["missing_assets"]) == 1
    assert ws["todos"]["missing_assets"][0]["asset_id"] == "vinyl-plate"

    # Flow edges
    edges = {(e["from"], e["to"]): e["target_exists"] for e in ws["flow_edges"]}
    assert edges[("home", "create-studio")] is True
    assert edges[("home", "missing-route")] is False
    assert edges[("create-studio", "home")] is True

    # M:N assets usage
    assets_by_id = {a["asset_id"]: a for a in ws["assets"]}
    assert assets_by_id["wax-seal"]["status"] == "bound"
    assert assets_by_id["wax-seal"]["used_by_screens"] == ["home", "create-studio"]
    assert assets_by_id["wax-seal"]["thumb_url"] == f"/thumb/{asset_run_id}/raw/screen.png?w=480"
    assert assets_by_id["vinyl-plate"]["status"] == "missing"
    assert assets_by_id["vinyl-plate"]["used_by_screens"] == ["home"]

    # Readiness: 3 slots (1 ready: home, 1 revise: create default, 1 missing: create empty) + 2 assets (1 bound, 1 missing) -> 2/5 = 40%
    assert ws["readiness"]["total_slots"] == 3
    assert ws["readiness"]["adopted_slots"] == 2
    assert ws["readiness"]["missing_slots"] == 1
    assert ws["readiness"]["revise_slots"] == 1
    assert ws["readiness"]["total_assets"] == 2
    assert ws["readiness"]["bound_assets"] == 1
    assert ws["readiness"]["missing_assets"] == 1
    assert ws["readiness"]["readiness_pct"] == 40

    # Next actions contain exact runnable CLI commands
    assert any("genimages review feedback" in cmd for cmd in ws["next_actions"])
    assert any("genimages suite run --group songkeep --only-missing" in cmd for cmd in ws["next_actions"])

    # Mutate PRD key_blocks & DesignSystem token -> stale propagation
    bundle = dstore.load_bundle("songkeep")
    assert bundle.prd is not None
    bundle.prd.get_screen("create-studio").key_blocks.append("Step 5: Share Link")  # type: ignore[union-attr]
    dstore.save_prd(bundle.prd)
    ds.tokens.colors["accent"] = "#FFCC00"
    dstore.save_design_system(ds)

    ws_stale = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    assert ws_stale["readiness"]["stale_slots"] == 2
    stale_by_sid = {s["screen_id"]: s for s in ws_stale["todos"]["stale_slots"]}
    assert len(stale_by_sid["home"]["reasons"]) == 1  # design system changed
    assert len(stale_by_sid["create-studio"]["reasons"]) == 2  # PRD + design system changed

    # Backward-compat virtual v1 hydration when binding_ids exists without revisions
    legacy_img = _make_png(tmp_path / "legacy_empty.png")
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="legacy-empty", role=VisualRole.INSPIRATION, path=str(legacy_img)),
    )
    dstore.bind_prd_screen_cell("songkeep", "create-studio", "web", "empty", "legacy-empty")
    ws_legacy = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    create_slots = {sl["cell_key"]: sl for sl in next(s for s in ws_legacy["screens"] if s["screen_id"] == "create-studio")["slots"]}
    assert create_slots["web:empty"]["status"] == "adopted"
    assert create_slots["web:empty"]["active_revision"]["revision_id"] == "v1-legacy-empty"


def test_cli_product_commands_and_schema(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    dstore = DesignSystemStore(tmp_path)
    dstore.save_prd(_sample_prd("songkeep"))
    img1 = _make_png(tmp_path / "p1.png")
    img2 = _make_png(tmp_path / "p2.png")

    # Schema registration
    assert "product" in SCHEMA_CATALOG
    assert get_schema_document("product")["title"] == "product"
    assert "product" in get_schema_document()["commands"]

    rc = cli_main(["schema", "product"])
    assert rc == 0
    assert json.loads(capsys.readouterr().out)["title"] == "product"

    # product status
    rc = cli_main(["product", "status", "--group", "songkeep", "--dir", str(tmp_path)])
    assert rc == 0
    st0 = json.loads(capsys.readouterr().out)
    assert st0["readiness"]["missing_slots"] == 3

    # product add-revision (v1 adopted, v2 candidate)
    rc = cli_main(
        [
            "product",
            "add-revision",
            "--group",
            "songkeep",
            "--screen",
            "home",
            "--platform",
            "web",
            "--state",
            "default",
            "--path",
            str(img1),
            "--adopt",
            "--notes",
            "v1 anchor",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    added1 = json.loads(capsys.readouterr().out)
    assert added1["revision"]["version"] == 1
    assert added1["revision"]["status"] == "adopted"

    rc = cli_main(
        [
            "product",
            "add-revision",
            "--group",
            "songkeep",
            "--screen",
            "home",
            "--path",
            str(img2),
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    added2 = json.loads(capsys.readouterr().out)
    rev2_id = added2["revision"]["revision_id"]
    assert added2["revision"]["status"] == "candidate"

    # product adopt v2
    rc = cli_main(
        [
            "product",
            "adopt",
            "--group",
            "songkeep",
            "--screen",
            "home",
            "--revision",
            rev2_id,
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    adopted = json.loads(capsys.readouterr().out)
    assert adopted["revision"]["revision_id"] == rev2_id
    assert adopted["revision"]["status"] == "adopted"


def test_gallery_rest_workspace_revisions_and_adopt(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    dstore.save_prd(_sample_prd("songkeep"))
    img1 = _make_png(tmp_path / "rest_v1.png")
    img2 = _make_png(tmp_path / "rest_v2.png")

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0, lan_ip="127.0.0.1")
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"

    try:
        st, ws = _http_json(f"{base}/api/design/songkeep/workspace")
        assert st == 200
        assert ws["group"] == "songkeep"
        assert ws["has_prd"] is True
        assert ws["readiness"]["missing_slots"] == 3

        st, created1 = _http_json(
            f"{base}/api/design/songkeep/screens/home/revisions",
            method="POST",
            body={"platform": "web", "state": "default", "path": str(img1), "adopt": True, "notes": "REST v1"},
        )
        assert st == 201
        assert created1["revision"]["version"] == 1
        assert created1["revision"]["status"] == "adopted"
        assert created1["workspace"]["readiness"]["adopted_slots"] == 1

        st, created2 = _http_json(
            f"{base}/api/design/songkeep/screens/home/revisions",
            method="POST",
            body={"platform": "web", "state": "default", "path": str(img2), "adopt": False},
        )
        assert st == 201
        rev2_id = created2["revision"]["revision_id"]
        assert created2["revision"]["version"] == 2
        assert created2["revision"]["status"] == "candidate"

        st, adopted = _http_json(
            f"{base}/api/design/songkeep/screens/home/adopt",
            method="POST",
            body={"platform": "web", "state": "default", "revision_id": rev2_id},
        )
        assert st == 200
        assert adopted["revision"]["revision_id"] == rev2_id
        assert adopted["revision"]["status"] == "adopted"
        assert adopted["workspace"]["anchor_revision_id"] == rev2_id
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_save_prd_preserves_revisions_and_triggers_stale_and_validates_enums(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    wstore = WorkspaceStore(tmp_path)
    dstore.save_prd(_sample_prd("songkeep"))
    img = _make_png(tmp_path / "v1.png")
    _, rev = dstore.append_screen_revision("songkeep", "create-studio", "web", "default", path=str(img), adopt=True)

    # Update PRD without passing revisions/binding_ids (typical `prd set` workflow)
    updated_prd = _sample_prd("songkeep")
    updated_prd.get_screen("create-studio").key_blocks.append("Step 5: Wax Seal Preview")
    dstore.save_prd(updated_prd)

    ws = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    create_screen = next(s for s in ws["screens"] if s["screen_id"] == "create-studio")
    assert len(create_screen["current_screen_hash"]) == 12
    slot = next(sl for sl in create_screen["slots"] if sl["cell_key"] == "web:default")
    assert slot["active_revision"] is not None
    assert slot["active_revision"]["revision_id"] == rev.revision_id
    assert slot["stale"] is True
    assert any("PRD" in r for r in slot["stale_reasons"])
    assert any(t["screen_id"] == "create-studio" for t in ws["todos"]["stale_slots"])

    # Candidate revision with `revise` review must surface in todos even while v1 is adopted
    cand_run_id, _ = _make_run_with_artifact(
        wstore,
        group="songkeep",
        title="Candidate v2",
        artifact_id="a_cand",
        review=ArtifactReview(score=4, decision=ReviewDecision.REVISE, summary="Tighten header"),
    )
    dstore.append_screen_revision(
        "songkeep", "create-studio", "web", "default", run_id=cand_run_id, artifact_id="a_cand", adopt=False
    )
    ws2 = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    c_screen2 = next(s for s in ws2["screens"] if s["screen_id"] == "create-studio")
    c_slot2 = next(sl for sl in c_screen2["slots"] if sl["cell_key"] == "web:default")
    assert c_slot2["needs_revise"] is True
    assert any(t["artifact_id"] == "a_cand" for t in ws2["todos"]["revise_requested"])

    # Once a superseded v1 had `revise`, adopting a clean v2 must clear `needs_revise`
    dstore.adopt_screen_revision("songkeep", "create-studio", "web", "default", dstore.load_bundle("songkeep").prd.get_screen("create-studio").slot_revisions("web", "default")[-1].revision_id)
    clean_run_id, _ = _make_run_with_artifact(wstore, group="songkeep", title="Clean v3", artifact_id="a_clean")
    dstore.append_screen_revision("songkeep", "create-studio", "web", "default", run_id=clean_run_id, artifact_id="a_clean", adopt=True)
    ws3 = build_product_workspace(dstore.load_bundle("songkeep"), wstore)
    c_screen3 = next(s for s in ws3["screens"] if s["screen_id"] == "create-studio")
    c_slot3 = next(sl for sl in c_screen3["slots"] if sl["cell_key"] == "web:default")
    assert c_slot3["needs_revise"] is False
    assert not any(t["screen_id"] == "create-studio" for t in ws3["todos"]["revise_requested"])

    # Verify fallback YAML scene parser ignores nested component/user_need `id:` lines
    sg_file = tmp_path / "ux-scene-graph.yaml"
    sg_file.write_text(
        "version: 3\n"
        "user_needs:\n"
        "  - id: need_one\n"
        "scenes:\n"
        "  - id: home\n"
        "    components:\n"
        "      - id: top_nav\n"
        "  - id: create_studio\n"
        "    components:\n"
        "      - id: composer\n",
        encoding="utf-8",
    )
    from genimages.contracts.prd import _extract_scene_ids_from_yaml
    assert _extract_scene_ids_from_yaml(sg_file) == ["home", "create_studio"]

    with pytest.raises(ValueError, match="platform"):
        dstore.append_screen_revision("songkeep", "home", "smartwatch", "default", path=str(img))
    with pytest.raises(ValueError, match="state"):
        dstore.append_screen_revision("songkeep", "home", "web", "bogus-state", path=str(img))
