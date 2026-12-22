#!/usr/bin/env python3
"""Lightweight opt-in UI edit hook for the unified design & walkthrough system.

Runs `ux.py probe` only when UI files (.tsx/.jsx/.html/.css/.scss/.vue/.svelte/.astro)
are edited, prints concise hard defects (exit 2) or stays quiet on clean edits (exit 0).

Usage:
  python3 scripts/ui-probe-hook.py <file-or-dir> [--group <g> --workspace <genimages_dir>] [--quiet]
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

UI_EXTENSIONS = {".tsx", ".jsx", ".html", ".htm", ".css", ".scss", ".sass", ".less", ".vue", ".svelte", ".astro"}
_SUBMODULE_UX_PY = Path(__file__).resolve().parents[1] / "tools" / "ui-ux-walkthrough" / "scripts" / "ux.py"
_SIBLING_UX_PY = Path(__file__).resolve().parents[2] / "ui-ux-walkthrough" / "scripts" / "ux.py"
DEFAULT_UX_PY = _SUBMODULE_UX_PY if _SUBMODULE_UX_PY.is_file() else _SIBLING_UX_PY


def is_ui_target(path: Path) -> bool:
    if path.is_dir():
        return True
    return path.suffix.lower() in UI_EXTENSIONS


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Lightweight UI edit probe hook")
    parser.add_argument("target", help="Edited UI file or directory")
    parser.add_argument("--group", default="", help="Optional genimages Group name for token-drift check")
    parser.add_argument("--workspace", "--dir", dest="workspace", default="output", help="genimages workspace dir (default: output)")
    parser.add_argument("--ux-py", default=str(DEFAULT_UX_PY), help="Path to ui-ux-walkthrough/scripts/ux.py")
    parser.add_argument("--quiet", action="store_true", help="Suppress output when hard_defect_count == 0")
    args = parser.parse_args(argv)

    target = Path(args.target).expanduser()
    if not target.exists() or not is_ui_target(target):
        return 0

    ux_py = Path(args.ux_py).expanduser()
    if not ux_py.is_file():
        print(f"[ui-probe-hook] ux.py not found at {ux_py}; skipping.", file=sys.stderr)
        return 0

    cmd = [sys.executable, str(ux_py), "probe", str(target), "--json"]
    if args.group:
        cmd.extend(["--group", args.group, "--workspace", args.workspace])

    proc = subprocess.run(cmd, capture_output=True, text=True)
    if not proc.stdout.strip():
        if proc.stderr.strip():
            print(proc.stderr.strip(), file=sys.stderr)
        return proc.returncode

    try:
        report = json.loads(proc.stdout)
    except json.JSONDecodeError:
        print(proc.stdout.strip(), file=sys.stderr)
        return proc.returncode

    summary = report.get("summary") or {}
    hard = int(summary.get("hard_defect_count", 0))
    adv = int(summary.get("advisory_count", 0))

    if hard == 0 and args.quiet:
        return 0

    print(f"[ui-probe] {target}: hard_defects={hard}, advisory={adv} (engines={','.join(report.get('engines_used') or [])})")
    for item in (report.get("hard_defects") or [])[:8]:
        rule = item.get("rule") or item.get("rule_id") or "unknown"
        loc = item.get("location") or item.get("selector") or ""
        print(f"  [HARD {item.get('severity', 'P1')}] {rule}: {item.get('message')} ({loc})")
    if hard == 0 and adv > 0:
        for item in (report.get("advisory") or [])[:4]:
            rule = item.get("rule") or item.get("rule_id") or "unknown"
            print(f"  [ADVISORY {item.get('severity', 'P2')}] {rule}: {item.get('message')}")
    return 2 if hard > 0 else 0


if __name__ == "__main__":
    raise SystemExit(main())
