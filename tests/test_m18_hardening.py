"""M18-A Platform Hardening & Modular Refactor verification tests."""

from __future__ import annotations

import hashlib
import io
import json
import os
import tarfile
from pathlib import Path

import pytest
from PIL import Image

from genimages.annotation.annotator import _has_kw
from genimages.catalog.store import StyleCatalogStore
from genimages.cli import _build_explore_request, main as cli_main
from genimages.cli_commands.design_cmds import ANTI_HERO_GUARDRAIL
from genimages.client.http_client import _prepare_reference_image
from genimages.config import load_config
from genimages.contracts.design_system import (
    ConceptWorld,
    CreativeRegister,
    DesignSystemSpec,
    GroupDesignBundle,
    ProductProfile,
    SurfaceMode,
    VisualContract,
)


def test_prepare_reference_image_compresses_over_9mb_without_mutating_disk(tmp_path: Path) -> None:
    # Synthetic high-entropy RGB PNG > 9MB (2200x1600 * 3 = ~10.56MB raw, compress_level=0 keeps it >9MB)
    w, h = 2200, 1600
    raw_rgb = os.urandom(w * h * 3)
    im = Image.frombytes("RGB", (w, h), raw_rgb)
    big_png = tmp_path / "huge_4k_ref.png"
    im.save(big_png, format="PNG", compress_level=0)

    orig_size = big_png.stat().st_size
    orig_hash = hashlib.sha256(big_png.read_bytes()).hexdigest()
    assert orig_size > 9_000_000

    data, mime = _prepare_reference_image(big_png, max_bytes=9_000_000)
    assert mime == "image/jpeg"
    assert len(data) <= 9_000_000
    # Verify valid JPEG payload
    with Image.open(io.BytesIO(data)) as decoded:
        assert decoded.format == "JPEG"
        assert decoded.mode == "RGB"
    # Disk file must remain untouched
    assert big_png.stat().st_size == orig_size
    assert hashlib.sha256(big_png.read_bytes()).hexdigest() == orig_hash

    # Small image <= max_bytes returns original bytes and mime unchanged
    small_png = tmp_path / "small.png"
    Image.new("RGBA", (64, 64), (10, 20, 30, 255)).save(small_png, format="PNG")
    s_data, s_mime = _prepare_reference_image(small_png, max_bytes=9_000_000)
    assert s_mime == "image/png"
    assert s_data == small_png.read_bytes()


def test_has_kw_negation_window_filtering() -> None:
    # Negated occurrences within 4 words in same clause are skipped
    assert _has_kw("NOT a 2D floorplan", "floorplan") is False
    assert _has_kw("zero sidebar layout with open stage", "sidebar") is False
    assert _has_kw("without any wax seal decoration", "wax seal") is False
    assert _has_kw("avoid cluttered chalkboard look", "chalkboard") is False
    assert _has_kw("non-sidebar spatial interface", "sidebar") is False
    assert _has_kw("禁止平面图样式", "平面图") is False
    assert _has_kw("不要黑板背景", "黑板") is False

    # Positive occurrences and cross-clause occurrences still match
    assert _has_kw("warm banquet floorplan with round tables", "floorplan") is True
    assert _has_kw("NOT a 2D floorplan. Instead render a tactile floorplan stage", "floorplan") is True
    assert _has_kw("zero chrome; warm wax seal accent", "wax seal") is True
    assert _has_kw("手绘平面图布局", "平面图") is True


def _sample_world(wid: str, name: str) -> ConceptWorld:
    return ConceptWorld.from_dict(
        {
            "id": wid,
            "name": name,
            "tier": "atmosphere",
            "modes": ["operate"],
            "form": "Tactile brass drafting table with linen ledger",
        }
    )


