"""Focused tests for V14 Backend Audit Hardening & CI remediation."""

from __future__ import annotations

import json
import os
import sys
import time
from datetime import datetime, timedelta, timezone
from pathlib import Path
from typing import Any

import pytest

from genimages.agent_bridge import AgentRunRecord, AgentRunStore, TaskPromptCompiler
from genimages.catalog import StyleCatalogStore
from genimages.cli import main as cli_main
from genimages.storage.design_store import DesignSystemStore
from genimages.storage.product_store import ProductProjectStore
from genimages.storage.reference_store import ReferenceStore
from genimages.storage.workspace import WorkspaceStore
from genimages.suite.product_service import ProductService

_UX_SCRIPTS_DIR = Path(__file__).resolve().parents[1] / "tools" / "ui-ux-walkthrough" / "scripts"
if str(_UX_SCRIPTS_DIR) not in sys.path:
    sys.path.insert(0, str(_UX_SCRIPTS_DIR))

import probe_hub  # noqa: E402


def _build_service(tmp_path: Path) -> ProductService:
    wstore = WorkspaceStore(tmp_path)
    wstore.ensure_dirs()
    pstore = ProductProjectStore(tmp_path)
    dstore = DesignSystemStore(tmp_path)
    rstore = ReferenceStore(tmp_path)
    cstore = StyleCatalogStore(tmp_path / "_catalog")
    return ProductService(pstore, wstore, dstore, rstore, cstore)


def _create_project_with_prototype(svc: ProductService, pid: str = "audit-demo") -> Path:
    svc.create_project(title="Audit Demo", tagline="Verify runtime probes", project_id=pid)
    svc.patch_screen(
        pid,
        "home",
        {"prototype_html": "<!doctype html><html><body><main><h1>Audit Demo</h1></main></body></html>"},
    )
    return svc.wstore.root_dir / "_products" / pid / "screens" / "home.prototype.html"


def _write_probe(
    root_dir: Path,
    pid: str,
    screen_id: str = "home",
    *,
    generated_at: str | None = None,
    mode: str = "live",
    engines_used: list[str] | None = None,
    viewports: list[str] | None = None,
    stress_summary: dict[str, Any] | None = None,
    hard_defects: list[dict[str, Any]] | None = None,
    advisory: list[dict[str, Any]] | None = None,
    coverage_gaps: list[str] | None = None,
    viewport_errors: list[dict[str, Any]] | None = None,
    pages: list[dict[str, Any]] | None = None,
) -> Path:
    audits_dir = root_dir / "_products" / pid / "audits"
    audits_dir.mkdir(parents=True, exist_ok=True)
    ts = generated_at or (datetime.now(timezone.utc) + timedelta(seconds=10)).isoformat()
    hard_list = list(hard_defects or [])
    adv_list = list(advisory or [])
    payload: dict[str, Any] = {
        "mode": mode,
        "target": f"http://192.168.10.10:8765/api/products/{pid}/screens/{screen_id}/prototype.html",
        "generated_at": ts,
        "engines_used": (
            engines_used
            if engines_used is not None
            else ["dom-invariants", "axe-core", "stress-motion", "builtin-static", "impeccable-detect"]
        ),
        "viewports": viewports if viewports is not None else ["1440x900", "390x844"],
        "stress_summary": (
            stress_summary
            if stress_summary is not None
            else {
                "enabled": True,
                "scenarios_run": ["long-text", "empty", "large-list", "cls", "reduced-motion"],
            }
        ),
        "summary": {
            "hard_defect_count": len(hard_list),
            "advisory_count": len(adv_list),
            "p0": sum(1 for d in hard_list if str(d.get("severity", "")).upper() == "P0"),
            "p1": sum(1 for d in hard_list if str(d.get("severity", "")).upper() == "P1"),
            "p2": len(adv_list),
        },
        "hard_defects": hard_list,
        "advisory": adv_list,
    }
    if coverage_gaps is not None:
        payload["coverage_gaps"] = coverage_gaps
    if viewport_errors is not None:
        payload["viewport_errors"] = viewport_errors
    if pages is not None:
        payload["pages"] = pages
    out_path = audits_dir / f"{screen_id}-probe.json"
    out_path.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    return out_path


