"""Domain service for aggregating ui-ux-walkthrough probe & visual-diff evidence (V3 · ADR-015)."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path
from typing import Any


@dataclass(frozen=True)
class ProbeCoverage:
    """Runtime execution evidence is independent of the number of findings."""

    mode: str
    gaps: tuple[str, ...]

    @classmethod
    def assess(cls, report: dict[str, Any]) -> ProbeCoverage:
        mode = str(report.get("mode") or "")
        summary = report.get("summary")
        gaps = []
        if not isinstance(summary, dict) or not isinstance(summary.get("hard_defect_count"), int):
            gaps.append("缺少有效缺陷统计")
        if mode != "live":
            gaps.append(f"未完成实机采集（{mode or '未知模式'}）")
        else:
            engines = {"dom-invariants", "axe-core", "stress-motion", "builtin-static", "impeccable-detect"}
            missing = engines.difference(report.get("engines_used") or [])
            if missing:
                gaps.append("缺少引擎：" + ", ".join(sorted(missing)))
            if not {"1440x900", "390x844"}.issubset(report.get("viewports") or []):
                gaps.append("双视口未覆盖")
            stress = report.get("stress_summary")
            scenarios = {"long-text", "empty", "large-list", "cls", "reduced-motion"}
            if not isinstance(stress, dict) or not stress.get("enabled") or not scenarios.issubset(stress.get("scenarios_run") or []):
                gaps.append("压力场景未完整执行")
        # Reports written by newer probe_hub versions carry their own explicit gap list
        # (per-viewport engine failures, HTTP errors, etc.); merge rather than trust only aggregates.
        for gap in report.get("coverage_gaps") or []:
            text = str(gap).strip()
            if text and text not in gaps:
                gaps.append(text)
        for err in report.get("viewport_errors") or []:
            if isinstance(err, dict):
                text = f"[{err.get('viewport') or '?'}] {err.get('engine') or 'engine'} 执行失败：{str(err.get('error') or '')[:120]}"
                if text not in gaps:
                    gaps.append(text)
        for page in report.get("pages") or []:
            if isinstance(page, dict):
                try:
                    status = int(page.get("http_status") or 0)
                except (TypeError, ValueError):
                    status = 0
                if status >= 400:
                    text = f"[{page.get('viewport') or '?'}] 目标返回 HTTP {status}"
                    if text not in gaps:
                        gaps.append(text)
        return cls(mode, tuple(gaps))


def _load_json_safe(path: Path) -> dict[str, Any] | None:
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else None
    except Exception:
        return None


def _extract_top_hard_defects(data: dict[str, Any]) -> list[dict[str, Any]]:
    raw = data.get("hard_defects") if isinstance(data.get("hard_defects"), list) else []
    top_items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        top_items.append(
            {
                "rule": str(entry.get("rule") or "unknown").strip(),
                "severity": str(entry.get("severity") or "P0").strip(),
                "category": str(entry.get("category") or "general").strip(),
                "engine": str(entry.get("engine") or "").strip(),
                "message": str(entry.get("message") or "").strip(),
                "viewport": str(entry.get("viewport") or "").strip(),
            }
        )
        if len(top_items) >= 30:
            break
    return top_items


def _extract_advisory_breakdown(data: dict[str, Any]) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    raw = data.get("advisory") if isinstance(data.get("advisory"), list) else []
    grouped: dict[str, dict[str, Any]] = {}
    top_items: list[dict[str, Any]] = []
    for entry in raw:
        if not isinstance(entry, dict):
            continue
        rule = str(entry.get("rule") or "unknown").strip()
        severity = str(entry.get("severity") or "P2").strip()
        category = str(entry.get("category") or "general").strip()
        message = str(entry.get("message") or "").strip()
        viewport = str(entry.get("viewport") or "").strip()
        if len(top_items) < 30:
            top_items.append(
                {
                    "rule": rule,
                    "severity": severity,
                    "category": category,
                    "message": message,
                    "viewport": viewport,
                }
            )
        bucket = grouped.get(rule)
        if bucket is None:
            grouped[rule] = {
                "rule": rule,
                "severity": severity,
                "category": category,
                "count": 1,
                "sample_message": message,
            }
        else:
            bucket["count"] += 1
    groups_sorted = sorted(grouped.values(), key=lambda g: (-g["count"], g["rule"]))
    return groups_sorted, top_items


def summarize_project_walkthrough(
    project_id: str,
    project_dir: Path,
    *,
    group: str = "",
    experiments_dir: Path | None = None,
) -> dict[str, Any]:
    """Scan a project's experiments/audits directory for probe & visual-diff evidence."""
    exp_dir = experiments_dir if experiments_dir is not None else (project_dir / ".pm" / "experiments")
    ontology_path = project_dir / ".pm" / "ux-scene-graph.yaml"
    probes: list[dict[str, Any]] = []
    visual_diffs: list[dict[str, Any]] = []

    if exp_dir.is_dir():
        probe_files = sorted(exp_dir.glob("*-probe.json"), key=lambda p: p.stat().st_mtime, reverse=True)
        parsed_probes: list[tuple[float, dict[str, Any]]] = []
        for fp in probe_files:
            data = _load_json_safe(fp)
            if not data:
                continue
            summary = data.get("summary") if isinstance(data.get("summary"), dict) else {}
            stress = data.get("stress_summary") if isinstance(data.get("stress_summary"), dict) else None
            advisory_groups, top_advisories = _extract_advisory_breakdown(data)
            top_hard_defects = _extract_top_hard_defects(data)
            coverage = ProbeCoverage.assess(data)
            generated_at = str(data.get("generated_at") or data.get("timestamp") or "")
            evidence = data.get("evidence") if isinstance(data.get("evidence"), dict) else {}
            entry = {
                "mode": coverage.mode,
                "coverage_gaps": list(coverage.gaps),
                "warnings": data.get("warnings") or [],
                "file": fp.name,
                "path": str(fp),
                "target": str(data.get("target") or data.get("url") or ""),
                "generated_at": generated_at,
                "mtime": fp.stat().st_mtime,
                "evidence": {
                    "kind": str(evidence.get("kind") or ("live" if coverage.mode == "live" else "static")),
                    "rendered_html_sha256": str(evidence.get("rendered_html_sha256") or ""),
                    "target_sha256": str(evidence.get("target_sha256") or ""),
                },
                "hard_defect_count": int(summary.get("hard_defect_count", 0) or 0),
                "advisory_count": int(summary.get("advisory_count", 0) or 0),
                "p0": int(summary.get("p0", 0) or 0),
                "p1": int(summary.get("p1", 0) or 0),
                "p2": int(summary.get("p2", 0) or 0),
                "stress_summary": stress,
                "advisory_groups": advisory_groups,
                "top_hard_defects": top_hard_defects,
                "top_advisories": top_advisories,
            }
            parsed_probes.append((fp.stat().st_mtime, entry))
        parsed_probes.sort(key=lambda item: (item[1].get("generated_at") or "", item[0]), reverse=True)
        probes = [entry for _, entry in parsed_probes]

        for fp in sorted(exp_dir.glob("*-visual-diff.json"), key=lambda p: p.stat().st_mtime, reverse=True):
            data = _load_json_safe(fp)
            if not data:
                continue
            summary = data.get("summary") if isinstance(data.get("summary"), dict) else {}
            results = data.get("results") if isinstance(data.get("results"), list) else []
            comp_items: list[dict[str, Any]] = []
            for item in results:
                if not isinstance(item, dict) or item.get("eligibility") != "comparable":
                    continue
                comp = item.get("comparison") if isinstance(item.get("comparison"), dict) else {}
                comp_items.append(
                    {
                        "binding_id": str(item.get("binding_id") or ""),
                        "label": str(item.get("label") or item.get("binding_id") or ""),
                        "overall_similarity": comp.get("overall_similarity"),
                        "structure_similarity": comp.get("structure_similarity"),
                        "palette_similarity": comp.get("palette_similarity"),
                        "regions_count": len(comp.get("regions") or []) if isinstance(comp.get("regions"), list) else 0,
                    }
                )
            visual_diffs.append(
                {
                    "file": fp.name,
                    "path": str(fp),
                    "run_id": str(data.get("run_id") or fp.stem),
                    "comparable": int(summary.get("comparable", len(comp_items)) or 0),
                    "unassessed": int(summary.get("unassessed", 0) or 0),
                    "out_of_scope": int(summary.get("out_of_scope", 0) or 0),
                    "comparisons": comp_items,
                }
            )

    latest_probe = probes[0] if probes else None
    # Project total sums the newest probe per distinct target so one clean screen cannot hide
    # hard defects reported on another screen.
    latest_by_target: dict[str, dict[str, Any]] = {}
    for probe in probes:
        key = str(probe.get("target") or probe.get("file") or "")
        latest_by_target.setdefault(key, probe)
    total_hard = sum(int(p.get("hard_defect_count", 0) or 0) for p in latest_by_target.values())
    total_advisory = sum(int(p.get("advisory_count", 0) or 0) for p in latest_by_target.values())
    coverage_gaps: list[str] = []
    for probe in latest_by_target.values():
        for gap in probe.get("coverage_gaps") or []:
            text = f"{probe.get('file')}: {gap}"
            if text not in coverage_gaps:
                coverage_gaps.append(text)
    return {
        "project_id": project_id,
        "group": group,
        "project_dir": str(project_dir),
        "has_ontology": ontology_path.is_file(),
        "probes": probes,
        "visual_diffs": visual_diffs,
        "latest_probe": latest_probe,
        "total_hard_defects": total_hard,
        "total_advisory": total_advisory,
        "coverage_gaps": coverage_gaps,
    }