def test_catalog_snapshot_export_import_merge_and_traversal_safety(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    src_global = tmp_path / "src_global"
    dst_global = tmp_path / "dst_global"
    local_dir = tmp_path / "ws" / "_catalog"
    src_store = StyleCatalogStore(custom_dir=local_dir, global_dir=src_global)

    # Seed source global catalog with worlds, families, taxonomy, aliases, and a card
    src_store.add_world(_sample_world("world-alpha", "Alpha World"), scope="global")
    src_store.taxonomy_store().add_term(src_global / "taxonomy.json", "medium", "custom-vellum")
    (src_global / "tag_aliases.json").write_text(json.dumps({"element:wax": "element:wax-seal"}), encoding="utf-8")
    (src_global / "families.json").write_text(
        json.dumps({"families": [{"id": "custom-fam", "name": "Custom Fam", "lineage": "custom-fam"}]}),
        encoding="utf-8",
    )
    (src_global / "recipes.json").write_text(
        json.dumps({"schema_version": "1.0", "recipes": [{"id": "rec-alpha", "title": "Alpha Recipe", "family_id": "editorial-monograph", "world_id": "world-alpha"}]}),
        encoding="utf-8",
    )
    cards_dir = src_global / "cards"
    cards_dir.mkdir(parents=True, exist_ok=True)
    card_file = cards_dir / "alpha.webp"
    card_file.write_bytes(b"WEBP-DEMO-BYTES")
    # Verify host-specific absolute card path is rewritten to portable cards/ on export and resolved on import
    w_alpha = _sample_world("world-alpha", "Alpha World")
    w_alpha.reference_image = str(card_file)
    src_store.add_world(w_alpha, scope="global")

    archive_path = tmp_path / "snap.tar.gz"
    exp = src_store.export_snapshot(archive_path, scope="global")
    assert archive_path.is_file()
    assert exp["world_count"] == 1
    assert exp["family_count"] == 1
    assert exp["recipe_count"] == 1
    assert exp["card_count"] == 1
    with tarfile.open(archive_path, "r:gz") as tf:
        exported_worlds = json.loads(tf.extractfile("worlds.json").read().decode("utf-8"))["worlds"]
        assert exported_worlds[0]["reference_image"] == "cards/alpha.webp"

    # Seed destination with an existing world to verify merge=True preserves it
    dst_store = StyleCatalogStore(custom_dir=local_dir, global_dir=dst_global)
    dst_store.add_world(_sample_world("world-existing", "Existing World"), scope="global")

    imp = dst_store.import_snapshot(archive_path, scope="global", merge=True)
    assert imp["worlds_imported"] == 1
    assert imp["families_imported"] == 1
    assert imp["recipes_imported"] == 1
    assert imp["cards_imported"] == 1
    assert (dst_global / "cards" / "alpha.webp").read_bytes() == b"WEBP-DEMO-BYTES"
    imported_worlds = json.loads((dst_global / "worlds.json").read_text(encoding="utf-8"))["worlds"]
    imported_alpha = next(w for w in imported_worlds if w["id"] == "world-alpha")
    assert imported_alpha["reference_image"] == str((dst_global / "cards" / "alpha.webp").resolve())

    loaded_ids = {w.id for w in dst_store.load_worlds()}
    assert "world-alpha" in loaded_ids
    assert "world-existing" in loaded_ids
    assert "custom-vellum" in dst_store.taxonomy_store().load()["medium"]
    assert json.loads((dst_global / "tag_aliases.json").read_text(encoding="utf-8"))["element:wax"] == "element:wax-seal"

    # Verify merge=False replaces worlds.json
    dst_store.import_snapshot(archive_path, scope="global", merge=False)
    worlds_json = json.loads((dst_global / "worlds.json").read_text(encoding="utf-8"))["worlds"]
    assert [w["id"] for w in worlds_json] == ["world-alpha"]

    # Path traversal & absolute path archives must be rejected
    bad_rel = tmp_path / "evil_rel.tar.gz"
    with tarfile.open(bad_rel, "w:gz") as tf:
        info = tarfile.TarInfo("../escape.json")
        payload = b"{}"
        info.size = len(payload)
        tf.addfile(info, io.BytesIO(payload))
    with pytest.raises(ValueError, match="路径穿越"):
        dst_store.import_snapshot(bad_rel, scope="global")

    bad_abs = tmp_path / "evil_abs.tar.gz"
    with tarfile.open(bad_abs, "w:gz") as tf:
        info = tarfile.TarInfo("/etc/passwd")
        payload = b"x"
        info.size = len(payload)
        tf.addfile(info, io.BytesIO(payload))
    with pytest.raises(ValueError, match="绝对路径"):
        dst_store.import_snapshot(bad_abs, scope="global")

    # CLI round-trip with --local
    ws_dir = tmp_path / "cli_ws"
    cli_archive = tmp_path / "cli_snap.tar.gz"
    local_store = StyleCatalogStore(custom_dir=ws_dir / "_catalog", include_global=False)
    local_store.add_world(_sample_world("cli-world", "CLI World"), scope="local")
    assert cli_main(["catalog", "export", "--out", str(cli_archive), "--local", "--dir", str(ws_dir)]) == 0
    out_exp = json.loads(capsys.readouterr().out)
    assert out_exp["world_count"] == 1

    ws_dir2 = tmp_path / "cli_ws2"
    assert cli_main(["catalog", "import", str(cli_archive), "--local", "--dir", str(ws_dir2)]) == 0
    out_imp = json.loads(capsys.readouterr().out)
    assert out_imp["worlds_imported"] == 1


def test_design_explore_anti_marketing_cta_guardrail(tmp_path: Path) -> None:
    cfg = load_config(tmp_path / "nonexistent.toml")
    cstore = StyleCatalogStore(custom_dir=tmp_path / "_catalog", include_global=False)

    for mode, register, expect_guardrail in (
        (SurfaceMode.OPERATE, CreativeRegister.WIDE_SPECTRUM.value, True),
        (SurfaceMode.EXPERIENCE, CreativeRegister.WIDE_SPECTRUM.value, True),
        (SurfaceMode.READ, CreativeRegister.MOONSHOT.value, True),
        (SurfaceMode.READ, CreativeRegister.WIDE_SPECTRUM.value, False),
    ):
        bundle = GroupDesignBundle(
            group="demo",
            product=ProductProfile(group="demo", title="Demo App", surface_mode=mode, platform="web"),
            design_system=DesignSystemSpec(group="demo"),
            visual_contract=VisualContract(group="demo"),
        )
        roll_res = cstore.roll(mode, seed="m18-seed", challenger_count=2, source="local", register=register)
        req = _build_explore_request(
            "demo",
            bundle,
            roll_res,
            cfg,
            output_dir=str(tmp_path),
            register=register,
            dry_run=True,
        )
        assert req.app_proto is not None
        assert len(req.app_proto.variant_specs) >= 2
        for sv in req.app_proto.variant_specs:
            if expect_guardrail:
                assert ANTI_HERO_GUARDRAIL in sv.desc
            else:
                assert ANTI_HERO_GUARDRAIL not in sv.desc
