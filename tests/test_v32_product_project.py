"""V3.2 ProductProject aggregate root, cross-workbench Resource Catalog, REST, and CLI tests."""

from __future__ import annotations

import json
import threading
import urllib.error
import urllib.request
from pathlib import Path

import pytest

from genimages.cli import main as cli_main
from genimages.contracts import (
    ExternalReference,
    MoodboardItem,
    PrdScreenSpec,
    ProductPRD,
    ProductProject,
    ScreenRole,
    get_schema_document,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore


def _json_req(url: str, *, method: str = "GET", body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def test_product_project_validation_and_xss_guard() -> None:
    with pytest.raises(ValueError, match="http://"):
        MoodboardItem(title="Bad", url="javascript:alert(1)").validate()
    with pytest.raises(ValueError, match="http://"):
        ProductProject(id="p1", title="P1", live_base_url="javascript:evil()").validate()


def test_product_project_migration_and_zero_image_creation(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    pstore = ProductProjectStore(tmp_path)

    # Seed legacy PRD-backed group + reference
    prd = ProductPRD(
        group="LegacyApp",
        summary="Legacy app summary",
        screens=[
            PrdScreenSpec(
                screen_id="home",
                title="Home",
                route="/",
                role=ScreenRole.ANCHOR,
                key_blocks=["Top Nav", "Hero Stage"],
                transitions_to=["editor"],
            ),
            PrdScreenSpec(
                screen_id="editor",
                title="Editor",
                route="/editor",
                role=ScreenRole.COMPANION,
            ),
        ],
    )
    dstore.save_prd(prd)
    rstore.upsert_reference(
        ExternalReference(ref_id="ref-1", kind="website", title="Ref Site", url="https://example.com", product_groups=["LegacyApp"])
    )

    # Auto-migration preserves screens, edges, and moodboard
    projects = pstore.list_projects(design_store=dstore, reference_store=rstore)
    assert len(projects) == 1
    migrated = projects[0]
    assert migrated.visual_group == "LegacyApp"
    assert len(migrated.nodes) == 2
    assert len(migrated.edges) == 1
    assert len(migrated.concept.moodboard) == 1

    # Zero-image greenfield creation works without any visual_group
    created = pstore.create_project(title="Greenfield Studio", tagline="Zero-image first")
    assert created.id == "greenfield-studio"
    assert created.visual_group == ""
    assert len(created.nodes) == 1
    assert created.nodes[0].role == "anchor"


def test_v32_rest_and_cli_roundtrip(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    # Schema check
    schema = get_schema_document("product-project")
    assert schema["$schema"].endswith("2020-12/schema")
    assert get_schema_document("brief")["$schema"].endswith("2020-12/schema")

    # CLI create + list + show
    assert cli_main(["product", "create", "--title", "Orbit Notes", "--tagline", "Calm writing", "--dir", str(tmp_path)]) == 0
    out_create = json.loads(capsys.readouterr().out)
    assert out_create["id"] == "orbit-notes"
    assert out_create["stage_progress"]["flow"] is True

    assert cli_main(["product", "list", "--dir", str(tmp_path)]) == 0
    out_list = json.loads(capsys.readouterr().out)
    assert out_list["total"] == 1

    # Live REST server checks
    server = GalleryServer(tmp_path, host="127.0.0.1", port=0, lan_ip="127.0.0.1")
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        api_idx = _json_req(f"{base}/api")
        assert "GET /api/products" in api_idx["endpoints"]
        assert "GET /api/resources/catalog?provider=all&q=" in api_idx["endpoints"]

        # POST /api/products
        p = _json_req(f"{base}/api/products", method="POST", body={"title": "Focus Desk", "tagline": "Deep work"})
        assert p["id"] == "focus-desk"

        # PATCH concept with moodboard
        p2 = _json_req(
            f"{base}/api/products/focus-desk/concept",
            method="PATCH",
            body={
                "vision": "Quiet focus",
                "moodboard": [{"provider": "references", "title": "Swiss Grid", "url": "https://example.com", "note": "Tight grid"}],
            },
        )
        assert len(p2["concept"]["moodboard"]) == 1

        # PATCH flow: add node + add edge + move position
        p3 = _json_req(
            f"{base}/api/products/focus-desk/flow",
            method="PATCH",
            body={
                "add_node": {"screen_id": "session", "title": "Focus Session", "route": "/session", "x": 420, "y": 120},
                "add_edge": {"from_screen": "home", "to_screen": "session", "trigger": "开始专注", "kind": "primary"},
            },
        )
        assert len(p3["flow"]["nodes"]) == 2
        assert len(p3["flow"]["edges"]) == 1

        # PATCH single screen wireframe & live_path
        p4 = _json_req(
            f"{base}/api/products/focus-desk/screens/session",
            method="PATCH",
            body={
                "user_goal": "Keep timer uncluttered",
                "wireframe": [{"id": "w1", "label": "Timer Stage", "kind": "hero", "span": 12}],
            },
        )
        sess = next(n for n in p4["flow"]["nodes"] if n["screen_id"] == "session")
        assert sess["wireframe_authored"] is True
        assert sess["user_goal"] == "Keep timer uncluttered"

        # GET /api/resources/catalog
        cat = _json_req(f"{base}/api/resources/catalog?provider=all")
        assert "items" in cat

        # Invalid XSS live_base_url rejected with HTTP 400
        with pytest.raises(urllib.error.HTTPError) as exc:
            _json_req(f"{base}/api/products/focus-desk/meta", method="PATCH", body={"live_base_url": "javascript:alert(1)"})
        assert exc.value.code == 400
    finally:
        server.close()
        t.join(timeout=2)
