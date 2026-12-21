#!/usr/bin/env python3
"""Validate, query, anti-convergence roll, and atomically update the Site Pattern Catalog.

Zero external dependencies (Python 3.10+ stdlib only).
Supports PLAYBOOK_DATA_DIR for storing mutable usage.json outside a read-only skill tree.
"""

from __future__ import annotations

import argparse
import contextlib
import fcntl
import hashlib
import json
import math
import os
import re
import sys
import tempfile
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Iterator

DIR = Path(__file__).resolve().parent
CATALOG_PATH = DIR / "catalog.json"
DEFAULT_USAGE_PATH = (
    Path(os.environ["PLAYBOOK_DATA_DIR"]) / "pattern-usage.json"
    if os.environ.get("PLAYBOOK_DATA_DIR")
    else DIR / "usage.json"
)

VALID_CATEGORIES = {
    "hero-opening",
    "proof-comparison",
    "interactive-demo",
    "motion-atmosphere",
    "conversion-trust",
}
VALID_STAGES = {
    "Orient",
    "Contrast",
    "Prove",
    "Outcome",
    "Mechanism",
    "Experience",
    "Convert",
    "Trust",
    "Global",
}
VALID_MODES = {"persuade", "experience", "operate", "read"}
VALID_LIFECYCLES = {"candidate", "verified", "canonical", "deprecated"}
LIFECYCLE_WEIGHT = {"canonical": 30.0, "verified": 20.0, "candidate": 10.0, "deprecated": -100.0}
COOLDOWN_HALF_LIFE_DAYS = 45.0
ID_RE = re.compile(r"^[a-z0-9]+(-[a-z0-9]+)*$")


def utc_now() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _parse_iso(ts: str | None) -> datetime | None:
    if not ts or not isinstance(ts, str):
        return None
    try:
        return datetime.fromisoformat(ts.replace("Z", "+00:00"))
    except ValueError:
        return None


@contextlib.contextmanager
def file_lock(lock_path: Path) -> Iterator[None]:
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+b") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def atomic_write_text(path: Path, content: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=str(path.parent))
    tmp_path = Path(tmp_name)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(content)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_path, path)
    except Exception:
        tmp_path.unlink(missing_ok=True)
        raise


def load_catalog(path: Path = CATALOG_PATH) -> dict[str, Any]:
    return json.loads(path.read_text(encoding="utf-8"))


def load_usage(path: Path = DEFAULT_USAGE_PATH) -> dict[str, dict[str, Any]]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text(encoding="utf-8"))
        return data if isinstance(data, dict) else {}
    except (json.JSONDecodeError, OSError):
        return {}


def record_pattern_usage(pattern_id: str, *, catalog_path: Path = CATALOG_PATH, usage_path: Path = DEFAULT_USAGE_PATH) -> dict[str, Any]:
    data = load_catalog(catalog_path)
    known = {p["id"] for p in data.get("patterns", []) if isinstance(p, dict) and "id" in p}
    if pattern_id not in known:
        raise KeyError(f"Pattern ID not found in catalog: {pattern_id}")
    lock = usage_path.parent / f".{usage_path.name}.lock"
    with file_lock(lock):
        usage = load_usage(usage_path)
        entry = usage.get(pattern_id) or {"use_count": 0, "last_used_at": None}
        entry["use_count"] = int(entry.get("use_count", 0)) + 1
        entry["last_used_at"] = utc_now()
        usage[pattern_id] = entry
        atomic_write_text(usage_path, json.dumps(usage, indent=2, ensure_ascii=False) + "\n")
        return {"id": pattern_id, **entry}


def _mutate_catalog(catalog_path: Path, mutator) -> dict[str, Any]:
    lock = catalog_path.parent / f".{catalog_path.name}.lock"
    with file_lock(lock):
        data = load_catalog(catalog_path)
        result = mutator(data)
        errs = validate_catalog(data)
        if errs:
            raise ValueError("Catalog validation failed after mutation: " + "; ".join(errs))
        atomic_write_text(catalog_path, json.dumps(data, indent=2, ensure_ascii=False) + "\n")
        return result


