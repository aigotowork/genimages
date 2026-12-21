"""ProductProject persistence, legacy GroupDesignBundle hydration, and cross-workbench Resource Catalog."""

from __future__ import annotations

import contextlib
import fcntl
import json
import os
import tempfile
from collections.abc import Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from ..catalog import StyleCatalogStore
from ..contracts.design_system import GroupDesignBundle
from ..contracts.product_project import (
    ComponentSpec,
    ConceptSpace,
    FlowEdge,
    MoodboardItem,
    ProductProject,
    ScreenNode,
    slugify_product_id,
)
from ..contracts.product_workbench import RepresentationKind, ResourceRef, WireframeBlock
from ..suite.walkthrough import summarize_project_walkthrough
from ..suite.workspace_graph import build_product_workspace
from .design_store import DesignSystemStore
from .reference_store import ReferenceStore
from .workspace import WorkspaceStore


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _auto_layout_nodes(nodes: list[ScreenNode]) -> None:
    """Assign deterministic spacious canvas coordinates if nodes are unpositioned."""
    if not nodes:
        return
    if any(n.x != 0.0 or n.y != 0.0 for n in nodes):
        return
    col_gap = 340.0
    row_gap = 280.0
    for idx, node in enumerate(nodes):
        col = idx % 3
        row = idx // 3
        node.x = 60.0 + col * col_gap
        node.y = 60.0 + row * row_gap


