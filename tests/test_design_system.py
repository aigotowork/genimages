"""Tests for unified multi-group design system, style catalog, visual contracts, comp tools & REST API."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

import pytest
from PIL import Image

from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts.design_system import (
    ColorStrategy,
    ComparisonEligibility,
    ConceptWorld,
    DesignSystemSpec,
    DesignTokens,
    ProductProfile,
    SurfaceMode,
    VisualBinding,
    VisualGrammar,
    VisualRole,
    VisualScope,
    comparison_eligibility,
)
from genimages.engines import ImpeccableAdapter
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore


def test_visual_binding_role_and_comparison_eligibility() -> None:
    scope = VisualScope(scene="home", region="hero", viewport="1440x900", variant="zh-light")
    insp = VisualBinding(binding_id="b1", role=VisualRole.INSPIRATION, path="/tmp/a.png")
    asset = VisualBinding(binding_id="b2", role=VisualRole.ASSET, run_id="r1", artifact_id="a1")
    base = VisualBinding(
        binding_id="b3",
        role=VisualRole.BASELINE,
        run_id="r1",
        artifact_id="a2",
        scope=scope,
        decision_ref="ADR-004",
        criteria=["hero_crop", "palette_fidelity"],
    )

    assert comparison_eligibility(None, scope) == ComparisonEligibility.UNASSESSED
    assert comparison_eligibility(insp, scope) == ComparisonEligibility.UNASSESSED
    assert comparison_eligibility(asset, scope) == ComparisonEligibility.UNASSESSED
    assert comparison_eligibility(base, scope) == ComparisonEligibility.COMPARABLE
    assert (
        comparison_eligibility(
            base,
            VisualScope(scene="home", region="hero", viewport="390x844", variant="zh-light"),
        )
        == ComparisonEligibility.OUT_OF_SCOPE
    )

    with pytest.raises(ValueError, match="decision_ref"):
        VisualBinding(
            binding_id="bad",
            role=VisualRole.BASELINE,
            path="/tmp/x.png",
            scope=scope,
            decision_ref="",
            criteria=["crop"],
        ).validate()


def test_concept_world_rejects_bland_and_imitation_forms() -> None:
    with pytest.raises(ValueError, match="平庸"):
        ConceptWorld(
            id="bad-bland",
            name="Bad",
            tier="graphic",
            modes=[SurfaceMode.OPERATE],
            form="A generic dashboard with rounded cards",
            grammar=VisualGrammar(),
        ).validate()

    with pytest.raises(ValueError, match="抄袭"):
        ConceptWorld(
            id="bad-copy",
            name="Bad",
            tier="graphic",
            modes=[SurfaceMode.PERSUADE],
            form="Landing page in the style of Linear",
            grammar=VisualGrammar(),
        ).validate()


def test_multi_group_design_store_and_projection(tmp_path: Path) -> None:
    store = DesignSystemStore(tmp_path)
    store.save_product(
        ProductProfile(
            group="MarketingSite",
            title="Walkthrough Official",
            surface_mode=SurfaceMode.PERSUADE,
            audience="Design engineers",
            core_jobs=["Understand value in 3s", "Copy CLI install"],
        )
    )
    store.save_product(
        ProductProfile(
            group="StudioWorkbench",
            title="GenImages Studio",
            surface_mode=SurfaceMode.OPERATE,
            audience="AI designers",
            core_jobs=["Triage 20 images via keyboard"],
        )
    )
    store.save_design_system(
        DesignSystemSpec(
            group="MarketingSite",
            world_id="sunlit-optical-atelier",
            world_name="Sunlit Optical Atelier",
            color_strategy=ColorStrategy.RESTRAINED,
            grammar=VisualGrammar(palette_material="Warm alabaster #FAF9F6"),
            tokens=DesignTokens(colors={"bg": "#FAF9F6", "ink": "#0F172A"}, fonts={"body": "Plus Jakarta Sans"}),
        )
    )

    bundles = store.list_bundles()
    assert {b.group for b in bundles} == {"MarketingSite", "StudioWorkbench"}
    assert store.load_bundle("MarketingSite").product.surface_mode.default_build_path == "comp-led"
    assert store.load_bundle("StudioWorkbench").product.surface_mode.default_build_path == "code-led"

    md_path = store.project_design_md("MarketingSite")
    md_text = md_path.read_text(encoding="utf-8")
    assert 'world: "sunlit-optical-atelier"' in md_text
    assert "#FAF9F6" in md_text


def test_style_catalog_roll_and_custom_world(tmp_path: Path) -> None:
    cstore = StyleCatalogStore(custom_dir=tmp_path / "_catalog")
    for mode in SurfaceMode:
        r1 = cstore.roll(mode, seed="fixed-42", challenger_count=1)
        r2 = cstore.roll(mode, seed="fixed-42", challenger_count=1)
        assert r1.seed_ref == r2.seed_ref
        assert r1.lead.id == r2.lead.id
        assert r1.standing_exit is not None and r1.standing_exit.standing_exit is True
        assert r1.composition is not None and r1.composition.surface == mode

    custom = ConceptWorld(
        id="ink-botanical-atlas",
        name="墨色植物志",
        tier="graphic",
        modes=[SurfaceMode.READ],
        form="Botanical ink specimen sheets on warm cotton stock with fine ruled indices",
        grammar=VisualGrammar(palette_material="Cotton #F9F7F2 + sumi ink #141413"),
    )
    saved = cstore.add_world(custom)
    assert saved.is_file()
    assert any(w.id == "ink-botanical-atlas" for w in cstore.load_worlds())


def test_comp_adapter_grid_and_crop(tmp_path: Path) -> None:
    src = tmp_path / "comp.png"
    Image.new("RGB", (400, 200), (24, 36, 56)).save(src)
    adapter = ImpeccableAdapter()

    grid_out = tmp_path / "grid.png"
    grid_res = adapter.generate_comp_grid(src, grid_out, divisions=10)
    assert grid_out.is_file()
    assert grid_res["width"] == 400 and grid_res["height"] == 200
    assert len(grid_res["palette"]) >= 1

    crop_out = tmp_path / "plate.png"
    crop_res = adapter.crop_region(src, (0.5, 0.25, 0.25, 0.5), crop_out)
    assert crop_out.is_file()
    assert crop_res["width"] == 100 and crop_res["height"] == 100


def test_cli_design_contract_catalog_comp_flow(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    assert cli_main(["catalog", "roll", "--mode", "persuade", "--seed", "s1", "--dir", str(tmp_path)]) == 0
    roll_data = json.loads(capsys.readouterr().out)
    assert roll_data["build_path"] == "comp-led"
    assert roll_data["lead"]["id"]

    assert (
        cli_main(
            [
                "design",
                "set-product",
                "--group",
                "Alpha",
                "--title",
                "Alpha Product",
                "--mode",
                "operate",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    capsys.readouterr()

    assert (
        cli_main(
            [
                "contract",
                "add",
                "--group",
                "Alpha",
                "--id",
                "hero-ref",
                "--role",
                "baseline",
                "--path",
                str(tmp_path / "hero.png"),
                "--scene",
                "home",
                "--region",
                "hero",
                "--viewport",
                "1440x900",
                "--decision",
                "ADR-004",
                "--criteria",
                "crop",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    capsys.readouterr()

    export_path = tmp_path / "visual-contract.json"
    assert cli_main(["contract", "export", "--group", "Alpha", "--out", str(export_path), "--dir", str(tmp_path)]) == 0
    exported = json.loads(export_path.read_text(encoding="utf-8"))
    assert exported["group"] == "Alpha"
    assert len(exported["bindings"]) == 1
    assert exported["bindings"][0]["role"] == "baseline"


def test_gallery_design_and_catalog_rest_api(tmp_path: Path) -> None:
    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=srv.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        req = urllib.request.Request(
            f"{base}/api/design/StudioG/product",
            data=json.dumps({"title": "StudioG", "surface_mode": "operate"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="PATCH",
        )
        with urllib.request.urlopen(req) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            assert data["product"]["default_build_path"] == "code-led"

        req_bind = urllib.request.Request(
            f"{base}/api/design/StudioG/bindings",
            data=json.dumps({"binding_id": "insp-1", "role": "inspiration", "path": "/tmp/mood.png"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req_bind) as resp:
            c_data = json.loads(resp.read().decode("utf-8"))
            assert len(c_data["bindings"]) == 1

        req_roll = urllib.request.Request(
            f"{base}/api/catalog/roll",
            data=json.dumps({"mode": "persuade", "seed": "api-seed"}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req_roll) as resp:
            r_data = json.loads(resp.read().decode("utf-8"))
            assert r_data["build_path"] == "comp-led"
            assert r_data["lead"]["id"]
    finally:
        srv.close()


def test_cli_comp_plate_and_catalog_promote(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    comp_img = tmp_path / "hero_comp.png"
    Image.new("RGB", (400, 200), (250, 249, 246)).save(comp_img)
    plate_out = tmp_path / "hero_plate.png"

    assert (
        cli_main(
            [
                "comp",
                "plate",
                "--group",
                "PlateGroup",
                "--id",
                "hero-artwork",
                "--comp",
                str(comp_img),
                "--bbox",
                "0.5,0.1,0.4,0.8",
                "--out",
                str(plate_out),
                "--redraw",
                "--dry-run",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    plate_res = json.loads(capsys.readouterr().out)
    assert plate_out.is_file()
    assert plate_res["binding"]["role"] == "asset"
    assert plate_res["visual_contract_count"] == 1
    assert len(plate_res["redraw_dry_run_plan"]) == 1

    assert (
        cli_main(
            [
                "catalog",
                "promote",
                "--id",
                "lunar-slate-atelier",
                "--name",
                "月岩工作室",
                "--mode",
                "persuade",
                "--form",
                "Matte lunar slate planes with hairline silver dividers and quiet editorial ink",
                "--group",
                "PlateGroup",
                "--reference-image",
                str(plate_out),
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    prom_res = json.loads(capsys.readouterr().out)
    assert prom_res["world"]["id"] == "lunar-slate-atelier"
    assert prom_res["world"]["reference_image"] == str(plate_out)


def test_set_system_explicit_flags_override_json_and_concurrent_lock(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    spec_file = tmp_path / "spec.json"
    spec_file.write_text(json.dumps({"grammar": {"palette_material": "Paper + ink"}, "tokens": {"colors": {"bg": "#FAF9F6"}}}), encoding="utf-8")
    assert (
        cli_main(
            [
                "design",
                "set-system",
                "--group",
                "LockGroup",
                "--world-id",
                "w1",
                "--color-strategy",
                "committed",
                "--spec-json",
                f"@{spec_file}",
                "--dir",
                str(tmp_path),
            ]
        )
        == 0
    )
    out = json.loads(capsys.readouterr().out)
    assert out["design_system"]["color_strategy"] == "committed"

    store = DesignSystemStore(tmp_path)
    errors: list[Exception] = []

    def worker(idx: int) -> None:
        try:
            store.upsert_binding(
                "LockGroup",
                VisualBinding(binding_id=f"b-{idx}", role=VisualRole.INSPIRATION, path=f"/tmp/img-{idx}.png"),
            )
        except Exception as exc:
            errors.append(exc)

    threads = [threading.Thread(target=worker, args=(i,)) for i in range(8)]
    for th in threads:
        th.start()
    for th in threads:
        th.join()
    assert not errors
    final_bundle = store.load_bundle("LockGroup")
    assert len(final_bundle.visual_contract.bindings) == 8


def test_upstream_challenger_parser_and_catalog_api_promote(tmp_path: Path) -> None:
    sample_stdout = (
        "DIRECTION CONCEPT SEED (key: abcdef1234567890; mode: persuade; source: api)\n"
        "CHALLENGERS:\n"
        "  1. a tidal brass observatory where tide dials govern content rhythm\n"
        "     SOURCE ID: marine-tidal-brass-observatory\n"
        "     CREATIVE SPARK: Rotating brass rings reveal hourly depth charts.\n"
        "     SYSTEM GRAMMAR:\n"
        "       - Palette/material: vellum ground, burnished brass rules, deep navy ink\n"
        "       - Type/composition: condensed serif titles with tabular tide tables\n"
        "       - Topology/navigation: radial dial index\n"
        "       - Controls/state: crisp hairline rings\n"
        "       - Responsive/motion: 180ms calm sweeps\n"
        "     QUALITY BAR: board https://impeccable.style/worlds/cards/demo.webp · hero https://impeccable.style/worlds/cards/demo-hero.webp\n"
    )
    seed_key, challengers = ImpeccableAdapter._parse_challengers(sample_stdout, "persuade")
    assert seed_key == "abcdef1234567890"
    assert len(challengers) == 1
    c0 = challengers[0]
    assert c0["id"] == "marine-tidal-brass-observatory"
    assert c0["source"] == "upstream"
    assert "brass" in c0["spark"].lower()
    assert c0["reference_image"].endswith("demo.webp")

    # Test POST /api/catalog/worlds + GET /api/catalog/cards/<file>
    cards_dir = tmp_path / "_catalog" / "cards"
    cards_dir.mkdir(parents=True, exist_ok=True)
    card_file = cards_dir / "marine-tidal-brass-observatory.webp"
    Image.new("RGB", (64, 48), (18, 36, 62)).save(card_file, format="WEBP")
    c0["reference_image"] = str(card_file)

    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=srv.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        req_save = urllib.request.Request(
            f"{base}/api/catalog/worlds",
            data=json.dumps(c0).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req_save) as resp:
            saved = json.loads(resp.read().decode("utf-8"))
            assert saved["world"]["id"] == "marine-tidal-brass-observatory"
            assert saved["world"]["source"] == "local"

        with urllib.request.urlopen(f"{base}/api/catalog/worlds") as resp:
            cat = json.loads(resp.read().decode("utf-8"))
            match = [w for w in cat["worlds"] if w["id"] == "marine-tidal-brass-observatory"]
            assert len(match) == 1
            assert match[0]["reference_image_url"] == "/api/catalog/cards/marine-tidal-brass-observatory.webp"

        with urllib.request.urlopen(f"{base}/api/catalog/cards/marine-tidal-brass-observatory.webp") as resp:
            assert resp.status == 200
            assert len(resp.read()) > 50
    finally:
        srv.close()


def test_m11_design_explore_inherit_design_and_region_spec(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    anchor_img = tmp_path / "anchor.png"
    Image.new("RGB", (160, 90), (20, 30, 44)).save(anchor_img)

    assert cli_main([
        "design", "set-product", "--group", "Solstice", "--title", "Solstice Audio",
        "--mode", "persuade", "--job", "Compare modular synths", "--dir", str(tmp_path),
    ]) == 0
    capsys.readouterr()

    assert cli_main([
        "design", "set-system", "--group", "Solstice", "--world-id", "abyssal-optics-hud",
        "--world-name", "深渊光学", "--anchor-ref", str(anchor_img),
        "--json", json.dumps({
            "grammar": {"palette_material": "Deep navy #060B14 with brass #D97706 rules"},
            "tokens": {"colors": {"bg": "#060B14", "accent": "#D97706"}},
        }),
        "--dir", str(tmp_path),
    ]) == 0
    capsys.readouterr()

    # 1. design explore --dry-run builds multi-variant exploration jobs grounded in ProductProfile
    assert cli_main([
        "design", "explore", "--group", "Solstice", "--source", "local", "--count", "3",
        "--dry-run", "--dir", str(tmp_path),
    ]) == 0
    exp_out = json.loads(capsys.readouterr().out)
    assert exp_out["dry_run"] is True
    assert len(exp_out["jobs"]) == 3
    assert "Solstice Audio" in exp_out["jobs"][0]["prompt"]
    assert "FULL-BLEED edge-to-edge desktop web page" in exp_out["jobs"][0]["prompt"]
    assert "mobile app screen" not in exp_out["jobs"][0]["prompt"]

    # 2. gen --inherit-design injects locked DesignSystemSpec + anchor_refs automatically
    assert cli_main([
        "gen", "Empty state acoustic wave illustration", "--group", "Solstice",
        "--inherit-design", "--dry-run", "--dir", str(tmp_path),
    ]) == 0
    gen_out = json.loads(capsys.readouterr().out)
    job0 = gen_out["planned_jobs"][0]
    assert "#060B14" in job0["prompt"]
    assert str(anchor_img.resolve()) in job0["refs"]

    # 3. contract add --region-spec persists normalized regions for region-level visual-diff
    assert cli_main([
        "contract", "add", "--group", "Solstice", "--id", "hero-base", "--role", "baseline",
        "--path", str(anchor_img), "--scene", "home", "--region", "hero", "--viewport", "1440x900",
        "--decision-ref", "ADR-004", "--criteria", "hero_crop",
        "--region-spec", "hero_title:text:0.05,0.1,0.45,0.35",
        "--region-spec", "hero_plate:plate:0.55,0.1,0.4,0.75",
        "--dir", str(tmp_path),
    ]) == 0
    con_out = json.loads(capsys.readouterr().out)
    assert len(con_out["bindings"][0]["regions"]) == 2
    assert con_out["bindings"][0]["regions"][0]["id"] == "hero_title"

    # 4. RollResult.select_divergent spreads across polarities and tiers
    from genimages.catalog.store import _infer_polarity

    cstore = StyleCatalogStore()
    r = cstore.roll("operate", seed="div-test", challenger_count=4, source="local")
    picked = r.select_divergent(5)
    assert len(picked) == 5
    pols = {_infer_polarity(w) for w in picked}
    tiers = {w.tier for w in picked}
    assert len(pols) >= 2
    assert len(tiers) >= 2

    # 5. design explore --variants-json accepts top-level JSON array @file
    var_file = tmp_path / "variants.json"
    var_file.write_text(
        json.dumps([{"name": "Drafting Board", "desc": "Blueprint canvas"}, {"name": "Escort Ledger", "desc": "Warm paper"}]),
        encoding="utf-8",
    )
    assert cli_main([
        "design", "explore", "--group", "Solstice", "--variants-json", f"@{var_file}",
        "--count", "2", "--dry-run", "--dir", str(tmp_path),
    ]) == 0
    v_out = json.loads(capsys.readouterr().out)
    assert len(v_out["jobs"]) == 2


def test_m12_orthogonal_facets_four_layer_store_moonshot_and_synthesize(
    tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    global_cat = tmp_path / "global-cat"
    ws_dir = tmp_path / "ws"
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(global_cat))

    # 1. Taxonomy view and global extension
    assert cli_main(["catalog", "taxonomy", "--add-axis", "lineage", "--term", "kinetic-origami", "--global", "--dir", str(ws_dir)]) == 0
    tax_out = json.loads(capsys.readouterr().out)
    assert "kinetic-origami" in tax_out["axes"]["lineage"]

    # 2. Promote with --auto-tag --global persists to user-global layer with 5-axis facets
    img = tmp_path / "specimen.png"
    Image.new("RGB", (160, 90), (242, 236, 224)).save(img)
    assert cli_main([
        "catalog", "promote",
        "--id", "wabi-indigo-folio",
        "--name", "Wabi-Sabi Indigo Folio",
        "--mode", "experience",
        "--form", "Handmade washi paper book-spine spread with indigo ink wash and poetic verse chapters",
        "--reference-image", str(img),
        "--auto-tag", "--global",
        "--dir", str(ws_dir),
    ]) == 0
    prom = json.loads(capsys.readouterr().out)
    assert prom["world"]["source"] == "user-global"
    assert prom["world"]["facets"]["lineage"] == "wabi-sabi-print"
    assert prom["world"]["facets"]["topology"] == "book-spine-spread"
    assert prom["world"]["specimens"]["allow_as_explore_ref"] is False

    # 3. Filter by lineage across a DIFFERENT workspace still sees user-global world
    other_ws = tmp_path / "other-ws"
    assert cli_main(["catalog", "list", "--lineage", "wabi-sabi-print", "--dir", str(other_ws)]) == 0
    listed = json.loads(capsys.readouterr().out)
    assert any(w["id"] == "wabi-indigo-folio" for w in listed["worlds"])

    # 4. Cross-axis synthesize with moonshot register avoids standard SaaS topologies
    assert cli_main([
        "catalog", "synthesize", "--mode", "experience", "--register", "moonshot",
        "--emotion", "romantic", "--count", "4", "--seed", "m12", "--dir", str(ws_dir),
    ]) == 0
    syn = json.loads(capsys.readouterr().out)
    assert len(syn["worlds"]) == 4
    for w in syn["worlds"]:
        assert w["facets"]["topology"] not in {"split-workbench", "card-matrix"}
        assert len(w["governance"]["derived_from"]) == 3

    # 5. design explore --register moonshot injects axiom-inversion rule and forces 4K + no-refs
    assert cli_main(["design", "set-product", "--group", "MoonApp", "--title", "MoonApp", "--mode", "experience", "--dir", str(ws_dir)]) == 0
    capsys.readouterr()
    assert cli_main(["design", "explore", "--group", "MoonApp", "--source", "local", "--register", "moonshot", "--count", "3", "--dry-run", "--dir", str(ws_dir)]) == 0
    m_out = json.loads(capsys.readouterr().out)
    assert len(m_out["jobs"]) == 3
    assert "MOONSHOT AXIOM-INVERSION" in m_out["jobs"][0]["prompt"]
    assert m_out["jobs"][0]["refs"] == []
