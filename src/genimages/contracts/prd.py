"""Structured ProductPRD, PrdScreenSpec, multi-screen SuitePlan, and cross-screen consistency contracts (M20 · ADR-010)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import datetime, timezone
from enum import Enum
from pathlib import Path
from typing import Any

from .product_workbench import ProductBrief, WireframeBlock
from .resource_graph import DesignRevision, RevisionStatus

SLUG_RE = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
VALID_PLATFORMS = frozenset({"web", "mobile", "desktop", "ios", "android"})
VALID_STATES = frozenset({"default", "empty", "loading", "error", "active", "disabled"})


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds")


def _clean_list(items: Any) -> list[str]:
    if not isinstance(items, (list, tuple)):
        return []
    out: list[str] = []
    for item in items:
        s = str(item).strip()
        if s and s not in out:
            out.append(s)
    return out


class ScreenRole(str, Enum):
    ANCHOR = "anchor"
    COMPANION = "companion"
    MODAL = "modal"
    EDGE_STATE = "edge-state"


@dataclass
class PrdEntity:
    """Core business entity in a group's ProductPRD."""

    name: str
    fields: list[str] = field(default_factory=list)
    invariants: list[str] = field(default_factory=list)

    def validate(self) -> None:
        if not self.name.strip():
            raise ValueError("PrdEntity.name 不能为空")

    def to_dict(self) -> dict[str, Any]:
        return {
            "name": self.name.strip(),
            "fields": list(self.fields),
            "invariants": list(self.invariants),
        }

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PrdEntity":
        ent = cls(
            name=str(data.get("name", "")).strip(),
            fields=_clean_list(data.get("fields")),
            invariants=_clean_list(data.get("invariants")),
        )
        ent.validate()
        return ent


