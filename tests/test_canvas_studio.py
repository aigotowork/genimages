"""Tests for Infinite Canvas lineage graph, layout persistence, and async Studio generation API."""

import json
import threading
import time
from pathlib import Path
from urllib.request import Request, urlopen

from PIL import Image, ImageDraw

from genimages.client import RemoteImageResult
from genimages.contracts.models import (
    ArtifactKind,
    ArtifactRecord,
    GenerationModeKind,
    JobRecord,
    RunManifest,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.canvas import CanvasGraphBuilder
from genimages.storage.workspace import WorkspaceStore


def _http_json(url: str, method: str = "GET", body: dict | None = None):
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = Request(url, data=data, headers=headers, method=method)
    with urlopen(req, timeout=5) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def _save_dummy_png(path: Path, size=(200, 360), color=(99, 102, 241)) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    im = Image.new("RGB", size, (255, 255, 255))
    ImageDraw.Draw(im).rectangle([20, 20, size[0] - 20, size[1] - 20], fill=color)
    im.save(path)


def test_canvas_graph_lineage_layout_and_async_generate(tmp_path: Path):
    store = WorkspaceStore(tmp_path)

    # Run 1: app-proto anchor + screen + design_system
    r1_id, r1_dir = store.create_run_dir("app-proto", "Meditation V1")
    _save_dummy_png(r1_dir / "frames" / "home.png", (200, 400))
    _save_dummy_png(r1_dir / "frames" / "player.png", (200, 400))
    _save_dummy_png(r1_dir / "design-system" / "ds.png", (400, 220))
    m1 = RunManifest(
        run_id=r1_id,
        mode=GenerationModeKind.APP_PROTO,
        title="Meditation V1",
        prompt="Calm meditation app",
        context="",
        created_at="2026-12-18T10:00:00+00:00",
        model="gemini-nano-banana-3",
        image_size="2K",
        aspect_ratio="9:16",
        input_fidelity="high",
        mode_config={},
        group="Meditation",
        jobs=[
            JobRecord(job_key="screen-01-home", role="screen_anchor", stage=0, task_id="t1", prompt="p", aspect_ratio="9:16", raw_paths=["raw/s1.png"]),
            JobRecord(job_key="screen-02-player", role="screen", stage=1, task_id="t2", prompt="p", aspect_ratio="9:16", raw_paths=["raw/s2.png"]),
            JobRecord(job_key="design-system", role="design_system", stage=2, task_id="t3", prompt="p", aspect_ratio="16:9", raw_paths=["raw/ds.png"]),
        ],
        artifacts=[
            ArtifactRecord(id="home_01", kind=ArtifactKind.PROTO_FRAME, path="frames/home.png", source_raw="raw/s1.png", width=200, height=400, label="Home"),
            ArtifactRecord(id="player_02", kind=ArtifactKind.PROTO_FRAME, path="frames/player.png", source_raw="raw/s2.png", width=200, height=400, label="Player"),
            ArtifactRecord(id="ds_03", kind=ArtifactKind.DESIGN_SYSTEM, path="design-system/ds.png", source_raw="raw/ds.png", width=400, height=220, label="Design System"),
        ],
    )
    store.save_manifest(r1_dir, m1)

    builder = CanvasGraphBuilder(store)
    graph = builder.build(group="Meditation")
    assert len(graph["nodes"]) == 3
    edge_relations = {e["relation"] for e in graph["edges"]}
    assert "anchor" in edge_relations
    assert "design-system" in edge_relations

    # Start server and mock client for async /api/generate
    class StubClient:
        def generate(self, *, output_dir: Path, prefix: str, **kwargs):
            p = output_dir / f"{prefix}.png"
            _save_dummy_png(p, (220, 380), color=(16, 185, 129))
            return RemoteImageResult(task_id="stub_1", saved_paths=[p], raw_response={}, duration_ms=5)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    server.task_manager.client = StubClient()  # type: ignore[assignment]
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        # Save custom position via /api/canvas/layout
        node_home_id = f"{r1_id}::home_01"
        code, saved = _http_json(
            f"{base}/api/canvas/layout",
            "POST",
            {"scope": "group:Meditation", "positions": {node_home_id: {"x": 123, "y": 456}}},
        )
        assert code == 200 and saved["positions"][node_home_id]["x"] == 123

        # Trigger async generation referencing Home node
        code, task = _http_json(
            f"{base}/api/generate",
            "POST",
            {
                "mode": "standard",
                "prompt": "Derived calm profile screen",
                "group": "Meditation",
                "ref_nodes": [{"run_id": r1_id, "artifact_id": "home_01", "path": "frames/home.png"}],
            },
        )
        assert code == 202 and task["parent_node_ids"] == [node_home_id]

        # Wait briefly for stub worker to finish
        done = None
        for _ in range(40):
            _, tasks_res = _http_json(f"{base}/api/tasks")
            found = next((t for t in tasks_res["tasks"] if t["task_id"] == task["task_id"]), None)
            if found and found["status"] in ("succeeded", "failed"):
                done = found
                break
            time.sleep(0.05)
        assert done is not None and done["status"] == "succeeded"

        # Verify new run appears on canvas with inter-run style-ref edge from home_01
        code, canvas_after = _http_json(f"{base}/api/canvas?group=Meditation")
        assert code == 200
        assert len(canvas_after["nodes"]) == 4
        assert any(e["from"] == node_home_id and e["relation"] == "style-ref" for e in canvas_after["edges"])
        # Verify custom position persisted
        home_node = next(n for n in canvas_after["nodes"] if n["id"] == node_home_id)
        assert home_node["x"] == 123 and home_node["y"] == 456
    finally:
        server.close()


def test_canvas_pack_folding_pin_and_task_target_pos(tmp_path: Path):
    store = WorkspaceStore(tmp_path)

    # Create a spirits-assets run with 12 sprites: should fold into 1 sprite_pack node
    r_id, r_dir = store.create_run_dir("spirits-assets", "RPG Props 12")
    arts = []
    for i in range(12):
        rel = f"sprites/item_{i:02d}.png"
        _save_dummy_png(r_dir / rel, (128, 128), color=(16, 185, 129))
        arts.append(
            ArtifactRecord(
                id=f"sp_{i:02d}",
                kind=ArtifactKind.SPRITE_ASSET,
                path=rel,
                source_raw="raw/sheet.png",
                width=128,
                height=128,
                label=f"Prop {i + 1}",
            )
        )
    m = RunManifest(
        run_id=r_id,
        mode=GenerationModeKind.SPIRITS_ASSETS,
        title="RPG Props 12",
        prompt="RPG icons",
        context="",
        created_at="2026-12-18T11:00:00+00:00",
        model="gemini-nano-banana-3",
        image_size="2K",
        aspect_ratio="1:1",
        input_fidelity="high",
        mode_config={"count": 12},
        group="Game",
        jobs=[],
        artifacts=arts,
    )
    store.save_manifest(r_dir, m)

    gate = threading.Event()

    class SlowStubClient:
        def generate(self, *, output_dir: Path, prefix: str, **kwargs):
            gate.wait(timeout=3.0)
            p = output_dir / f"{prefix}.png"
            _save_dummy_png(p, (200, 200), color=(245, 158, 11))
            return RemoteImageResult(task_id="stub_slow", saved_paths=[p], raw_response={}, duration_ms=10)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    server.task_manager.client = SlowStubClient()  # type: ignore[assignment]
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        code, canvas = _http_json(f"{base}/api/canvas?group=Game")
        assert code == 200
        assert len(canvas["nodes"]) == 1
        pack = canvas["nodes"][0]
        assert pack["node_type"] == "sprite_pack"
        assert pack["item_count"] == 12

        # Pin one sprite out of the pack to main canvas
        child_id = f"{r_id}::sp_03"
        code, _ = _http_json(
            f"{base}/api/canvas/pin",
            "POST",
            {"scope": "group:Game", "node_id": child_id, "pinned": True, "pos": {"x": 520, "y": 180}},
        )
        assert code == 200
        _, canvas_pinned = _http_json(f"{base}/api/canvas?group=Game")
        assert len(canvas_pinned["nodes"]) == 2
        assert any(e["from"] == pack["id"] and e["to"] == child_id and e["relation"] == "pin" for e in canvas_pinned["edges"])

        # Unpin it back into the pack
        code, _ = _http_json(
            f"{base}/api/canvas/pin",
            "POST",
            {"scope": "group:Game", "node_id": child_id, "pinned": False},
        )
        assert code == 200
        _, canvas_unpinned = _http_json(f"{base}/api/canvas?group=Game")
        assert len(canvas_unpinned["nodes"]) == 1

        # Submit async generation, drag pending card via PATCH /api/tasks/<id>, then let it finish
        code, task = _http_json(
            f"{base}/api/generate",
            "POST",
            {
                "mode": "standard",
                "prompt": "Placed at custom spot",
                "group": "Game",
                "scope": "group:Game",
                "target_pos": {"x": 300, "y": 300},
            },
        )
        assert code == 202
        code, patched = _http_json(
            f"{base}/api/tasks/{task['task_id']}",
            "PATCH",
            {"x": 777, "y": 333},
        )
        assert code == 200 and patched["target_pos"] == {"x": 777.0, "y": 333.0}
        gate.set()

        done = None
        for _ in range(60):
            _, tasks_res = _http_json(f"{base}/api/tasks")
            found = next((t for t in tasks_res["tasks"] if t["task_id"] == task["task_id"]), None)
            if found and found["status"] in ("succeeded", "failed"):
                done = found
                break
            time.sleep(0.05)
        assert done is not None and done["status"] == "succeeded"

        _, canvas_final = _http_json(f"{base}/api/canvas?group=Game")
        new_nodes = [n for n in canvas_final["nodes"] if n["run_id"] == done["run_id"]]
        assert len(new_nodes) == 1
        assert new_nodes[0]["x"] == 777.0 and new_nodes[0]["y"] == 333.0
    finally:
        gate.set()
        server.close()


def test_remove_holes_matting_toggle():
    from genimages.processors.background import remove_edge_background

    # White background with a blue ring enclosing a large white hole + a tiny 4x4 specular glint
    im = Image.new("RGB", (160, 160), (255, 255, 255))
    draw = ImageDraw.Draw(im)
    draw.ellipse([15, 15, 145, 145], fill=(40, 100, 220))
    draw.ellipse([50, 50, 110, 110], fill=(255, 255, 255))
    draw.rectangle([26, 76, 30, 80], fill=(255, 255, 255))  # tiny specular highlight (25 px)

    keep_holes, _ = remove_edge_background(im, bg_color="#FFFFFF", remove_holes=False)
    cut_holes, _ = remove_edge_background(im, bg_color="#FFFFFF", remove_holes=True)

    assert keep_holes.getpixel((80, 80))[3] == 255
    assert cut_holes.getpixel((80, 80))[3] == 0
    assert cut_holes.getpixel((28, 78))[3] == 255  # tiny highlight preserved
    assert cut_holes.getpixel((35, 80))[3] > 200


def test_canvas_filters_group_frames_and_archived_stats(tmp_path: Path):
    store = WorkspaceStore(tmp_path)
    r1_id, r1_dir = store.create_run_dir("standard", "Alpha Hero")
    _save_dummy_png(r1_dir / "raw" / "a.png", (200, 200))
    m1 = RunManifest(
        run_id=r1_id,
        mode=GenerationModeKind.STANDARD,
        title="Alpha Hero",
        prompt="golden sword",
        context="",
        created_at="2026-12-18T10:00:00+00:00",
        model="gemini-nano-banana-3",
        image_size="2K",
        aspect_ratio="1:1",
        input_fidelity="high",
        mode_config={},
        group="HeroPack",
        starred=True,
        review_status="approved",
        jobs=[],
        artifacts=[ArtifactRecord(id="a1", kind=ArtifactKind.RAW, path="raw/a.png", width=200, height=200, label="Hero")],
    )
    store.save_manifest(r1_dir, m1)

    r2_id, r2_dir = store.create_run_dir("standard", "Archived Draft")
    _save_dummy_png(r2_dir / "raw" / "b.png", (200, 200))
    m2 = RunManifest(
        run_id=r2_id,
        mode=GenerationModeKind.STANDARD,
        title="Archived Draft",
        prompt="old draft",
        context="",
        created_at="2026-12-18T11:00:00+00:00",
        model="gemini-nano-banana-3",
        image_size="2K",
        aspect_ratio="1:1",
        input_fidelity="high",
        mode_config={},
        archived=True,
        jobs=[],
        artifacts=[ArtifactRecord(id="b1", kind=ArtifactKind.RAW, path="raw/b.png", width=200, height=200, label="Old")],
    )
    store.save_manifest(r2_dir, m2)

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        _, ov = _http_json(f"{base}/api/overview")
        assert ov["stats"]["archived"] == 1
        assert ov["stats"]["total_runs"] == 1
        assert ov["runs"][0]["version"] != "0"

        _, c_all = _http_json(f"{base}/api/canvas")
        assert len(c_all["nodes"]) == 1
        assert len(c_all["group_frames"]) == 1
        assert c_all["group_frames"][0]["name"] == "HeroPack"

        _, c_miss = _http_json(f"{base}/api/canvas?q=NONEXISTENT")
        assert len(c_miss["nodes"]) == 0

        _, c_star = _http_json(f"{base}/api/canvas?starred=1")
        assert len(c_star["nodes"]) == 1

        _, c_arch = _http_json(f"{base}/api/canvas?archived=1")
        assert len(c_arch["nodes"]) == 1 and c_arch["nodes"][0]["run_id"] == r2_id
    finally:
        server.close()



def test_canvas_auto_layout_packs_groups_into_readable_viewport():
    def _node(nid: str, group: str, w: int, h: int) -> dict:
        return {"id": nid, "run_id": nid, "group": group, "width": w, "height": h}

    # Mirrors a realistic workspace: one 15-frame design group plus four smaller groups.
    specs = [("Alpha", 3, 260, 220), ("Beta", 3, 260, 220), ("Gamma", 4, 260, 220), ("Delta", 4, 260, 220), ("Design", 15, 210, 410)]
    nodes: list[dict] = []
    edges: list[dict] = []
    for gname, count, w, h in specs:
        for i in range(count):
            nid = f"{gname}-{i}"
            nodes.append(_node(nid, gname, w, h))
            if i > 0:
                edges.append({"from": f"{gname}-{i - 1}", "to": nid, "relation": "anchor"})

    pos = CanvasGraphBuilder._compute_auto_layout(nodes, edges)
    bounds: dict[str, list[float]] = {}
    for n in nodes:
        x, y = pos[n["id"]]["x"], pos[n["id"]]["y"]
        b = bounds.setdefault(n["group"], [x, y, x + n["width"], y + n["height"]])
        b[0] = min(b[0], x)
        b[1] = min(b[1], y)
        b[2] = max(b[2], x + n["width"])
        b[3] = max(b[3], y + n["height"])

    # Group frames (36px side padding, 56/32 vertical) must never overlap.
    frames = [(b[0] - 36.0, b[1] - 56.0, b[2] + 36.0, b[3] + 32.0) for b in bounds.values()]
    for i, a in enumerate(frames):
        for b in frames[i + 1 :]:
            overlap = a[0] < b[2] and a[2] > b[0] and a[1] < b[3] and a[3] > b[1]
            assert not overlap, f"group frames overlap: {a} vs {b}"

    x1 = min(f[0] for f in frames)
    y1 = min(f[1] for f in frames)
    x2 = max(f[2] for f in frames)
    y2 = max(f[3] for f in frames)
    # Must fit a 1440x900 studio stage (usable ~1152x640) at a readable zoom.
    zoom = min(1152.0 / (x2 - x1), 640.0 / (y2 - y1))
    assert zoom > 0.24, f"canvas auto layout is too sprawling to read (zoom={zoom:.3f})"
