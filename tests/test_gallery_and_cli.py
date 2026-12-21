"""Tests for Gallery 2.0 API (thumbs, boards, review status, pagination, ZIP) and pipeline resume."""

import json
import threading
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw
import pytest

from genimages.client import RemoteImageResult
from genimages.cli import main as cli_main
from genimages.contracts.models import (
    ArtifactKind,
    ArtifactRecord,
    GenerationModeKind,
    GenerationRequest,
    JobRecord,
    RunManifest,
    SpiritsGifSpec,
)
from genimages.gallery.server import GalleryServer
from genimages.pipeline import GenerationPipeline
from genimages.storage.workspace import WorkspaceStore


def _http_json(url: str, method: str = "GET", body: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = Request(url, data=data, headers=headers, method=method)
    with urlopen(req, timeout=5) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def test_cli_dry_run_and_schema(capsys):
    rc = cli_main(["schema", "spirits-assets"])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["title"] == "--spirits-assets"
    assert "count" in out["properties"] and "cols" not in out["properties"]

    rc = cli_main(
        [
            "gen",
            "Minimalist finance app",
            "--context",
            "Personal budgeting",
            "--app-proto",
            json.dumps(
                {
                    "one-image-per-screen": True,
                    "design-system": True,
                    "screens": {"home": {"desc": "Main"}, "stats": {"desc": "Charts"}},
                }
            ),
            "--dry-run",
        ]
    )
    assert rc == 0
    plan = json.loads(capsys.readouterr().out)
    assert plan["dry_run"] is True
    assert [j["stage"] for j in plan["planned_jobs"]] == [0, 1, 2]
    assert plan["planned_jobs"][2]["image_size_override"] == "4K"


def test_gallery_v2_thumbs_boards_review_pingpong_and_cli_runs(tmp_path: Path, capsys):
    store = WorkspaceStore(tmp_path)
    run_id, run_dir = store.create_run_dir("spirits-gif", "Slime")
    raw_path = run_dir / "raw" / "sheet.png"
    img = Image.new("RGB", (400, 100), (255, 255, 255))
    draw = ImageDraw.Draw(img)
    for i in range(4):
        draw.ellipse([20 + i * 100, 20, 80 + i * 100, 80], fill=(40 + i * 40, 160, 90))
    img.save(raw_path)

    manifest = RunManifest(
        run_id=run_id,
        mode=GenerationModeKind.SPIRITS_GIF,
        title="Slime",
        prompt="Slime jump",
        context="",
        created_at=RunManifest.now_iso(),
        model="gemini-nano-banana-3",
        image_size="1K",
        aspect_ratio="16:9",
        input_fidelity="high",
        mode_config={"frames": 4, "delay_ms": 50, "delay": "50ms", "same_first_last": True},
        processing_policy={"grid": {"cols": 4, "rows": 1, "total_items": 4, "aspect_ratio": "16:9"}, "bg_color": "#FFFFFF", "tolerance": 28, "padding": 4, "align": "cell"},
        jobs=[JobRecord(job_key="gif-sheet-01", role="gif_sheet", task_id="t1", prompt="p", aspect_ratio="16:9", raw_paths=["raw/sheet.png"])],
        artifacts=[ArtifactRecord(id="raw_01", kind=ArtifactKind.RAW, path="raw/sheet.png", width=400, height=100)],
    )
    store.save_manifest(run_dir, manifest)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        # Reprocess with ping-pong + disabled frame #2
        code, reprocessed = _http_json(
            f"{base}/api/runs/{run_id}/reprocess",
            "POST",
            {"ping_pong": True, "disabled_frames": [2], "delay_ms": 40},
        )
        assert code == 200
        gif_art = next(a for a in reprocessed["artifacts"] if a["kind"] == "animation_gif")
        # 3 active frames with ping-pong => 3 + 1 = 4 output frames
        assert gif_art["metadata"]["frame_count"] == 4
        assert gif_art["metadata"]["ping_pong"] is True
        previous = (run_dir / gif_art["path"]).read_bytes()
        with pytest.raises(HTTPError) as exc:
            _http_json(f"{base}/api/runs/{run_id}/reprocess", "POST", {"disabled_frames": [0, 1, 2, 3]})
        assert exc.value.code == 400 and "至少保留" in json.load(exc.value)["error"]
        assert (run_dir / gif_art["path"]).read_bytes() == previous

        # Thumbnail width bucketing & static WebP resizing
        assert WorkspaceStore.quantize_thumb_width(200) == 320
        assert WorkspaceStore.quantize_thumb_width(480) == 480
        assert WorkspaceStore.quantize_thumb_width(640) == 720
        static_webp = run_dir / "raw" / "static_large.webp"
        Image.new("RGB", (1200, 600), (40, 80, 120)).save(static_webp, format="WEBP")
        resized_bytes, resized_mime = server.store.get_or_build_thumbnail(run_id, "raw/static_large.webp", max_width=200)
        assert resized_mime == "image/webp"
        import io
        with Image.open(io.BytesIO(resized_bytes)) as out_im:
            assert out_im.size == (320, 160)

        # Thumbnail endpoint returns WebP with ETag + 304 support
        thumb_url = f"{base}/thumb/{run_id}/raw/sheet.png?w=200"
        with urlopen(thumb_url, timeout=5) as resp:
            assert resp.status == 200
            assert resp.headers.get("Content-Type") == "image/webp"
            thumb_etag = resp.headers.get("ETag")
            assert thumb_etag
            assert len(resp.read()) > 20
        with pytest.raises(HTTPError) as not_mod:
            urlopen(Request(thumb_url, headers={"If-None-Match": thumb_etag}), timeout=5)
        assert not_mod.value.code == 304

        # Raw file endpoint returns ETag + 304 and longer Cache-Control when versioned
        file_url_v = f"{base}/files/{run_id}/raw/sheet.png?v=1"
        with urlopen(file_url_v, timeout=5) as resp:
            assert resp.status == 200
            assert "max-age=86400" in (resp.headers.get("Cache-Control") or "")
            file_etag = resp.headers.get("ETag")
            assert file_etag
            assert len(resp.read()) > 20
        with pytest.raises(HTTPError) as file_304:
            urlopen(Request(file_url_v, headers={"If-None-Match": file_etag}), timeout=5)
        assert file_304.value.code == 304

        # Unified media stream endpoint for 1-click Gallery Viewer
        code, media = _http_json(f"{base}/api/media?mode=spirits-gif")
        assert code == 200
        assert media["total"] >= 1
        assert media["items"][0]["run_id"] == run_id
        assert media["items"][0]["kind"] in ("animation_webp", "animation_gif")

        # Per-artifact review status + Curated Board + Board ZIP
        code, updated = _http_json(f"{base}/api/runs/{run_id}/artifacts/animation_gif", "PATCH", {"review_status": "approved"})
        assert code == 200
        code, board = _http_json(f"{base}/api/boards", "POST", {"name": "Delivery V1"})
        assert code == 201
        code, board = _http_json(f"{base}/api/boards/{board['id']}/items", "POST", {"run_id": run_id, "artifact_id": "animation_gif"})
        assert code == 200 and len(board["items"]) == 1
        code, edited = _http_json(f"{base}/api/boards/{board['id']}", "PATCH", {
            "name": " Delivery V2 ", "color": "#abc123", "description": "交付",
        })
        assert code == 200 and edited["name"] == "Delivery V2"
        assert edited["id"] == board["id"] and edited["items"] == board["items"]
        assert edited["color"] == "#abc123" and edited["description"] == "交付"
        with urlopen(f"{base}/api/boards/{board['id']}/download.zip", timeout=5) as resp:
            assert resp.status == 200 and len(resp.read()) > 100

        # CLI runs --status approved --boards consumes human review directly
        rc = cli_main(["runs", "--dir", str(tmp_path), "--status", "approved", "--boards"])
        assert rc == 0
        runs_out = json.loads(capsys.readouterr().out)
        assert len(runs_out["runs"]) == 1
        assert runs_out["runs"][0]["matched_artifacts"][0]["id"] == "animation_gif"
        assert len(runs_out["boards"][0]["resolved_items"]) == 1
    finally:
        server.close()


def test_pipeline_resume_after_partial_failure(tmp_path: Path):
    class FlakyClient:
        def __init__(self):
            self.calls = 0

        def generate(self, *, output_dir: Path, prefix: str, **kwargs):
            self.calls += 1
            if self.calls == 2:
                raise RuntimeError("simulated timeout")
            p = output_dir / f"{prefix}.png"
            Image.new("RGB", (120, 120), (80, 120, 220)).save(p)
            return RemoteImageResult(task_id=f"t{self.calls}", saved_paths=[p], raw_response={}, duration_ms=10)

    store = WorkspaceStore(tmp_path)
    client = FlakyClient()
    pipeline = GenerationPipeline(client, store, max_workers=1)
    req = GenerationRequest(mode=GenerationModeKind.STANDARD, prompt="test", count=2, output_dir=str(tmp_path))

    try:
        pipeline.run(req)
        assert False, "expected RuntimeError"
    except RuntimeError as exc:
        assert "genimages resume" in str(exc)

    runs = store.list_runs()
    assert len(runs) == 1
    run_dir, manifest = pipeline.resume(runs[0].run_id)
    assert all(j.status == "succeeded" for j in manifest.jobs)
    assert len(manifest.jobs) == 2
    assert client.calls == 3