@dataclass
class PrdScreenSpec:
    """One route/surface in a ProductPRD, mapped to ux-scene-graph and VisualContract bindings."""

    screen_id: str
    title: str
    route: str
    role: ScreenRole = ScreenRole.COMPANION
    ux_scene_id: str = ""
    platforms: list[str] = field(default_factory=lambda: ["web"])
    states: list[str] = field(default_factory=lambda: ["default"])
    summary: str = ""
    key_blocks: list[str] = field(default_factory=list)
    required_assets: list[str] = field(default_factory=list)
    transitions_to: list[str] = field(default_factory=list)  # target screen_ids for flow graph
    binding_ids: dict[str, str] = field(default_factory=dict)  # "<platform>:<state>" -> binding_id
    revisions: dict[str, list[DesignRevision]] = field(default_factory=dict)  # "<platform>:<state>" -> version chain
    wireframe_blocks: list[WireframeBlock] = field(default_factory=list)

    def validate(self) -> None:
        if not SLUG_RE.match(self.screen_id):
            raise ValueError(f"PrdScreenSpec.screen_id 必须为小写连字符 slug，收到：{self.screen_id!r}")
        if not self.title.strip():
            raise ValueError(f"PrdScreenSpec({self.screen_id}).title 不能为空")
        if not self.route.strip():
            raise ValueError(f"PrdScreenSpec({self.screen_id}).route 不能为空")
        if not self.platforms:
            raise ValueError(f"PrdScreenSpec({self.screen_id}).platforms 至少需要一个平台")
        for p in self.platforms:
            if p not in VALID_PLATFORMS:
                raise ValueError(f"不支持的 platform: {p}（可选：{sorted(VALID_PLATFORMS)}）")
        if not self.states:
            raise ValueError(f"PrdScreenSpec({self.screen_id}).states 至少需要一个状态")
        for s in self.states:
            if s not in VALID_STATES:
                raise ValueError(f"不支持的 state: {s}（可选：{sorted(VALID_STATES)}）")
        for ck, chain in self.revisions.items():
            adopted_count = 0
            for rev in chain:
                rev.validate()
                if rev.status == RevisionStatus.ADOPTED:
                    adopted_count += 1
            if adopted_count > 1:
                raise ValueError(f"SurfaceSlot {self.screen_id}[{ck}] 同时存在多个 adopted 版本（最多允许 1 个）")
        for wb in self.wireframe_blocks:
            wb.validate()

    def cell_key(self, platform: str, state: str = "default") -> str:
        return f"{platform.strip().lower()}:{state.strip().lower()}"

    def slot_revisions(self, platform: str, state: str = "default") -> list[DesignRevision]:
        return list(self.revisions.get(self.cell_key(platform, state), []))

    def adopted_revision(self, platform: str, state: str = "default") -> DesignRevision | None:
        for rev in self.revisions.get(self.cell_key(platform, state), []):
            if rev.status == RevisionStatus.ADOPTED:
                return rev
        return None

    def append_revision(self, platform: str, state: str, rev: DesignRevision, *, adopt: bool = False) -> DesignRevision:
        ck = self.cell_key(platform, state)
        chain = self.revisions.setdefault(ck, [])
        rev.version = (max((r.version for r in chain), default=0) + 1)
        if adopt:
            for existing in chain:
                if existing.status == RevisionStatus.ADOPTED:
                    existing.status = RevisionStatus.SUPERSEDED
            rev.status = RevisionStatus.ADOPTED
        rev.validate()
        chain.append(rev)
        return rev

    def adopt_revision(self, platform: str, state: str, revision_id: str) -> DesignRevision:
        ck = self.cell_key(platform, state)
        chain = self.revisions.get(ck, [])
        target = next((r for r in chain if r.revision_id == revision_id), None)
        if target is None:
            raise KeyError(f"槽位 {self.screen_id}[{ck}] 中未找到版本：{revision_id}")
        for existing in chain:
            if existing.revision_id == revision_id:
                existing.status = RevisionStatus.ADOPTED
            elif existing.status == RevisionStatus.ADOPTED:
                existing.status = RevisionStatus.SUPERSEDED
        return target

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "screen_id": self.screen_id,
            "title": self.title,
            "route": self.route,
            "role": self.role.value,
            "ux_scene_id": self.ux_scene_id,
            "platforms": list(self.platforms),
            "states": list(self.states),
            "summary": self.summary,
            "key_blocks": list(self.key_blocks),
            "required_assets": list(self.required_assets),
            "transitions_to": list(self.transitions_to),
            "binding_ids": dict(self.binding_ids),
        }
        if self.revisions:
            out["revisions"] = {ck: [r.to_dict() for r in chain] for ck, chain in self.revisions.items() if chain}
        if self.wireframe_blocks:
            out["wireframe_blocks"] = [wb.to_dict() for wb in self.wireframe_blocks]
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any]) -> "PrdScreenSpec":
        raw_role = str(data.get("role", ScreenRole.COMPANION.value)).strip().lower()
        try:
            role = ScreenRole(raw_role)
        except ValueError as exc:
            raise ValueError(f"无效的 ScreenRole：{raw_role}（可选：anchor, companion, modal, edge-state）") from exc
        platforms = [p.lower() for p in _clean_list(data.get("platforms"))] or ["web"]
        states = [s.lower() for s in _clean_list(data.get("states"))] or ["default"]
        raw_bindings = data.get("binding_ids")
        bindings: dict[str, str] = {}
        if isinstance(raw_bindings, dict):
            for k, v in raw_bindings.items():
                ks, vs = str(k).strip().lower(), str(v).strip()
                if ks and vs:
                    bindings[ks] = vs
        raw_revs = data.get("revisions")
        revisions: dict[str, list[DesignRevision]] = {}
        if isinstance(raw_revs, dict):
            for k, v in raw_revs.items():
                ks = str(k).strip().lower()
                if ks and isinstance(v, list):
                    revisions[ks] = [DesignRevision.from_dict(item) for item in v if isinstance(item, dict)]
        raw_wf = data.get("wireframe_blocks")
        wireframe_blocks = (
            [WireframeBlock.from_dict(item) for item in raw_wf if isinstance(item, dict)]
            if isinstance(raw_wf, list)
            else []
        )
        spec = cls(
            screen_id=str(data.get("screen_id", "")).strip().lower(),
            title=str(data.get("title", "")).strip(),
            route=str(data.get("route", "")).strip(),
            role=role,
            ux_scene_id=str(data.get("ux_scene_id", "")).strip(),
            platforms=platforms,
            states=states,
            summary=str(data.get("summary", "")).strip(),
            key_blocks=_clean_list(data.get("key_blocks")),
            required_assets=_clean_list(data.get("required_assets")),
            transitions_to=[t.lower() for t in _clean_list(data.get("transitions_to"))],
            binding_ids=bindings,
            revisions=revisions,
            wireframe_blocks=wireframe_blocks,
        )
        spec.validate()
        return spec


