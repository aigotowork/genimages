"""Controlled 5-axis orthogonal style taxonomy with extensible local persistence."""

from __future__ import annotations

import json
from pathlib import Path
from typing import Any

DEFAULT_TAXONOMY: dict[str, list[str]] = {
    "lineage": [
        "industrial-hardware",
        "jazz-vinyl",
        "indie-cinema",
        "haute-perfumery",
        "wabi-sabi-print",
        "botanical-herbarium",
        "celestial-automaton",
        "swiss-poster",
        "risograph-zine",
        "bauhaus-pavilion",
        "architectural-blueprint",
        "editorial-monograph",
        "stained-glass-atelier",
        "tactile-chalkboard",
        "optical-instrument",
        "nordic-craft",
        "brutalist-kinetic",
        "archival-stationery",
        "minimal-standard",
    ],
    "medium": [
        "anodized-metal",
        "cotton-paper",
        "35mm-film",
        "washi-indigo",
        "wax-seal",
        "stained-glass",
        "chalk-slate",
        "risograph-ink",
        "brass-automaton",
        "vinyl-sleeve",
        "architectural-vellum",
        "porcelain-enamel",
        "terracotta-clay",
        "optical-glass",
        "linen-cloth",
        "phosphor-crt",
        "concrete-stone",
    ],
    "emotion": [
        "romantic",
        "poetic",
        "tactile-warm",
        "nocturnal-intimate",
        "playful-craft",
        "clinical-crisp",
        "bold-avant-garde",
        "serene-editorial",
        "technical-precision",
        "nostalgic-cinematic",
    ],
    "polarity": [
        "light-warm",
        "light-cool",
        "dark-warm",
        "dark-cool",
        "chromatic-bold",
    ],
    "topology": [
        "full-bleed-canvas",
        "editorial-folio",
        "card-matrix",
        "horizontal-bands",
        "constellation-graph",
        "hardware-console",
        "split-workbench",
        "book-spine-spread",
    ],
}

STANDARD_SAAS_TOPOLOGIES = frozenset({"split-workbench", "card-matrix"})


class TaxonomyStore:
    """Loads built-in 5-axis taxonomy merged with user-global/local extensions."""

    def __init__(self, paths: list[Path] | None = None) -> None:
        self.paths = list(paths or [])

    def load(self) -> dict[str, list[str]]:
        merged: dict[str, list[str]] = {axis: list(vals) for axis, vals in DEFAULT_TAXONOMY.items()}
        for path in self.paths:
            if not path.is_file():
                continue
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            if not isinstance(data, dict):
                continue
            for axis in merged:
                extra = data.get(axis)
                if isinstance(extra, list):
                    for term in extra:
                        t = str(term).strip().lower()
                        if t and t not in merged[axis]:
                            merged[axis].append(t)
        return merged

    def add_term(self, target_path: Path, axis: str, term: str) -> dict[str, list[str]]:
        axis_key = axis.strip().lower()
        if axis_key not in DEFAULT_TAXONOMY:
            raise ValueError(f"未知词表维度: {axis}（允许: {', '.join(DEFAULT_TAXONOMY)}）")
        clean_term = term.strip().lower()
        if not clean_term:
            raise ValueError("词条不能为空")
        existing: dict[str, list[str]] = {}
        if target_path.is_file():
            try:
                raw = json.loads(target_path.read_text(encoding="utf-8"))
                if isinstance(raw, dict):
                    existing = {k: list(v) for k, v in raw.items() if isinstance(v, list)}
            except (OSError, json.JSONDecodeError):
                existing = {}
        bucket = existing.setdefault(axis_key, [])
        if clean_term not in bucket:
            bucket.append(clean_term)
        target_path.parent.mkdir(parents=True, exist_ok=True)
        target_path.write_text(json.dumps(existing, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        if target_path not in self.paths:
            self.paths.append(target_path)
        return self.load()

    def to_dict(self) -> dict[str, Any]:
        return {"axes": self.load(), "standard_saas_topologies": sorted(STANDARD_SAAS_TOPOLOGIES)}
