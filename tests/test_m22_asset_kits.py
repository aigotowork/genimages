"""Tests for M22 Atomic Visual Asset Kits & Governance API (ADR-013)."""

from __future__ import annotations

import io
import json
import tarfile
import threading
import urllib.request
import xml.etree.ElementTree as ET
from pathlib import Path
from typing import Any

import pytest
from PIL import Image, ImageDraw

from genimages.cli import main as cli_main
from genimages.contracts.asset_kit import (
    IconKitSpec,
    StateIllustrationSpec,
    TextureAssetSpec,
)
from genimages.contracts.design_system import (
    ColorStrategy,
    DesignSystemSpec,
    DesignTokens,
    ProductProfile,
    SurfaceMode,
    VisualGrammar,
)
from genimages.contracts.schemas import SCHEMA_CATALOG, get_schema_document
from genimages.gallery.server import GalleryServer
from genimages.processors.asset_kit_processor import (
    export_svg_candidate,
    make_seamless_tile,
    measure_seam_continuity,
)
from genimages.storage.design_store import DesignSystemStore


def _seed_group(ws: Path, group: str = "paperstudio") -> DesignSystemStore:
    dstore = DesignSystemStore(ws)
    dstore.save_product(
        ProductProfile(
            group=group,
            title="Paper Studio",
            surface_mode=SurfaceMode.EXPERIENCE,
            platform="web",
            audience="Editorial illustrators and craft publishers",
            core_jobs=["Compose archival zines", "Export tactile print-ready covers"],
        )
    )
    dstore.save_design_system(
        DesignSystemSpec(
            group=group,
            world_id="archival-linen",
            world_name="Archival Linen Press",
            color_strategy=ColorStrategy.COMMITTED,
            grammar=VisualGrammar(
                palette_material="Warm unbleached linen paper with burnt sienna ink",
                type_composition="Editorial serif display paired with fine hairline rules",
                topology_navigation="Generous quiet margins with subtle folio numbering",
                controls_state="Letterpress deboss hover states and vermilion focus rings",
            ),
            tokens=DesignTokens(
                colors={"bg": "#F6F1E7", "surface": "#EDE4D3", "accent": "#B84A27", "ink": "#231F1C"},
                fonts={"display": "'Instrument Serif', serif"},
            ),
        )
    )
    return dstore


