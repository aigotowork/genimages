"""M14 Agent-First deterministic collaboration primitives tests."""

from __future__ import annotations

import json
import threading
import urllib.request
from pathlib import Path

import pytest
from PIL import Image

from genimages.annotation import annotate_run
from genimages.catalog.store import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts.models import ArtifactKind, ArtifactRecord, GenerationModeKind, RunManifest
from genimages.gallery.server import GalleryServer
from genimages.storage.asset_index import AssetIndex
from genimages.storage.workspace import WorkspaceStore


def _make_run(ws: WorkspaceStore, run_id: str, group: str, rgb: tuple[int, int, int]) -> tuple[Path, RunManifest]:
    rdir = ws.run_dir_for(run_id)
    rdir.mkdir(parents=True, exist_ok=True)
    img_path = rdir / "v1.png"
    Image.new("RGB", (160, 90), rgb).save(img_path)
    manifest = RunManifest(
        run_id=run_id,
        created_at="2026-12-21T00:00:00Z",
        mode=GenerationModeKind.APP_PROTO,
        model="gpt-image-2.6-flare",
        aspect_ratio="16:9",
        image_size="4K",
        prompt="Sunlit linen wedding seating workbench with pressed flower and wax seal",
        context="",
        input_fidelity="low",
        mode_config={},
        title=f"explore-{group}",
        group=group,
        artifacts=[
            ArtifactRecord(
                id="art-1",
                kind=ArtifactKind.PROTO_FRAME,
                path="v1.png",
                label="v1-sunlit-linen",
                width=160,
                height=90,
            )
        ],
    )
    annotate_run(rdir, manifest, force=True)
    ws.save_manifest(rdir, manifest)
    return rdir, manifest


def test_annotate_pending_and_batch_set_with_provenance_protection(tmp_path: Path, capsys) -> None:
    ws = WorkspaceStore(tmp_path)
    _make_run(ws, "run-a", "WeddingLab", (245, 238, 224))
    _make_run(ws, "run-b", "ClassLab", (22, 34, 28))

    # Pull pending queue via CLI
    rc = cli_main(["annotate", "pending", "--dir", str(tmp_path)])
    assert rc == 0
    pending = json.loads(capsys.readouterr().out)
    assert pending["total_pending"] == 2
    assert pending["returned"] == 2
    assert "element" in pending["known_namespaces"]

    # Filter by group
    rc = cli_main(["annotate", "pending", "--group", "WeddingLab", "--dir", str(tmp_path)])
    assert rc == 0
    pending_g = json.loads(capsys.readouterr().out)
    assert pending_g["total_pending"] == 1
    assert pending_g["items"][0]["run_id"] == "run-a"

    # Human edits run-b first
    ws.update_artifact_annotation(
        "run-b",
        "art-1",
        visual_summary="Human curated chalkboard layout",
        add_tags=["element:chalk-tray"],
        source="human-edited",
    )

    # Agent batch set: updates run-a, skips protected run-b
    batch_file = tmp_path / "batch.json"
    batch_file.write_text(
        json.dumps(
            [
                {
                    "run_id": "run-a",
                    "artifact_id": "art-1",
                    "visual_summary": "Sunlit linen table canvas with terracotta wax seal",
                    "add_tags": ["element:wax-seal", "material:linen-cloth"],
                    "reuse_hints": ["baseline", "layout"],
                },
                {
                    "run_id": "run-b",
                    "artifact_id": "art-1",
                    "visual_summary": "Should not overwrite human edit",
                    "add_tags": ["element:noise"],
                },
            ]
        ),
        encoding="utf-8",
    )
    rc = cli_main(["annotate", "set", "--json", f"@{batch_file}", "--actor", "blind-agent-v1", "--dir", str(tmp_path)])
    assert rc == 0
    res = json.loads(capsys.readouterr().out)
    assert res["updated"] == 1
    assert res["skipped_protected"] == 1
    assert res["errors"] == []

    # Pending queue should now be empty (both upgraded above auto-pixel)
    pending_after = AssetIndex(tmp_path).list_pending()
    assert pending_after["total_pending"] == 0

    # Verify FTS5 index reflects new agent-reviewed summary
    found = AssetIndex(tmp_path).search(q="terracotta element:wax-seal")
    assert found["total"] == 1
    assert found["items"][0]["source"] == "agent-reviewed"

    # --force in annotate set overrides human-edited
    rc = cli_main(["annotate", "set", "--json", f"@{batch_file}", "--force", "--dir", str(tmp_path)])
    assert rc == 0
    res_force = json.loads(capsys.readouterr().out)
    assert res_force["updated"] == 2
    assert res_force["skipped_protected"] == 0

    # 100%-failed batch exits non-zero (rc=1)
    rc_fail = cli_main(["annotate", "set", "--json", '[{"visual_summary":"missing ids"}]', "--dir", str(tmp_path)])
    assert rc_fail == 1
    fail_out = json.loads(capsys.readouterr().out)
    assert fail_out["updated"] == 0 and len(fail_out["errors"]) == 1