def discover_walkthrough_projects(design_store: Any, root_dir: Path) -> list[dict[str, Any]]:
    """Discover walkthrough evidence across all PRD-linked projects and the Studio repo root."""
    seen_dirs: set[Path] = set()
    used_ids: set[str] = set()
    projects: list[dict[str, Any]] = []

    def _unique_id(base: str) -> str:
        candidate = base.strip() or "project"
        if candidate not in used_ids:
            used_ids.add(candidate)
            return candidate
        idx = 2
        while f"{candidate}-{idx}" in used_ids:
            idx += 1
        final = f"{candidate}-{idx}"
        used_ids.add(final)
        return final

    for bundle in design_store.list_bundles():
        if bundle.prd is None or not bundle.prd.ux_scene_graph_path:
            continue
        sg_path = Path(bundle.prd.ux_scene_graph_path).expanduser()
        if not sg_path.is_absolute():
            sg_path = (root_dir.parent / sg_path).resolve()
        proj_dir = sg_path.parent.parent if sg_path.parent.name == ".pm" else sg_path.parent
        if proj_dir.is_dir():
            rdir = proj_dir.resolve()
            if rdir not in seen_dirs:
                seen_dirs.add(rdir)
                projects.append(
                    summarize_project_walkthrough(
                        _unique_id(rdir.name),
                        rdir,
                        group=bundle.group,
                    )
                )

    products_dir = root_dir / "_products"
    if products_dir.is_dir():
        for pdir in sorted(products_dir.iterdir()):
            audits_dir = pdir / "audits"
            if not pdir.is_dir() or not audits_dir.is_dir():
                continue
            rdir = pdir.resolve()
            if rdir in seen_dirs:
                continue
            summary = summarize_project_walkthrough(
                _unique_id(pdir.name),
                rdir,
                group=pdir.name,
                experiments_dir=audits_dir,
            )
            if summary.get("probes") or summary.get("visual_diffs"):
                seen_dirs.add(rdir)
                projects.append(summary)

    repo_dir = root_dir.parent.resolve()
    if (repo_dir / ".pm").is_dir() and repo_dir not in seen_dirs:
        seen_dirs.add(repo_dir)
        projects.append(summarize_project_walkthrough(_unique_id("studio"), repo_dir, group="genimages-studio"))

    return projects