def _http_json(url: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def test_asset_kit_contracts_validation_and_roundtrip() -> None:
    tex = TextureAssetSpec.from_dict(
        {
            "material": "warm archival linen paper",
            "seamless": True,
            "tile_size": 512,
            "blend_seam": True,
            "asset_id": "linen-bg",
        }
    )
    assert tex.to_dict()["kind"] == "texture"
    assert TextureAssetSpec.from_dict(tex.to_dict()) == tex

    with pytest.raises(ValueError, match="material"):
        TextureAssetSpec(material="   ").validate()
    with pytest.raises(ValueError, match="tile_size"):
        TextureAssetSpec(material="linen", tile_size=64).validate()
    with pytest.raises(ValueError, match="asset_id"):
        TextureAssetSpec(material="linen", asset_id="Bad_ID").validate()

    ico = IconKitSpec.from_dict(
        {
            "items": "play, pause, wax-seal",
            "export_svg": True,
            "style_note": "monoline letterpress",
            "asset_prefix": "ui-icon",
        }
    )
    assert ico.items == ("play", "pause", "wax-seal")
    assert ico.to_dict()["count"] == 3
    assert IconKitSpec.from_dict(ico.to_dict()) == ico

    with pytest.raises(ValueError, match="图标数量"):
        IconKitSpec(items=(), count=0).validate()

    st = StateIllustrationSpec.from_dict(
        {
            "states": "empty, error-404, success",
            "product_context": "Archival publishing studio",
            "transparent_bg": False,
            "asset_prefix": "illu-state",
        }
    )
    assert st.states == ("empty", "error-404", "success")
    assert StateIllustrationSpec.from_dict(st.to_dict()) == st

    with pytest.raises(ValueError, match="无效的状态 slug"):
        StateIllustrationSpec(states=("Bad State",)).validate()


def test_seam_continuity_and_make_seamless_tile(tmp_path: Path) -> None:
    solid_path = tmp_path / "solid.png"
    Image.new("RGB", (256, 256), (180, 165, 140)).save(solid_path, format="PNG")
    solid_report = measure_seam_continuity(solid_path)
    assert solid_report.overall_score == pytest.approx(1.0)
    assert solid_report.passed is True
    assert solid_report.horizontal_seam_delta == pytest.approx(0.0)
    assert solid_report.vertical_seam_delta == pytest.approx(0.0)

    split_img = Image.new("RGB", (256, 256), (0, 0, 0))
    draw = ImageDraw.Draw(split_img)
    draw.rectangle([128, 0, 255, 255], fill=(255, 255, 255))
    split_path = tmp_path / "split.png"
    split_img.save(split_path, format="PNG")

    split_report = measure_seam_continuity(split_path)
    assert split_report.horizontal_seam_delta > 200.0
    assert split_report.overall_score < 0.2
    assert split_report.passed is False

    out_webp = tmp_path / "tiles" / "seamless.webp"
    saved_path, tiled_report = make_seamless_tile(split_path, out_webp, tile_size=256)
    assert saved_path.is_file()
    assert tiled_report.tile_webp_path == str(saved_path)
    assert tiled_report.overall_score > split_report.overall_score
    assert tiled_report.overall_score >= 0.85
    assert tiled_report.passed is True

    with Image.open(saved_path) as loaded:
        assert loaded.format == "WEBP"
        assert loaded.size == (256, 256)


def test_export_svg_candidate(tmp_path: Path) -> None:
    icon = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
    draw = ImageDraw.Draw(icon)
    draw.ellipse([8, 8, 55, 55], fill=(184, 74, 39, 255))
    draw.rectangle([22, 22, 42, 42], fill=(246, 241, 231, 255))
    icon_path = tmp_path / "wax_seal.png"
    icon.save(icon_path, format="PNG")

    svg_path = tmp_path / "wax_seal.svg"
    res = export_svg_candidate(icon_path, svg_path, grid=24, max_colors=4)
    assert res == svg_path.resolve()
    assert svg_path.is_file()

    content = svg_path.read_text(encoding="utf-8")
    root = ET.fromstring(content)
    assert root.tag.endswith("svg")
    assert root.attrib.get("viewBox") == "0 0 24 24"
    rects = [el for el in root if el.tag.endswith("rect")]
    assert len(rects) > 0
    assert all(el.attrib.get("fill", "").startswith("#") for el in rects)


def test_cli_asset_commands_and_schema(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    _seed_group(tmp_path, "paperstudio")

    assert "asset" in SCHEMA_CATALOG
    full_doc = get_schema_document()
    assert "asset" in full_doc["commands"]
    rc = cli_main(["schema", "asset"])
    assert rc == 0
    sch = json.loads(capsys.readouterr().out)
    assert sch["title"] == "asset"

    split_img = Image.new("RGB", (256, 256), (20, 20, 20))
    ImageDraw.Draw(split_img).rectangle([128, 0, 255, 255], fill=(240, 240, 240))
    split_path = tmp_path / "raw_tex.png"
    split_img.save(split_path, format="PNG")

    rc = cli_main(["asset", "check-seam", str(split_path)])
    assert rc == 0
    rep1 = json.loads(capsys.readouterr().out)
    assert rep1["passed"] is False

    blend_out = tmp_path / "fixed.webp"
    rc = cli_main(["asset", "check-seam", str(split_path), "--blend-out", str(blend_out), "--tile-size", "256"])
    assert rc == 0
    rep2 = json.loads(capsys.readouterr().out)
    assert rep2["passed"] is True
    assert Path(rep2["tile_webp_path"]).is_file()

    rc = cli_main(
        [
            "asset",
            "texture",
            "--group",
            "paperstudio",
            "--material",
            "warm unbleached linen paper",
            "--blend-seam",
            "--asset-id",
            "linen-paper-bg",
            "--dry-run",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    tex_plan = json.loads(capsys.readouterr().out)
    assert tex_plan["dry_run"] is True
    assert tex_plan["kind"] == "texture"
    assert tex_plan["spec"]["asset_id"] == "linen-paper-bg"
    assert "Archival Linen Press" in tex_plan["context"]
    assert len(tex_plan["planned_jobs"]) == 1

    rc = cli_main(
        [
            "asset",
            "icons",
            "--group",
            "paperstudio",
            "--items",
            "play,pause,wax-seal",
            "--style-note",
            "fine nib ink",
            "--dry-run",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    ico_plan = json.loads(capsys.readouterr().out)
    assert ico_plan["dry_run"] is True
    assert ico_plan["kind"] == "icons"
    assert ico_plan["spec"]["items"] == ["play", "pause", "wax-seal"]
    assert len(ico_plan["planned_jobs"]) >= 1

    rc = cli_main(
        [
            "asset",
            "states",
            "--group",
            "paperstudio",
            "--states",
            "empty,error-404,success",
            "--dry-run",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    st_plan = json.loads(capsys.readouterr().out)
    assert st_plan["dry_run"] is True
    assert st_plan["kind"] == "states"
    assert st_plan["spec"]["transparent_bg"] is True
    assert "Paper Studio" in st_plan["context"]

    rc = cli_main(
        [
            "asset",
            "states",
            "--group",
            "paperstudio",
            "--states",
            "empty,loading",
            "--opaque",
            "--dry-run",
            "--dir",
            str(tmp_path),
        ]
    )
    assert rc == 0
    st_opaque = json.loads(capsys.readouterr().out)
    assert st_opaque["spec"]["transparent_bg"] is False
    assert len(st_opaque["planned_jobs"]) == 2


def test_rest_catalog_export_and_tag_alias(tmp_path: Path) -> None:
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base_url = f"http://127.0.0.1:{server.actual_port}"

    try:
        status, payload = _http_json(
            f"{base_url}/api/catalog/tags/alias",
            method="POST",
            body={
                "alias": "element:gilded-stamp",
                "canonical": "element:wax-seal",
                "scope": "local",
            },
        )
        assert status == 201
        assert payload["alias"] == "element:gilded-stamp"
        assert payload["canonical"] == "element:wax-seal"
        assert payload["aliases"]["element:gilded-stamp"] == "element:wax-seal"
        saved_file = Path(payload["saved_path"])
        assert saved_file.is_file()
        assert json.loads(saved_file.read_text(encoding="utf-8"))["element:gilded-stamp"] == "element:wax-seal"

        req = urllib.request.Request(f"{base_url}/api/catalog/export?scope=local", method="GET")
        with urllib.request.urlopen(req, timeout=10) as resp:
            assert resp.status == 200
            assert "application/gzip" in resp.headers.get("Content-Type", "")
            assert 'filename="genimages-catalog-snapshot.tar.gz"' in resp.headers.get("Content-Disposition", "")
            raw_gz = resp.read()

        with tarfile.open(fileobj=io.BytesIO(raw_gz), mode="r:gz") as tf:
            names = tf.getnames()
            assert "tag_aliases.json" in names
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_cli_asset_icons_execution_binds_sprite_assets_and_exports_svg(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
    from genimages.pipeline import GenerationPipeline
    from genimages.storage.design_store import DesignSystemStore

    _seed_group(tmp_path, "paperstudio")

    def _fake_run(self: Any, req: Any, cli_command: str = "") -> tuple[Path, RunManifest]:
        run_dir = tmp_path / "runs" / "20261221-000000-spirits-assets-fake"
        spr_dir = run_dir / "sprites"
        spr_dir.mkdir(parents=True, exist_ok=True)
        icon = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        ImageDraw.Draw(icon).ellipse([10, 10, 54, 54], fill=(180, 50, 40, 255))
        icon_path = spr_dir / "sprite_001.png"
        icon.save(icon_path, format="PNG")
        mf = RunManifest(
            run_id="20261221-000000-spirits-assets-fake",
            mode=GenerationModeKind.SPIRITS_ASSETS,
            title="Icon Kit",
            prompt=req.prompt,
            context=req.context,
            created_at="2026-12-21T00:00:00+00:00",
            model="gpt-image-2.6-flare",
            image_size="4K",
            aspect_ratio="1:1",
            input_fidelity="high",
            mode_config={},
            group=req.group,
            artifacts=[
                ArtifactRecord(
                    id="sprite_001",
                    kind=ArtifactKind.SPRITE_ASSET,
                    path="sprites/sprite_001.png",
                    width=64,
                    height=64,
                    label="wax-seal",
                )
            ],
        )
        return run_dir, mf

    monkeypatch.setattr(GenerationPipeline, "run", _fake_run)
    rc = cli_main([
        "asset", "icons", "--group", "paperstudio", "--items", "wax-seal",
        "--svg", "--auto-bind", "--dir", str(tmp_path),
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert len(out.get("svg_candidates", [])) == 1
    assert Path(out["svg_candidates"][0]).is_file()
    assert len(out.get("auto_bound", [])) == 1
    assert out["auto_bound"][0]["binding_id"] == "icon-wax-seal"
    bundle = DesignSystemStore(tmp_path).load_bundle("paperstudio")
    assert any(b.binding_id == "icon-wax-seal" for b in bundle.visual_contract.bindings)
