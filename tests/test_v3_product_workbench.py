"""Regression tests for V3 Product-Centric Multi-Workbench contracts, CLI & REST APIs (ADR-015)."""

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
    Persona,
    PrdScreenSpec,
    ProductBrief,
    ProductPRD,
    SCHEMA_CATALOG,
    ScreenRole,
    WireframeBlock,
    derive_default_wireframe,
)
from genimages.gallery.server import GalleryServer
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite import build_product_workspace
from genimages.suite.walkthrough import summarize_project_walkthrough


def _json_req(url: str, *, method: str = "GET", body: dict | None = None) -> dict:
    data = json.dumps(body).encode("utf-8") if body is not None else None
    req = urllib.request.Request(url, data=data, method=method)
    if data is not None:
        req.add_header("Content-Type", "application/json")
    with urllib.request.urlopen(req, timeout=5) as resp:
        return json.loads(resp.read().decode("utf-8"))


def test_brief_wireframe_and_representations_roundtrip(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    wstore = WorkspaceStore(tmp_path)
    rstore = ReferenceStore(tmp_path)

    prd = ProductPRD(
        group="DemoApp",
        summary="A calm editorial app",
        screens=[
            PrdScreenSpec(
                screen_id="home",
                title="Home Showcase",
                route="/",
                role=ScreenRole.ANCHOR,
                key_blocks=["Top Nav", "Left Editorial Rail", "Center Cinema Frame", "Right Contact Sheet"],
                platforms=["web", "mobile"],
                states=["default"],
            )
        ],
    )
    dstore.save_prd(prd)

    brief = ProductBrief(
        vision="Craft tactile digital keepsakes",
        value_proposition="Turn stories into 35mm musical gifts",
        experience_principles=["Calm editorial hierarchy", "Zero dashboard clutter"],
        personas=[Persona(name="Clara", role="Gift Giver", goals=["Create quickly"], pain_points=["Cold forms"])],
        anti_goals=["No ad feeds"],
    )
    dstore.save_brief("DemoApp", brief)

    blocks = [
        WireframeBlock(id="b1", label="Top Nav", kind="nav", span=12),
        WireframeBlock(id="b2", label="Hero Stage", kind="hero", span=8),
        WireframeBlock(id="b3", label="Meta Rail", kind="rail", span=4),
    ]
    dstore.save_screen_wireframe("DemoApp", "home", blocks)

    ref = rstore.upsert_reference(
        ExternalReference(
            title="A24 Film Archive",
            kind="website",
            url="https://a24films.com",
            notes="High-contrast editorial typography",
            tags=["cinema", "editorial"],
            product_groups=["DemoApp"],
        )
    )
    assert ref.ref_id.startswith("ref-")

    bundle = dstore.load_bundle("DemoApp")
    ws = build_product_workspace(bundle, wstore)
    assert ws["brief"]["vision"] == "Craft tactile digital keepsakes"
    assert len(ws["brief"]["personas"]) == 1
    assert len(ws["references"]) == 1
    assert ws["references"][0]["title"] == "A24 Film Archive"
    assert ws["design_system"]["group"] == "DemoApp"

    screen = ws["screens"][0]
    assert screen["wireframe_authored"] is True
    assert len(screen["wireframe_blocks"]) == 3
    rep_kinds = {r["kind"] for r in screen["representations"]}
    assert {"spec", "wireframe"}.issubset(rep_kinds)


def test_save_brief_without_prd_keeps_has_prd_false(tmp_path: Path) -> None:
    dstore = DesignSystemStore(tmp_path)
    wstore = WorkspaceStore(tmp_path)
    brief = ProductBrief(vision="Early concept before PRD")
    bundle = dstore.save_brief("NewConcept", brief)
    assert bundle.prd is None
    assert bundle.brief is not None
    ws = build_product_workspace(bundle, wstore)
    assert ws["has_prd"] is False
    assert ws["brief"]["vision"] == "Early concept before PRD"


def test_security_and_strict_validation_invariants() -> None:
    # P0 XSS guard: reject javascript: and data: URIs
    with pytest.raises(ValueError, match="http:// 或 https://"):
        ExternalReference.from_dict({"title": "Evil", "url": "javascript:alert(1)"})
    with pytest.raises(ValueError, match="http:// 或 https://"):
        ExternalReference.from_dict({"title": "EvilImg", "image_url": "data:text/html,<script>"})

    # Local /files/ preview image_url is allowed
    ok_ref = ExternalReference.from_dict({"title": "Local Plate", "kind": "image", "image_url": "/files/run1/a.png"})
    assert ok_ref.image_url == "/files/run1/a.png"

    # Strict from_dict rejects invalid enum / span / blank persona
    with pytest.raises(ValueError):
        WireframeBlock.from_dict({"label": "Bad Kind", "kind": "bogus", "span": 6})
    with pytest.raises(ValueError):
        WireframeBlock.from_dict({"label": "Bad Span", "kind": "panel", "span": 99})
    with pytest.raises(ValueError):
        ExternalReference.from_dict({"title": "Bad Ref", "kind": "video", "url": "https://example.com"})
    with pytest.raises(ValueError):
        ProductBrief.from_dict({"vision": "v", "personas": [{"name": "   "}]})


def test_derive_default_wireframe_no_duplicate_nav_and_3col_balance() -> None:
    blocks = derive_default_wireframe(
        "home-showcase",
        [
            "Top Nav (Songkeep)",
            "Left Editorial Rail",
            "Center 35mm Cinema Frame",
            "Right Contact Sheet Rail",
            "Filmstrip Waveform Scrubber",
        ],
    )
    nav_blocks = [b for b in blocks if b.kind == "nav"]
    assert len(nav_blocks) == 1
    spans = [b.span for b in blocks]
    assert spans == [12, 3, 6, 3, 12]


def test_walkthrough_advisory_aggregation(tmp_path: Path) -> None:
    exp = tmp_path / ".pm" / "experiments"
    exp.mkdir(parents=True)
    (exp / "demo-stress-probe.json").write_text(
        json.dumps(
            {
                "target": "http://127.0.0.1:8780/",
                "summary": {"hard_defect_count": 0, "advisory_count": 3, "p0": 0, "p1": 0, "p2": 3},
                "advisory": [
                    {"rule": "motion-missing-focus-ring", "severity": "P2", "category": "motion", "message": "a.nav missing ring", "viewport": "1440x900"},
                    {"rule": "motion-missing-focus-ring", "severity": "P2", "category": "motion", "message": "button.cta missing ring", "viewport": "1440x900"},
                    {"rule": "stress-empty-collapse", "severity": "P2", "category": "stress-boundary", "message": "ul collapsed", "viewport": "1440x900"},
                ],
            }
        ),
        encoding="utf-8",
    )
    summary = summarize_project_walkthrough("demo", tmp_path)
    probe = summary["latest_probe"]
    assert probe is not None
    assert len(probe["advisory_groups"]) == 2
    assert probe["advisory_groups"][0]["rule"] == "motion-missing-focus-ring"
    assert probe["advisory_groups"][0]["count"] == 2
    assert len(probe["top_advisories"]) == 3


def test_v3_cli_and_schemas_and_rest_endpoints(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    # Schema catalog exposes V3 contracts
    for key in ("brief", "wireframe", "references"):
        assert key in SCHEMA_CATALOG

    dstore = DesignSystemStore(tmp_path)
    dstore.save_prd(
        ProductPRD(
            group="Alpha",
            screens=[PrdScreenSpec(screen_id="home", title="Home", route="/", role=ScreenRole.ANCHOR)],
        )
    )
    dstore.append_screen_revision("Alpha", "home", "web", "default", path="a.png", adopt=False)
    dstore.append_screen_revision("Alpha", "home", "web", "default", path="b.png", adopt=True)

    # CLI: product set-brief, set-wireframe, references add/list/remove, product status
    assert cli_main(["product", "set-brief", "--group", "Alpha", "--dir", str(tmp_path), "--json", json.dumps({"vision": "CLI Vision"})]) == 0
    assert cli_main(["product", "set-wireframe", "--group", "Alpha", "--screen", "home", "--dir", str(tmp_path), "--json", json.dumps([{"id": "w1", "label": "Header", "kind": "nav", "span": 12}])]) == 0
    assert cli_main(["references", "add", "--dir", str(tmp_path), "--title", "Linear", "--url", "https://linear.app", "--groups", "Alpha"]) == 0
    capsys.readouterr()
    assert cli_main(["product", "status", "--group", "Alpha", "--dir", str(tmp_path)]) == 0
    status_out = json.loads(capsys.readouterr().out)
    assert status_out["brief"]["vision"] == "CLI Vision"
    assert len(status_out["references"]) == 1

    server = GalleryServer(tmp_path, host="127.0.0.1", port=0, lan_ip="127.0.0.1")
    t = threading.Thread(target=server.httpd.serve_forever, daemon=True)
    t.start()
    base = f"http://127.0.0.1:{server.actual_port}"
    try:
        # GET /api exposes V3 routes
        api_idx = _json_req(f"{base}/api")
        endpoints = api_idx.get("endpoints", [])
        assert "PATCH /api/design/<group>/brief" in endpoints
        assert "GET /api/walkthrough/overview" in endpoints
        assert "POST /api/references" in endpoints

        # Reject XSS URL via HTTP 400
        with pytest.raises(urllib.error.HTTPError) as exc_info:
            _json_req(f"{base}/api/references", method="POST", body={"title": "XSS", "url": "javascript:alert(1)"})
        assert exc_info.value.code == 400

        # POST /adopt preserves workspace.references
        ws0 = _json_req(f"{base}/api/design/Alpha/workspace")
        rev0 = ws0["screens"][0]["slots"][0]["revisions"][0]["revision_id"]
        adopted = _json_req(
            f"{base}/api/design/Alpha/screens/home/adopt",
            method="POST",
            body={"platform": "web", "state": "default", "revision_id": rev0},
        )
        assert len(adopted["workspace"]["references"]) == 1

        # Walkthrough overview
        wt = _json_req(f"{base}/api/walkthrough/overview")
        assert "atlas_url" in wt and isinstance(wt["projects"], list)
    finally:
        server.close()