def promote_pattern(
    pattern_id: str,
    *,
    to_lifecycle: str,
    project: str,
    catalog_path: Path = CATALOG_PATH,
) -> dict[str, Any]:
    if to_lifecycle not in {"verified", "canonical"}:
        raise ValueError("--to must be 'verified' or 'canonical'")
    if not project.strip():
        raise ValueError("--project is required when promoting a pattern")

    def _apply(data: dict[str, Any]) -> dict[str, Any]:
        for p in data.get("patterns", []):
            if p["id"] == pattern_id:
                gov = p["governance"]
                verified_in = list(dict.fromkeys([*(gov.get("verified_in") or []), project.strip()]))
                gov["verified_in"] = verified_in
                if to_lifecycle == "canonical" and len(verified_in) < 2:
                    raise ValueError(f"Cannot promote '{pattern_id}' to canonical with fewer than 2 distinct verified_in projects ({verified_in})")
                gov["lifecycle"] = to_lifecycle
                return p
        raise KeyError(f"Pattern ID not found: {pattern_id}")

    return _mutate_catalog(catalog_path, _apply)


def add_pattern_guard(
    pattern_id: str,
    *,
    avoid: str = "",
    anti_slop: str = "",
    catalog_path: Path = CATALOG_PATH,
) -> dict[str, Any]:
    if not avoid.strip() and not anti_slop.strip():
        raise ValueError("Provide --avoid and/or --anti-slop")

    def _apply(data: dict[str, Any]) -> dict[str, Any]:
        for p in data.get("patterns", []):
            if p["id"] == pattern_id:
                if avoid.strip():
                    p["avoid_when"] = list(dict.fromkeys([*(p.get("avoid_when") or []), avoid.strip()]))
                if anti_slop.strip():
                    p["anti_slop_guard"] = list(dict.fromkeys([*(p.get("anti_slop_guard") or []), anti_slop.strip()]))
                return p
        raise KeyError(f"Pattern ID not found: {pattern_id}")

    return _mutate_catalog(catalog_path, _apply)


def deprecate_pattern(
    pattern_id: str,
    *,
    reason: str,
    catalog_path: Path = CATALOG_PATH,
) -> dict[str, Any]:
    if not reason.strip():
        raise ValueError("--reason is required when deprecating a pattern")

    def _apply(data: dict[str, Any]) -> dict[str, Any]:
        for p in data.get("patterns", []):
            if p["id"] == pattern_id:
                p["governance"]["lifecycle"] = "deprecated"
                p["governance"]["deprecated_reason"] = reason.strip()
                p["avoid_when"] = list(dict.fromkeys([*(p.get("avoid_when") or []), f"DEPRECATED: {reason.strip()}"]))
                return p
        raise KeyError(f"Pattern ID not found: {pattern_id}")

    return _mutate_catalog(catalog_path, _apply)


def validate_catalog(data: dict[str, Any]) -> list[str]:
    errors: list[str] = []
    if data.get("schema_version") != 1:
        errors.append("schema_version must be 1")
    if not data.get("catalog_version"):
        errors.append("catalog_version is required")

    categories = data.get("categories") or []
    cat_ids = [c.get("id") for c in categories if isinstance(c, dict)]
    if set(cat_ids) != VALID_CATEGORIES:
        errors.append(f"categories mismatch: got {set(cat_ids)}, expected {VALID_CATEGORIES}")

    patterns = data.get("patterns") or []
    if not patterns:
        errors.append("patterns list is empty")
        return errors

    seen_ids: set[str] = set()
    covered_cats: set[str] = set()
    for idx, p in enumerate(patterns):
        pid = p.get("id", f"<index {idx}>")
        if not isinstance(pid, str) or not ID_RE.match(pid):
            errors.append(f"{pid}: invalid kebab-case id")
        elif pid in seen_ids:
            errors.append(f"{pid}: duplicate pattern id")
        else:
            seen_ids.add(pid)

        cat = p.get("category")
        if cat not in VALID_CATEGORIES:
            errors.append(f"{pid}: invalid category '{cat}'")
        else:
            covered_cats.add(cat)

        stages = p.get("serves_stage") or []
        if not stages or not set(stages).issubset(VALID_STAGES):
            errors.append(f"{pid}: invalid serves_stage {stages}")

        modes = p.get("surface_modes") or []
        if not modes or not set(modes).issubset(VALID_MODES):
            errors.append(f"{pid}: invalid surface_modes {modes}")

        for field in ("name", "summary", "static_fallback", "motion_spark"):
            val = p.get(field)
            if not isinstance(val, str) or len(val.strip()) < 5:
                errors.append(f"{pid}: missing or too short '{field}'")

        for list_field in ("best_for", "avoid_when", "anti_slop_guard", "specimens"):
            val = p.get(list_field)
            if not isinstance(val, list) or not val or not all(isinstance(x, str) and x.strip() for x in val):
                errors.append(f"{pid}: '{list_field}' must be a non-empty list of strings")

        lg = p.get("layout_grammar")
        if not isinstance(lg, dict) or not lg.get("desktop_1440") or not lg.get("mobile_390"):
            errors.append(f"{pid}: layout_grammar requires desktop_1440 and mobile_390")

        pref = p.get("primitive_ref")
        if pref is not None and not (DIR / pref).exists():
            errors.append(f"{pid}: primitive_ref not found '{pref}'")

        gov = p.get("governance")
        if not isinstance(gov, dict):
            errors.append(f"{pid}: governance object required")
        else:
            lc = gov.get("lifecycle")
            if lc not in VALID_LIFECYCLES:
                errors.append(f"{pid}: invalid lifecycle '{lc}'")
            if not gov.get("source"):
                errors.append(f"{pid}: governance.source required")
            verified_in = gov.get("verified_in") or []
            if lc == "verified" and len(verified_in) < 1:
                errors.append(f"{pid}: lifecycle 'verified' requires at least 1 verified_in project")
            if lc == "canonical" and len(set(verified_in)) < 2:
                errors.append(f"{pid}: lifecycle 'canonical' requires at least 2 distinct verified_in projects")

    missing_cats = VALID_CATEGORIES - covered_cats
    if missing_cats:
        errors.append(f"categories without any pattern: {sorted(missing_cats)}")

    return errors


