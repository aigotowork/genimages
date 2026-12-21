#!/usr/bin/env python3
"""Deterministic gate checker for Product Site Playbook (zero external dependencies).

Operationalizes the Tool-Skill Duality:
- check-pipeline: validates pipeline.json, all referenced handbooks/files, and patterns/catalog.json.
- check-copy <file>: scans Stage 1/2 markdown drafts for AI tells, weak CTAs, and [NEED] gaps.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PIPELINE_PATH = ROOT / "pipeline.json"
CATALOG_VALIDATOR = ROOT / "patterns" / "validate_catalog.py"

AI_TELL_RULES: list[tuple[str, re.Pattern[str]]] = [
    ("contrast-reveal-zh", re.compile(r"(不是[^。！？\n]{1,20}，而是|不只是[^。！？\n]{1,20}，更是)")),
    ("contrast-reveal-en", re.compile(r"\b(it's not [^.,;\n]{1,30}, it's|not just [^.,;\n]{1,30}, but)\b", re.I)),
    ("negation-list-zh", re.compile(r"无需[^，。\n]{1,10}[，、]无需[^，。\n]{1,10}[，、]无需")),
    ("negation-list-en", re.compile(r"\bno [^,\n]{1,18},\s*no [^,\n]{1,18},\s*no\b", re.I)),
    ("rhetorical-reveal", re.compile(r"(结果呢[？?]|最棒的是[：:]|\bthe result\?|\bthe best part:)", re.I)),
    ("era-opener", re.compile(r"(在快速变化的[^，。\n]{1,16}时代|\bin today's fast-paced|\bwhether you're [^,\n]{1,25} or\b)", re.I)),
    ("empty-buzzword-zh", re.compile(r"(全面赋能|重新定义|革命性|一站式解决方案|无缝衔接)")),
    ("empty-buzzword-en", re.compile(r"\b(unlock the power|game-changer|next-level|seamless|revolutionary|best-in-class)\b", re.I)),
]

WEAK_CTA_RE = re.compile(
    r"^\s*(?:[-*]\s*)?(?:\*\*\[?L3[^\]]*\]?\*\*[：:]\s*)?(Learn More|Get Started|Submit|Click Here|了解更多|立即体验|提交)\s*$",
    re.I,
)
NEED_RE = re.compile(r"\[NEED:[^\]]+\]")


def check_pipeline() -> int:
    errors: list[str] = []
    if not PIPELINE_PATH.exists():
        print(f"FAIL: missing {PIPELINE_PATH}", file=sys.stderr)
        return 1

    data = json.loads(PIPELINE_PATH.read_text(encoding="utf-8"))
    for key in ("charter", "taste_judgment_charter", "architecture", "reference_architecture", "pattern_catalog"):
        rel = data.get(key)
        if not rel or not (ROOT / rel).exists():
            errors.append(f"missing referenced file for '{key}': {rel}")

    proto = data.get("execution_protocol") or {}
    if not proto.get("clean_room_per_stage") or not proto.get("step0_method_calibration"):
        errors.append("execution_protocol must enable clean_room_per_stage and step0_method_calibration")

    stage_ids = set()
    for st in data.get("stages", []):
        sid = st.get("id", "<unknown>")
        stage_ids.add(sid)
        hb = st.get("handbook")
        if not hb or not (ROOT / hb).exists():
            errors.append(f"{sid}: missing handbook '{hb}'")
        fw = st.get("context_firewall")
        if not isinstance(fw, dict) or not fw.get("allowed") or not fw.get("forbidden"):
            errors.append(f"{sid}: context_firewall requires non-empty allowed and forbidden lists")
        for inp in st.get("inputs", []):
            if inp.endswith((".md", ".json")) and ("/" in inp) and not (ROOT / inp).exists():
                errors.append(f"{sid}: missing static input '{inp}'")

    for reason, target in (data.get("rollback_routing") or {}).items():
        if target not in stage_ids:
            errors.append(f"rollback_routing '{reason}' points to unknown stage '{target}'")

    proc = subprocess.run(
        [sys.executable, str(CATALOG_VALIDATOR), "--validate"],
        capture_output=True,
        text=True,
    )
    if proc.returncode != 0:
        errors.append(f"pattern catalog validation failed: {proc.stderr.strip()}")

    for aux in data.get("auxiliary_agents", []):
        hb = aux.get("handbook")
        if not hb or not (ROOT / hb).exists():
            errors.append(f"auxiliary agent '{aux.get('id')}': missing handbook '{hb}'")

    store_script = ROOT / "scripts" / "specimen_store.py"
    store_msg = ""
    if store_script.exists():
        sproc = subprocess.run(
            [sys.executable, str(store_script), "validate"],
            capture_output=True,
            text=True,
        )
        if sproc.returncode != 0:
            errors.append(f"specimen store validation failed: {sproc.stderr.strip()}")
        else:
            store_msg = " + " + sproc.stdout.strip()

    judgment_script = ROOT / "judgment" / "engine.py"
    judgment_msg = ""
    if judgment_script.exists():
        jproc = subprocess.run(
            [sys.executable, str(judgment_script), "validate"],
            capture_output=True,
            text=True,
        )
        if jproc.returncode != 0:
            errors.append(f"judgment system validation failed: {jproc.stderr.strip()}")
        else:
            judgment_msg = " + " + jproc.stdout.strip()

    if errors:
        print(f"FAIL: {len(errors)} pipeline error(s)", file=sys.stderr)
        for e in errors:
            print(f"  - {e}", file=sys.stderr)
        return 1

    print(f"OK: pipeline '{data['name']}' v{data['version']} ({len(stage_ids)} stages) + {proc.stdout.strip()}{store_msg}{judgment_msg}")
    return 0


def check_copy(path: Path) -> int:
    if not path.exists():
        print(f"FAIL: file not found: {path}", file=sys.stderr)
        return 1

    lines = path.read_text(encoding="utf-8").splitlines()
    tells: list[str] = []
    weak_ctas: list[str] = []
    needs: list[str] = []

    in_code = False
    for lineno, line in enumerate(lines, start=1):
        if line.strip().startswith("```"):
            in_code = not in_code
            continue
        if in_code:
            continue
        for rule_name, pattern in AI_TELL_RULES:
            m = pattern.search(line)
            if m:
                tells.append(f"L{lineno} [{rule_name}]: {m.group(0)}")
        if WEAK_CTA_RE.match(line):
            weak_ctas.append(f"L{lineno}: {line.strip()}")
        for m in NEED_RE.finditer(line):
            needs.append(f"L{lineno}: {m.group(0)}")

    print(f"Copy Gate Scan: {path} ({len(lines)} lines)")
    print(f"  AI tells:  {len(tells)}")
    for item in tells:
        print(f"    - {item}")
    print(f"  Weak CTAs: {len(weak_ctas)}")
    for item in weak_ctas:
        print(f"    - {item}")
    print(f"  [NEED]:    {len(needs)}")
    for item in needs:
        print(f"    - {item}")

    return 1 if (tells or weak_ctas) else 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Deterministic gate checker for Product Site Playbook.")
    sub = parser.add_subparsers(dest="cmd", required=True)
    sub.add_parser("check-pipeline", help="Validate pipeline.json, stage handbooks, and pattern catalog")
    cp = sub.add_parser("check-copy", help="Scan a markdown copy wireframe for AI tells, weak CTAs, and [NEED] tags")
    cp.add_argument("file", type=Path, help="Path to markdown draft")
    args = parser.parse_args()

    if args.cmd == "check-pipeline":
        return check_pipeline()
    return check_copy(args.file)


if __name__ == "__main__":
    raise SystemExit(main())
