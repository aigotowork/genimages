"""End-to-end tests for M13: StyleFamily tree, post-gen auto annotator, SQLite FTS5 AssetIndex, CLI, and REST API."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

import pytest
from PIL import Image

from genimages.annotation import annotate_run, extract_observed_palette
from genimages.cli import main as cli_main
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.gallery.server import GalleryServer
from genimages.storage.asset_index import AssetIndex
from genimages.storage.workspace import WorkspaceStore


def _seed_run(
    ws: WorkspaceStore,
    *,
    group: str,
    title: str,
    prompt: str,
    rgb: tuple[int, int, int],
    tags: list[str] | None = None,
    label: str = "v1-botanical-linen",
) -> tuple[Path, RunManifest]:
    rid, rdir = ws.create_run_dir("app-proto", title)
    frames = rdir / "frames"
    frames.mkdir(parents=True, exist_ok=True)
    img_path = frames / "v1.png"
    Image.new("RGB", (320, 180), rgb).save(img_path)
    manifest = RunManifest(
        run_id=rid,
        mode=GenerationModeKind.APP_PROTO,
        title=title,
        prompt=prompt,
        context="",
        created_at=RunManifest.now_iso(),
        model="gpt-image-2.6-flare",
        image_size="4K",
        aspect_ratio="16:9",
        input_fidelity="high",
        mode_config={},
        group=group,
        tags=["wedding"] if tags is None else tags,
        artifacts=[
            ArtifactRecord(
                id="frame_01",
                kind=ArtifactKind.PROTO_FRAME,
                path="frames/v1.png",
                width=320,
                height=180,
                label=label,
            )
        ],
    )
    ws.save_manifest(rdir, manifest)
    return rdir, manifest


def test_palette_extraction_annotator_and_fts5_search(tmp_path: Path, capsys: pytest.CaptureFixture[str], monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(tmp_path / "global-cat"))
    ws = WorkspaceStore(tmp_path)
    rdir, manifest = _seed_run(
        ws,
        group="WeddingLab",
        title="Sunlit Botanical Wedding",
        prompt="Sunlit linen wedding seating chart with wax seal place cards and floating dock",
        rgb=(245, 236, 218),
    )
    pal = extract_observed_palette(rdir / "frames/v1.png")
    assert pal.observed_polarity == "light-warm"
    assert pal.dominant_hex[0].startswith("#")

    updated = annotate_run(rdir, manifest)
    assert updated == 1
    ws.save_manifest(rdir, manifest)
    art = manifest.artifacts[0]
    assert art.annotation is not None
    assert "element:wax-seal" in art.annotation.tags
    assert "scene:wedding-seating" in art.annotation.tags

    # Search via SQLite FTS5 by namespaced tag
    idx = AssetIndex(tmp_path)
    res = idx.search(q="element:wax-seal")
    assert res["total"] == 1
    assert res["items"][0]["run_id"] == manifest.run_id

    # CLI annotate upgrades to agent-reviewed and protects summary from auto-pixel overwrite
    assert cli_main([
        "annotate", "--run", manifest.run_id, "--artifact", "frame_01",
        "--summary", "Curated linen wedding table planner with terracotta wax seals",
        "--add-tag", "element:custom-ribbon", "--reuse", "baseline",
        "--source", "agent-reviewed", "--dir", str(tmp_path),
    ]) == 0
    ann_out = json.loads(capsys.readouterr().out)
    assert "element:custom-ribbon" in ann_out["artifact"]["annotation"]["tags"]

    # Re-running annotate --all without force preserves agent-reviewed summary
    assert cli_main(["annotate", "--all", "--dir", str(tmp_path)]) == 0
    capsys.readouterr()
    _, reloaded = ws.load_manifest(manifest.run_id)
    assert reloaded.artifacts[0].annotation is not None
    assert reloaded.artifacts[0].annotation.visual_summary == "Curated linen wedding table planner with terracotta wax seals"

    # CLI search & catalog families
    assert cli_main(["search", "element:custom-ribbon", "--dir", str(tmp_path)]) == 0
    s_out = json.loads(capsys.readouterr().out)
    assert s_out["total"] == 1

    assert cli_main(["catalog", "families", "--compact", "--dir", str(tmp_path)]) == 0
    f_out = json.loads(capsys.readouterr().out)
    assert f_out["total_families"] >= 15
    assert "worlds" not in f_out["families"][0]
    assert "world_ids" in f_out["families"][0]

    # P0 regression: catalog tags runs cleanly without --catalog-dir crash
    assert cli_main(["catalog", "tags", "--dir", str(tmp_path)]) == 0
    t_cli = json.loads(capsys.readouterr().out)
    assert "namespaces" in t_cli

    # P1-4 & P2-2 regression: genimages schema exposes annotate, search, and config
    assert cli_main(["schema"]) == 0
    sch = json.loads(capsys.readouterr().out)
    assert "annotate" in sch["commands"]
    assert "search" in sch["commands"]
    assert "config" in sch["commands"]

    # P1-1 regression: dual-channel isolation prevents shared brief words from polluting variant styles
    # and prevents incidental variant metaphors from polluting business scenes
    rdir2, manifest2 = _seed_run(
        ws,
        group="Tattoo-Test",
        title="Tattoo Studio",
        prompt=(
            "[PRIMARY VISUAL BRIEF]\n"
            "Botanical and floral fine-line tattoo design workbench.\n\n"
            "[STRICT LAYOUT & OUTPUT CONSTRAINTS]\n"
            "- Specific Style Variant Direction: Oscilloscope needle-gauge bench in deep observatory indigo with chalk-white linework, brass dial, and wedding celebration ribbon.\n"
            "- Domain Translation Discipline: translate metaphor."
        ),
        rgb=(15, 22, 38),
        tags=["tattoo"],
        label="v1-oscilloscope-bench",
    )
    annotate_run(rdir2, manifest2, force=True)
    tags2 = set(manifest2.artifacts[0].annotation.tags if manifest2.artifacts[0].annotation else [])
    assert "scene:tattoo-design" in tags2
    assert "scene:wedding-seating" not in tags2
    assert "scene:classroom-seating" not in tags2
    assert "element:pressed-flower" not in tags2
    assert "element:chalkboard" not in tags2
    assert "material:chalk-slate" not in tags2
    assert "style:wabi-sabi-print" not in tags2

    # P2-4 regression: zero-result search returns empty scoped top_tags
    zero_res = idx.search(q="nonexistent-xyz-term")
    assert zero_res["total"] == 0
    assert zero_res["facets"]["top_tags"] == []


def test_m13_gallery_server_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(tmp_path / "global-cat"))
    ws = WorkspaceStore(tmp_path)
    _, manifest = _seed_run(
        ws,
        group="MusicGift",
        title="Wabi Sabi Song",
        prompt="Hand-stitched indigo book spine gift music experience with woven waveform",
        rgb=(24, 34, 58),
    )
    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        # POST /api/runs/<id>/annotate
        req = urllib.request.Request(f"{base}/api/runs/{manifest.run_id}/annotate", data=b"{}", headers={"Content-Type": "application/json"}, method="POST")
        with urllib.request.urlopen(req, timeout=5) as r:
            body = json.loads(r.read())
            assert body["updated_count"] == 1

        # PATCH /api/runs/<id>/artifacts/frame_01/annotation
        patch_body = json.dumps({"add_tags": ["element:stitched-spine"], "visual_summary": "Indigo book spine audio gift"}).encode()
        req = urllib.request.Request(
            f"{base}/api/runs/{manifest.run_id}/artifacts/frame_01/annotation",
            data=patch_body,
            headers={"Content-Type": "application/json"},
            method="PATCH",
        )
        with urllib.request.urlopen(req, timeout=5) as r:
            patched = json.loads(r.read())
            assert "element:stitched-spine" in patched["artifact"]["annotation"]["tags"]
            assert patched["artifact"]["annotation"]["provenance"]["source"] == "human-edited"

        # GET /api/assets/search?q=element:stitched-spine
        with urllib.request.urlopen(f"{base}/api/assets/search?q=element:stitched-spine", timeout=5) as r:
            srch = json.loads(r.read())
            assert srch["total"] == 1

        # GET /api/overview?q=element:stitched-spine matches via SQLite index and surfaces matched_artifact_id
        with urllib.request.urlopen(f"{base}/api/overview?q=element:stitched-spine", timeout=5) as r:
            ov = json.loads(r.read())
            assert ov["total_filtered"] == 1
            assert ov["runs"][0]["matched_artifact_id"] == "frame_01"
            assert ov["runs"][0]["previews"][0]["id"] == "frame_01"

        # HEAD /api/health returns 200
        head_req = urllib.request.Request(f"{base}/api/health", method="HEAD")
        with urllib.request.urlopen(head_req, timeout=5) as r:
            assert r.status == 200

        # GET /api/catalog/specimen?path=...&w=320 returns webp thumbnail
        spec_url = f"{base}/api/catalog/specimen?path=runs/{manifest.run_id}/frames/v1.png&w=320"
        with urllib.request.urlopen(spec_url, timeout=5) as r:
            assert r.headers.get("Content-Type") == "image/webp"

        # GET /api/assets/tags and symmetric alias /api/catalog/tags
        for tag_ep in ("/api/assets/tags", "/api/catalog/tags"):
            with urllib.request.urlopen(f"{base}{tag_ep}", timeout=5) as r:
                t_res = json.loads(r.read())
                assert "element" in t_res["namespaces"]

        # GET /api/catalog/families
        with urllib.request.urlopen(f"{base}/api/catalog/families", timeout=5) as r:
            fams = json.loads(r.read())
            assert fams["total_families"] >= 15
    finally:
        srv.httpd.shutdown()
        srv.httpd.server_close()