@dataclass
class ProductPRD:
    """Group-scoped structured Product Requirements Document (SSOT for multi-screen suites)."""

    group: str
    version: str = "1.0"
    summary: str = ""
    entities: list[PrdEntity] = field(default_factory=list)
    journeys: list[str] = field(default_factory=list)
    screens: list[PrdScreenSpec] = field(default_factory=list)
    ux_scene_graph_path: str = ""
    brief: ProductBrief | None = None
    updated_at: str = field(default_factory=_now_iso)

    def validate(self) -> None:
        if not self.group.strip():
            raise ValueError("ProductPRD.group 不能为空")
        if self.brief is not None:
            self.brief.validate()
        for e in self.entities:
            e.validate()
        seen_ids: set[str] = set()
        for s in self.screens:
            s.validate()
            if s.screen_id in seen_ids:
                raise ValueError(f"ProductPRD 中存在重复的 screen_id: {s.screen_id}")
            seen_ids.add(s.screen_id)

    def anchor_screens(self) -> list[PrdScreenSpec]:
        return [s for s in self.screens if s.role == ScreenRole.ANCHOR]

    def get_screen(self, screen_id: str) -> PrdScreenSpec | None:
        for s in self.screens:
            if s.screen_id == screen_id:
                return s
        return None

    def to_dict(self) -> dict[str, Any]:
        out: dict[str, Any] = {
            "group": self.group,
            "version": self.version,
            "summary": self.summary,
            "entities": [e.to_dict() for e in self.entities],
            "journeys": list(self.journeys),
            "screens": [s.to_dict() for s in self.screens],
            "ux_scene_graph_path": self.ux_scene_graph_path,
            "updated_at": self.updated_at,
        }
        if self.brief is not None:
            out["brief"] = self.brief.to_dict()
        return out

    @classmethod
    def from_dict(cls, data: dict[str, Any] | None) -> "ProductPRD | None":
        if not isinstance(data, dict) or not data:
            return None
        prd = cls(
            group=str(data.get("group", "")).strip(),
            version=str(data.get("version", "1.0")).strip() or "1.0",
            summary=str(data.get("summary", "")).strip(),
            entities=[PrdEntity.from_dict(e) for e in (data.get("entities") or []) if isinstance(e, dict)],
            journeys=_clean_list(data.get("journeys")),
            screens=[PrdScreenSpec.from_dict(s) for s in (data.get("screens") or []) if isinstance(s, dict)],
            ux_scene_graph_path=str(data.get("ux_scene_graph_path", "")).strip(),
            brief=ProductBrief.from_dict(data.get("brief")),
            updated_at=str(data.get("updated_at") or _now_iso()),
        )
        prd.validate()
        return prd

    def project_markdown(self) -> str:
        lines = [f"# Product PRD — {self.group} (v{self.version})", ""]
        if self.summary:
            lines.extend([self.summary, ""])
        if self.ux_scene_graph_path:
            lines.append(f"- **UX Scene Graph**: `{self.ux_scene_graph_path}`")
            lines.append("")
        if self.journeys:
            lines.append("## Core Journeys")
            for idx, j in enumerate(self.journeys, 1):
                lines.append(f"{idx}. {j}")
            lines.append("")
        if self.entities:
            lines.append("## Domain Entities")
            for e in self.entities:
                fields_str = ", ".join(f"`{f}`" for f in e.fields) if e.fields else "—"
                lines.append(f"- **{e.name}**: {fields_str}")
                for inv in e.invariants:
                    lines.append(f"  - Invariant: {inv}")
            lines.append("")
        if self.screens:
            lines.append("## Screen Matrix")
            lines.append("| Screen ID | Route | Role | UX Scene | Platforms | States | Bound |")
            lines.append("|---|---|---|---|---|---|---|")
            for s in self.screens:
                total_cells = len(s.platforms) * len(s.states)
                bound_cells = sum(
                    1 for p in s.platforms for st in s.states if s.binding_ids.get(s.cell_key(p, st))
                )
                lines.append(
                    f"| `{s.screen_id}` | `{s.route}` | `{s.role.value}` | `{s.ux_scene_id or '—'}` "
                    f"| {', '.join(s.platforms)} | {', '.join(s.states)} | {bound_cells}/{total_cells} |"
                )
            lines.append("")
            for s in self.screens:
                lines.append(f"### {s.title} (`{s.screen_id}` · `{s.route}`)")
                if s.summary:
                    lines.append(s.summary)
                if s.key_blocks:
                    lines.append("- **Key Blocks**: " + "; ".join(s.key_blocks))
                if s.required_assets:
                    lines.append("- **Required Assets**: " + ", ".join(f"`{a}`" for a in s.required_assets))
                lines.append("")
        return "\n".join(lines).rstrip() + "\n"


