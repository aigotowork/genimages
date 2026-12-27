"""Tests for T-92 (ADR-025): OpenCode V2 Bridge, AssetBrief, Reference Upload, and Slice Build Pack."""

from __future__ import annotations

import base64
import io
import json
import threading
import urllib.request
import zipfile
from pathlib import Path
from typing import Any
from unittest.mock import patch

import pytest
from PIL import Image

from genimages.agent_bridge import (
    AgentRunRecord,
    AgentRunStore,
    OpenCodeClient,
    TASK_KIND_TO_AGENT,
    TaskPromptCompiler,
)
from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts.design_system import (
    DesignSystemSpec,
    DesignTokens,
    VisualBinding,
    VisualRole,
    VisualScope,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import MAX_UPLOAD_IMAGE_BYTES, ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_service import ProductService


def _make_png_bytes(color: tuple[int, int, int] = (40, 120, 210), size: tuple[int, int] = (32, 24)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", size, color).save(buf, format="PNG")
    return buf.getvalue()


class _FakeHTTPResponse:
    def __init__(self, payload: Any, headers: dict[str, str] | None = None) -> None:
        self._raw = json.dumps(payload).encode("utf-8") if not isinstance(payload, (bytes, bytearray)) else bytes(payload)
        self.headers = headers or {}

    def read(self) -> bytes:
        return self._raw

    def __enter__(self) -> "_FakeHTTPResponse":
        return self

    def __exit__(self, *args: Any) -> None:
        return None


def _http_json(url: str, *, method: str = "GET", body: dict[str, Any] | None = None) -> tuple[int, Any]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=10) as resp:
        return resp.status, json.loads(resp.read().decode("utf-8"))


def _http_bytes(url: str) -> tuple[int, bytes, dict[str, str]]:
    req = urllib.request.Request(url, method="GET")
    with urllib.request.urlopen(req, timeout=10) as resp:
        return resp.status, resp.read(), {k.lower(): v for k, v in resp.headers.items()}


def _build_service(tmp_path: Path) -> ProductService:
    wstore = WorkspaceStore(tmp_path)
    wstore.ensure_dirs()
    pstore = ProductProjectStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    return ProductService(pstore, wstore, dstore, rstore, cstore)


def test_opencode_client_auth_and_methods(tmp_path: Path) -> None:
    captured_reqs: list[urllib.request.Request] = []

    def fake_urlopen(req: urllib.request.Request, timeout: float = 10.0) -> _FakeHTTPResponse:
        captured_reqs.append(req)
        url = req.full_url
        if req.get_method() == "GET" and url.endswith("/api/info"):
            return _FakeHTTPResponse({"version": "2.1.0", "hostname": "test"})
        if req.get_method() == "GET" and "/api/agent" in url:
            return _FakeHTTPResponse(
                {
                    "location": {"directory": "/work/proj"},
                    "data": [
                        {"id": "product-shaper", "name": "product-shaper", "description": "Shape product", "mode": "primary", "color": "#38bdf8"},
                        {"id": "general", "name": "general", "description": "General helper", "mode": "subagent"},
                    ],
                },
                headers={"x-opencode-version": "2.1.0"},
            )
        if req.get_method() == "POST" and url.endswith("/api/session"):
            return _FakeHTTPResponse({"id": "ses_abc123", "title": "Test"})
        if req.get_method() == "POST" and url.endswith("/api/session/ses_abc123/prompt"):
            return _FakeHTTPResponse({"ok": True})
        if req.get_method() == "GET" and url.endswith("/api/session/ses_abc123"):
            return _FakeHTTPResponse({"id": "ses_abc123", "status": {"type": "idle"}})
        if req.get_method() == "GET" and "/api/session/ses_abc123/message" in url:
            return _FakeHTTPResponse(
                [
                    {"info": {"id": "m1", "role": "assistant", "finish": "stop"}, "parts": [{"type": "text", "text": "Done!"}]}
                ]
            )
        if req.get_method() == "POST" and url.endswith("/api/session/ses_abc123/interrupt"):
            return _FakeHTTPResponse({"interrupted": True})
        raise AssertionError(f"Unexpected request: {req.get_method()} {url}")

    client = OpenCodeClient(base_url="http://0.0.0.0:49374", password="s3cr3t-pw")
    assert client.resolve_url() == "http://127.0.0.1:49374"

    with patch("urllib.request.urlopen", side_effect=fake_urlopen):
        st = client.status("/work/proj")
        assert st["connected"] is True
        assert st["version"] == "2.1.0"
        assert st["url"] == "http://127.0.0.1:49374"
        assert "s3cr3t-pw" not in json.dumps(st)

        agents = client.list_agents("/work/proj")
        assert len(agents) == 2
        assert agents[0]["id"] == "product-shaper"
        assert agents[0]["is_project_agent"] is True
        assert agents[1]["is_project_agent"] is False

        ses = client.create_session("/work/proj", "Shape MVP", agent="product-shaper")
        assert ses["id"] == "ses_abc123"
        assert client.prompt_session("ses_abc123", "Hello", "/work/proj") == {"ok": True}
        assert client.get_session("ses_abc123", "/work/proj")["id"] == "ses_abc123"
        msgs = client.get_messages("ses_abc123", "/work/proj", limit=10)
        assert len(msgs) == 1
        assert client.interrupt_session("ses_abc123", "/work/proj") == {"interrupted": True}

    expected_auth = "Basic " + base64.b64encode(b"opencode:s3cr3t-pw").decode("ascii")
    assert captured_reqs
    for r in captured_reqs:
        hdrs = {k.lower(): v for k, v in r.header_items()}
        assert hdrs.get("authorization") == expected_auth
        assert hdrs.get("x-opencode-directory") == "/work/proj"


def test_prompt_compiler_and_run_store(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    proj = svc.create_project(title="Pulse Studio", project_id="pulse", visual_group="pulse-vis")
    saved, brief = svc.create_brief(
        "pulse",
        {
            "kind": "icons",
            "title": "Core Navigation Icons",
            "screen_id": "home",
            "prompt": "Minimal brass line icons for transport controls",
            "source_refs": ["ref-01"],
        },
    )
    compiler = TaskPromptCompiler()
    for kind, expected_agent in TASK_KIND_TO_AGENT.items():
        assert compiler.default_agent_for(kind) == expected_agent

    compiled = compiler.compile(
        svc,
        "pulse",
        task_kind="generate-assets",
        brief_id=brief.brief_id,
        user_note="Keep stroke weight consistent at 1.5px.",
    )
    assert compiled["agent"] == "visual-director"
    assert compiled["expected_rev"] == saved.rev
    assert compiled["focus"] == "screen:home"
    assert ".venv/bin/genimages product context pulse" in compiled["prompt"]
    assert f"--expected-rev {saved.rev}" in compiled["prompt"]
    assert ".venv/bin/genimages product verify pulse" in compiled["prompt"]
    assert "Core Navigation Icons" in compiled["prompt"]
    assert "Keep stroke weight consistent" in compiled["prompt"]

    rstore = AgentRunStore(tmp_path)
    rec = rstore.upsert_run(
        AgentRunRecord(
            product_id="pulse",
            task_kind="generate-assets",
            agent="visual-director",
            brief_id=brief.brief_id,
            opencode_session_id="ses_001",
            title=compiled["title"],
            prompt=compiled["prompt"],
            expected_rev=saved.rev,
        )
    )
    assert (tmp_path / "_agent_runs" / "runs.json").is_file()
    assert rstore.get_run(rec.run_id) is not None
    assert len(rstore.list_runs(product_id="pulse")) == 1
    updated = rstore.update_run(rec.run_id, status="completed", latest_reply="Generated 8 icons")
    assert updated.status == "completed"
    assert updated.latest_reply == "Generated 8 icons"


def test_asset_brief_crud_and_briefs_json_persistence(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    svc.create_project(title="Atelier", project_id="atelier")

    saved, brief = svc.create_brief(
        "atelier",
        {
            "kind": "texture",
            "title": "Archival Linen Background",
            "screen_id": "home",
            "prompt": "Warm archival linen paper seamless tile",
            "source_refs": ["ref-abc"],
        },
    )
    assert brief.product_id == "atelier"
    assert brief.provenance.brief_id == brief.brief_id
    assert brief.provenance.source_ref_ids == ["ref-abc"]

    briefs_file = tmp_path / "_products" / "atelier" / "briefs.json"
    assert briefs_file.is_file()
    raw_briefs = json.loads(briefs_file.read_text(encoding="utf-8"))
    assert len(raw_briefs["briefs"]) == 1
    assert raw_briefs["briefs"][0]["title"] == "Archival Linen Background"

    saved2, patched = svc.patch_brief(
        "atelier",
        brief.brief_id,
        {"status": "ready", "provenance": {"gen_run_id": "run-42", "artifact_id": "art-1"}},
        expected_rev=saved.rev,
    )
    assert patched.status == "ready"
    assert patched.provenance.gen_run_id == "run-42"
    assert patched.provenance.source_ref_ids == ["ref-abc"]

    reloaded = svc.list_briefs("atelier")
    assert len(reloaded) == 1
    assert reloaded[0].status == "ready"

    svc.delete_brief("atelier", brief.brief_id, expected_rev=saved2.rev)
    assert svc.list_briefs("atelier") == []


def test_gallery_rest_full_loop_upload_briefs_export_and_agent(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    base = f"http://127.0.0.1:{server.actual_port}"

    try:
        # 1. Discovery lists new endpoints
        st, api_doc = _http_json(f"{base}/api")
        assert st == 200
        endpoints = set(api_doc["endpoints"])
        assert "POST /api/references/upload" in endpoints
        assert "GET /api/products/<id>/export/build-pack.zip?slice=<sid>" in endpoints
        assert "GET /api/products/<id>/briefs" in endpoints
        assert "POST /api/agent/dispatch" in endpoints
        assert "agent" in api_doc["workbenches"]

        # 2. Seed product + design system + bound disk asset + prototype + component + iteration
        svc = server.product_service
        proj = svc.create_project(title="Keepsake", project_id="keepsake", visual_group="keepsake-vis")
        svc.upsert_iteration("keepsake", {"iteration_id": "iter-v1", "title": "V1 Launch"}, set_active=True)
        svc.upsert_feature("keepsake", {"feature_id": "feat-01", "title": "Home Hero", "iteration_id": "iter-v1"})
        svc.patch_screen(
            "keepsake",
            "home",
            {
                "implements_features": ["feat-01"],
                "prototype_html": "<!doctype html><html><body><h1>Keepsake Home</h1></body></html>",
            },
        )
        svc.upsert_component(
            "keepsake",
            {
                "component_id": "wax-seal-btn",
                "name": "Wax Seal Button",
                "used_by_screens": ["home"],
                "preview_html": "<button>Seal</button>",
            },
        )
        asset_file = tmp_path / "linen-tile.png"
        asset_file.write_bytes(_make_png_bytes((220, 210, 195)))
        server.design_store.save_design_system(
            DesignSystemSpec(
                group="keepsake-vis",
                world_id="archival-linen",
                world_name="Archival Linen",
                tokens=DesignTokens(colors={"bg": "#f7f3eb", "ink": "#1f1b16"}),
            ),
        )
        server.design_store.upsert_binding(
            "keepsake-vis",
            VisualBinding(
                binding_id="bg-linen",
                role=VisualRole.ASSET,
                path=str(asset_file),
                label="Linen Texture",
                scope=VisualScope(scene="home", region="background", viewport="1440x900"),
            ),
        )

        # 3. Upload reference image with data URI prefix + pin_to_screen_id
        b64_png = "data:image/png;base64," + base64.b64encode(_make_png_bytes()).decode("ascii")
        st, uploaded = _http_json(
            f"{base}/api/references/upload",
            method="POST",
            body={
                "image_base64": b64_png,
                "filename": "mood-shot.png",
                "title": "Warm Editorial Mood",
                "group": "keepsake-vis",
                "pattern_type": "visual",
                "notes": "Great paper texture",
                "pin_to_product_id": "keepsake",
                "pin_to_screen_id": "home",
            },
        )
        assert st == 201
        assert uploaded["image_url"].startswith("/api/references/assets/")
        assert uploaded["pinned_product_id"] == "keepsake"
        assert uploaded["pinned_screen_id"] == "home"
        st_img, img_bytes, img_hdrs = _http_bytes(f"{base}{uploaded['image_url']}")
        assert st_img == 200
        assert img_hdrs.get("content-type") == "image/png"
        assert len(img_bytes) > 0

        reloaded_proj = svc.get_project("keepsake")
        assert any(m.resource_id == uploaded["ref_id"] and "screen:home" in m.tags for m in reloaded_proj.concept.moodboard)

        # Oversized upload rejected
        with pytest.raises(ValueError, match="15MB"):
            server.reference_store.upload_reference_image(b"0" * (MAX_UPLOAD_IMAGE_BYTES + 1), "huge.png")

        # 4. Briefs REST CRUD
        st, created_brief = _http_json(
            f"{base}/api/products/keepsake/briefs",
            method="POST",
            body={"kind": "comp", "title": "Home 4K Comp", "screen_id": "home", "prompt": "Warm editorial home"},
        )
        assert st == 201
        bid = created_brief["brief"]["brief_id"]
        st, list_doc = _http_json(f"{base}/api/products/keepsake/briefs")
        assert st == 200 and list_doc["total"] == 1
        st, patched_doc = _http_json(
            f"{base}/api/products/keepsake/briefs/{bid}",
            method="PATCH",
            body={"status": "ready"},
        )
        assert st == 200 and patched_doc["brief"]["status"] == "ready"

        # 4b. Built-in Living HTML Prototype HTTP serving route
        st_proto, pbytes, phdrs = _http_bytes(f"{base}/api/products/keepsake/screens/home/prototype.html")
        assert st_proto == 200
        assert "text/html" in (phdrs.get("content-type") or "")
        assert b"Keepsake" in pbytes

        # 5. Build-pack ZIP download via REST (supports both iteration/journey slice AND screen_id)
        st_zip, zbytes, zhdrs = _http_bytes(f"{base}/api/products/keepsake/export/build-pack.zip?slice=iter-v1")
        assert st_zip == 200
        assert zhdrs.get("content-type") == "application/zip"
        st_zip_scr, zbytes_scr, _ = _http_bytes(f"{base}/api/products/keepsake/export/build-pack.zip?slice=home")
        assert st_zip_scr == 200
        with zipfile.ZipFile(io.BytesIO(zbytes_scr), "r") as zfs:
            assert "prototypes/home.prototype.html" in set(zfs.namelist())
        with zipfile.ZipFile(io.BytesIO(zbytes), "r") as zf:
            names = set(zf.namelist())
            for req_name in (
                "README.md",
                "slice-context.json",
                "tokens.css",
                "tokens.json",
                "types.ts",
                "visual-contract.json",
                "briefs.json",
                "prototypes/home.prototype.html",
                "components/wax-seal-btn.preview.html",
                "assets/linen-tile.png",
            ):
                assert req_name in names, f"Missing {req_name} in {sorted(names)}"
            assert "--color-bg: #f7f3eb;" in zf.read("tokens.css").decode("utf-8")

        # 6. CLI `genimages product export` and `genimages product briefs`
        out_dir = tmp_path / "exported_pack"
        rc = cli_main(["product", "export", "keepsake", "--slice", "iter-v1", "--out", str(out_dir), "--dir", str(tmp_path)])
        assert rc == 0
        cli_manifest = json.loads(capsys.readouterr().out)
        assert cli_manifest["product_id"] == "keepsake"
        assert (out_dir / "README.md").is_file()
        assert (out_dir / "assets" / "linen-tile.png").is_file()

        rc = cli_main(["product", "briefs", "keepsake", "--dir", str(tmp_path)])
        assert rc == 0
        cli_briefs = json.loads(capsys.readouterr().out)
        assert cli_briefs["total"] == 1

        # 7. Agent routes with mocked OpenCodeClient
        real_urlopen = urllib.request.urlopen

        def fake_urlopen(req: urllib.request.Request, timeout: float = 10.0) -> Any:
            u = req.full_url
            if not u.startswith("http://127.0.0.1:49374"):
                return real_urlopen(req, timeout=timeout)
            if req.get_method() == "GET" and u.endswith("/api/info"):
                return _FakeHTTPResponse({"version": "2.5.1"})
            if req.get_method() == "GET" and "/api/agent" in u:
                return _FakeHTTPResponse({"data": [{"id": "visual-director", "name": "visual-director", "description": "Visual"}]})
            if req.get_method() == "POST" and u.endswith("/api/session"):
                return _FakeHTTPResponse({"id": "ses_live_1", "title": "Dispatched"})
            if req.get_method() == "POST" and u.endswith("/api/session/ses_live_1/prompt"):
                return _FakeHTTPResponse({"accepted": True})
            if req.get_method() == "GET" and "/api/session/ses_live_1/message" in u:
                return _FakeHTTPResponse(
                    [
                        {
                            "info": {"id": "m2", "role": "assistant", "finish": "stop"},
                            "parts": [
                                {"type": "tool", "tool": "shell", "state": {"status": "completed", "title": "verify"}},
                                {"type": "text", "text": "All briefs verified and ready."},
                            ],
                        }
                    ]
                )
            if req.get_method() == "GET" and u.endswith("/api/session/ses_live_1"):
                return _FakeHTTPResponse({"id": "ses_live_1", "status": {"type": "idle"}})
            if req.get_method() == "POST" and u.endswith("/api/session/ses_live_1/interrupt"):
                return _FakeHTTPResponse({"ok": True})
            raise AssertionError(f"Unexpected OpenCode call: {req.get_method()} {u}")

        server.opencode_client = OpenCodeClient(base_url="http://127.0.0.1:49374", password="test-pw")
        with patch("urllib.request.urlopen", side_effect=fake_urlopen):
            st, st_doc = _http_json(f"{base}/api/agent/status")
            assert st == 200 and st_doc["connected"] is True

            st, ag_doc = _http_json(f"{base}/api/agent/agents")
            assert st == 200 and ag_doc["total"] == 1 and ag_doc["agents"][0]["is_project_agent"] is True

            st, run_doc = _http_json(
                f"{base}/api/agent/dispatch",
                method="POST",
                body={"product_id": "keepsake", "task_kind": "explore-visuals", "brief_id": bid, "user_note": "Focus on home"},
            )
            assert st == 201
            run_id = run_doc["run_id"]
            assert run_doc["opencode_session_id"] == "ses_live_1"
            assert run_doc["agent"] == "visual-director"

            st, runs_list = _http_json(f"{base}/api/agent/runs?product_id=keepsake")
            assert st == 200 and runs_list["total"] == 1

            st, detail = _http_json(f"{base}/api/agent/runs/{run_id}")
            assert st == 200
            assert detail["live_synced"] is True
            assert detail["status"] == "completed"
            assert detail["latest_reply"] == "All briefs verified and ready."
            assert len(detail["messages"]) == 1
            assert detail["messages"][0]["tools"][0]["name"] == "shell"

            st, reply_doc = _http_json(f"{base}/api/agent/runs/{run_id}/reply", method="POST", body={"text": "Add mobile variant"})
            assert st == 200 and reply_doc["status"] == "running"

            st, int_doc = _http_json(f"{base}/api/agent/runs/{run_id}/interrupt", method="POST", body={})
            assert st == 200 and int_doc["status"] == "interrupted"

            before = server.product_service.get_project("keepsake")
            for note in ("只读", "记录审查发现"):
                st, review = _http_json(
                    f"{base}/api/agent/dispatch", method="POST",
                    body={"product_id": "keepsake", "task_kind": "review-audit", "brief_id": bid, "user_note": note},
                )
                assert st == 201 and review["brief_id"] == bid
                assert review["expected_rev"] == before.rev
                _http_json(f"{base}/api/agent/runs/{review['run_id']}")
                _http_json(f"{base}/api/agent/runs/{review['run_id']}/interrupt", method="POST", body={})
                after = server.product_service.get_project("keepsake")
                assert after.rev == before.rev
                assert after.get_brief(bid).to_dict() == before.get_brief(bid).to_dict()

        # Delete brief via REST
        st, del_doc = _http_json(f"{base}/api/products/keepsake/briefs/{bid}", method="DELETE")
        assert st == 200 and del_doc["deleted"] == bid
    finally:
        server.close()


def test_v141_sse_relay_brief_lifecycle_and_anchor_prompt(tmp_path: Path, live_probe_metadata: dict) -> None:
    from genimages.agent_bridge import OpenCodeEventRelay

    svc = _build_service(tmp_path)
    svc.create_project(
        title="Studio Anchor Test",
        tagline="Focused design instrument",
        project_id="anchor-test",
        visual_group="Anchor-4K",
        live_base_url="http://192.168.10.10:8780",
    )
    svc.patch_concept(
        "anchor-test",
        {
            "vision": "Craft unmistakable editorial workflows without SaaS clutter.",
            "anti_goals": ["Never build a generic KPI dashboard with 6-card grids."],
            "personas": [
                {
                    "name": "Lin",
                    "role": "Design Lead",
                    "goals": ["Ship cohesive slices fast"],
                    "pain_points": ["Generic AI mockups"],
                }
            ],
        },
    )
    svc.upsert_screen(
        "anchor-test",
        {"screen_id": "home", "title": "Home Desk", "route": "/", "role": "anchor"},
    )
    svc.add_decision(
        "anchor-test",
        {"title": "Keep warm paper surface", "rationale_md": "Reject neon dark gradients", "affected_refs": ["screen:home"]},
    )
    from genimages.contracts.design_system import VisualGrammar

    svc.design_store.save_design_system(
        DesignSystemSpec(
            group="Anchor-4K",
            world_id="editorial-warm-paper",
            world_name="Editorial warm paper",
            grammar=VisualGrammar(
                palette_material="Warm rag paper with charcoal ink",
                type_composition="Newsreader display + Inter UI",
            ),
            tokens=DesignTokens(
                colors={"bg": "#f7f3eb", "ink": "#181512"},
                fonts={"display": "Newsreader", "sans": "Inter"},
            ),
        ),
    )

    # 1. TaskPromptCompiler injects full Product North Star Anchor + review-audit rubric + live probe
    compiler = TaskPromptCompiler()
    compiled = compiler.compile(svc, "anchor-test", task_kind="review-audit", focus="screen:home")
    prompt = compiled["prompt"]
    assert "## Product North Star Anchor" in prompt
    assert "Never build a generic KPI dashboard" in prompt
    assert "Lin (Design Lead)" in prompt
    assert "Keep warm paper surface" in prompt
    assert "Editorial warm paper" in prompt
    assert "## Stage Quality Rubric" in prompt
    assert "ux.py probe http://192.168.10.10:8780 --live --stress" in prompt

    # 2. Artifact-driven AssetBrief lifecycle (prototype + component + run rollback)
    _, proto_brief = svc.create_brief(
        "anchor-test",
        {"kind": "prototype", "title": "Home Prototype", "screen_id": "home", "status": "in_progress"},
    )
    svc.patch_screen(
        "anchor-test",
        "home",
        {"prototype_html": "<html><body><button>Play</button></body></html>", "brief_id": proto_brief.brief_id},
    )
    reloaded = svc.get_project("anchor-test")
    b_proto = reloaded.get_brief(proto_brief.brief_id)
    assert b_proto is not None
    assert b_proto.status == "ready"
    assert b_proto.provenance.promoted_to_screen_id == "home"

    _, comp_brief = svc.create_brief(
        "anchor-test",
        {"kind": "component", "title": "Wax Seal Button", "status": "in_progress"},
    )
    svc.upsert_component(
        "anchor-test",
        {
            "component_id": "wax-seal",
            "name": "Wax Seal",
            "preview_html": "<div>seal</div>",
            "brief_id": comp_brief.brief_id,
        },
    )
    b_comp = svc.get_project("anchor-test").get_brief(comp_brief.brief_id)
    assert b_comp is not None and b_comp.status == "ready"

    # 3. OpenCodeEventRelay transitions run & reconciles brief on upstream session.idle / session.error
    _, fail_brief = svc.create_brief(
        "anchor-test",
        {"kind": "exploration", "title": "Hero 4K", "screen_id": "home", "status": "in_progress"},
    )
    rstore = AgentRunStore(tmp_path)
    rec = rstore.upsert_run(
        AgentRunRecord(
            product_id="anchor-test",
            task_kind="explore-visuals",
            agent="visual-director",
            brief_id=fail_brief.brief_id,
            opencode_session_id="ses_err_1",
            status="running",
            expected_rev=svc.get_project("anchor-test").rev,
        )
    )

    def _on_terminal(updated_rec: AgentRunRecord) -> None:
        svc.reconcile_brief_for_agent_run(
            updated_rec.product_id,
            updated_rec.brief_id,
            run_id=updated_rec.run_id,
            run_status=updated_rec.status,
            expected_rev=updated_rec.expected_rev,
        )

    relay = OpenCodeEventRelay(
        OpenCodeClient(base_url="", password=""),
        rstore,
        on_run_terminal=_on_terminal,
        auto_start=False,
    )
    sub = relay.subscribe(product_id="anchor-test")
    relay.handle_upstream_event({"type": "session.error", "data": {"sessionID": "ses_err_1"}})

    updated_rec = rstore.get_run(rec.run_id)
    assert updated_rec is not None and updated_rec.status == "failed"
    # Failed run automatically rolls in_progress brief back to open
    b_fail = svc.get_project("anchor-test").get_brief(fail_brief.brief_id)
    assert b_fail is not None and b_fail.status == "open"
    evt1 = sub.queue.get_nowait()
    evt2 = sub.queue.get_nowait()
    assert {evt1["type"], evt2["type"]} == {"agent.run.completed", "product.updated"}

    # 4. OpenCode V2 `session.execution.succeeded` terminal event & noisy `.delta` filtering
    rec2 = rstore.upsert_run(
        AgentRunRecord(
            product_id="anchor-test",
            task_kind="review-audit",
            agent="design-reviewer",
            opencode_session_id="ses_v2_ok",
            status="running",
            expected_rev=svc.get_project("anchor-test").rev,
        )
    )
    relay.handle_upstream_event({"type": "session.text.delta", "data": {"sessionID": "ses_v2_ok"}})
    assert sub.queue.empty(), "high-frequency delta events must be filtered"
    relay.handle_upstream_event({"type": "session.execution.succeeded", "data": {"sessionID": "ses_v2_ok"}})
    assert rstore.get_run(rec2.run_id).status == "completed"
    assert sub.queue.get_nowait()["type"] == "agent.run.completed"
    assert sub.queue.get_nowait()["type"] == "product.updated"
    relay.unsubscribe(sub)

    # 5. ChangeSet `set_meta` op, auto-placement coordinates on upsert_screen, and read-only prompt guard
    cs_res = svc.propose_changeset(
        "anchor-test",
        "Update tagline & add screen",
        "Verify set_meta and auto-placement",
        [
            {"op": "set_meta", "data": {"tagline": "Sharpened Tagline", "visual_group": "Anchor-4K"}},
            {"op": "upsert_screen", "data": {"screen_id": "detail", "title": "Detail", "route": "/detail"}},
        ],
        apply=True,
    )
    assert cs_res.get("applied") is True
    saved_meta = svc.get_project("anchor-test")
    assert saved_meta.tagline == "Sharpened Tagline"
    detail_node = saved_meta.get_node("detail")
    assert detail_node is not None and (detail_node.x != 0.0 or detail_node.y != 0.0)
    ro_compiled = compiler.compile(
        svc,
        "anchor-test",
        task_kind="review-audit",
        user_note="只读审查，不要修改文件",
    )
    assert "READ-ONLY" in ro_compiled["prompt"]
    workflow_part = ro_compiled["prompt"].split("## Required CLI Workflow", 1)[1]
    assert "product feedback" not in workflow_part

    # 6. VisualContract baseline auto-hydration onto screen slots, prototype-covered state warning suppression,
    #    product-local audits/ probe discovery, and prototype HTTP probe prompt injection
    from genimages.contracts.design_system import VisualBinding, VisualRole, VisualScope

    svc.design_store.upsert_binding(
        "Anchor-4K",
        VisualBinding(
            binding_id="anchor-home-baseline",
            role=VisualRole.BASELINE,
            run_id="run-1",
            artifact_id="art-1",
            scope=VisualScope(scene="home", region="full_screen", viewport="1440x900", variant="default"),
            decision_ref="dec-anchor-home",
            criteria=["palette_fidelity"],
        ),
    )
    svc.patch_screen("anchor-test", "home", {"states": ["default", "loading", "empty", "error"]})
    svc.patch_meta("anchor-test", {"live_base_url": ""})
    audits_dir = tmp_path / "_products" / "anchor-test" / "audits"
    audits_dir.mkdir(parents=True, exist_ok=True)
    (audits_dir / "home-probe.json").write_text(
        json.dumps(
            {
                **live_probe_metadata,
                "target": "http://192.168.10.10:8765/api/products/anchor-test/screens/home/prototype.html",
                "summary": {"hard_defect_count": 0, "advisory_count": 2, "p0": 0, "p1": 0, "p2": 2},
                "advisory": [],
            }
        ),
        encoding="utf-8",
    )
    ver = svc.verify_project("anchor-test")
    assert ver["visual"]["adopted_slots"] >= 1
    assert ver["runtime"]["audited_screens"] >= 1
    missing_home_non_default = [
        w for w in ver["warnings"] if w["code"] == "VISUAL_MISSING" and "home (web:loading)" in w["message"]
    ]
    assert missing_home_non_default == [], "prototype-covered non-default states must not emit VISUAL_MISSING"
    proto_review = compiler.compile(svc, "anchor-test", task_kind="review-audit", focus="screen:home")
    assert "/api/products/anchor-test/screens/home/prototype.html" in proto_review["prompt"]
    proto_craft = compiler.compile(svc, "anchor-test", task_kind="craft-prototype", focus="screen:home")
    assert "ux.py probe http://192.168.10.10:8765/api/products/anchor-test/screens/home/prototype.html" in proto_craft["prompt"]


def test_review_scope_and_read_only_workflow(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    svc.create_project(title="Review", project_id="review")
    for sid in ("home", "checkout", "pending"):
        svc.upsert_screen("review", {"screen_id": sid, "title": sid, "route": f"/{sid}"})
        if sid != "pending":
            svc.patch_screen("review", sid, {"prototype_html": "<html>Example</html>"})

    def workflow(focus="", note="只读", kind="review-audit"):
        result = TaskPromptCompiler().compile(svc, "review", task_kind=kind, focus=focus, user_note=note)
        return result["prompt"].split("## Required CLI Workflow")[1]

    overview = workflow()
    assert overview.count("ux.py probe ") == 2
    assert "--out" not in overview and "product feedback" not in overview
    assert "pending" in overview and "未覆盖" in overview
    assert "ux.py probe " not in workflow("screen:pending")
    assert "--prototype-html" not in workflow("screen:home", "read-only", "craft-prototype")
    scoped = workflow("screen:checkout", "记录发现")
    assert "checkout-probe.json" in scoped and "/home/" not in scoped
    svc.patch_meta("review", {"live_base_url": "https://example.org/app/"})
    assert "probe https://example.org/app/checkout " in workflow("screen:checkout")

    audits = tmp_path / "_products/review/audits"
    audits.mkdir()
    report = {"mode": "live-fallback", "target": "https://example.org/app/checkout", "summary": {"hard_defect_count": 0}}
    for mode in ("live-fallback", "live"):
        report["mode"] = mode
        (audits / "checkout-probe.json").write_text(json.dumps(report))
        gate = svc.verify_project("review")
        assert gate["runtime"]["audited_screens"] == 0
        assert any(b["code"] == "RUNTIME_PROBE_INCOMPLETE" for b in gate["blockers"])