def query_patterns(
    data: dict[str, Any],
    *,
    category: str | None = None,
    stage: str | None = None,
    lifecycle: str | None = None,
    keyword: str | None = None,
    exclude: set[str] | None = None,
    include_deprecated: bool = False,
) -> list[dict[str, Any]]:
    results: list[dict[str, Any]] = []
    kw = keyword.lower() if keyword else None
    exclude = exclude or set()
    for p in data.get("patterns", []):
        if p["id"] in exclude:
            continue
        lc = p["governance"]["lifecycle"]
        if not include_deprecated and lc == "deprecated":
            continue
        if category and p["category"] != category:
            continue
        if stage and stage not in p["serves_stage"]:
            continue
        if lifecycle and lc != lifecycle:
            continue
        if kw:
            blob = json.dumps(p, ensure_ascii=False).lower()
            if kw not in blob:
                continue
        results.append(p)
    return results


def cooldown_penalty(use_count: int, last_used_at: str | None, now: datetime | None = None) -> float:
    """Recency-weighted cooldown penalty (decays exponentially with 45-day half-life)."""
    if use_count <= 0:
        return 0.0
    now = now or datetime.now(timezone.utc)
    last_dt = _parse_iso(last_used_at)
    if last_dt is None:
        recency = 1.0
    else:
        age_days = max(0.0, (now - last_dt).total_seconds() / 86400.0)
        recency = math.exp(-age_days * math.log(2) / COOLDOWN_HALF_LIFE_DAYS)
    # Base gentle count penalty + strong recency penalty that fades over time
    return min(use_count, 5) * 2.0 + min(use_count, 4) * 10.0 * recency


def _deterministic_jitter(item_id: str, seed: str) -> float:
    if not seed:
        return 0.0
    digest = hashlib.sha1(f"{seed}:{item_id}".encode("utf-8")).hexdigest()[:8]
    return (int(digest, 16) / 0xFFFFFFFF) * 6.0


