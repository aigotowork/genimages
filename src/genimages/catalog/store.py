"""4-layer StyleCatalog knowledge graph with 5-axis orthogonal dispersion, cooldown, and synthesis."""

from __future__ import annotations

import hashlib
import io
import json
import os
import random
import re
import tarfile
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path, PurePosixPath
from typing import Any

from ..contracts.design_system import (
    ColorStrategy,
    CompositionPattern,
    ConceptWorld,
    CreativeRegister,
    DesignTokens,
    StyleFacets,
    SurfaceMode,
    VisualGrammar,
    WorldGovernance,
    WorldLifecycle,
    WorldSpecimens,
)
from ..contracts.review import WorldFeedbackStats, compute_world_feedback_weight
from ..contracts.token_export import CodeRecipe
from .builtin_catalog import BUILTIN_COMPOSITIONS, BUILTIN_WORLDS
from .families import BUILTIN_FAMILIES, StyleFamilyStore
from .taxonomy import STANDARD_SAAS_TOPOLOGIES, TaxonomyStore


def _portable_card_ref(raw_path: str, cards_dir: Path) -> str:
    """Convert a local cards/<file> absolute path into a portable relative cards/<file> reference."""
    val = str(raw_path or "").strip()
    if not val:
        return ""
    if val.startswith("cards/"):
        return val
    p = Path(val)
    if p.name and (cards_dir / p.name).is_file():
        return f"cards/{p.name}"
    return val


def _rewrite_world_card_paths(item: dict[str, Any], *, cards_dir: Path, mode: str) -> dict[str, Any]:
    """Rewrite world card image references for portable export (`export`) or local import (`import`)."""
    out = dict(item)
    def _conv(raw: Any) -> str:
        val = str(raw or "").strip()
        if not val:
            return ""
        if mode == "export":
            return _portable_card_ref(val, cards_dir)
        if val.startswith("cards/"):
            name = PurePosixPath(val).name
            if name:
                return str((cards_dir / name).resolve())
        return val

    for key in ("reference_image", "hero_image"):
        if out.get(key):
            out[key] = _conv(out[key])
    sp = out.get("specimens")
    if isinstance(sp, dict):
        sp_copy = dict(sp)
        for key in ("mood_card", "hero_sample"):
            if sp_copy.get(key):
                sp_copy[key] = _conv(sp_copy[key])
        out["specimens"] = sp_copy
    return out


BUILTIN_DATA_DIR = Path(__file__).resolve().parent / "data"


def default_global_catalog_dir() -> Path:
    override = os.environ.get("GENIMAGES_GLOBAL_CATALOG_DIR", "").strip()
    if override:
        return Path(override).expanduser().resolve()
    return (Path.home() / ".local" / "share" / "genimages" / "catalog").resolve()


def _infer_polarity(world: ConceptWorld) -> str:
    """Return normalized 5-bucket or 3-bucket polarity string from StyleFacets."""
    if world.facets and world.facets.polarity:
        return world.facets.polarity
    return "light-warm"


def _select_diverse(
    pool: list[ConceptWorld],
    count: int,
    *,
    usage_counts: dict[str, int] | None = None,
    feedback_weights: dict[str, float] | None = None,
    reserve_wildcard: bool = False,
) -> list[ConceptWorld]:
    """Greedy maximum-dispersion selection across 5 orthogonal axes + cooldown decay + win-rate preference."""
    if count <= 0 or not pool:
        return []
    usage = usage_counts or {}
    fb = feedback_weights if feedback_weights is not None else None
    remaining = list(pool)

    # Pick initial lead: incorporate win-rate feedback when enabled, otherwise lowest usage in top-4
    if fb is not None:
        first_idx = max(
            range(len(remaining)),
            key=lambda i: (
                round(fb.get(remaining[i].id, 0.0), 4),
                -min(usage.get(remaining[i].id, 0), 5),
                -i,
            ),
        )
    else:
        first_idx = min(range(min(len(remaining), 4)), key=lambda i: usage.get(remaining[i].id, 0))
    picked: list[ConceptWorld] = [remaining.pop(first_idx)]

    while remaining and len(picked) < count:
        used_lineages = {w.facets.lineage for w in picked}
        used_topologies = {w.facets.topology for w in picked}
        used_polarities = {w.facets.polarity for w in picked}
        used_broad_pols = {w.facets.polarity.split("-")[0] for w in picked}
        used_mediums = {m for w in picked for m in w.facets.medium}
        used_emotions = {e for w in picked for e in w.facets.emotion}
        used_sources = {w.source for w in picked}
        is_wildcard_slot = bool(reserve_wildcard and count >= 2 and len(picked) == count - 1)

        def _score(cand: ConceptWorld) -> tuple[Any, ...]:
            f = cand.facets
            broad = f.polarity.split("-")[0]
            new_mediums = sum(1 for m in f.medium if m not in used_mediums)
            new_emotions = sum(1 for e in f.emotion if e not in used_emotions)
            cooldown_penalty = -min(usage.get(cand.id, 0), 5)
            new_lineage = 1 if f.lineage not in used_lineages else 0
            new_topology = 1 if f.topology not in used_topologies else 0
            new_polarity = 1 if broad not in used_broad_pols else (1 if f.polarity not in used_polarities else 0)
            new_source = 1 if cand.source not in used_sources else 0
            if fb is not None and not is_wildcard_slot:
                pref_weight = round(fb.get(cand.id, 0.0), 4)
                return (
                    new_lineage,
                    new_topology,
                    new_polarity,
                    pref_weight,
                    new_mediums,
                    new_emotions,
                    new_source,
                    cooldown_penalty,
                )
            return (
                new_lineage,
                new_topology,
                new_polarity,
                new_mediums,
                new_emotions,
                new_source,
                cooldown_penalty,
            )

        best_idx = max(range(len(remaining)), key=lambda i: _score(remaining[i]))
        picked.append(remaining.pop(best_idx))
    return picked


