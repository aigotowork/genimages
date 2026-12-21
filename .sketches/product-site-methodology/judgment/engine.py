#!/usr/bin/env python3
"""Deterministic engine for the Product Taste & Judgment System (zero external deps).

Capabilities:
- validate: checks schemas, 8-dimension weight sums (=100), and ledger referential integrity.
- compile-brief: blends 1..N page archetypes + user expectation contract + live ledgers into an
  executable brief for design, internal audit, or external teardown.
- check-verdict: enforces evidence-first (bans empty fluff), mediocrity-as-defect, hard-taboo veto,
  and computes exact archetype-weighted scores.
- propose / curate: self-maintaining ledger flywheel (Agent proposes -> human approves -> auto-linked).
- stats: reports coverage density across all archetypes and ledgers.
"""

from __future__ import annotations

import argparse
import fcntl
import json
import os
import re
import sys
import tempfile
from contextlib import contextmanager
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Iterator

JUDGMENT_DIR = Path(__file__).resolve().parent
ARCHETYPES_PATH = JUDGMENT_DIR / "archetypes.json"
PRESETS_PATH = JUDGMENT_DIR / "expectations" / "presets.json"
ANTI_PATTERNS_PATH = JUDGMENT_DIR / "ledgers" / "anti-patterns.json"
UPGRADE_PATTERNS_PATH = JUDGMENT_DIR / "ledgers" / "upgrade-patterns.json"
PROPOSALS_PATH = JUDGMENT_DIR / "ledgers" / "proposals.jsonl"
LOCK_PATH = JUDGMENT_DIR / "ledgers" / ".judgment.lock"

DIMENSIONS = ("D1", "D2", "D3", "D4", "D5", "D6", "D7", "D8")
ID_RE = re.compile(r"^(AP|UP)-[A-Z0-9-]+$")
SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")

VAGUE_FLUFF_PATTERNS: list[tuple[str, re.Pattern[str]]] = [
    ("vague-zh-modern", re.compile(r"(简洁现代|很有高级感|体验流畅|排版舒适|略显单调|整体不错|还可以优化|视觉美观|大气优雅)")),
    ("vague-en-fluff", re.compile(r"\b(clean and modern|looks great|very intuitive|user-friendly|sleek design|nice aesthetic|overall good)\b", re.I)),
]


def _now_iso() -> str:
    return datetime.now(timezone.utc).replace(microsecond=0).isoformat().replace("+00:00", "Z")


def _today() -> str:
    return date.today().isoformat()


@contextmanager
def _file_lock(lock_path: Path = LOCK_PATH) -> Iterator[None]:
    lock_path.parent.mkdir(parents=True, exist_ok=True)
    with lock_path.open("a+", encoding="utf-8") as fh:
        fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
        try:
            yield
        finally:
            fcntl.flock(fh.fileno(), fcntl.LOCK_UN)