def test_verify_project_fails_when_runtime_probe_missing(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    _create_project_with_prototype(svc)

    report = svc.verify_project("audit-demo")
    assert report["passed"] is False
    assert report["gate_status"] == "blocked"
    codes = {b["code"] for b in report["blockers"]}
    assert "RUNTIME_PROBE_MISSING" in codes


def test_verify_project_fails_when_runtime_probe_stale(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    proto_path = _create_project_with_prototype(svc)

    older_ts = (datetime.now(timezone.utc) - timedelta(minutes=5)).isoformat()
    _write_probe(tmp_path, "audit-demo", generated_at=older_ts)
    now = time.time()
    os.utime(proto_path, (now, now))

    report = svc.verify_project("audit-demo")
    assert report["passed"] is False
    codes = {b["code"] for b in report["blockers"]}
    assert "RUNTIME_PROBE_STALE" in codes


@pytest.mark.parametrize(
    "extra_kwargs",
    [
        {"coverage_gaps": ["缺少引擎：axe-core"]},
        {"viewport_errors": [{"viewport": "390x844", "engine": "axe-core", "error": "timeout"}]},
        {"pages": [{"viewport": "1440x900", "http_status": 500}]},
    ],
)
def test_verify_project_fails_when_runtime_probe_incomplete(
    tmp_path: Path, extra_kwargs: dict[str, Any]
) -> None:
    svc = _build_service(tmp_path)
    _create_project_with_prototype(svc)
    _write_probe(tmp_path, "audit-demo", **extra_kwargs)

    report = svc.verify_project("audit-demo")
    assert report["passed"] is False
    codes = {b["code"] for b in report["blockers"]}
    assert "RUNTIME_PROBE_INCOMPLETE" in codes


def test_screen_audit_findings_includes_hard_defects(tmp_path: Path) -> None:
    svc = _build_service(tmp_path)
    _create_project_with_prototype(svc)
    _write_probe(
        tmp_path,
        "audit-demo",
        hard_defects=[
            {
                "rule": "horizontal-overflow",
                "severity": "P0",
                "category": "layout",
                "engine": "dom-invariants",
                "message": "Document scrolls horizontally by 48px",
                "viewport": "390x844",
            }
        ],
        advisory=[
            {
                "rule": "color-contrast-hint",
                "severity": "P2",
                "category": "a11y",
                "message": "Muted caption slightly low contrast",
                "viewport": "1440x900",
            }
        ],
    )

    hydrated = svc.show("audit-demo", view="full")
    node = hydrated["flow"]["nodes"][0]
    sa = node["screen_audit"]
    assert sa["hard_defects"] == 1
    assert sa["advisory_count"] == 1
    findings = sa["findings"]
    assert len(findings) == 2
    assert findings[0]["rule"] == "horizontal-overflow"
    assert findings[0]["severity"] == "P0"
    assert findings[0]["engine"] == "dom-invariants"
    assert findings[0]["viewport"] == "390x844"
    assert findings[1]["rule"] == "color-contrast-hint"


@pytest.mark.parametrize("terminal_status", ["completed", "failed", "interrupted"])
def test_agent_run_store_transition_refuses_to_overwrite_terminal_status(
    tmp_path: Path, terminal_status: str
) -> None:
    store = AgentRunStore(tmp_path)
    rec = AgentRunRecord(
        run_id=f"arun-{terminal_status}",
        product_id="audit-demo",
        status=terminal_status,
    )
    store.upsert_run(rec)

    res = store.transition_run(rec.run_id, "running")
    assert res is None
    persisted = store.get_run(rec.run_id)
    assert persisted is not None
    assert persisted.status == terminal_status


def test_agent_run_record_explicit_read_only_and_prompt_compiler(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    store = AgentRunStore(tmp_path)
    rec = AgentRunRecord(
        run_id="arun-ro-1",
        product_id="audit-demo",
        task_kind="review-audit",
        agent="design-reviewer",
        user_note="Please audit the home screen",
        read_only=True,
    )
    store.upsert_run(rec)
    loaded = store.get_run("arun-ro-1")
    assert loaded is not None
    assert loaded.read_only is True
    assert loaded.owns_brief is False

    svc = _build_service(tmp_path)
    _create_project_with_prototype(svc)
    compiler = TaskPromptCompiler()

    compiled = compiler.compile(
        svc,
        "audit-demo",
        task_kind="review-audit",
        focus="screen:home",
        user_note="Please audit the home screen",
        read_only=True,
        gallery_base_url="http://127.0.0.1:9999/",
    )
    prompt = compiled["prompt"]
    assert "READ-ONLY" in prompt
    assert "http://127.0.0.1:9999/api/products/audit-demo/screens/home/prototype.html" in prompt
    assert "--out output/_products/audit-demo/audits/home-probe.json" not in prompt
    assert "product feedback" not in prompt

    monkeypatch.setenv("GENIMAGES_GALLERY_URL", "http://10.0.0.5:8080")
    compiled_env = compiler.compile(
        svc,
        "audit-demo",
        task_kind="craft-prototype",
        focus="screen:home",
    )
    assert "http://10.0.0.5:8080/api/products/audit-demo/screens/home/prototype.html" in compiled_env["prompt"]


def test_cli_product_verify_strict_exit_code(tmp_path: Path, capsys: pytest.CaptureFixture[str]) -> None:
    svc = _build_service(tmp_path)
    _create_project_with_prototype(svc)

    rc_default = cli_main(["product", "verify", "audit-demo", "--dir", str(tmp_path)])
    assert rc_default == 0
    out_default = json.loads(capsys.readouterr().out)
    assert out_default["passed"] is False

    rc_strict = cli_main(["product", "verify", "audit-demo", "--strict", "--dir", str(tmp_path)])
    assert rc_strict == 2
    out_strict = json.loads(capsys.readouterr().out)
    assert out_strict["passed"] is False

    _write_probe(tmp_path, "audit-demo")
    rc_strict_pass = cli_main(["product", "verify", "audit-demo", "--strict", "--dir", str(tmp_path)])
    assert rc_strict_pass == 0
    out_pass = json.loads(capsys.readouterr().out)
    assert out_pass["passed"] is True


def test_probe_hub_compute_coverage_gaps() -> None:
    fallback_gaps = probe_hub.compute_coverage_gaps({"mode": "live-fallback"}, live_requested=True)
    assert any("live-fallback" in g for g in fallback_gaps)

    incomplete_report = {
        "mode": "live",
        "engines_used": ["dom-invariants", "builtin-static"],
        "viewports": ["1440x900", "390x844"],
        "viewport_errors": [{"viewport": "390x844", "engine": "axe-core", "error": "browser crashed"}],
        "pages": [{"viewport": "1440x900", "http_status": 502}],
        "stress_summary": {
            "enabled": True,
            "scenarios_run": ["long-text", "empty", "large-list", "cls", "reduced-motion"],
        },
    }
    gaps = probe_hub.compute_coverage_gaps(incomplete_report, live_requested=True)
    assert any("缺少引擎" in g and "axe-core" in g for g in gaps)
    assert any("390x844" in g and "axe-core" in g for g in gaps)
    assert any("HTTP 502" in g for g in gaps)