@dataclass
class RollResult:
    """Output of an anti-convergence visual direction roll."""

    mode: SurfaceMode
    build_path: str
    seed_ref: str
    lead: ConceptWorld
    challengers: list[ConceptWorld] = field(default_factory=list)
    upstream_challengers: list[ConceptWorld] = field(default_factory=list)
    standing_exit: ConceptWorld | None = None
    composition: CompositionPattern | None = None
    source_used: str = "local"
    register: str = CreativeRegister.WIDE_SPECTRUM.value

    def select_divergent(self, count: int) -> list[ConceptWorld]:
        """Return up to `count` maximally divergent worlds across 5 orthogonal axes."""
        seen: set[str] = set()
        unique_pool: list[ConceptWorld] = []
        for w in [self.lead, *self.upstream_challengers, *self.challengers, *([self.standing_exit] if self.standing_exit else [])]:
            if w is not None and w.id not in seen:
                seen.add(w.id)
                unique_pool.append(w)
        return _select_diverse(unique_pool, max(1, int(count)))

    def to_dict(self) -> dict[str, Any]:
        all_candidates = [self.lead, *self.challengers, *self.upstream_challengers]
        return {
            "mode": self.mode.value,
            "build_path": self.build_path,
            "register": self.register,
            "seed_ref": self.seed_ref,
            "source_used": self.source_used,
            "lead": self.lead.to_dict(),
            "challengers": [w.to_dict() for w in self.challengers],
            "upstream_challengers": [w.to_dict() for w in self.upstream_challengers],
            "standing_exit": self.standing_exit.to_dict() if self.standing_exit else None,
            "composition": self.composition.to_dict() if self.composition else None,
            "style_variant_prompts": [
                f"{w.name}: {w.form}. {w.grammar.palette_material}"
                for w in all_candidates[:5]
            ],
        }


