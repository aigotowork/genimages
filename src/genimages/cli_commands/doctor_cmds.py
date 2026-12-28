"""CLI handler for `genimages doctor` environment diagnostics."""

from __future__ import annotations

import argparse
import json
from typing import Any

from ..doctor import run_doctor

_STATUS_BADGE = {
    "ok": "[OK]",
    "warn": "[WARN]",
    "error": "[ERROR]",
}


def _format_human_report(report: dict[str, Any], *, strict: bool = False) -> str:
    lines: list[str] = [
        f"genimages doctor · v{report['version']}",
        "",
    ]
    for chk in report.get("checks", []):
        badge = _STATUS_BADGE.get(str(chk.get("status", "")), "[?]")
        lines.append(f"  {badge:<7} {chk['id']}: {chk['summary']}")
        fix = chk.get("fix")
        if fix:
            lines.append(f"          fix: {fix}")
    summary = report.get("summary", {})
    lines.append("")
    verdict = "READY" if report.get("ok") else "ISSUES FOUND"
    mode_tag = " (strict)" if strict else ""
    lines.append(
        f"Result: {verdict}{mode_tag} "
        f"(ok={summary.get('ok', 0)}, warn={summary.get('warn', 0)}, error={summary.get('error', 0)})"
    )
    return "\n".join(lines)


def handle_doctor(args: argparse.Namespace) -> int:
    strict = bool(getattr(args, "strict", False))
    report = run_doctor(
        root_dir=getattr(args, "dir", "output"),
        config_path=getattr(args, "config", None),
        base_url=getattr(args, "base_url", None),
        api_key=getattr(args, "api_key", None),
        strict=strict,
    )
    if getattr(args, "as_json", False):
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print(_format_human_report(report, strict=strict))
    return 0 if report["ok"] else 1


__all__ = ["handle_doctor"]
