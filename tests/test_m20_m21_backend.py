"""Tests for M20 (PRD Fusion & Multi-Screen Suite) and M21 (Token Export, CodeRecipe, Hook Installer)."""

from __future__ import annotations

import json
import os
import subprocess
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
    VisualGrammar,
    VisualRole,
)
from genimages.contracts.prd import ProductPRD
from genimages.contracts.schemas import SCHEMA_CATALOG, get_schema_document
from genimages.contracts.token_export import CodeRecipe
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.suite import audit_suite_consistency, plan_suite, resolve_anchor_refs


def _make_solid_image(path: Path, rgb: tuple[int, int, int], size: tuple[int, int] = (160, 120)) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new("RGB", size, rgb).save(path, format="PNG")
    return path


def _sample_prd_dict(group: str = "songkeep") -> dict[str, Any]:
    return {
        "group": group,
        "version": "1.0",
        "summary": "A24-inspired gift song creation and listening vault.",
        "entities": [
            {
                "name": "GiftSong",
                "fields": ["id", "title", "recipient", "audio_url"],
                "invariants": ["audio_url must be non-empty when published"],
            }
        ],
        "journeys": [
            "Landing -> Create Gift Song -> Preview & Dedicate -> Share Vault Link",
        ],
        "screens": [
            {
                "screen_id": "home",
                "title": "Darkroom Home",
                "route": "/",
                "role": "anchor",
                "ux_scene_id": "scene-home",
                "platforms": ["web", "mobile"],
                "states": ["default"],
                "summary": "Primary editorial filmstrip showcase with immediate listening trigger.",
                "key_blocks": ["top_nav", "hero_player", "contact_sheet_rail"],
            },
            {
                "screen_id": "create-studio",
                "title": "Song Creation Studio",
                "route": "/create",
                "role": "companion",
                "ux_scene_id": "scene-create",
                "platforms": ["web", "mobile"],
                "states": ["default", "empty"],
                "summary": "Guided lyric and mood composition studio.",
                "key_blocks": ["step_rail", "mood_selector", "dedication_editor"],
            },
        ],
    }


def _sample_design_spec(group: str = "songkeep", anchor_refs: list[str] | None = None) -> DesignSystemSpec:
    return DesignSystemSpec(
        group=group,
        world_id="a24-darkroom",
        world_name="A24 Darkroom",
        color_strategy=ColorStrategy.COMMITTED,
        grammar=VisualGrammar(
            palette_material="Obsidian darkroom paper with warm amber safelight glow",
            type_composition="Editorial serif display paired with crisp monospace metadata",
            topology_navigation="Minimal top rail with horizontal filmstrip bands",
            controls_state="Tactile amber focus rings and subtle film grain",
        ),
        tokens=DesignTokens(
            colors={"bg": "#12100E", "surface": "#1E1A16", "accent": "#E8A24A", "ink": "#F4EDE2"},
            fonts={"display": "'Instrument Serif', serif", "mono": "'JetBrains Mono', monospace"},
            font_sizes={"hero": "48px", "body": "16px"},
            radii={"card": "6px", "pill": "999px"},
            spacing={"unit": "8px", "section": "48px"},
        ),
        anchor_refs=list(anchor_refs or []),
    )