class ProductProjectStore:
    """Manages independent `ProductProject` aggregates under `<root>/_products/<id>.json`."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.products_dir = self.root_dir / "_products"

    def ensure_dirs(self) -> None:
        self.products_dir.mkdir(parents=True, exist_ok=True)

    def _project_path(self, project_id: str) -> Path:
        return self.products_dir / f"{slugify_product_id(project_id)}.json"

    @contextlib.contextmanager
    def _lock(self, project_id: str) -> Iterator[None]:
        self.ensure_dirs()
        lock_path = self.products_dir / f".{slugify_product_id(project_id)}.lock"
        with lock_path.open("a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)

    def _atomic_write(self, path: Path, payload: dict[str, Any]) -> None:
        self.ensure_dirs()
        fd, tmp_name = tempfile.mkstemp(dir=str(self.products_dir), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump(payload, f, ensure_ascii=False, indent=2)
            os.replace(tmp_name, path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def save(self, project: ProductProject) -> ProductProject:
        project.updated_at = _now_iso()
        project.validate()
        with self._lock(project.id):
            self._atomic_write(self._project_path(project.id), project.to_dict())
        return project

    def load_raw(self, project_id: str) -> ProductProject | None:
        path = self._project_path(project_id)
        if not path.is_file():
            return None
        data = json.loads(path.read_text(encoding="utf-8"))
        return ProductProject.from_dict(data, lenient=True)

    def delete(self, project_id: str) -> bool:
        path = self._project_path(project_id)
        if not path.is_file():
            return False
        with self._lock(project_id):
            if path.is_file():
                path.unlink()
                return True
        return False

    def list_projects(
        self,
        *,
        design_store: DesignSystemStore | None = None,
        reference_store: ReferenceStore | None = None,
    ) -> list[ProductProject]:
        self.ensure_dirs()
        by_id: dict[str, ProductProject] = {}
        linked_groups: set[str] = set()
        for path in sorted(self.products_dir.glob("*.json")):
            try:
                data = json.loads(path.read_text(encoding="utf-8"))
                if not isinstance(data, dict):
                    continue
                proj = ProductProject.from_dict(data, lenient=True)
                by_id[proj.id] = proj
                if proj.visual_group:
                    linked_groups.add(proj.visual_group)
            except Exception:
                continue

        # Auto-hydrate legacy PRD-backed GroupDesignBundles that are not yet migrated
        if design_store is not None:
            for bundle in design_store.list_bundles():
                if bundle.prd is None or bundle.group in linked_groups:
                    continue
                migrated = self.migrate_from_bundle(bundle, reference_store=reference_store)
                by_id[migrated.id] = migrated
                linked_groups.add(bundle.group)

        projects = list(by_id.values())
        projects.sort(key=lambda p: (0 if p.nodes else 1, p.title.lower()))
        return projects

    def migrate_from_bundle(
        self,
        bundle: GroupDesignBundle,
        *,
        reference_store: ReferenceStore | None = None,
        live_base_url: str = "",
    ) -> ProductProject:
        """Deterministically lift a legacy GroupDesignBundle into a first-class ProductProject."""
        pid = slugify_product_id(bundle.product.title.split("—")[0].strip() if bundle.product.title else bundle.group)
        existing = self.load_raw(pid)
        if existing is not None:
            return existing

        brief = bundle.brief or (bundle.prd.brief if bundle.prd is not None else None)
        moodboard: list[MoodboardItem] = []
        if reference_store is not None:
            for ref in reference_store.list_references(group=bundle.group):
                moodboard.append(
                    MoodboardItem(
                        item_id=f"mb-{ref.ref_id}",
                        provider="references",
                        resource_id=ref.ref_id,
                        title=ref.title,
                        url=ref.url,
                        image_url=ref.image_url,
                        note=ref.notes,
                        tags=list(ref.tags),
                    )
                )

        concept = ConceptSpace(
            vision=(brief.vision if brief and brief.vision else (bundle.prd.summary if bundle.prd else bundle.product.title)),
            value_proposition=(brief.value_proposition if brief else (bundle.product.core_jobs[0] if bundle.product.core_jobs else "")),
            audience=bundle.product.audience,
            experience_principles=list(brief.experience_principles if brief else bundle.product.constraints),
            anti_goals=list(brief.anti_goals if brief else bundle.product.non_goals),
            personas=list(brief.personas if brief else []),
            moodboard=moodboard,
        )

        nodes: list[ScreenNode] = []
        edges: list[FlowEdge] = []
        if bundle.prd is not None:
            for idx, s in enumerate(bundle.prd.screens):
                node = ScreenNode(
                    screen_id=s.screen_id,
                    title=s.title,
                    route=s.route,
                    role=s.role.value,
                    x=60.0 + idx * 330.0,
                    y=80.0 + (idx % 2) * 56.0,
                    summary=s.summary,
                    user_goal=s.summary,
                    ux_scene_id=s.ux_scene_id,
                    platforms=list(s.platforms),
                    states=list(s.states),
                    key_blocks=list(s.key_blocks),
                    wireframe=list(s.wireframe_blocks),
                )
                nodes.append(node)
                for target in s.transitions_to:
                    edges.append(
                        FlowEdge(
                            edge_id=f"edge-{s.screen_id}-{target}",
                            from_screen=s.screen_id,
                            to_screen=target,
                            trigger="前往",
                            kind="primary" if idx == 0 else "branch",
                        )
                    )

        proj = ProductProject(
            id=pid,
            title=bundle.product.title or bundle.group,
            tagline=bundle.product.core_jobs[0] if bundle.product.core_jobs else "",
            visual_group=bundle.group,
            live_base_url=live_base_url,
            ux_scene_graph_path=bundle.prd.ux_scene_graph_path if bundle.prd else "",
            concept=concept,
            nodes=nodes,
            edges=edges,
        )
        return self.save(proj)

    def create_project(
        self,
        *,
        title: str,
        tagline: str = "",
        project_id: str = "",
        visual_group: str = "",
        live_base_url: str = "",
    ) -> ProductProject:
        pid = slugify_product_id(project_id or title)
        if self._project_path(pid).is_file():
            raise ValueError(f"产品项目已存在：{pid}")
        proj = ProductProject(
            id=pid,
            title=title.strip(),
            tagline=tagline.strip(),
            visual_group=visual_group.strip(),
            live_base_url=live_base_url.strip(),
            concept=ConceptSpace(vision=tagline.strip()),
            nodes=[
                ScreenNode(
                    screen_id="home",
                    title="首页入口",
                    route="/",
                    role="anchor",
                    x=80.0,
                    y=80.0,
                    summary="核心价值主张与首要行动入口",
                    key_blocks=["顶部导航", "主视觉价值主张", "核心行动按钮"],
                )
            ],
        )
        return self.save(proj)


def build_hydrated_product_project(
    project: ProductProject,
    *,
    wstore: WorkspaceStore,
    design_store: DesignSystemStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore | None = None,
) -> dict[str, Any]:
    """Hydrate a `ProductProject` with cross-workbench visual comps, tokens, recipes, and audit evidence."""
    _auto_layout_nodes(project.nodes)

    legacy_ws: dict[str, Any] | None = None
    if project.visual_group:
        try:
            bundle = design_store.load_bundle(project.visual_group)
            legacy_ws = build_product_workspace(bundle, wstore, reference_store=reference_store)
        except Exception:
            legacy_ws = None

    legacy_screens_by_id: dict[str, dict[str, Any]] = {}
    if legacy_ws:
        for sc in legacy_ws.get("screens") or []:
            legacy_screens_by_id[str(sc.get("screen_id") or "")] = sc

    # Audit summary from project's own ux_scene_graph_path or legacy_ws
    audit_summary = legacy_ws.get("audit_summary") if legacy_ws else None
    if audit_summary is None and project.ux_scene_graph_path:
        sg_path = Path(project.ux_scene_graph_path).expanduser()
        if not sg_path.is_absolute():
            sg_path = (wstore.root_dir.parent / sg_path).resolve()
        proj_dir = sg_path.parent.parent if sg_path.parent.name == ".pm" else sg_path.parent
        if proj_dir.is_dir():
            audit_summary = summarize_project_walkthrough(proj_dir.name, proj_dir, group=project.visual_group or project.id)

    # Hydrate each ScreenNode with 5 polymorphic representations
    hydrated_nodes: list[dict[str, Any]] = []
    total_adopted_slots = 0
    total_slots = 0
    for node in project.nodes:
        wf_blocks, wf_authored = node.effective_wireframe()
        legacy_sc = legacy_screens_by_id.get(node.screen_id)
        slots = list(legacy_sc.get("slots") or []) if legacy_sc else []
        total_slots += len(slots)
        adopted_here = sum(1 for s in slots if s.get("status") == "adopted")
        total_adopted_slots += adopted_here

        live_url = ""
        if project.live_base_url:
            base = project.live_base_url.rstrip("/")
            rel = node.live_path or node.route or "/"
            if not rel.startswith("/"):
                rel = "/" + rel
            live_url = f"{base}{rel}"

        # Per-screen visual diff match if available
        screen_vdiff: list[dict[str, Any]] = []
        if audit_summary:
            for vd in audit_summary.get("visual_diffs") or []:
                for comp in vd.get("comparisons") or []:
                    bid = str(comp.get("binding_id") or "").lower()
                    if node.screen_id in bid or (node.role == "anchor" and "home" in bid):
                        screen_vdiff.append(comp)

        has_comp = any(bool(s.get("active_revision")) for s in slots)
        hydrated_nodes.append(
            {
                **node.to_dict(),
                "wireframe_authored": wf_authored,
                "wireframe_blocks": [wb.to_dict() for wb in wf_blocks],
                "slots": slots,
                "required_assets": list(legacy_sc.get("required_assets") or []) if legacy_sc else [],
                "live_url": live_url,
                "screen_audit": {
                    "visual_diffs": screen_vdiff,
                    "hard_defects": audit_summary.get("total_hard_defects", 0) if audit_summary else 0,
                    "advisory_count": (
                        audit_summary["latest_probe"].get("advisory_count", 0)
                        if audit_summary and audit_summary.get("latest_probe")
                        else 0
                    ),
                },
                "representation_flags": {
                    "spec": True,
                    "wireframe": True,
                    "visual_comp": has_comp,
                    "live": bool(live_url),
                    "audit": bool(audit_summary and (audit_summary.get("latest_probe") or screen_vdiff)),
                },
            }
        )

    recipes: list[dict[str, Any]] = []
    if catalog_store is not None:
        try:
            recipes = [r.to_dict() for r in catalog_store.load_recipes()]
        except Exception:
            recipes = []

    # Stage completion indicators for the 4-stage progression bar
    stage_progress = {
        "concept": bool(project.concept.vision or project.concept.personas or project.concept.moodboard),
        "flow": len(project.nodes) > 0,
        "system": bool(legacy_ws and (legacy_ws.get("design_system") or legacy_ws.get("assets"))) or len(project.components) > 0,
        "verify": bool(project.live_base_url or (audit_summary and audit_summary.get("latest_probe"))),
    }

    return {
        "id": project.id,
        "title": project.title,
        "tagline": project.tagline,
        "visual_group": project.visual_group,
        "live_base_url": project.live_base_url,
        "ux_scene_graph_path": project.ux_scene_graph_path,
        "concept": project.concept.to_dict(),
        "flow": {
            "nodes": hydrated_nodes,
            "edges": [e.to_dict() for e in project.edges],
        },
        "components": [c.to_dict() for c in project.components],
        "design_system": legacy_ws.get("design_system") if legacy_ws else None,
        "assets": legacy_ws.get("assets", []) if legacy_ws else [],
        "recipes": recipes,
        "audit_summary": audit_summary,
        "stage_progress": stage_progress,
        "stats": {
            "screens_count": len(hydrated_nodes),
            "edges_count": len(project.edges),
            "moodboard_count": len(project.concept.moodboard),
            "adopted_slots": total_adopted_slots,
            "total_slots": total_slots,
            "assets_count": len(legacy_ws.get("assets", [])) if legacy_ws else 0,
        },
        "next_actions": legacy_ws.get("next_actions", []) if legacy_ws else [],
        "updated_at": project.updated_at,
    }


def build_resource_catalog(
    *,
    wstore: WorkspaceStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore,
    provider: str = "all",
    q: str = "",
) -> dict[str, Any]:
    """Unified cross-workbench resource catalog consumed by ResourcePickerDrawer and Agents."""
    prov = (provider or "all").strip().lower()
    query = (q or "").strip().lower()
    items: list[dict[str, Any]] = []

    if prov in ("all", "references"):
        for ref in reference_store.list_references():
            items.append(
                {
                    "provider": "references",
                    "kind": RepresentationKind.EXTERNAL_REF.value,
                    "resource_id": ref.ref_id,
                    "title": ref.title,
                    "subtitle": ref.url or ref.kind,
                    "url": ref.url,
                    "image_url": ref.image_url,
                    "tags": list(ref.tags),
                    "note": ref.notes,
                }
            )

    if prov in ("all", "catalog"):
        for world in catalog_store.load_worlds()[:60]:
            wdict = world.to_dict()
            items.append(
                {
                    "provider": "catalog",
                    "kind": "style_world",
                    "resource_id": wdict.get("id", ""),
                    "title": wdict.get("name", wdict.get("id", "")),
                    "subtitle": wdict.get("form", ""),
                    "url": "",
                    "image_url": "",
                    "tags": list((wdict.get("facets") or {}).get("emotion") or []),
                    "note": (wdict.get("grammar") or {}).get("palette_material", ""),
                }
            )

    if prov in ("all", "genimages"):
        for run in wstore.list_runs()[:30]:
            for art in run.artifacts:
                if not art.path:
                    continue
                rel = art.path.lstrip("/")
                items.append(
                    {
                        "provider": "genimages",
                        "kind": "asset",
                        "resource_id": f"{run.run_id}:{art.id}",
                        "title": art.label or run.title or art.id,
                        "subtitle": f"{run.group or '默认'} · {art.kind.value}",
                        "url": "",
                        "image_url": f"/thumb/{run.run_id}/{rel}",
                        "tags": [run.group] if run.group else [],
                        "note": f"{run.run_id}/{art.id}",
                    }
                )
                if len(items) >= 120:
                    break
            if len(items) >= 120:
                break

    if prov in ("all", "components"):
        for rec in catalog_store.load_recipes():
            rd = rec.to_dict()
            items.append(
                {
                    "provider": "components",
                    "kind": RepresentationKind.LIVE_COMPONENT.value,
                    "resource_id": rd.get("id", ""),
                    "title": rd.get("title", rd.get("id", "")),
                    "subtitle": f"{rd.get('family_id', '')} · {rd.get('framework', '')}",
                    "url": "",
                    "image_url": "",
                    "tags": [t for t in [rd.get("family_id", ""), rd.get("framework", "")] if t],
                    "note": rd.get("layout_pattern", ""),
                }
            )

    if query:
        items = [
            it
            for it in items
            if query in (it["title"] + " " + it["subtitle"] + " " + it["note"] + " " + " ".join(it["tags"])).lower()
        ]

    return {"total": len(items), "items": items[:80]}
