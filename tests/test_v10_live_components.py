"""T-85 (ADR-022) V10 Live Component Sandbox & Cross-Workbench Crop Pinning Tests."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

from PIL import Image

from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.contracts.design_graph import VALID_CHANGESET_OPS
from genimages.contracts.product_project import (
    ComponentSpec,
    ProductProject,
    ScreenNode,
)
from genimages.contracts.product_workbench import (
    ExternalReference,
    RepresentationKind,
    ResourceRef,
)
from genimages.contracts.schemas import CHANGESET_SCHEMA, PRODUCT_PROJECT_SCHEMA
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_service import ProductService


def _http_json(url: str, *, method: str = "GET", body: dict | None = None) -> tuple[int, dict]:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    try:
        with urllib.request.urlopen(req, timeout=5) as resp:
            return resp.status, json.loads(resp.read().decode("utf-8"))
    except urllib.error.HTTPError as exc:
        return exc.code, json.loads(exc.read().decode("utf-8"))


def _make_service(tmp_path: Path) -> ProductService:
    return ProductService(
        ProductProjectStore(tmp_path),
        WorkspaceStore(tmp_path),
        DesignSystemStore(tmp_path),
        ReferenceStore(tmp_path),
        StyleCatalogStore(tmp_path / "_catalog"),
    )


def test_component_preview_html_directory_persistence_and_cleanup(tmp_path: Path) -> None:
    svc = _make_service(tmp_path)
    svc.create_project(title="Darkroom App", project_id="darkroom")
    preview = "<!DOCTYPE html><html><body><div>Live Scrubber</div></body></html>"

    # Add component with preview_html
    saved, comp = svc.upsert_component(
        "darkroom",
        {
            "component_id": "filmstrip-scrubber",
            "name": "35mm Scrubber",
            "purpose": "Waveform scrubbing",
            "props_ts": "interface Props { sec: number }",
            "states": ["default", "playing", "disabled"],
            "preview_html": preview,
            "used_by_screens": ["home"],
        },
    )
    assert comp.component_id == "filmstrip-scrubber"
    assert comp.preview_html == preview

    # Persisted to components/<cid>.preview.html and stripped from graph.json
    preview_file = tmp_path / "_products" / "darkroom" / "components" / "filmstrip-scrubber.preview.html"
    assert preview_file.is_file()
    assert preview_file.read_text(encoding="utf-8") == preview

    graph_raw = json.loads((tmp_path / "_products" / "darkroom" / "graph.json").read_text(encoding="utf-8"))
    comp_in_graph = next(c for c in graph_raw["components"] if c["component_id"] == "filmstrip-scrubber")
    assert "preview_html" not in comp_in_graph

    # Reload restores preview_html
    reloaded = svc.get_project("darkroom")
    rc = reloaded.get_component("filmstrip-scrubber")
    assert rc is not None
    assert rc.preview_html == preview

    # Summary view strips preview_html but exposes has_preview
    summary = svc.show("darkroom", view="summary")
    sum_comp = next(c for c in summary["components"] if c["component_id"] == "filmstrip-scrubber")
    assert sum_comp["has_preview"] is True
    assert "preview_html" not in sum_comp

    # Bind component to home screen, then delete -> cascade removes bound_components and preview file
    svc.patch_screen(
        "darkroom",
        "home",
        {
            "bound_components": [
                {
                    "resource_id": "filmstrip-scrubber",
                    "provider": "components",
                    "kind": "live_component",
                    "role": "component",
                    "title": "35mm Scrubber",
                }
            ]
        },
    )
    before_rev = svc.get_project("darkroom").rev
    after_del = svc.delete_component("darkroom", "filmstrip-scrubber")
    assert after_del.rev == before_rev + 1
    assert after_del.get_component("filmstrip-scrubber") is None
    assert not preview_file.exists()
    home_node = after_del.get_node("home")
    assert home_node is not None
    assert home_node.bound_components == []


def test_component_rest_crud_concurrency_and_discovery(tmp_path: Path) -> None:
    svc = _make_service(tmp_path)
    svc.create_project(title="Studio", project_id="studio")

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"

        # Discovery lists component endpoints
        code, api_doc = _http_json(f"{base}/api")
        assert code == 200
        assert "POST /api/products/<id>/components" in api_doc["endpoints"]
        assert "PATCH /api/products/<id>/components/<cid>" in api_doc["endpoints"]
        assert "DELETE /api/products/<id>/components/<cid>" in api_doc["endpoints"]

        # POST create
        code, created = _http_json(
            f"{base}/api/products/studio/components",
            method="POST",
            body={
                "component_id": "wax-seal",
                "name": "Wax Seal",
                "purpose": "Unwrap ritual",
                "preview_html": "<html><body>Sealed</body></html>",
                "expected_rev": 1,
            },
        )
        assert code == 201
        assert created["rev"] == 2
        assert any(c["component_id"] == "wax-seal" and "Sealed" in c["preview_html"] for c in created["components"])

        # POST stale expected_rev -> 409
        code, conflict = _http_json(
            f"{base}/api/products/studio/components",
            method="POST",
            body={"name": "Another", "expected_rev": 1},
        )
        assert code == 409
        assert conflict["code"] == "revision_conflict"

        # PATCH update
        code, patched = _http_json(
            f"{base}/api/products/studio/components/wax-seal",
            method="PATCH",
            body={"purpose": "Updated ritual", "expected_rev": 2},
        )
        assert code == 200
        assert patched["rev"] == 3
        comp = next(c for c in patched["components"] if c["component_id"] == "wax-seal")
        assert comp["purpose"] == "Updated ritual"
        assert "Sealed" in comp["preview_html"]

        # PATCH stale expected_rev -> 409
        code, conflict = _http_json(
            f"{base}/api/products/studio/components/wax-seal",
            method="PATCH",
            body={"purpose": "Stale", "expected_rev": 2},
        )
        assert code == 409

        # DELETE stale expected_rev -> 409
        code, conflict = _http_json(
            f"{base}/api/products/studio/components/wax-seal?expected_rev=2",
            method="DELETE",
        )
        assert code == 409

        # DELETE success
        code, deleted = _http_json(
            f"{base}/api/products/studio/components/wax-seal?expected_rev=3",
            method="DELETE",
        )
        assert code == 200
        assert deleted["rev"] == 4
        assert deleted["components"] == []
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_component_cli_crud_and_at_file_preview(tmp_path: Path, capsys) -> None:
    svc = _make_service(tmp_path)
    svc.create_project(title="CLI App", project_id="cli-app")
    html_file = tmp_path / "scrubber.html"
    html_file.write_text("<!DOCTYPE html><html><body>From File</body></html>", encoding="utf-8")

    rc = cli_main([
        "product", "component", "cli-app",
        "--add",
        "--component-id", "scrubber",
        "--name", "Scrubber",
        "--purpose", "Seek audio",
        "--props-ts", "interface Props { t: number }",
        "--preview-html", f"@{html_file}",
        "--expected-rev", "1",
        "--dir", str(tmp_path),
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["rev"] == 2
    assert out["component"]["component_id"] == "scrubber"
    assert "From File" in out["component"]["preview_html"]

    # Update with inline HTML string
    rc = cli_main([
        "product", "component", "cli-app",
        "--update", "scrubber",
        "--preview-html", "<html><body>Inline Updated</body></html>",
        "--expected-rev", "2",
        "--dir", str(tmp_path),
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["rev"] == 3
    assert "Inline Updated" in out["component"]["preview_html"]

    # List
    rc = cli_main(["product", "component", "cli-app", "--dir", str(tmp_path)])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert len(out["components"]) == 1

    # Delete
    rc = cli_main([
        "product", "component", "cli-app",
        "--delete", "scrubber",
        "--expected-rev", "3",
        "--dir", str(tmp_path),
    ])
    assert rc == 0
    out = json.loads(capsys.readouterr().out)
    assert out["deleted"] == "scrubber"
    assert not (tmp_path / "_products" / "cli-app" / "components" / "scrubber.preview.html").exists()


def test_changeset_component_ops_schemas_and_slice_has_preview(tmp_path: Path) -> None:
    assert "upsert_component" in VALID_CHANGESET_OPS
    assert "delete_component" in VALID_CHANGESET_OPS
    cs_ops_enum = CHANGESET_SCHEMA["properties"]["ops"]["items"]["properties"]["op"]["enum"]
    assert "upsert_component" in cs_ops_enum
    assert "delete_component" in cs_ops_enum
    comp_props = PRODUCT_PROJECT_SCHEMA["properties"]["components"]["items"]["properties"]
    for field in ("props_ts", "a11y_rules", "visual_crop_url", "region_bindings", "code_snippet", "preview_html"):
        assert field in comp_props

    svc = _make_service(tmp_path)
    svc.create_project(title="CS App", project_id="cs-app")
    svc.upsert_iteration("cs-app", {"iteration_id": "iter-1", "title": "V1"}, set_active=True)

    res = svc.propose_changeset(
        "cs-app",
        title="Add live component",
        rationale_md="Verify ChangeSet component ops",
        ops=[
            {
                "op": "upsert_component",
                "data": {
                    "component_id": "contact-rail",
                    "name": "Contact Rail",
                    "props_ts": "interface RailProps { frames: string[] }",
                    "states": ["default", "empty"],
                    "preview_html": "<html><body>Rail</body></html>",
                    "used_by_screens": ["home"],
                },
            }
        ],
        apply=True,
    )
    assert res["applied"] is True
    assert res["ops_summary"][0]["target"] == "component:contact-rail"

    # Slice context includes has_preview=True
    ctx = svc.get_focused_context("cs-app", focus="slice:iter-1")
    home_slice = next(s for s in ctx["focus_data"]["screens"] if s["screen_id"] == "home")
    eff_c = next(c for c in home_slice["effective_components"] if c["component_id"] == "contact-rail")
    assert eff_c["has_preview"] is True

    # Delete via ChangeSet
    res2 = svc.propose_changeset(
        "cs-app",
        title="Remove live component",
        rationale_md="Cleanup",
        ops=[{"op": "delete_component", "data": {"component_id": "contact-rail"}}],
        apply=True,
    )
    assert res2["applied"] is True
    assert svc.get_project("cs-app").get_component("contact-rail") is None


def test_reference_crop_pins_directly_to_product_screen_moodboard(tmp_path: Path) -> None:
    svc = _make_service(tmp_path)
    svc.create_project(title="Pin App", project_id="pin-app")

    rstore = ReferenceStore(tmp_path)
    rstore.ensure_dirs()
    src_img = rstore.assets_dir / "ref-a24.png"
    Image.new("RGB", (200, 100), color=(18, 16, 14)).save(src_img, format="PNG")
    rstore.upsert_reference(
        ExternalReference(
            ref_id="ref-a24",
            kind="website",
            pattern_type="component",
            title="A24 Darkroom",
            url="https://a24films.com",
            image_url="/api/references/assets/ref-a24.png",
        )
    )

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0)
    thread = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    thread.start()
    try:
        base = f"http://127.0.0.1:{server.actual_port}"
        code, cropped = _http_json(
            f"{base}/api/references/ref-a24/crop",
            method="POST",
            body={
                "bbox": [0.1, 0.1, 0.5, 0.5],
                "label": "Sprocket Bar",
                "takeaway": "Warm gold playhead",
                "save_as_new": True,
                "pin_to_product_id": "pin-app",
                "pin_to_screen_id": "home",
            },
        )
        assert code == 201
        assert cropped["pinned_product_id"] == "pin-app"
        assert cropped["pinned_screen_id"] == "home"

        proj = svc.get_project("pin-app")
        assert len(proj.concept.moodboard) == 1
        mb = proj.concept.moodboard[0]
        assert mb.provider == "references"
        assert mb.resource_id == cropped["new_reference"]["ref_id"]
        assert mb.title == "Sprocket Bar"
        assert mb.image_url == cropped["crop_url"]
        assert mb.note == "Warm gold playhead"
        assert "screen:home" in mb.tags

        # Repeating the same crop deduplicates moodboard entry
        code2, _ = _http_json(
            f"{base}/api/references/ref-a24/crop",
            method="POST",
            body={
                "bbox": [0.1, 0.1, 0.5, 0.5],
                "label": "Sprocket Bar",
                "takeaway": "Warm gold playhead",
                "save_as_new": True,
                "pin_to_product_id": "pin-app",
                "pin_to_screen_id": "home",
            },
        )
        assert code2 == 201
        assert len(svc.get_project("pin-app").concept.moodboard) == 1
    finally:
        server.httpd.shutdown()
        server.httpd.server_close()


def test_songkeep_live_component_samples_load_and_support_set_state() -> None:
    repo_root = Path(__file__).resolve().parent.parent
    pstore = ProductProjectStore(repo_root / "output")
    songkeep = pstore.load_raw("songkeep")
    if songkeep is None:
        return
    for cid in ("filmstrip-scrubber", "wax-seal-envelope", "contact-sheet-rail"):
        comp = songkeep.get_component(cid)
        assert comp is not None
        assert comp.preview_html.strip()
        assert "set-state" in comp.preview_html
        assert "dataset.state" in comp.preview_html