def test_schema_exposes_ingest_and_annotate_set_and_rejects_list_scene_domain(tmp_path: Path, capsys) -> None:
    for name in ("catalog-ingest", "annotate-set"):
        rc = cli_main(["schema", name])
        assert rc == 0
        doc = json.loads(capsys.readouterr().out)
        assert doc["title"] == name

    ext_img = tmp_path / "bad.png"
    Image.new("RGB", (64, 64), (30, 40, 60)).save(ext_img)
    cstore = StyleCatalogStore(custom_dir=tmp_path / "_catalog", global_dir=tmp_path / "global")
    with pytest.raises(ValueError, match="scene_domain"):
        cstore.ingest_reference(
            ext_img,
            {"id": "bad-sd", "name": "Bad SD", "form": "Crisp drafting grid", "scene_domain": ["persuade"]},
            scope="local",
        )

    gaps_with_dir = cstore.compute_gaps(pending_review_artifacts=2, workspace_dir="output")
    assert all("--dir output" in a["command"] for a in gaps_with_dir["recommended_actions"])


def test_catalog_gaps_and_deterministic_ingest(tmp_path: Path, capsys) -> None:
    ws_dir = tmp_path / "ws"
    global_dir = tmp_path / "global_cat"
    ext_img = tmp_path / "poster.png"
    Image.new("RGB", (320, 200), (28, 42, 74)).save(ext_img)

    cstore = StyleCatalogStore(custom_dir=ws_dir / "_catalog", global_dir=global_dir)
    gaps_before = cstore.compute_gaps(pending_review_artifacts=3)
    assert gaps_before["summary"]["total_families"] >= 19
    assert gaps_before["summary"]["pending_review_artifacts"] == 3
    assert len(gaps_before["matrix"]) == gaps_before["summary"]["total_families"]
    assert any(a["type"] == "review_pending_annotations" for a in gaps_before["recommended_actions"])

    spec = {
        "id": "prussian-poster-study",
        "name": "普鲁士蓝海报告示 · Prussian Poster",
        "form": "High-contrast Prussian blue poster layout with crisp drafting grid and brass coordinate ticks",
        "modes": ["persuade"],
        "family_id": "architectural-blueprint",
        "scene_domain": "editorial-poster",
        "grammar": {
            "palette_material": "Deep Prussian blue matte stock with drafting white ink and warm brass accents",
            "type_composition": "Condensed technical sans headlines with monospaced coordinate captions",
        },
        "tags": ["poster", "blueprint"],
    }
    ing = cstore.ingest_reference(ext_img, spec, scope="global")
    assert Path(ing["card_path"]).is_file()
    assert ing["world"]["specimens"]["allow_as_explore_ref"] is False
    assert ing["world"]["facets"]["polarity"] == "dark-cool"
    assert ing["observed_palette"]["dominant_hex"]

    # Family now has specimen and appears in gaps matrix
    gaps_after = cstore.compute_gaps()
    row = next(r for r in gaps_after["matrix"] if r["family_id"] == "architectural-blueprint")
    assert row["has_specimen"] is True
    assert "editorial-poster" in gaps_after["scenes"]
    assert row["cells"]["editorial-poster"]["count"] == 1


def test_m14_rest_endpoints(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("GENIMAGES_GLOBAL_CATALOG_DIR", str(tmp_path / "global-cat"))
    ws = WorkspaceStore(tmp_path)
    _make_run(ws, "run-http", "HttpGroup", (240, 236, 228))
    ext_img = tmp_path / "ref.png"
    Image.new("RGB", (180, 120), (210, 185, 160)).save(ext_img)

    srv = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    t = threading.Thread(target=srv.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{srv.actual_port}"
    try:
        with urllib.request.urlopen(f"{base}/api/catalog/gaps", timeout=5) as r:
            gaps = json.loads(r.read())
            assert gaps["summary"]["pending_review_artifacts"] == 1
            assert len(gaps["matrix"]) >= 19

        with urllib.request.urlopen(f"{base}/api/assets/pending?limit=10", timeout=5) as r:
            pend = json.loads(r.read())
            assert pend["total_pending"] == 1
            assert pend["items"][0]["run_id"] == "run-http"

        # Batch annotate via POST
        req = urllib.request.Request(
            f"{base}/api/assets/annotations/batch",
            data=json.dumps(
                {
                    "items": [
                        {
                            "run_id": "run-http",
                            "artifact_id": "art-1",
                            "visual_summary": "Reviewed via HTTP batch",
                            "add_tags": ["element:place-card"],
                        }
                    ]
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=5) as r:
            bres = json.loads(r.read())
            assert bres["updated"] == 1

        # Ingest via POST (local scope so global dir stays clean)
        ing_req = urllib.request.Request(
            f"{base}/api/catalog/ingest",
            data=json.dumps(
                {
                    "image_path": str(ext_img),
                    "scope": "local",
                    "id": "http-ingested-linen",
                    "name": "HTTP Ingested Linen",
                    "form": "Warm sunlit linen editorial stationery with terracotta borders",
                    "family_id": "archival-stationery",
                    "scene_domain": "wedding-seating",
                }
            ).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(ing_req, timeout=5) as r:
            ires = json.loads(r.read())
            assert ires["world"]["specimens"]["allow_as_explore_ref"] is False
    finally:
        srv.httpd.shutdown()
        srv.httpd.server_close()