def roll_patterns(
    matches: list[dict[str, Any]],
    count: int,
    usage: dict[str, dict[str, Any]],
    *,
    seed: str = "",
) -> list[dict[str, Any]]:
    """Select diverse candidates using lifecycle weight minus time-decayed cooldown + optional jitter."""
    now = datetime.now(timezone.utc)
    effective_seed = seed or datetime.now(timezone.utc).strftime("%Y-%m-%d")

    def score(p: dict[str, Any]) -> tuple[float, str]:
        lc_score = LIFECYCLE_WEIGHT.get(p["governance"]["lifecycle"], 0.0)
        u = usage.get(p["id"]) or {}
        pen = cooldown_penalty(int(u.get("use_count", 0)), u.get("last_used_at"), now)
        jitter = _deterministic_jitter(p["id"], effective_seed)
        return (lc_score - pen + jitter, p["id"])

    ranked = sorted(matches, key=lambda p: (-score(p)[0], score(p)[1]))
    chosen: list[dict[str, Any]] = []
    seen_cats: set[str] = set()
    for p in ranked:
        if len(chosen) >= count:
            break
        if p["category"] not in seen_cats:
            chosen.append(p)
            seen_cats.add(p["category"])
    for p in ranked:
        if len(chosen) >= count:
            break
        if p not in chosen:
            chosen.append(p)
    return chosen


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Validate, query, anti-convergence roll, and atomically update the Site Pattern Catalog."
    )
    parser.add_argument("--validate", action="store_true", help="Validate catalog.json against contract rules")
    parser.add_argument("--category", choices=sorted(VALID_CATEGORIES), help="Filter by pattern category")
    parser.add_argument("--stage", choices=sorted(VALID_STAGES), help="Filter by persuasion stage")
    parser.add_argument("--lifecycle", choices=sorted(VALID_LIFECYCLES), help="Filter by governance lifecycle")
    parser.add_argument("--keyword", help="Case-insensitive keyword search")
    parser.add_argument("--exclude", default="", help="Comma-separated pattern IDs to exclude")
    parser.add_argument("--roll", type=int, default=0, help="Return N anti-convergence candidates with time-decayed cooldown")
    parser.add_argument("--seed", default="", help="Optional jitter seed for reproducible roll (default: today's UTC date)")
    parser.add_argument("--use", metavar="PATTERN_ID", help="Record usage of a pattern ID in usage.json (atomic + locked)")
    parser.add_argument("--promote", metavar="PATTERN_ID", help="Promote pattern lifecycle (requires --to and --project)")
    parser.add_argument("--to", choices=["verified", "canonical"], help="Target lifecycle for --promote")
    parser.add_argument("--project", default="", help="Project name for --promote verified_in")
    parser.add_argument("--add-guard", metavar="PATTERN_ID", help="Append --avoid and/or --anti-slop guard to a pattern")
    parser.add_argument("--avoid", default="", help="Avoid-when rule for --add-guard")
    parser.add_argument("--anti-slop", default="", help="Anti-slop guard rule for --add-guard")
    parser.add_argument("--deprecate", metavar="PATTERN_ID", help="Deprecate a pattern (requires --reason)")
    parser.add_argument("--reason", default="", help="Deprecation reason for --deprecate")
    parser.add_argument("--json", action="store_true", help="Output results as JSON")
    args = parser.parse_args()

    try:
        if args.use:
            rec = record_pattern_usage(args.use)
            print(json.dumps(rec, ensure_ascii=False))
            return 0
        if args.promote:
            rec = promote_pattern(args.promote, to_lifecycle=args.to or "", project=args.project)
            print(json.dumps({"id": rec["id"], "governance": rec["governance"]}, ensure_ascii=False))
            return 0
        if args.add_guard:
            rec = add_pattern_guard(args.add_guard, avoid=args.avoid, anti_slop=args.anti_slop)
            print(json.dumps({"id": rec["id"], "avoid_when": rec["avoid_when"], "anti_slop_guard": rec["anti_slop_guard"]}, ensure_ascii=False))
            return 0
        if args.deprecate:
            rec = deprecate_pattern(args.deprecate, reason=args.reason)
            print(json.dumps({"id": rec["id"], "governance": rec["governance"]}, ensure_ascii=False))
            return 0
    except (KeyError, ValueError) as exc:
        print(f"ERROR: {exc}", file=sys.stderr)
        return 1

    data = load_catalog()
    errors = validate_catalog(data)

    if args.validate:
        if errors:
            print(f"FAIL: {len(errors)} error(s) in {CATALOG_PATH.name}", file=sys.stderr)
            for err in errors:
                print(f"  - {err}", file=sys.stderr)
            return 1
        counts: dict[str, int] = {}
        for p in data["patterns"]:
            counts[p["category"]] = counts.get(p["category"], 0) + 1
        print(f"OK: {len(data['patterns'])} patterns across {len(counts)} categories ({counts})")
        return 0

    if errors:
        print(f"WARN: catalog has {len(errors)} validation error(s); run --validate", file=sys.stderr)

    exclude = {x.strip() for x in args.exclude.split(",") if x.strip()}
    matches = query_patterns(
        data,
        category=args.category,
        stage=args.stage,
        lifecycle=args.lifecycle,
        keyword=args.keyword,
        exclude=exclude,
    )

    if args.roll > 0:
        matches = roll_patterns(matches, args.roll, load_usage(), seed=args.seed)

    if args.json:
        print(json.dumps(matches, indent=2, ensure_ascii=False))
        return 0

    for p in matches:
        stages = ",".join(p["serves_stage"])
        lc = p["governance"]["lifecycle"]
        pref = f" | Primitive: {p['primitive_ref']}" if p.get("primitive_ref") else ""
        print(f"[{p['category']}] {p['id']} ({lc}) — {p['name']} | Stages: {stages}{pref}")
        print(f"  Summary: {p['summary']}")
        print(f"  Avoid:   {'; '.join(p['avoid_when'])}")
    print(f"\nMatched {len(matches)} pattern(s).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