@dataclass(frozen=True)
class SuiteJob:
    """One planned screen x platform x state generation unit inside a SuitePlan."""

    screen_id: str
    title: str
    route: str
    role: str
    platform: str
    state: str
    aspect_ratio: str
    prompt: str
    anchor_refs: tuple[str, ...] = ()
    existing_binding_id: str = ""
    status: str = "pending"  # pending | bound

    def to_dict(self) -> dict[str, Any]:
        return {
            "screen_id": self.screen_id,
            "title": self.title,
            "route": self.route,
            "role": self.role,
            "platform": self.platform,
            "state": self.state,
            "aspect_ratio": self.aspect_ratio,
            "prompt": self.prompt,
            "anchor_refs": list(self.anchor_refs),
            "existing_binding_id": self.existing_binding_id,
            "status": self.status,
        }


@dataclass
class SuitePlan:
    """Executable multi-screen suite plan derived from ProductPRD + locked anchor."""

    group: str
    anchor_refs: list[str] = field(default_factory=list)
    jobs: list[SuiteJob] = field(default_factory=list)
    skipped_bound: int = 0
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "group": self.group,
            "anchor_refs": list(self.anchor_refs),
            "total_jobs": len(self.jobs),
            "skipped_bound": self.skipped_bound,
            "warnings": list(self.warnings),
            "jobs": [j.to_dict() for j in self.jobs],
        }


@dataclass(frozen=True)
class SuiteConsistencyItem:
    """Observed palette/polarity comparison between one companion screen and the anchor."""

    screen_id: str
    cell_key: str
    binding_id: str
    path: str
    observed_polarity: str
    mean_luminance: float
    warmth: float
    delta_luminance: float
    delta_warmth: float
    polarity_match: bool
    drift_warning: bool
    reason: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "screen_id": self.screen_id,
            "cell_key": self.cell_key,
            "binding_id": self.binding_id,
            "path": self.path,
            "observed_polarity": self.observed_polarity,
            "mean_luminance": round(self.mean_luminance, 4),
            "warmth": round(self.warmth, 4),
            "delta_luminance": round(self.delta_luminance, 4),
            "delta_warmth": round(self.delta_warmth, 4),
            "polarity_match": self.polarity_match,
            "drift_warning": self.drift_warning,
            "reason": self.reason,
        }


@dataclass
class SuiteConsistencyReport:
    """Cross-screen palette & polarity consistency audit for a ProductPRD suite."""

    group: str
    anchor_path: str
    anchor_polarity: str
    anchor_luminance: float
    anchor_warmth: float
    items: list[SuiteConsistencyItem] = field(default_factory=list)
    drift_count: int = 0
    missing_cells: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "group": self.group,
            "anchor_path": self.anchor_path,
            "anchor_polarity": self.anchor_polarity,
            "anchor_luminance": round(self.anchor_luminance, 4),
            "anchor_warmth": round(self.anchor_warmth, 4),
            "checked_count": len(self.items),
            "drift_count": self.drift_count,
            "missing_cells": list(self.missing_cells),
            "items": [i.to_dict() for i in self.items],
        }