class StyleCatalogStore:
    """4-layer overlaid StyleCatalog: builtin -> upstream-cache -> user-global -> workspace-local."""

    def __init__(
        self,
        custom_dir: str | Path | None = None,
        *,
        global_dir: str | Path | None = None,
        include_global: bool = True,
    ) -> None:
        env_dir = os.environ.get("GENIMAGES_CATALOG_DIR", "").strip()
        if custom_dir is not None:
            self.custom_dir: Path | None = Path(custom_dir).expanduser().resolve()
        elif env_dir:
            self.custom_dir = Path(env_dir).expanduser().resolve()
        else:
            self.custom_dir = None

        if global_dir is not None:
            self.global_dir: Path | None = Path(global_dir).expanduser().resolve()
        elif include_global:
            self.global_dir = default_global_catalog_dir()
        else:
            self.global_dir = None

    @property
    def upstream_cache_dir(self) -> Path | None:
        if self.global_dir is not None:
            return self.global_dir / "upstream"
        if self.custom_dir is not None:
            return self.custom_dir / "upstream"
        return None

    def card_search_dirs(self) -> list[Path]:
        dirs: list[Path] = []
        for base in (self.custom_dir, self.global_dir):
            if base is not None:
                for sub in (base / "cards", base / "upstream" / "cards"):
                    if sub not in dirs:
                        dirs.append(sub)
        return dirs

    def taxonomy_store(self) -> TaxonomyStore:
        paths: list[Path] = []
        if self.global_dir is not None:
            paths.append(self.global_dir / "taxonomy.json")
        if self.custom_dir is not None:
            paths.append(self.custom_dir / "taxonomy.json")
        return TaxonomyStore(paths)

    def family_store(self) -> StyleFamilyStore:
        return StyleFamilyStore(global_dir=self.global_dir, custom_dir=self.custom_dir)

    def build_family_tree(self, *, include_deprecated: bool = False) -> list[dict[str, Any]]:
        worlds = self.load_worlds(include_deprecated=include_deprecated)
        return self.family_store().build_family_tree(worlds)

    def compute_gaps(self, *, pending_review_artifacts: int = 0, workspace_dir: str = "") -> dict[str, Any]:
        """Compute StyleFamily specimen gaps and Family x Scene coverage matrix."""
        tree = self.build_family_tree(include_deprecated=False)
        surface_mode_vals = {m.value for m in SurfaceMode}
        domain_scenes: set[str] = set()
        mode_scenes: set[str] = set()
        for fam in tree:
            for w in fam.get("worlds") or []:
                sd = str(w.get("scene_domain") or "").strip().lower()
                if sd:
                    domain_scenes.add(sd)
                else:
                    for m in w.get("modes") or []:
                        ms = str(m).strip().lower()
                        if ms in surface_mode_vals:
                            mode_scenes.add(ms)
        scenes = sorted(domain_scenes) + [m for m in ("persuade", "experience", "operate", "read") if m in mode_scenes]
        if not scenes:
            scenes = ["persuade", "experience", "operate", "read"]

        families_without_specimen: list[dict[str, Any]] = []
        matrix: list[dict[str, Any]] = []
        total_worlds = 0
        with_specimen = 0

        for fam in tree:
            worlds = fam.get("worlds") or []
            total_worlds += len(worlds)
            hero = str(fam.get("hero_specimen") or "").strip()
            has_spec = bool(hero)
            if has_spec:
                with_specimen += 1
            else:
                families_without_specimen.append(
                    {
                        "id": fam["id"],
                        "name": fam["name"],
                        "lineage": fam["lineage"],
                        "world_count": len(worlds),
                    }
                )
            cells: dict[str, dict[str, Any]] = {s: {"count": 0, "world_ids": []} for s in scenes}
            for w in worlds:
                wid = str(w.get("id") or "")
                sd = str(w.get("scene_domain") or "").strip().lower()
                targets = [sd] if sd else [str(m).strip().lower() for m in (w.get("modes") or [])]
                for t in targets:
                    if t in cells and wid and wid not in cells[t]["world_ids"]:
                        cells[t]["world_ids"].append(wid)
                        cells[t]["count"] = len(cells[t]["world_ids"])
            matrix.append(
                {
                    "family_id": fam["id"],
                    "family_name": fam["name"],
                    "lineage": fam["lineage"],
                    "has_specimen": has_spec,
                    "hero_specimen": hero,
                    "world_count": len(worlds),
                    "cells": cells,
                }
            )

        dir_flag = f" --dir {workspace_dir}" if workspace_dir else ""
        recommended_actions: list[dict[str, Any]] = []
        if pending_review_artifacts > 0:
            recommended_actions.append(
                {
                    "type": "review_pending_annotations",
                    "command": f"genimages annotate pending --limit 20{dir_flag}",
                    "reason": f"有 {pending_review_artifacts} 张产物仍停留在 auto-pixel，待 Agent 原生看图写回 agent-reviewed 解读",
                }
            )
        for missing in families_without_specimen[:5]:
            recommended_actions.append(
                {
                    "type": "explore_missing_specimen",
                    "family_id": missing["id"],
                    "command": f"genimages catalog list --lineage {missing['lineage']}{dir_flag} && genimages design explore --group <g> --no-refs --image-size 4K{dir_flag}",
                    "reason": f"基础风格家族 {missing['name']} 尚缺 4K 视觉标本",
                }
            )

        return {
            "summary": {
                "total_families": len(tree),
                "families_with_specimen": with_specimen,
                "families_without_specimen_count": len(families_without_specimen),
                "total_worlds": total_worlds,
                "pending_review_artifacts": int(pending_review_artifacts),
            },
            "scenes": scenes,
            "families_without_specimen": families_without_specimen,
            "matrix": matrix,
            "recommended_actions": recommended_actions,
        }

    def ingest_reference(
        self,
        image_path: str | Path,
        spec: dict[str, Any],
        *,
        scope: str = "global",
    ) -> dict[str, Any]:
        """Deterministically ingest an external design/photo reference analyzed by an external Agent."""
        from PIL import Image
        from ..annotation.annotator import extract_observed_palette
        from ..contracts.design_system import infer_style_facets

        src_img = Path(image_path).expanduser().resolve()
        if not src_img.is_file():
            raise FileNotFoundError(f"参考图文件不存在：{src_img}")

        payload = dict(spec)
        wid = str(payload.get("id") or "").strip().lower()
        if not wid:
            raise ValueError("ingest spec 必须提供 id（lowercase slug）")
        if not str(payload.get("name") or "").strip():
            raise ValueError("ingest spec 必须提供 name")
        if not str(payload.get("form") or "").strip():
            raise ValueError("ingest spec 必须提供 form（视觉形态描述）")
        if "scene_domain" in payload and payload["scene_domain"] is not None and not isinstance(payload["scene_domain"], str):
            raise ValueError("scene_domain 必须为单个细分场景 slug 字符串（如 wedding-seating），多页面模式请使用 modes 数组")

        observed = extract_observed_palette(src_img)

        # Copy/transcode self-contained WebP mood card into catalog cards/
        target_base = (self.global_dir or default_global_catalog_dir()) if scope == "global" else self.custom_dir
        if target_base is None:
            raise ValueError("未配置 Catalog 存储目录")
        cards_dir = target_base / "cards"
        cards_dir.mkdir(parents=True, exist_ok=True)
        card_path = (cards_dir / f"ingest-{wid}.webp").resolve()
        with Image.open(src_img) as im:
            rgb = im.convert("RGB")
            rgb.thumbnail((1600, 1600), Image.Resampling.LANCZOS)
            rgb.save(card_path, format="WEBP", quality=88, method=4)

        # Fill missing tokens.colors from objective pixel palette
        tokens_raw = dict(payload.get("tokens") or {})
        colors_raw = dict(tokens_raw.get("colors") or {})
        if not colors_raw and observed.dominant_hex:
            keys = ("bg", "surface", "accent", "ink", "muted")
            for k, hx in zip(keys, observed.dominant_hex):
                colors_raw[k] = hx
            tokens_raw["colors"] = colors_raw
            payload["tokens"] = tokens_raw

        # Infer missing 5-axis facets & anchor polarity from pixels if unspecified
        facets_raw = dict(payload.get("facets") or {})
        grammar_raw = payload.get("grammar") or {}
        inferred = infer_style_facets(
            world_id=wid,
            form=str(payload.get("form") or ""),
            palette_material=str(grammar_raw.get("palette_material") or ""),
            topology_navigation=str(grammar_raw.get("topology_navigation") or ""),
            tags=[str(t) for t in (payload.get("tags") or [])],
            bg_hex=observed.dominant_hex[0] if observed.dominant_hex else "",
        )
        facets_raw.setdefault("lineage", inferred.lineage)
        facets_raw.setdefault("medium", list(inferred.medium))
        facets_raw.setdefault("emotion", list(inferred.emotion))
        facets_raw.setdefault("polarity", observed.observed_polarity)
        facets_raw.setdefault("topology", inferred.topology)
        payload["facets"] = facets_raw

        payload.setdefault("modes", [SurfaceMode.EXPERIENCE.value])
        payload.setdefault("family_id", facets_raw["lineage"])
        payload["reference_image"] = str(card_path)
        payload["hero_image"] = str(card_path)
        # Hard rule (ADR-007 D-2): ingested external references are mood specimens only, never explore refs
        payload["specimens"] = {
            "mood_card": str(card_path),
            "hero_sample": str(card_path),
            "allow_as_explore_ref": False,
        }
        gov_raw = dict(payload.get("governance") or {})
        gov_raw.setdefault("lifecycle", WorldLifecycle.VERIFIED.value)
        payload["governance"] = gov_raw

        world = ConceptWorld.from_dict(payload)
        similar = self.find_similar_worlds(world)
        saved = self.add_world(world, scope="global" if scope == "global" else "local")
        return {
            "saved_to": str(saved),
            "card_path": str(card_path),
            "world": world.to_dict(),
            "similar_worlds": similar,
            "observed_palette": observed.to_dict(),
        }

    def _usage_file(self) -> Path | None:
        base = self.global_dir or self.custom_dir
        return (base / "usage.json") if base is not None else None

    def _load_usage(self) -> dict[str, dict[str, Any]]:
        uf = self._usage_file()
        if uf is None or not uf.is_file():
            return {}
        try:
            raw = json.loads(uf.read_text(encoding="utf-8"))
            return raw if isinstance(raw, dict) else {}
        except (OSError, json.JSONDecodeError):
            return {}

    def _save_usage(self, data: dict[str, dict[str, Any]]) -> None:
        uf = self._usage_file()
        if uf is None:
            return
        try:
            uf.parent.mkdir(parents=True, exist_ok=True)
            uf.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
        except OSError:
            pass

    def record_usage(self, world_ids: list[str], *, win: bool = False) -> None:
        if not world_ids:
            return
        usage = self._load_usage()
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        for wid in world_ids:
            if not wid:
                continue
            entry = usage.get(wid) if isinstance(usage.get(wid), dict) else {}
            entry["use_count"] = int(entry.get("use_count", 0) or 0) + 1
            if win:
                entry["win_count"] = int(entry.get("win_count", 0) or 0) + 1
            entry["last_used_at"] = now
            usage[wid] = entry
        self._save_usage(usage)

    def record_feedback(
        self,
        world_id: str,
        *,
        decision: str | None = None,
        score: int | None = None,
        reasons: list[str] | None = None,
    ) -> None:
        wid = (world_id or "").strip()
        if not wid:
            return
        usage = self._load_usage()
        entry = usage.get(wid) if isinstance(usage.get(wid), dict) else {}
        if decision:
            dec = str(decision).strip().lower()
            if dec == "adopt":
                entry["win_count"] = int(entry.get("win_count", 0) or 0) + 1
            elif dec == "reject":
                entry["reject_count"] = int(entry.get("reject_count", 0) or 0) + 1
            elif dec == "revise":
                entry["revise_count"] = int(entry.get("revise_count", 0) or 0) + 1
        if score is not None:
            sc = int(score)
            if 1 <= sc <= 5:
                entry["score_sum"] = int(entry.get("score_sum", 0) or 0) + sc
                entry["score_count"] = int(entry.get("score_count", 0) or 0) + 1
        if reasons:
            prev = list(entry.get("recent_reasons") or [])
            merged: list[str] = []
            for r in [*reasons, *prev]:
                rs = str(r).strip().lower()
                if rs and rs not in merged:
                    merged.append(rs)
            entry["recent_reasons"] = merged[:8]
        entry["last_feedback_at"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
        usage[wid] = entry
        self._save_usage(usage)

    @staticmethod
    def _load_worlds_from_file(worlds_file: Path, *, default_source: str) -> list[ConceptWorld]:
        if not worlds_file.is_file():
            return []
        try:
            data = json.loads(worlds_file.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            return []
        entries = data.get("worlds", data) if isinstance(data, dict) else data
        out: list[ConceptWorld] = []
        if isinstance(entries, list):
            for raw in entries:
                if isinstance(raw, dict):
                    item = dict(raw)
                    item.setdefault("source", default_source)
                    try:
                        out.append(ConceptWorld.from_dict(item))
                    except ValueError:
                        continue
        return out

    def load_worlds(self, *, include_deprecated: bool = False) -> list[ConceptWorld]:
        by_id: dict[str, ConceptWorld] = {}
        # Layer 1: built-in (core + curated metadata pack)
        for raw in BUILTIN_WORLDS:
            item = dict(raw)
            item["source"] = "builtin"
            w = ConceptWorld.from_dict(item)
            by_id[w.id] = w
        for w in self._load_worlds_from_file(BUILTIN_DATA_DIR / "curated_worlds.json", default_source="builtin"):
            w.source = "builtin"
            by_id[w.id] = w
        # Layer 2: upstream-cache
        if self.upstream_cache_dir is not None:
            for w in self._load_worlds_from_file(self.upstream_cache_dir / "worlds.json", default_source="upstream-cache"):
                by_id[w.id] = w
        # Layer 3: user-global
        if self.global_dir is not None:
            for w in self._load_worlds_from_file(self.global_dir / "worlds.json", default_source="user-global"):
                w.source = "user-global"
                by_id[w.id] = w
        # Layer 4: workspace-local
        if self.custom_dir is not None:
            for w in self._load_worlds_from_file(self.custom_dir / "worlds.json", default_source="local"):
                w.source = "local"
                by_id[w.id] = w

        usage = self._load_usage()
        worlds: list[ConceptWorld] = []
        for w in by_id.values():
            if not include_deprecated and w.governance.lifecycle == WorldLifecycle.DEPRECATED:
                continue
            u = usage.get(w.id)
            if isinstance(u, dict):
                w.governance.use_count = max(w.governance.use_count, int(u.get("use_count", 0) or 0))
                w.governance.win_count = max(w.governance.win_count, int(u.get("win_count", 0) or 0))
                if u.get("last_used_at"):
                    w.governance.last_used_at = str(u["last_used_at"])
            worlds.append(w)
        return worlds

    def filter_worlds(
        self,
        *,
        mode: SurfaceMode | str | None = None,
        lineage: str | None = None,
        emotion: str | None = None,
        polarity: str | None = None,
        topology: str | None = None,
        lifecycle: str | None = None,
        q: str | None = None,
        include_deprecated: bool = False,
    ) -> list[ConceptWorld]:
        worlds = self.load_worlds(include_deprecated=include_deprecated or bool(lifecycle == "deprecated"))
        if mode:
            sm = mode if isinstance(mode, SurfaceMode) else SurfaceMode(str(mode).strip().lower())
            worlds = [w for w in worlds if sm in w.modes]
        if lineage:
            lin = lineage.strip().lower()
            worlds = [w for w in worlds if w.facets.lineage == lin]
        if emotion:
            emo = emotion.strip().lower()
            worlds = [w for w in worlds if emo in w.facets.emotion]
        if polarity:
            pol = polarity.strip().lower()
            worlds = [w for w in worlds if w.facets.polarity == pol or w.facets.polarity.startswith(pol)]
        if topology:
            top = topology.strip().lower()
            worlds = [w for w in worlds if w.facets.topology == top]
        if lifecycle:
            lc = lifecycle.strip().lower()
            worlds = [w for w in worlds if w.governance.lifecycle.value == lc]
        if q:
            needle = q.strip().lower()
            worlds = [
                w for w in worlds
                if needle in f"{w.id} {w.name} {w.form} {' '.join(w.tags)} {w.facets.lineage} {' '.join(w.facets.medium)} {' '.join(w.facets.emotion)}".lower()
            ]
        return worlds

    def load_compositions(self) -> list[CompositionPattern]:
        by_id: dict[str, CompositionPattern] = {}
        for raw in BUILTIN_COMPOSITIONS:
            c = CompositionPattern.from_dict(raw)
            by_id[c.id] = c
        for base in (self.global_dir, self.custom_dir):
            if base and base.is_dir():
                comp_file = base / "compositions.json"
                if comp_file.is_file():
                    try:
                        data = json.loads(comp_file.read_text(encoding="utf-8"))
                    except (OSError, json.JSONDecodeError):
                        continue
                    entries = data.get("compositions", data) if isinstance(data, dict) else data
                    if isinstance(entries, list):
                        for raw in entries:
                            if isinstance(raw, dict):
                                c = CompositionPattern.from_dict(raw)
                                by_id[c.id] = c
        return list(by_id.values())

    def find_similar_worlds(self, world: ConceptWorld) -> list[str]:
        """Return IDs of existing worlds sharing identical (lineage, polarity, topology) signature."""
        sig = (world.facets.lineage, world.facets.polarity, world.facets.topology)
        return [
            w.id
            for w in self.load_worlds()
            if w.id != world.id and (w.facets.lineage, w.facets.polarity, w.facets.topology) == sig
        ]

    def add_world(self, world: ConceptWorld, *, scope: str = "local") -> Path:
        world.validate()
        if scope == "global":
            target_dir = self.global_dir or default_global_catalog_dir()
            world.source = "user-global"
        else:
            target_dir = self.custom_dir
            if target_dir is None:
                raise ValueError("未配置 custom_dir，无法写入本地工作区视觉世界")
            world.source = "local"
        target_dir.mkdir(parents=True, exist_ok=True)
        worlds_file = target_dir / "worlds.json"
        existing: list[dict[str, Any]] = []
        if worlds_file.is_file():
            try:
                raw = json.loads(worlds_file.read_text(encoding="utf-8"))
                items = raw.get("worlds", raw) if isinstance(raw, dict) else raw
                if isinstance(items, list):
                    existing = [item for item in items if isinstance(item, dict) and item.get("id") != world.id]
            except (OSError, json.JSONDecodeError):
                existing = []
        existing.append(world.to_dict())
        worlds_file.write_text(
            json.dumps({"schema_version": "2.0", "worlds": existing}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return worlds_file

    def load_recipes(
        self,
        *,
        family_id: str = "",
        world_id: str = "",
    ) -> list[CodeRecipe]:
        """Load verified CodeRecipes merged across builtin, user-global, and workspace-local layers."""
        by_id: dict[str, CodeRecipe] = {}
        recipe_files: list[Path] = [BUILTIN_DATA_DIR / "curated_recipes.json"]
        for base in (self.global_dir, self.custom_dir):
            if base is not None:
                recipe_files.append(base / "recipes.json")
        for rfile in recipe_files:
            if not rfile.is_file():
                continue
            try:
                raw = json.loads(rfile.read_text(encoding="utf-8"))
            except (OSError, json.JSONDecodeError):
                continue
            entries = raw.get("recipes", raw) if isinstance(raw, dict) else raw
            if isinstance(entries, list):
                for item in entries:
                    if isinstance(item, dict):
                        try:
                            rec = CodeRecipe.from_dict(item)
                            by_id[rec.id] = rec
                        except ValueError:
                            continue
        recipes = list(by_id.values())
        fam = family_id.strip().lower()
        wid = world_id.strip().lower()
        if fam:
            recipes = [r for r in recipes if r.family_id == fam]
        if wid:
            recipes = [r for r in recipes if r.world_id == wid]
        return recipes

    def add_recipe(self, recipe: CodeRecipe, *, scope: str = "global") -> Path:
        """Persist a verified CodeRecipe (requires probe_hard_defects == 0) to global or workspace catalog."""
        recipe.validate()
        target_dir = self._resolve_scope_dir(scope)
        target_dir.mkdir(parents=True, exist_ok=True)
        recipes_file = target_dir / "recipes.json"
        existing: list[dict[str, Any]] = []
        if recipes_file.is_file():
            try:
                raw = json.loads(recipes_file.read_text(encoding="utf-8"))
                items = raw.get("recipes", raw) if isinstance(raw, dict) else raw
                if isinstance(items, list):
                    existing = [
                        item for item in items if isinstance(item, dict) and item.get("id") != recipe.id
                    ]
            except (OSError, json.JSONDecodeError):
                existing = []
        existing.append(recipe.to_dict())
        recipes_file.write_text(
            json.dumps({"schema_version": "1.0", "recipes": existing}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return recipes_file

    def roll(
        self,
        mode: SurfaceMode | str,
        *,
        seed: str | None = None,
        challenger_count: int = 1,
        source: str = "local",
        register: CreativeRegister | str = CreativeRegister.WIDE_SPECTRUM,
        emotions: list[str] | None = None,
        product_md: str = "",
        fetch_cards: bool = True,
    ) -> RollResult:
        """Deal non-convergent directions governed by CreativeRegister and 5-axis dispersion."""
        surface_mode = mode if isinstance(mode, SurfaceMode) else SurfaceMode(str(mode).strip().lower())
        reg = register if isinstance(register, CreativeRegister) else CreativeRegister(str(register).strip().lower())
        worlds = self.load_worlds()
        matching = [w for w in worlds if surface_mode in w.modes]
        non_exit = [w for w in matching if not w.standing_exit]
        exits = [w for w in matching if w.standing_exit]
        if not non_exit:
            non_exit = [w for w in worlds if not w.standing_exit]
        if not non_exit:
            raise ValueError("StyleCatalog 中没有可用的非保底视觉世界")

        # Register-specific pool shaping
        if reg == CreativeRegister.GROUNDED:
            grounded_pool = [
                w for w in non_exit
                if w.governance.lifecycle in {WorldLifecycle.VERIFIED, WorldLifecycle.CANONICAL}
            ]
            if grounded_pool:
                non_exit = grounded_pool
        elif reg == CreativeRegister.MOONSHOT:
            non_saas = [w for w in non_exit if w.facets.topology not in STANDARD_SAAS_TOPOLOGIES]
            if len(non_saas) >= 2:
                non_exit = non_saas

        # Optional emotion anchoring (prefer emotion-matching worlds first, keep rest as fallback)
        wanted_emotions = {e.strip().lower() for e in (emotions or []) if e.strip()}
        if wanted_emotions:
            emo_match = [w for w in non_exit if wanted_emotions.intersection(w.facets.emotion)]
            emo_rest = [w for w in non_exit if w not in emo_match]
            non_exit = emo_match + emo_rest

        seed_source = seed if seed is not None else os.urandom(8).hex()
        seed_hash = hashlib.sha256(f"{surface_mode.value}:{reg.value}:{seed_source}".encode("utf-8")).hexdigest()[:16]
        rng = random.Random(int(seed_hash, 16))

        if wanted_emotions:
            emo_n = sum(1 for w in non_exit if wanted_emotions.intersection(w.facets.emotion))
            head = list(non_exit[:emo_n])
            tail = list(non_exit[emo_n:])
            rng.shuffle(head)
            rng.shuffle(tail)
            pool = head + tail
        else:
            pool = list(non_exit)
            rng.shuffle(pool)

        usage_counts = {w.id: w.governance.use_count for w in worlds}
        if reg == CreativeRegister.MOONSHOT:
            feedback_weights = None
            reserve_wildcard = False
        else:
            usage_raw = self._load_usage()
            computed = {
                w.id: compute_world_feedback_weight(WorldFeedbackStats.from_usage_entry(usage_raw.get(w.id)))
                for w in worlds
            }
            feedback_weights = computed if any(v != 0.0 for v in computed.values()) else None
            reserve_wildcard = True
        diverse = _select_diverse(
            pool,
            1 + max(0, challenger_count),
            usage_counts=usage_counts,
            feedback_weights=feedback_weights,
            reserve_wildcard=reserve_wildcard,
        )
        lead = diverse[0]
        challengers = diverse[1:]
        standing_exit = exits[0] if exits else None

        comps = [c for c in self.load_compositions() if c.surface == surface_mode]
        composition = rng.choice(comps) if comps else None

        upstream_challengers: list[ConceptWorld] = []
        source_used = "local"
        req_source = str(source or "local").strip().lower()
        if req_source in {"hybrid", "upstream"}:
            from ..engines.impeccable_adapter import ImpeccableAdapter

            cache_dir = (self.upstream_cache_dir / "cards") if self.upstream_cache_dir else ((self.custom_dir / "cards") if self.custom_dir else None)
            adapter = ImpeccableAdapter()
            up = adapter.roll_upstream_concepts(
                surface_mode.value,
                product_md=product_md,
                seed=seed,
                cache_dir=cache_dir,
                fetch_cards=fetch_cards,
            )
            if up and up.get("challengers"):
                for raw in up["challengers"]:
                    try:
                        cw = ConceptWorld.from_dict(raw)
                        if reg == CreativeRegister.MOONSHOT and cw.facets.topology in STANDARD_SAAS_TOPOLOGIES:
                            continue
                        upstream_challengers.append(cw)
                    except ValueError:
                        continue
                if upstream_challengers:
                    source_used = "upstream" if req_source == "upstream" else "hybrid"
                    if up.get("seed_key"):
                        seed_hash = str(up["seed_key"])[:16]
                    if req_source == "upstream":
                        lead = upstream_challengers[0]
                        challengers = upstream_challengers[1 : 1 + max(0, challenger_count)]
                        upstream_challengers = upstream_challengers[1 + max(0, challenger_count) :]

        return RollResult(
            mode=surface_mode,
            build_path=surface_mode.default_build_path,
            seed_ref=f"seed:{seed_hash}",
            lead=lead,
            challengers=challengers,
            upstream_challengers=upstream_challengers,
            standing_exit=standing_exit,
            composition=composition,
            source_used=source_used,
            register=reg.value,
        )

    def synthesize(
        self,
        mode: SurfaceMode | str,
        *,
        count: int = 5,
        register: CreativeRegister | str = CreativeRegister.WIDE_SPECTRUM,
        emotions: list[str] | None = None,
        seed: str | None = None,
    ) -> list[ConceptWorld]:
        """Combinatorially synthesize original ConceptWorlds by crossing medium x topology x spark."""
        surface_mode = mode if isinstance(mode, SurfaceMode) else SurfaceMode(str(mode).strip().lower())
        reg = register if isinstance(register, CreativeRegister) else CreativeRegister(str(register).strip().lower())
        worlds = [w for w in self.load_worlds() if not w.standing_exit]
        if len(worlds) < 3:
            raise ValueError("需要至少 3 个视觉世界才能执行跨轴杂交合成")

        seed_source = seed if seed is not None else os.urandom(8).hex()
        seed_hash = hashlib.sha256(f"synth:{surface_mode.value}:{reg.value}:{seed_source}".encode("utf-8")).hexdigest()[:16]
        rng = random.Random(int(seed_hash, 16))

        wanted_emotions = [e.strip().lower() for e in (emotions or []) if e.strip()]
        medium_donors = list(worlds)
        topo_donors = [
            w for w in worlds
            if reg != CreativeRegister.MOONSHOT or w.facets.topology not in STANDARD_SAAS_TOPOLOGIES
        ] or list(worlds)
        spark_donors = [w for w in worlds if w.spark] or list(worlds)
        rng.shuffle(medium_donors)
        rng.shuffle(topo_donors)
        rng.shuffle(spark_donors)

        synthesized: list[ConceptWorld] = []
        used_pairs: set[tuple[str, str]] = set()
        target_n = max(1, min(10, int(count)))

        for idx in range(target_n):
            m_w = medium_donors[idx % len(medium_donors)]
            t_w = next(
                (
                    w for w in topo_donors
                    if w.id != m_w.id and (m_w.facets.lineage, w.facets.topology) not in used_pairs
                ),
                topo_donors[(idx + 1) % len(topo_donors)],
            )
            s_w = next((w for w in spark_donors if w.id not in {m_w.id, t_w.id}), spark_donors[(idx + 2) % len(spark_donors)])
            used_pairs.add((m_w.facets.lineage, t_w.facets.topology))

            med_label = m_w.facets.medium[0] if m_w.facets.medium else "cotton-paper"
            slug = re.sub(r"[^a-z0-9-]+", "-", f"synth-{m_w.facets.lineage}-{t_w.facets.topology}-{idx + 1}").strip("-")
            emo_list = list(dict.fromkeys([*wanted_emotions, *m_w.facets.emotion, *t_w.facets.emotion]))[:3]
            facets = StyleFacets(
                lineage=m_w.facets.lineage,
                medium=list(dict.fromkeys([*m_w.facets.medium[:1], *t_w.facets.medium[:1]])),
                emotion=emo_list or ["poetic"],
                polarity=m_w.facets.polarity,
                topology=t_w.facets.topology,
            )
            grammar = VisualGrammar(
                palette_material=m_w.grammar.palette_material,
                type_composition=t_w.grammar.type_composition or m_w.grammar.type_composition,
                topology_navigation=t_w.grammar.topology_navigation,
                controls_state=s_w.grammar.controls_state or m_w.grammar.controls_state,
                responsive_motion=t_w.grammar.responsive_motion or m_w.grammar.responsive_motion,
            )
            form = (
                f"Cross-axis synthesis fusing {med_label} materiality ({m_w.facets.lineage}) "
                f"with {t_w.facets.topology} spatial staging"
            )
            spark = s_w.spark or f"Direct tactile manipulation inspired by {s_w.facets.lineage}"
            synthesized.append(
                ConceptWorld(
                    id=slug,
                    name=f"{m_w.name.split('·')[0].strip()} × {t_w.facets.topology.replace('-', ' ').title()}",
                    tier=m_w.tier,
                    modes=[surface_mode],
                    form=form,
                    color_strategy=m_w.color_strategy,
                    grammar=grammar,
                    tokens=DesignTokens.from_dict(m_w.tokens.to_dict()),
                    tags=list(dict.fromkeys(["synthesized", reg.value, m_w.facets.lineage, t_w.facets.topology])),
                    facets=facets,
                    specimens=WorldSpecimens(
                        mood_card=m_w.specimens.mood_card or m_w.reference_image,
                        hero_sample="",
                        allow_as_explore_ref=False,
                    ),
                    governance=WorldGovernance(
                        lifecycle=WorldLifecycle.CANDIDATE,
                        derived_from=[m_w.id, t_w.id, s_w.id],
                    ),
                    spark=spark,
                    source="synthesized",
                    standing_exit=False,
                )
            )
        return synthesized

    def _resolve_scope_dir(self, scope: str) -> Path:
        if scope == "global":
            return self.global_dir or default_global_catalog_dir()
        if self.custom_dir is None:
            raise ValueError("未配置 custom_dir，无法操作本地工作区 Catalog")
        return self.custom_dir

    def export_snapshot(self, out_path: str | Path, *, scope: str = "global") -> dict[str, Any]:
        """Export catalog JSON files (including recipes) and local specimen cards/ into a portable tar.gz snapshot."""
        base_dir = self._resolve_scope_dir(scope)
        cards_dir = base_dir / "cards"
        out = Path(out_path).expanduser().resolve()
        out.parent.mkdir(parents=True, exist_ok=True)

        json_names = ("worlds.json", "families.json", "taxonomy.json", "tag_aliases.json", "recipes.json")
        included_files: list[str] = []
        world_count = 0
        family_count = 0
        recipe_count = 0
        card_count = 0

        with tarfile.open(out, "w:gz") as tf:
            for name in json_names:
                fpath = base_dir / name
                if not fpath.is_file():
                    continue
                if name == "worlds.json":
                    try:
                        raw = json.loads(fpath.read_text(encoding="utf-8"))
                        items = raw.get("worlds", raw) if isinstance(raw, dict) else raw
                        if isinstance(items, list):
                            portable_items = [
                                _rewrite_world_card_paths(it, cards_dir=cards_dir, mode="export")
                                if isinstance(it, dict)
                                else it
                                for it in items
                            ]
                            world_count = len(portable_items)
                            payload_obj = dict(raw) if isinstance(raw, dict) else {"schema_version": "2.0"}
                            payload_obj["worlds"] = portable_items
                            payload_bytes = (json.dumps(payload_obj, ensure_ascii=False, indent=2) + "\n").encode("utf-8")
                            info = tarfile.TarInfo(name=name)
                            info.size = len(payload_bytes)
                            tf.addfile(info, io.BytesIO(payload_bytes))
                            included_files.append(name)
                            continue
                    except (OSError, json.JSONDecodeError):
                        pass
                tf.add(fpath, arcname=name)
                included_files.append(name)
                if name == "families.json":
                    try:
                        raw = json.loads(fpath.read_text(encoding="utf-8"))
                        items = raw.get("families", raw) if isinstance(raw, dict) else raw
                        if isinstance(items, list):
                            family_count = len(items)
                    except (OSError, json.JSONDecodeError):
                        pass
                elif name == "recipes.json":
                    try:
                        raw = json.loads(fpath.read_text(encoding="utf-8"))
                        items = raw.get("recipes", raw) if isinstance(raw, dict) else raw
                        if isinstance(items, list):
                            recipe_count = len(items)
                    except (OSError, json.JSONDecodeError):
                        pass

            if cards_dir.is_dir():
                for cfile in sorted(cards_dir.rglob("*")):
                    if cfile.is_file():
                        rel = cfile.relative_to(base_dir).as_posix()
                        tf.add(cfile, arcname=rel)
                        included_files.append(rel)
                        card_count += 1

        return {
            "archive_path": str(out),
            "scope": scope,
            "source_dir": str(base_dir),
            "files_exported": len(included_files),
            "world_count": world_count,
            "family_count": family_count,
            "recipe_count": recipe_count,
            "card_count": card_count,
            "included_files": included_files,
        }

    def import_snapshot(
        self,
        archive_path: str | Path,
        *,
        scope: str = "global",
        merge: bool = True,
    ) -> dict[str, Any]:
        """Safely import a catalog tar.gz snapshot with path-traversal protection and ID-based merge."""
        archive = Path(archive_path).expanduser().resolve()
        if not archive.is_file():
            raise FileNotFoundError(f"快照文件不存在：{archive}")

        target_dir = self._resolve_scope_dir(scope).resolve()
        target_cards_dir = target_dir / "cards"
        allowed_json = {"worlds.json", "families.json", "taxonomy.json", "tag_aliases.json", "recipes.json"}

        with tarfile.open(archive, "r:*") as tf:
            members = tf.getmembers()
            validated: list[tuple[tarfile.TarInfo, str]] = []
            for m in members:
                if m.issym() or m.islnk():
                    raise ValueError(f"不安全的快照成员（禁止符号/硬链接）：{m.name}")
                raw_name = m.name.replace("\\", "/")
                if raw_name.startswith("/"):
                    raise ValueError(f"不安全的快照路径（禁止绝对路径）：{m.name}")
                posix_parts = PurePosixPath(raw_name).parts
                if any(part == ".." for part in posix_parts):
                    raise ValueError(f"不安全的快照路径（禁止路径穿越）：{m.name}")
                norm_rel = "/".join(p for p in posix_parts if p not in ("", "."))
                if not norm_rel:
                    continue
                resolved = (target_dir / norm_rel).resolve()
                try:
                    resolved.relative_to(target_dir)
                except ValueError as exc:
                    raise ValueError(f"不安全的快照路径（越界）：{m.name}") from exc
                if m.isfile():
                    validated.append((m, norm_rel))

            target_dir.mkdir(parents=True, exist_ok=True)
            worlds_imported = 0
            families_imported = 0
            recipes_imported = 0
            taxonomy_axes_imported = 0
            aliases_imported = 0
            cards_imported = 0

            for m, rel_str in validated:
                fh = tf.extractfile(m)
                if fh is None:
                    continue
                raw_bytes = fh.read()

                if rel_str == "worlds.json":
                    incoming_raw = json.loads(raw_bytes.decode("utf-8"))
                    in_list = incoming_raw.get("worlds", incoming_raw) if isinstance(incoming_raw, dict) else incoming_raw
                    if not isinstance(in_list, list):
                        continue
                    dest = target_dir / "worlds.json"
                    by_id: dict[str, dict[str, Any]] = {}
                    if merge and dest.is_file():
                        try:
                            cur = json.loads(dest.read_text(encoding="utf-8"))
                            cur_list = cur.get("worlds", cur) if isinstance(cur, dict) else cur
                            if isinstance(cur_list, list):
                                for item in cur_list:
                                    if isinstance(item, dict) and item.get("id"):
                                        by_id[str(item["id"])] = item
                        except (OSError, json.JSONDecodeError):
                            pass
                    for item in in_list:
                        if isinstance(item, dict) and item.get("id"):
                            by_id[str(item["id"])] = _rewrite_world_card_paths(
                                item, cards_dir=target_cards_dir, mode="import"
                            )
                            worlds_imported += 1
                    dest.write_text(
                        json.dumps({"schema_version": "2.0", "worlds": list(by_id.values())}, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )
                elif rel_str == "families.json":
                    incoming_raw = json.loads(raw_bytes.decode("utf-8"))
                    in_list = incoming_raw.get("families", incoming_raw) if isinstance(incoming_raw, dict) else incoming_raw
                    if not isinstance(in_list, list):
                        continue
                    dest = target_dir / "families.json"
                    by_id = {}
                    if merge and dest.is_file():
                        try:
                            cur = json.loads(dest.read_text(encoding="utf-8"))
                            cur_list = cur.get("families", cur) if isinstance(cur, dict) else cur
                            if isinstance(cur_list, list):
                                for item in cur_list:
                                    if isinstance(item, dict) and item.get("id"):
                                        by_id[str(item["id"])] = item
                        except (OSError, json.JSONDecodeError):
                            pass
                    for item in in_list:
                        if isinstance(item, dict) and item.get("id"):
                            by_id[str(item["id"])] = item
                            families_imported += 1
                    dest.write_text(
                        json.dumps({"families": list(by_id.values())}, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )
                elif rel_str == "taxonomy.json":
                    incoming_raw = json.loads(raw_bytes.decode("utf-8"))
                    if not isinstance(incoming_raw, dict):
                        continue
                    dest = target_dir / "taxonomy.json"
                    merged_tax: dict[str, list[str]] = {}
                    if merge and dest.is_file():
                        try:
                            cur = json.loads(dest.read_text(encoding="utf-8"))
                            if isinstance(cur, dict):
                                merged_tax = {k: list(v) for k, v in cur.items() if isinstance(v, list)}
                        except (OSError, json.JSONDecodeError):
                            pass
                    for axis, vals in incoming_raw.items():
                        if isinstance(vals, list):
                            bucket = merged_tax.setdefault(str(axis), [])
                            for v in vals:
                                s = str(v).strip().lower()
                                if s and s not in bucket:
                                    bucket.append(s)
                            taxonomy_axes_imported += 1
                    dest.write_text(json.dumps(merged_tax, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                elif rel_str == "tag_aliases.json":
                    incoming_raw = json.loads(raw_bytes.decode("utf-8"))
                    if not isinstance(incoming_raw, dict):
                        continue
                    dest = target_dir / "tag_aliases.json"
                    merged_aliases: dict[str, str] = {}
                    if merge and dest.is_file():
                        try:
                            cur = json.loads(dest.read_text(encoding="utf-8"))
                            if isinstance(cur, dict):
                                merged_aliases = {str(k): str(v) for k, v in cur.items()}
                        except (OSError, json.JSONDecodeError):
                            pass
                    for k, v in incoming_raw.items():
                        merged_aliases[str(k)] = str(v)
                        aliases_imported += 1
                    dest.write_text(json.dumps(merged_aliases, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
                elif rel_str == "recipes.json":
                    incoming_raw = json.loads(raw_bytes.decode("utf-8"))
                    in_list = incoming_raw.get("recipes", incoming_raw) if isinstance(incoming_raw, dict) else incoming_raw
                    if not isinstance(in_list, list):
                        continue
                    dest = target_dir / "recipes.json"
                    by_id = {}
                    if merge and dest.is_file():
                        try:
                            cur = json.loads(dest.read_text(encoding="utf-8"))
                            cur_list = cur.get("recipes", cur) if isinstance(cur, dict) else cur
                            if isinstance(cur_list, list):
                                for item in cur_list:
                                    if isinstance(item, dict) and item.get("id"):
                                        by_id[str(item["id"])] = item
                        except (OSError, json.JSONDecodeError):
                            pass
                    for item in in_list:
                        if isinstance(item, dict) and item.get("id"):
                            by_id[str(item["id"])] = item
                            recipes_imported += 1
                    dest.write_text(
                        json.dumps({"schema_version": "1.0", "recipes": list(by_id.values())}, ensure_ascii=False, indent=2) + "\n",
                        encoding="utf-8",
                    )
                elif rel_str.startswith("cards/"):
                    dest = (target_dir / rel_str).resolve()
                    dest.parent.mkdir(parents=True, exist_ok=True)
                    dest.write_bytes(raw_bytes)
                    cards_imported += 1
                elif rel_str not in allowed_json:
                    continue

        return {
            "archive_path": str(archive),
            "scope": scope,
            "target_dir": str(target_dir),
            "merge": merge,
            "worlds_imported": worlds_imported,
            "families_imported": families_imported,
            "recipes_imported": recipes_imported,
            "taxonomy_axes_imported": taxonomy_axes_imported,
            "aliases_imported": aliases_imported,
            "cards_imported": cards_imported,
        }