def _atomic_write_text(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_name = tempfile.mkstemp(prefix=f".{path.name}.", dir=str(path.parent))
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(text)
            fh.flush()
            os.fsync(fh.fileno())
        os.replace(tmp_name, path)
    except Exception:
        try:
            os.unlink(tmp_name)
        except OSError:
            pass
        raise


def _load_json(path: Path) -> Any:
    return json.loads(path.read_text(encoding="utf-8"))


def _load_proposals(path: Path = PROPOSALS_PATH) -> list[dict[str, Any]]:
    if not path.exists():
        return []
    items: list[dict[str, Any]] = []
    for lineno, raw in enumerate(path.read_text(encoding="utf-8").splitlines(), start=1):
        line = raw.strip()
        if not line:
            continue
        try:
            items.append(json.loads(line))
        except json.JSONDecodeError as exc:
            raise ValueError(f"{path.name}:{lineno}: invalid JSON: {exc}") from exc
    return items


def _save_proposals(items: list[dict[str, Any]], path: Path = PROPOSALS_PATH) -> None:
    text = "".join(json.dumps(item, ensure_ascii=False) + "\n" for item in items)
    _atomic_write_text(path, text)


def score_to_band(score: int) -> str:
    if score < 60:
        return "broken"
    if score < 80:
        return "mediocre"
    return "crafted"


def load_bundle(base_dir: Path = JUDGMENT_DIR) -> dict[str, Any]:
    return {
        "archetypes_doc": _load_json(base_dir / "archetypes.json"),
        "presets_doc": _load_json(base_dir / "expectations" / "presets.json"),
        "anti_doc": _load_json(base_dir / "ledgers" / "anti-patterns.json"),
        "upgrade_doc": _load_json(base_dir / "ledgers" / "upgrade-patterns.json"),
        "proposals": _load_proposals(base_dir / "ledgers" / "proposals.jsonl"),
    }


def validate_all(base_dir: Path = JUDGMENT_DIR) -> tuple[list[str], dict[str, int]]:
    errors: list[str] = []
    try:
        bundle = load_bundle(base_dir)
    except Exception as exc:
        return [f"failed to load judgment bundle: {exc}"], {}

    arch_doc = bundle["archetypes_doc"]
    presets_doc = bundle["presets_doc"]
    anti_doc = bundle["anti_doc"]
    upgrade_doc = bundle["upgrade_doc"]
    proposals = bundle["proposals"]

    dims = [d.get("id") for d in arch_doc.get("dimensions", [])]
    if tuple(dims) != DIMENSIONS:
        errors.append(f"archetypes.json dimensions must match {DIMENSIONS}, got {dims}")

    anti_ids: set[str] = set()
    for entry in anti_doc.get("entries", []):
        eid = entry.get("id", "")
        if not eid.startswith("AP-") or not ID_RE.match(eid):
            errors.append(f"anti-patterns.json invalid id: {eid!r}")
        elif eid in anti_ids:
            errors.append(f"anti-patterns.json duplicate id: {eid}")
        anti_ids.add(eid)
        for d in entry.get("dimensions", []):
            if d not in DIMENSIONS:
                errors.append(f"{eid}: unknown dimension {d!r}")
        for field in ("observable_signal", "root_cause", "fix_direction"):
            if not str(entry.get(field, "")).strip():
                errors.append(f"{eid}: missing {field}")

    upgrade_ids: set[str] = set()
    for entry in upgrade_doc.get("entries", []):
        eid = entry.get("id", "")
        if not eid.startswith("UP-") or not ID_RE.match(eid):
            errors.append(f"upgrade-patterns.json invalid id: {eid!r}")
        elif eid in upgrade_ids:
            errors.append(f"upgrade-patterns.json duplicate id: {eid}")
        upgrade_ids.add(eid)
        for d in entry.get("dimensions", []):
            if d not in DIMENSIONS:
                errors.append(f"{eid}: unknown dimension {d!r}")
        for field in ("mediocre_default", "upgraded_expression", "why_better"):
            if not str(entry.get(field, "")).strip():
                errors.append(f"{eid}: missing {field}")

    arch_ids: set[str] = set()
    for arch in arch_doc.get("archetypes", []):
        aid = arch.get("id", "")
        if not SLUG_RE.match(aid):
            errors.append(f"archetype invalid id: {aid!r}")
        elif aid in arch_ids:
            errors.append(f"duplicate archetype id: {aid}")
        arch_ids.add(aid)

        weights = arch.get("weights") or {}
        missing = [d for d in DIMENSIONS if d not in weights]
        if missing:
            errors.append(f"archetype '{aid}' missing weights: {missing}")
        else:
            total = sum(int(weights[d]) for d in DIMENSIONS)
            if total != 100:
                errors.append(f"archetype '{aid}' weights sum to {total}, expected 100")
        for ap_id in arch.get("anti_pattern_ids", []):
            if ap_id not in anti_ids:
                errors.append(f"archetype '{aid}' references unknown anti-pattern '{ap_id}'")
        for up_id in arch.get("upgrade_pattern_ids", []):
            if up_id not in upgrade_ids:
                errors.append(f"archetype '{aid}' references unknown upgrade-pattern '{up_id}'")
        if not arch.get("benchmark_anchors"):
            errors.append(f"archetype '{aid}' must define at least 1 benchmark anchor")

    # Verify ledger archetype refs
    for kind_name, doc in (("anti-patterns", anti_doc), ("upgrade-patterns", upgrade_doc)):
        for entry in doc.get("entries", []):
            for aid in entry.get("archetypes", []):
                if aid != "*" and aid not in arch_ids:
                    errors.append(f"{kind_name} '{entry['id']}' references unknown archetype '{aid}'")

    preset_ids: set[str] = set()
    for preset in presets_doc.get("presets", []):
        pid = preset.get("id", "")
        if not SLUG_RE.match(pid):
            errors.append(f"expectation preset invalid id: {pid!r}")
        elif pid in preset_ids:
            errors.append(f"duplicate expectation preset id: {pid}")
        preset_ids.add(pid)
        if len(preset.get("must_have_signals", [])) < 2:
            errors.append(f"preset '{pid}' needs >=2 must_have_signals")
        if len(preset.get("hard_taboos", [])) < 1:
            errors.append(f"preset '{pid}' needs >=1 hard_taboos")

    prop_ids: set[str] = set()
    for prop in proposals:
        pid = prop.get("id", "")
        if not ID_RE.match(pid):
            errors.append(f"proposal invalid id: {pid!r}")
        if pid in prop_ids:
            errors.append(f"duplicate proposal id: {pid}")
        prop_ids.add(pid)

    counts = {
        "archetypes": len(arch_ids),
        "presets": len(preset_ids),
        "anti_patterns": len(anti_ids),
        "upgrade_patterns": len(upgrade_ids),
        "proposals_pending": sum(1 for p in proposals if p.get("status") == "proposed"),
    }
    return errors, counts


def blend_weights(archetypes: list[dict[str, Any]], ratios: list[float] | None = None) -> dict[str, int]:
    if not archetypes:
        raise ValueError("at least one archetype is required")
    if ratios is None:
        ratios = [1.0] * len(archetypes)
    if len(ratios) != len(archetypes):
        raise ValueError("ratios length must match archetypes length")
    total_ratio = sum(ratios)
    if total_ratio <= 0:
        raise ValueError("ratios sum must be positive")
    norm = [r / total_ratio for r in ratios]

    raw = {
        d: sum(arch["weights"][d] * w for arch, w in zip(archetypes, norm))
        for d in DIMENSIONS
    }
    floored = {d: int(raw[d]) for d in DIMENSIONS}
    remainder = 100 - sum(floored.values())
    # Largest remainder allocation for exact sum == 100
    order = sorted(DIMENSIONS, key=lambda d: (raw[d] - floored[d], raw[d]), reverse=True)
    for d in order[:remainder]:
        floored[d] += 1
    return floored


def resolve_expectation(spec: str | None, presets_doc: dict[str, Any]) -> dict[str, Any] | None:
    if not spec:
        return None
    for p in presets_doc.get("presets", []):
        if p["id"] == spec:
            return p
    candidate = Path(spec)
    if candidate.exists() and candidate.is_file():
        return _load_json(candidate)
    raise ValueError(f"unknown expectation preset or file: {spec}")


def compile_brief(
    archetype_ids: list[str],
    expectation_spec: str | None = None,
    mode: str = "audit",
    target: str = "<unspecified-target>",
    ratios: list[float] | None = None,
    base_dir: Path = JUDGMENT_DIR,
) -> dict[str, Any]:
    bundle = load_bundle(base_dir)
    arch_map = {a["id"]: a for a in bundle["archetypes_doc"]["archetypes"]}
    dim_map = {d["id"]: d for d in bundle["archetypes_doc"]["dimensions"]}
    anti_map = {e["id"]: e for e in bundle["anti_doc"]["entries"] if e.get("status") != "deprecated"}
    upgrade_map = {e["id"]: e for e in bundle["upgrade_doc"]["entries"] if e.get("status") != "deprecated"}

    selected: list[dict[str, Any]] = []
    for aid in archetype_ids:
        if aid not in arch_map:
            raise ValueError(f"unknown archetype '{aid}'. Available: {sorted(arch_map)}")
        selected.append(arch_map[aid])

    blended = blend_weights(selected, ratios)
    expectation = resolve_expectation(expectation_spec, bundle["presets_doc"])

    # Collect deduplicated anti-patterns and upgrade-patterns linked explicitly or via archetype tag
    sel_set = set(archetype_ids)
    ap_ids: list[str] = []
    up_ids: list[str] = []
    for arch in selected:
        for aid in arch.get("anti_pattern_ids", []):
            if aid in anti_map and aid not in ap_ids:
                ap_ids.append(aid)
        for uid in arch.get("upgrade_pattern_ids", []):
            if uid in upgrade_map and uid not in up_ids:
                up_ids.append(uid)
    for eid, entry in anti_map.items():
        if eid not in ap_ids and (set(entry.get("archetypes", [])) & sel_set):
            ap_ids.append(eid)
    for eid, entry in upgrade_map.items():
        if eid not in up_ids and (set(entry.get("archetypes", [])) & sel_set):
            up_ids.append(eid)

    benchmarks: list[dict[str, str]] = []
    seen_bm: set[str] = set()
    blind_spots: list[str] = []
    signatures: list[str] = []
    for arch in selected:
        for bm in arch.get("benchmark_anchors", []):
            if bm["name"] not in seen_bm:
                seen_bm.add(bm["name"])
                benchmarks.append(bm)
        for item in arch.get("blind_spots", []):
            if item not in blind_spots:
                blind_spots.append(item)
        for item in arch.get("signature_opportunities", []):
            if item not in signatures:
                signatures.append(item)

    return {
        "schema_version": 1,
        "compiled_at": _now_iso(),
        "mode": mode,
        "target": target,
        "archetypes": [{"id": a["id"], "name": a["name"], "density_target": a["density_target"], "primary_user_job": a["primary_user_job"]} for a in selected],
        "weights": [
            {"id": d, "name": dim_map[d]["name"], "en_name": dim_map[d]["en_name"], "layer": dim_map[d]["layer"], "weight": blended[d]}
            for d in DIMENSIONS
        ],
        "expectation": expectation,
        "benchmark_anchors": benchmarks,
        "signature_opportunities": signatures,
        "blind_spots": blind_spots,
        "anti_patterns": [anti_map[i] for i in ap_ids],
        "upgrade_patterns": [upgrade_map[i] for i in up_ids],
        "rules": {
            "bands": {"broken": "0-59", "mediocre": "60-79", "crafted": "80-95"},
            "mediocrity_is_defect": True,
            "evidence_first_zero_fluff": True,
            "quality_bar": expectation["quality_bar"] if expectation else 80,
        },
    }


def format_brief_markdown(brief: dict[str, Any]) -> str:
    arch_titles = " + ".join(f"{a['name']} (`{a['id']}`)" for a in brief["archetypes"])
    lines = [
        f"# 评判任务书（{brief['mode'].upper()}）· {brief['target']}",
        "",
        f"- **场景原型组合**：{arch_titles}",
        f"- **目标达标线（Quality Bar）**：`{brief['rules']['quality_bar']}` 分（`0–59` 断裂 / `60–79` 平庸即缺陷 / `80–95` 卓越）",
    ]
    if brief["expectation"]:
        exp = brief["expectation"]
        lines.append(f"- **用户期望契约**：{exp['name']}（极性 `{exp['polarity']}` · 动效 `{exp['motion_level']}` · 密度 `{exp['density_preference']}`）")
    lines.append("")

    lines.append("## 一、动态加权八维标尺（总权重 = 100）")
    lines.append("| 维度 | 层级 | 权重 | 重点关注 |")
    lines.append("|---|---|---:|---|")
    for w in sorted(brief["weights"], key=lambda x: x["weight"], reverse=True):
        lines.append(f"| **{w['id']} {w['name']}** | {w['layer']} | **{w['weight']}%** | {w['en_name']} |")
    lines.append("")

    if brief["expectation"]:
        exp = brief["expectation"]
        lines.append("## 二、用户审美与期望契约（硬条款）")
        lines.append(f"- **美学方向**：{exp['aesthetic_direction']}")
        lines.append(f"- **情绪气质**：{', '.join(exp['emotional_tone'])}")
        lines.append("- **必须可见信号（Must-Have）**：")
        for s in exp["must_have_signals"]:
            lines.append(f"  - [ ] {s}")
        lines.append("- **硬性禁忌（Hard Taboos · 命中即阻断）**：")
        for t in exp["hard_taboos"]:
            lines.append(f"  - [ ] 禁：{t}")
        lines.append("")

    lines.append("## 三、商业标杆锚点与高分机会")
    for bm in brief["benchmark_anchors"]:
        lines.append(f"- **标杆 · {bm['name']}**：{bm['why']}")
    lines.append("- **高分设计签名机会**：")
    for sig in brief["signature_opportunities"]:
        lines.append(f"  - {sig}")
    lines.append("")

    lines.append("## 四、本场景高频盲区与必查反模式（Anti-Patterns）")
    for bs in brief["blind_spots"]:
        lines.append(f"- 盲区：{bs}")
    for ap in brief["anti_patterns"]:
        lines.append(f"- **`{ap['id']}` {ap['title']}**：{ap['observable_signal']}")
    lines.append("")

    lines.append("## 五、表达升维清单（不要只找 Bug，指出哪里本可做得更高级）")
    for up in brief["upgrade_patterns"]:
        lines.append(f"- **`{up['id']}` {up['title']}**：平庸默认 `{up['mediocre_default']}` → 升维 `{up['upgraded_expression']}`")
    lines.append("")

    lines.append("## 六、输出与自维护要求")
    lines.append("1. 严格按 `judgment/schemas/verdict-schema.json` 输出裁决 JSON，每维必须附具体物理/结构证据，严禁空洞形容词。")
    lines.append("2. 任何得分 `60–79` 的维度必须在 `mediocrity_findings` 中显式写出平庸症状与对应升维方向。")
    lines.append("3. 若本次发现新的跨项目反模式或更高级表达方式，请写入 `ledger_proposals` 供人类 5 秒拍板沉淀。")
    return "\n".join(lines) + "\n"


def check_verdict(verdict_path: Path, base_dir: Path = JUDGMENT_DIR) -> tuple[bool, dict[str, Any]]:
    verdict = _load_json(verdict_path)
    bundle = load_bundle(base_dir)
    arch_map = {a["id"]: a for a in bundle["archetypes_doc"]["archetypes"]}

    errors: list[str] = []
    warnings: list[str] = []

    archetype_ids = verdict.get("archetypes") or []
    if not archetype_ids:
        errors.append("verdict must specify at least 1 archetype")
    selected = []
    for aid in archetype_ids:
        if aid not in arch_map:
            errors.append(f"unknown archetype in verdict: {aid}")
        else:
            selected.append(arch_map[aid])

    if not verdict.get("benchmark_refs"):
        errors.append("benchmark_refs must include at least 1 commercial benchmark anchor")

    dim_scores = verdict.get("dimension_scores") or []
    seen_dims: dict[str, dict[str, Any]] = {}
    for item in dim_scores:
        did = item.get("id")
        if did not in DIMENSIONS:
            errors.append(f"invalid dimension id: {did!r}")
            continue
        if did in seen_dims:
            errors.append(f"duplicate dimension score: {did}")
        seen_dims[did] = item
        sc = item.get("score")
        if not isinstance(sc, int) or not (0 <= sc <= 100):
            errors.append(f"{did}: score must be integer 0..100")
        else:
            expected_band = score_to_band(sc)
            if item.get("band") != expected_band:
                errors.append(f"{did}: score {sc} maps to band '{expected_band}', got '{item.get('band')}'")
        ev = str(item.get("evidence", "")).strip()
        if len(ev) < 12:
            errors.append(f"{did}: evidence too short (<12 chars); must cite concrete physical/structural facts")
        for rule_name, rx in VAGUE_FLUFF_PATTERNS:
            m = rx.search(ev)
            if m:
                errors.append(f"{did}: evidence contains banned vague fluff [{rule_name}]: '{m.group(0)}'")

    missing_dims = [d for d in DIMENSIONS if d not in seen_dims]
    if missing_dims:
        errors.append(f"missing dimension scores: {missing_dims}")

    # Mediocrity-as-defect enforcement
    mediocre_dims = {d for d, item in seen_dims.items() if isinstance(item.get("score"), int) and 60 <= item["score"] < 80}
    broken_dims = {d for d, item in seen_dims.items() if isinstance(item.get("score"), int) and item["score"] < 60}
    reported_mediocre = {m.get("dimension") for m in (verdict.get("mediocrity_findings") or [])}
    unexplained_mediocre = sorted(mediocre_dims - reported_mediocre)
    if unexplained_mediocre:
        errors.append(f"mediocrity-as-defect violation: dimensions {unexplained_mediocre} scored 60-79 but missing from mediocrity_findings")

    # Hard taboo enforcement
    taboo_failures = [
        c["clause"] for c in (verdict.get("expectation_checks") or [])
        if c.get("kind") == "hard_taboo" and c.get("passed") is False
    ]
    must_have_failures = [
        c["clause"] for c in (verdict.get("expectation_checks") or [])
        if c.get("kind") == "must_have" and c.get("passed") is False
    ]

    weighted_score = 0.0
    quality_bar = 80
    if selected and not missing_dims:
        weights = blend_weights(selected)
        weighted_score = round(sum(seen_dims[d]["score"] * weights[d] for d in DIMENSIONS) / 100.0, 2)
    exp_id = verdict.get("expectation_id")
    if exp_id:
        try:
            exp = resolve_expectation(exp_id, bundle["presets_doc"])
            if exp:
                quality_bar = int(exp.get("quality_bar", 80))
        except ValueError as exc:
            warnings.append(str(exc))

    if broken_dims or taboo_failures:
        status = "BLOCKED"
    elif weighted_score < quality_bar or mediocre_dims or must_have_failures:
        status = "NEEDS_UPGRADE"
    else:
        status = "CRAFTED_PASS"

    summary = {
        "valid": len(errors) == 0,
        "status": status,
        "weighted_score": weighted_score,
        "quality_bar": quality_bar,
        "broken_dimensions": sorted(broken_dims),
        "mediocre_dimensions": sorted(mediocre_dims),
        "hard_taboo_failures": taboo_failures,
        "must_have_failures": must_have_failures,
        "proposals_count": len(verdict.get("ledger_proposals") or []),
        "errors": errors,
        "warnings": warnings,
    }
    return len(errors) == 0, summary


def add_proposal(proposal: dict[str, Any], base_dir: Path = JUDGMENT_DIR) -> dict[str, Any]:
    pid = proposal["id"].strip().upper()
    kind = proposal["kind"]
    if kind == "anti-pattern" and not pid.startswith("AP-"):
        raise ValueError("anti-pattern id must start with 'AP-'")
    if kind == "upgrade-pattern" and not pid.startswith("UP-"):
        raise ValueError("upgrade-pattern id must start with 'UP-'")
    if not ID_RE.match(pid):
        raise ValueError(f"invalid proposal id: {pid}")

    with _file_lock(base_dir / "ledgers" / ".judgment.lock"):
        prop_path = base_dir / "ledgers" / "proposals.jsonl"
        items = _load_proposals(prop_path)
        for existing in items:
            if existing["id"] == pid:
                raise ValueError(f"proposal '{pid}' already exists (status={existing['status']})")
        record = {
            **proposal,
            "id": pid,
            "status": "proposed",
            "added_at": _today(),
            "proposed_at": _now_iso(),
        }
        items.append(record)
        _save_proposals(items, prop_path)
        return record


def curate_proposal(pid: str, action: str, reason: str = "", base_dir: Path = JUDGMENT_DIR) -> dict[str, Any]:
    pid = pid.strip().upper()
    with _file_lock(base_dir / "ledgers" / ".judgment.lock"):
        prop_path = base_dir / "ledgers" / "proposals.jsonl"
        items = _load_proposals(prop_path)
        target_item = next((p for p in items if p["id"] == pid), None)
        if not target_item:
            raise ValueError(f"proposal '{pid}' not found")
        if target_item["status"] != "proposed":
            raise ValueError(f"proposal '{pid}' already curated (status={target_item['status']})")

        if action == "reject":
            target_item["status"] = "rejected"
            target_item["curated_at"] = _now_iso()
            target_item["reject_reason"] = reason
            _save_proposals(items, prop_path)
            return target_item

        if action != "approve":
            raise ValueError(f"unknown action: {action}")

        kind = target_item["kind"]
        ledger_path = base_dir / "ledgers" / ("anti-patterns.json" if kind == "anti-pattern" else "upgrade-patterns.json")
        ledger_doc = _load_json(ledger_path)
        if any(e["id"] == pid for e in ledger_doc["entries"]):
            raise ValueError(f"ledger already contains '{pid}'")

        new_entry = {
            "id": pid,
            "title": target_item["title"],
            "archetypes": target_item["archetypes"],
            "dimensions": target_item["dimensions"],
            "severity_or_impact": target_item.get("severity_or_impact", "medium"),
            "status": "approved",
            "added_at": target_item.get("added_at", _today()),
            "source": target_item.get("source", "curated-proposal"),
        }
        if kind == "anti-pattern":
            new_entry["observable_signal"] = target_item["observable_signal"]
            new_entry["root_cause"] = target_item["root_cause"]
            new_entry["fix_direction"] = target_item["fix_direction"]
        else:
            new_entry["mediocre_default"] = target_item["mediocre_default"]
            new_entry["upgraded_expression"] = target_item["upgraded_expression"]
            new_entry["why_better"] = target_item["why_better"]
            if target_item.get("avoid_when"):
                new_entry["avoid_when"] = target_item["avoid_when"]

        ledger_doc["entries"].append(new_entry)
        _atomic_write_text(ledger_path, json.dumps(ledger_doc, ensure_ascii=False, indent=2) + "\n")

        # Auto-link into matching archetypes
        arch_path = base_dir / "archetypes.json"
        arch_doc = _load_json(arch_path)
        link_field = "anti_pattern_ids" if kind == "anti-pattern" else "upgrade_pattern_ids"
        target_archs = set(target_item["archetypes"])
        for arch in arch_doc["archetypes"]:
            if "*" in target_archs or arch["id"] in target_archs:
                if pid not in arch[link_field]:
                    arch[link_field].append(pid)
        _atomic_write_text(arch_path, json.dumps(arch_doc, ensure_ascii=False, indent=2) + "\n")

        target_item["status"] = "approved"
        target_item["curated_at"] = _now_iso()
        _save_proposals(items, prop_path)
        return new_entry


def main() -> int:
    parser = argparse.ArgumentParser(description="Product Taste & Judgment System Engine.")
    sub = parser.add_subparsers(dest="cmd", required=True)

    sub.add_parser("validate", help="Validate archetypes, expectation presets, ledgers, and proposals")
    sub.add_parser("stats", help="Show knowledge coverage density per archetype")

    cb = sub.add_parser("compile-brief", help="Compile a dynamic 3-layer judgment brief")
    cb.add_argument("--archetype", action="append", required=True, help="Archetype ID (repeatable for mixed pages)")
    cb.add_argument("--ratio", action="append", type=float, help="Optional blend ratio per --archetype")
    cb.add_argument("--expectation", default=None, help="Expectation preset ID or path to custom JSON")
    cb.add_argument("--mode", choices=("audit", "teardown", "design"), default="audit")
    cb.add_argument("--target", default="<unspecified-target>")
    cb.add_argument("--json", action="store_true", help="Output raw JSON instead of Markdown")

    cv = sub.add_parser("check-verdict", help="Validate a verdict JSON report against evidence & mediocrity gates")
    cv.add_argument("file", type=Path, help="Path to verdict JSON")

    pr = sub.add_parser("propose", help="Propose a new anti-pattern or upgrade-pattern for human curation")
    pr.add_argument("--kind", choices=("anti-pattern", "upgrade-pattern"), required=True)
    pr.add_argument("--id", required=True)
    pr.add_argument("--title", required=True)
    pr.add_argument("--archetypes", required=True, help="Comma-separated archetype IDs")
    pr.add_argument("--dimensions", default="D3,D8", help="Comma-separated D1..D8")
    pr.add_argument("--impact", choices=("high", "medium", "low"), default="high")
    pr.add_argument("--source", default="agent-audit")
    pr.add_argument("--signal", default="", help="For anti-pattern: observable_signal")
    pr.add_argument("--root-cause", default="", help="For anti-pattern: root_cause")
    pr.add_argument("--fix", default="", help="For anti-pattern: fix_direction")
    pr.add_argument("--mediocre", default="", help="For upgrade-pattern: mediocre_default")
    pr.add_argument("--upgraded", default="", help="For upgrade-pattern: upgraded_expression")
    pr.add_argument("--why", default="", help="For upgrade-pattern: why_better")
    pr.add_argument("--avoid-when", default="")

    cu = sub.add_parser("curate", help="Human 5-second curation of pending ledger proposals")
    cu.add_argument("--list", action="store_true", help="List pending proposals")
    cu.add_argument("--approve", default=None, help="Approve proposal ID into live ledger")
    cu.add_argument("--reject", default=None, help="Reject proposal ID")
    cu.add_argument("--reason", default="", help="Optional rejection reason")

    args = parser.parse_args()

    if args.cmd == "validate":
        errors, counts = validate_all()
        if errors:
            print(f"FAIL: {len(errors)} judgment system error(s)", file=sys.stderr)
            for e in errors:
                print(f"  - {e}", file=sys.stderr)
            return 1
        print(
            f"OK: judgment system ({counts['archetypes']} archetypes, "
            f"{counts['presets']} expectation presets, "
            f"{counts['anti_patterns']} anti-patterns, "
            f"{counts['upgrade_patterns']} upgrade-patterns, "
            f"{counts['proposals_pending']} pending proposals)"
        )
        return 0

    if args.cmd == "stats":
        bundle = load_bundle()
        print("Archetype Knowledge Density:")
        for a in bundle["archetypes_doc"]["archetypes"]:
            print(
                f"  - {a['id']:22s} | {a['name']:10s} | "
                f"AP={len(a['anti_pattern_ids']):2d} UP={len(a['upgrade_pattern_ids']):2d} "
                f"BM={len(a['benchmark_anchors'])} | density={a['density_target']}"
            )
        return 0

    if args.cmd == "compile-brief":
        brief = compile_brief(
            archetype_ids=args.archetype,
            expectation_spec=args.expectation,
            mode=args.mode,
            target=args.target,
            ratios=args.ratio,
        )
        if args.json:
            print(json.dumps(brief, ensure_ascii=False, indent=2))
        else:
            print(format_brief_markdown(brief), end="")
        return 0

    if args.cmd == "check-verdict":
        ok, summary = check_verdict(args.file)
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0 if ok else 1

    if args.cmd == "propose":
        payload: dict[str, Any] = {
            "kind": args.kind,
            "id": args.id,
            "title": args.title,
            "archetypes": [x.strip() for x in args.archetypes.split(",") if x.strip()],
            "dimensions": [x.strip() for x in args.dimensions.split(",") if x.strip()],
            "severity_or_impact": args.impact,
            "source": args.source,
        }
        if args.kind == "anti-pattern":
            payload["observable_signal"] = args.signal
            payload["root_cause"] = args.root_cause
            payload["fix_direction"] = args.fix
        else:
            payload["mediocre_default"] = args.mediocre
            payload["upgraded_expression"] = args.upgraded
            payload["why_better"] = args.why
            if args.avoid_when:
                payload["avoid_when"] = args.avoid_when
        rec = add_proposal(payload)
        print(f"PROPOSED: {rec['id']} ({rec['kind']}) -> awaiting human curation")
        return 0

    if args.cmd == "curate":
        if args.list:
            pending = [p for p in _load_proposals() if p.get("status") == "proposed"]
            if not pending:
                print("No pending proposals.")
                return 0
            for p in pending:
                print(f"  [{p['kind']}] {p['id']} — {p['title']} (archetypes={','.join(p['archetypes'])})")
            return 0
        if args.approve:
            entry = curate_proposal(args.approve, "approve")
            print(f"APPROVED: {entry['id']} promoted to ledger and linked to {entry['archetypes']}")
            return 0
        if args.reject:
            entry = curate_proposal(args.reject, "reject", reason=args.reason)
            print(f"REJECTED: {entry['id']}")
            return 0
        parser.error("curate requires --list, --approve, or --reject")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