def _extract_scene_ids_from_yaml(yaml_path: Path) -> list[str]:
    """Extract scene IDs from ux-scene-graph.yaml without requiring PyYAML if absent."""
    text = yaml_path.read_text(encoding="utf-8")
    try:
        import yaml  # type: ignore[import-untyped]

        data = yaml.safe_load(text)
        if isinstance(data, dict) and isinstance(data.get("scenes"), list):
            return [str(s.get("id", "")).strip() for s in data["scenes"] if isinstance(s, dict) and s.get("id")]
    except Exception:
        pass
    # Fallback lightweight parser for top-level `scenes:` list items only (ignore nested component/need `id:`)
    in_scenes = False
    scene_item_indent: int | None = None
    ids: list[str] = []
    for line in text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("#"):
            continue
        if re.match(r"^scenes\s*:", line):
            in_scenes = True
            scene_item_indent = None
            continue
        if in_scenes and not line[0].isspace() and re.match(r"^[a-zA-Z0-9_-]+\s*:", line):
            in_scenes = False
            continue
        if in_scenes:
            m = re.match(r"^(\s*)-\s+id\s*:\s*['\"]?([a-zA-Z0-9_.-]+)['\"]?", line)
            if m:
                indent = len(m.group(1))
                if scene_item_indent is None:
                    scene_item_indent = indent
                if indent == scene_item_indent:
                    ids.append(m.group(2))
    return ids


def lint_prd_against_scene_graph(
    prd: ProductPRD,
    scene_graph_path: str | Path | None = None,
) -> dict[str, Any]:
    """Validate ProductPRD structural invariants and bidirectional mapping with ux-scene-graph.yaml."""
    errors: list[str] = []
    warnings: list[str] = []

    if not prd.screens:
        errors.append("ProductPRD.screens 为空，至少需要定义一个页面")
    if prd.screens and not prd.anchor_screens():
        errors.append("ProductPRD 缺少 role=anchor 的首页/锚点屏")

    routes_seen: dict[str, str] = {}
    for s in prd.screens:
        if s.route in routes_seen and s.role != ScreenRole.EDGE_STATE:
            errors.append(f"路由重复：{s.route}（{routes_seen[s.route]} 与 {s.screen_id}）")
        else:
            routes_seen[s.route] = s.screen_id
        if not s.key_blocks:
            warnings.append(f"screen `{s.screen_id}` 未填写 key_blocks，延展子页可能遗漏业务区块")

    sg_path_str = str(scene_graph_path or prd.ux_scene_graph_path or "").strip()
    scene_graph_checked = False
    if sg_path_str:
        sg_file = Path(sg_path_str).expanduser()
        if not sg_file.is_file():
            errors.append(f"未找到关联的 ux-scene-graph.yaml：{sg_file}")
        else:
            scene_graph_checked = True
            sg_ids = set(_extract_scene_ids_from_yaml(sg_file))
            prd_scene_ids = {s.ux_scene_id for s in prd.screens if s.ux_scene_id}
            for s in prd.screens:
                if s.ux_scene_id and s.ux_scene_id not in sg_ids:
                    errors.append(f"PRD screen `{s.screen_id}` 指向不存在的 ux_scene_id `{s.ux_scene_id}`")
                elif not s.ux_scene_id and s.role in {ScreenRole.ANCHOR, ScreenRole.COMPANION}:
                    warnings.append(f"PRD screen `{s.screen_id}` 未关联 ux_scene_id")
            for sid in sorted(sg_ids - prd_scene_ids):
                warnings.append(f"ux-scene-graph.yaml 中的 scene `{sid}` 尚未映射到任何 PRD screen")

    return {
        "ok": len(errors) == 0,
        "group": prd.group,
        "screen_count": len(prd.screens),
        "scene_graph_checked": scene_graph_checked,
        "errors": errors,
        "warnings": warnings,
    }