def _http_json(url: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        raw = resp.read().decode("utf-8")
        return resp.status, json.loads(raw)


def _http_text(url: str) -> tuple[int, str, str]:
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return resp.status, resp.headers.get("Content-Type", ""), resp.read().decode("utf-8")


def test_prd_persistence_and_bind_screen_cell(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    prd = ProductPRD.from_dict(_sample_prd_dict("songkeep"))
    assert prd is not None

    bundle = dstore.save_prd(prd)
    assert bundle.prd is not None
    assert len(bundle.prd.screens) == 2

    reloaded = dstore.load_bundle("songkeep")
    assert reloaded.prd is not None
    assert reloaded.prd.summary == prd.summary
    assert reloaded.prd.screens[0].screen_id == "home"

    updated = dstore.bind_prd_screen_cell("songkeep", "home", "web", "default", "home-web-default")
    assert updated.prd is not None
    home_screen = updated.prd.get_screen("home")
    assert home_screen is not None
    assert home_screen.binding_ids["web:default"] == "home-web-default"

    with pytest.raises(ValueError, match="找不到 screen_id"):
        dstore.bind_prd_screen_cell("songkeep", "nonexistent", "web", "default", "b1")


def test_cli_prd_set_show_lint(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    prd_file = tmp_path / "prd.json"
    prd_file.write_text(json.dumps(_sample_prd_dict("songkeep")), encoding="utf-8")

    rc = cli_main(["prd", "set", "--group", "songkeep", "--json", f"@{prd_file}", "--dir", str(tmp_path)])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["prd"]["group"] == "songkeep"

    rc = cli_main(["prd", "show", "--group", "songkeep", "--format", "json", "--dir", str(tmp_path)])
    assert rc == 0
    shown = json.loads(capsys.readouterr().out)
    assert len(shown["screens"]) == 2

    rc = cli_main(["prd", "show", "--group", "songkeep", "--format", "markdown", "--dir", str(tmp_path)])
    assert rc == 0
    md = capsys.readouterr().out
    assert "# Product PRD — songkeep" in md
    assert "| `home` | `/` | `anchor` |" in md

    sg_ok = tmp_path / "ux-scene-graph.yaml"
    sg_ok.write_text(
        "scenes:\n  - id: scene-home\n    title: Home\n  - id: scene-create\n    title: Create\n",
        encoding="utf-8",
    )
    rc = cli_main(["prd", "lint", "--group", "songkeep", "--scene-graph", str(sg_ok), "--dir", str(tmp_path)])
    assert rc == 0
    lint_ok = json.loads(capsys.readouterr().out)
    assert lint_ok["ok"] is True
    assert lint_ok["scene_graph_checked"] is True

    sg_bad = tmp_path / "ux-scene-graph-bad.yaml"
    sg_bad.write_text("scenes:\n  - id: scene-home\n  - id: scene-orphan\n", encoding="utf-8")
    rc = cli_main(["prd", "lint", "--group", "songkeep", "--scene-graph", str(sg_bad), "--dir", str(tmp_path)])
    assert rc == 1
    lint_bad = json.loads(capsys.readouterr().out)
    assert lint_bad["ok"] is False
    assert any("scene-create" in e for e in lint_bad["errors"])
    assert any("scene-orphan" in w for w in lint_bad["warnings"])


def test_suite_plan_run_dry_run_and_audit_drift(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    dstore = DesignSystemStore(tmp_path)
    anchor_img = _make_solid_image(tmp_path / "assets" / "anchor.png", (24, 18, 14))
    good_img = _make_solid_image(tmp_path / "assets" / "create_ok.png", (30, 22, 16))
    drift_img = _make_solid_image(tmp_path / "assets" / "create_drift.png", (230, 238, 250))

    dstore.save_design_system(_sample_design_spec("songkeep", anchor_refs=[]))
    prd = ProductPRD.from_dict(_sample_prd_dict("songkeep"))
    assert prd is not None
    dstore.save_prd(prd)

    plan_no_anchor = plan_suite(dstore.load_bundle("songkeep"), tmp_path)
    assert len(plan_no_anchor.warnings) == 1
    assert len(plan_no_anchor.jobs) == 6
    ratios = {(j.platform, j.aspect_ratio) for j in plan_no_anchor.jobs}
    assert ("web", "16:9") in ratios
    assert ("mobile", "9:16") in ratios

    dstore.save_design_system(_sample_design_spec("songkeep", anchor_refs=[str(anchor_img)]))
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="b-home-web", role=VisualRole.INSPIRATION, path=str(anchor_img)),
    )
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="b-create-web-def", role=VisualRole.INSPIRATION, path=str(good_img)),
    )
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="b-create-web-empty", role=VisualRole.INSPIRATION, path=str(drift_img)),
    )
    dstore.bind_prd_screen_cell("songkeep", "home", "web", "default", "b-home-web")
    dstore.bind_prd_screen_cell("songkeep", "create-studio", "web", "default", "b-create-web-def")
    dstore.bind_prd_screen_cell("songkeep", "create-studio", "web", "empty", "b-create-web-empty")

    bundle = dstore.load_bundle("songkeep")
    assert str(anchor_img.resolve()) in resolve_anchor_refs(bundle, tmp_path)

    plan_missing = plan_suite(bundle, tmp_path, only_missing=True)
    assert plan_missing.skipped_bound == 3
    assert len(plan_missing.jobs) == 3
    assert plan_missing.warnings == []

    rc = cli_main(
        ["suite", "plan", "--group", "songkeep", "--platform", "mobile", "--only-missing", "--dir", str(tmp_path)]
    )
    assert rc == 0
    cli_plan = json.loads(capsys.readouterr().out)
    assert cli_plan["total_jobs"] == 3
    assert all(j["aspect_ratio"] == "9:16" for j in cli_plan["jobs"])

    rc = cli_main(
        [
            "suite",
            "run",
            "--group",
            "songkeep",
            "--screens",
            "create-studio",
            "--only-missing",
            "--dry-run",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    dry_res = json.loads(capsys.readouterr().out)
    assert dry_res["dry_run"] is True
    assert dry_res["plan"]["total_jobs"] == 2

    report = audit_suite_consistency(bundle, tmp_path)
    assert report.drift_count == 1
    assert len(report.items) == 3
    assert len(report.missing_cells) == 3
    by_bid = {it.binding_id: it for it in report.items}
    assert by_bid["b-create-web-def"].drift_warning is False
    assert by_bid["b-create-web-def"].polarity_match is True
    assert by_bid["b-create-web-empty"].drift_warning is True
    assert by_bid["b-create-web-empty"].polarity_match is False
    assert by_bid["b-create-web-empty"].delta_luminance > 0.25

    rc = cli_main(["suite", "audit", "--group", "songkeep", "--dir", str(tmp_path)])
    assert rc == 0
    audit_json = json.loads(capsys.readouterr().out)
    assert audit_json["drift_count"] == 1


def test_design_export_tokens_three_formats(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    dstore = DesignSystemStore(tmp_path)
    dstore.save_design_system(_sample_design_spec("songkeep"))

    rc = cli_main(["design", "export-tokens", "--group", "songkeep", "--format", "css", "--dir", str(tmp_path)])
    assert rc == 0
    css_out = capsys.readouterr().out
    assert ":root {" in css_out
    assert "--color-bg: #12100E;" in css_out
    assert "--space-section: 48px;" in css_out

    tw_file = tmp_path / "tokens.tailwind.css"
    rc = cli_main(
        [
            "design",
            "export-tokens",
            "--group",
            "songkeep",
            "--format",
            "tailwind",
            "--out",
            str(tw_file),
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    meta = json.loads(capsys.readouterr().out)
    assert Path(meta["out_path"]).is_file()
    tw_text = tw_file.read_text(encoding="utf-8")
    assert "@theme {" in tw_text
    assert "--spacing-section: 48px;" in tw_text

    rc = cli_main(["design", "export-tokens", "--group", "songkeep", "--format", "w3c-json", "--dir", str(tmp_path)])
    assert rc == 0
    w3c = json.loads(capsys.readouterr().out)
    assert w3c["color"]["bg"] == {"$type": "color", "$value": "#12100E"}
    assert w3c["borderRadius"]["card"] == {"$type": "dimension", "$value": "6px"}


def test_code_recipe_storage_gate_and_cli(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    capsys: pytest.CaptureFixture[str],
) -> None:
    global_cat = tmp_path / "global_catalog"
    ws_dir = tmp_path / "ws"
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(global_cat))

    good_recipe = {
        "id": "songkeep-a24-darkroom-v1",
        "title": "Songkeep A24 Darkroom",
        "family_id": "indie-cinema",
        "world_id": "a24-darkroom",
        "framework": "react-vite",
        "token_snippet": ":root { --color-bg: #12100E; }",
        "layout_pattern": "Top 52px rail + 12-frame contact sheet",
        "motion_rules": ["prefers-reduced-motion: reduce disables film flicker"],
        "verification_evidence": {
            "probe_hard_defects": 0,
            "visual_diff_overall": 0.78,
            "palette_match": 0.88,
            "source_project": "songkeep",
        },
    }
    bad_recipe = {
        **good_recipe,
        "id": "unverified-recipe",
        "verification_evidence": {"probe_hard_defects": 2},
    }

    with pytest.raises(ValueError, match="probe_hard_defects 必须明确为 0"):
        CodeRecipe.from_dict(bad_recipe)

    bad_file = tmp_path / "bad_recipe.json"
    bad_file.write_text(json.dumps(bad_recipe), encoding="utf-8")
    rc = cli_main(["catalog", "add-recipe", "--json", f"@{bad_file}", "--global", "--dir", str(ws_dir)])
    assert rc == 1
    assert "probe_hard_defects" in capsys.readouterr().err

    good_file = tmp_path / "good_recipe.json"
    good_file.write_text(json.dumps(good_recipe), encoding="utf-8")
    rc = cli_main(["catalog", "add-recipe", "--json", f"@{good_file}", "--global", "--dir", str(ws_dir)])
    assert rc == 0
    added = json.loads(capsys.readouterr().out)
    assert added["recipe"]["id"] == "songkeep-a24-darkroom-v1"
    assert (global_cat / "recipes.json").is_file()

    local_recipe = {
        **good_recipe,
        "id": "nordic-atelier-v1",
        "title": "Nordic Craft Atelier",
        "family_id": "nordic-craft",
        "world_id": "birch-studio",
    }
    rc = cli_main(["catalog", "add-recipe", "--json", json.dumps(local_recipe), "--dir", str(ws_dir)])
    assert rc == 0
    capsys.readouterr()

    rc = cli_main(["catalog", "recipes", "--dir", str(ws_dir)])
    assert rc == 0
    all_rec = json.loads(capsys.readouterr().out)
    assert all_rec["total"] == 2

    rc = cli_main(["catalog", "recipes", "--family", "indie-cinema", "--world", "a24-darkroom", "--dir", str(ws_dir)])
    assert rc == 0
    filtered = json.loads(capsys.readouterr().out)
    assert filtered["total"] == 1
    assert filtered["recipes"][0]["id"] == "songkeep-a24-darkroom-v1"


def test_hook_install_status_uninstall(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    proj = tmp_path / "sample-app"
    proj.mkdir()
    subprocess.run(["git", "init", str(proj)], check=True, capture_output=True)

    rc = cli_main(
        [
            "hook",
            "install",
            "--target",
            str(proj),
            "--group",
            "songkeep",
            "--workspace",
            "output",
            "--kind",
            "git-pre-commit",
        ]
    )
    assert rc == 0
    inst = json.loads(capsys.readouterr().out)
    assert inst["installed"] is True
    assert inst["executable"] is True
    assert inst["git_configured"] is True
    hook_file = proj / ".githooks" / "pre-commit"
    assert hook_file.is_file()
    assert os.access(hook_file, os.X_OK)
    assert "ui-probe-hook.py" in hook_file.read_text(encoding="utf-8")

    rc = cli_main(["hook", "install", "--target", str(proj), "--kind", "script"])
    assert rc == 0
    capsys.readouterr()
    assert (proj / "scripts" / "check-ui.sh").is_file()

    rc = cli_main(["hook", "status", "--target", str(proj)])
    assert rc == 0
    status = json.loads(capsys.readouterr().out)
    assert status["installed"] is True
    assert status["git_hooks_path"] == ".githooks"
    assert status["hooks"]["git-pre-commit"]["executable"] is True
    assert status["hooks"]["script"]["executable"] is True

    rc = cli_main(["hook", "uninstall", "--target", str(proj)])
    assert rc == 0
    uninst = json.loads(capsys.readouterr().out)
    assert uninst["uninstalled"] is True
    assert uninst["git_hooks_path_unset"] is True
    assert not hook_file.exists()
    assert not (proj / "scripts" / "check-ui.sh").exists()


def test_schemas_registered() -> None:
    for key in ("prd", "suite", "recipe"):
        assert key in SCHEMA_CATALOG
        doc = get_schema_document(key)
        assert doc["title"] == key
    full = get_schema_document()
    for cmd in ("prd", "suite", "hook"):
        assert cmd in full["commands"]


def test_gallery_rest_m20_m21_routes(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    global_cat = tmp_path / "global_cat"
    ws_dir = tmp_path / "ws"
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(global_cat))

    dstore = DesignSystemStore(ws_dir)
    anchor_img = _make_solid_image(ws_dir / "anchor.png", (22, 18, 14))
    match_img = _make_solid_image(ws_dir / "create.png", (28, 22, 16))
    dstore.save_design_system(_sample_design_spec("songkeep", anchor_refs=[str(anchor_img)]))
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="b-home", role=VisualRole.INSPIRATION, path=str(anchor_img)),
    )
    dstore.upsert_binding(
        "songkeep",
        VisualBinding(binding_id="b-create", role=VisualRole.INSPIRATION, path=str(match_img)),
    )

    server = GalleryServer(ws_dir, host="127.0.0.1", port=0, lan_ip="127.0.0.1")
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"

    try:
        st, val = _http_json(f"{base}/api/design/songkeep/prd")
        assert st == 200 and val is None

        prd_body = _sample_prd_dict("songkeep")
        prd_body["screens"][0]["binding_ids"] = {"web:default": "b-home"}
        prd_body["screens"][1]["binding_ids"] = {"web:default": "b-create"}
        st, bundle_res = _http_json(f"{base}/api/design/songkeep/prd", method="PATCH", body=prd_body)
        assert st == 200
        assert bundle_res["prd"]["group"] == "songkeep"

        st, prd_got = _http_json(f"{base}/api/design/songkeep/prd")
        assert st == 200 and len(prd_got["screens"]) == 2

        st, ctype, md_text = _http_text(f"{base}/api/design/songkeep/prd.md")
        assert st == 200
        assert "text/markdown" in ctype
        assert "# Product PRD — songkeep" in md_text

        st, plan_res = _http_json(
            f"{base}/api/design/songkeep/suite/plan",
            method="POST",
            body={"only_missing": True},
        )
        assert st == 200
        assert plan_res["skipped_bound"] == 2
        assert plan_res["total_jobs"] == 4

        st, run_res = _http_json(
            f"{base}/api/design/songkeep/suite/run",
            method="POST",
            body={"dry_run": True, "only_missing": True, "platforms": ["web"]},
        )
        assert st == 200
        assert run_res["dry_run"] is True
        assert run_res["plan"]["total_jobs"] == 1

        st, audit_res = _http_json(f"{base}/api/design/songkeep/suite/audit")
        assert st == 200
        assert audit_res["checked_count"] == 2
        assert audit_res["drift_count"] == 0

        st, tok_json = _http_json(f"{base}/api/design/songkeep/tokens?format=css")
        assert st == 200
        assert tok_json["format"] == "css"
        assert "--color-accent: #E8A24A;" in tok_json["content"]

        st, ctype, raw_tw = _http_text(f"{base}/api/design/songkeep/tokens?format=tailwind&raw=1")
        assert st == 200
        assert "text/css" in ctype
        assert "@theme {" in raw_tw

        rec_payload = {
            "id": "songkeep-rest-v1",
            "title": "Songkeep REST Recipe",
            "family_id": "indie-cinema",
            "world_id": "a24-darkroom",
            "scope": "local",
            "verification_evidence": {"probe_hard_defects": 0, "visual_diff_overall": 0.81},
        }
        st, created = _http_json(f"{base}/api/catalog/recipes", method="POST", body=rec_payload)
        assert st == 201
        assert created["recipe"]["id"] == "songkeep-rest-v1"

        st, listed = _http_json(f"{base}/api/catalog/recipes?family=indie-cinema&world=a24-darkroom")
        assert st == 200
        assert listed["total"] == 1
        assert listed["recipes"][0]["id"] == "songkeep-rest-v1"
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()
