"""ProductProject persistence, bidirectional PRD sync, V4 hydration, and cross-workbench Resource Catalog."""

from __future__ import annotations

import contextlib
import copy
import fcntl
import hashlib
import json
import os
import shutil
import tempfile
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlparse

from ..catalog import StyleCatalogStore
from ..contracts.collab import NextAction
from ..contracts.design_graph import derive_design_links
from ..contracts.design_system import GroupDesignBundle
from ..contracts.domain_model import DomainArchitecture, DomainEntity, EntityAttribute, UserJourney
from ..contracts.prd import VALID_PLATFORMS, VALID_STATES, PrdEntity, PrdScreenSpec, ProductPRD, ScreenRole
from ..contracts.product_project import (
    ConceptSpace,
    FlowEdge,
    MoodboardItem,
    ProductProject,
    ScreenNode,
    slugify_product_id,
)
from ..suite.product_lint import lint_product_project
from ..suite.resource_providers import build_default_resource_registry
from ..suite.walkthrough import summarize_project_walkthrough
from ..suite.workspace_graph import build_product_workspace
from .design_store import DesignSystemStore
from .reference_store import ReferenceStore
from .workspace import WorkspaceStore


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def _normalize_route(raw: str) -> str:
    text = str(raw or "").strip()
    if not text:
        return ""
    if "://" in text:
        path = urlparse(text).path or "/"
    else:
        path = text.split("?", 1)[0].split("#", 1)[0]
    if not path.startswith("/"):
        path = "/" + path
    if len(path) > 1:
        path = path.rstrip("/")
    return path


def _parse_iso_ts(raw: Any) -> float:
    text = str(raw or "").strip()
    if not text:
        return 0.0
    try:
        dt = datetime.fromisoformat(text.replace("Z", "+00:00"))
        if dt.tzinfo is None:
            dt = dt.replace(tzinfo=timezone.utc)
        return dt.timestamp()
    except ValueError:
        return 0.0


def _truncate_title(text: str, max_len: int = 72) -> str:
    cleaned = " ".join(str(text or "").split())
    if len(cleaned) <= max_len:
        return cleaned
    return cleaned[: max_len - 1].rstrip() + "…"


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


def overlay_product_onto_bundle(
    bundle: GroupDesignBundle,
    project: ProductProject,
) -> GroupDesignBundle:
    """Pure, side-effect-free live projection of a ProductProject onto a GroupDesignBundle.

    Projects product-domain SSOT (`concept.to_brief()`, `nodes`, `edges`,
    `architecture.entities`, `architecture.journeys`, `ux_scene_graph_path`) onto
    a fresh copy of `bundle` while strictly preserving visual-engine data
    (`product`, `design_system`, `visual_contract`, and per-screen `binding_ids`,
    `revisions`, `required_assets`, `ux_scene_id`).
    """
    group = bundle.group.strip() or project.visual_group.strip()
    brief = project.concept.to_brief()
    first_brief_line = next(
        (ln.lstrip("# ").strip() for ln in project.concept.body_md.splitlines() if ln.strip()),
        "",
    )
    if not brief.vision and first_brief_line:
        brief.vision = first_brief_line

    existing_by_id = {s.screen_id: s for s in bundle.prd.screens} if bundle.prd is not None else {}
    transitions_map: dict[str, list[str]] = {}
    for edge in project.edges:
        targets = transitions_map.setdefault(edge.from_screen, [])
        if edge.to_screen and edge.to_screen not in targets:
            targets.append(edge.to_screen)

    prd_screens: list[PrdScreenSpec] = []
    for node in project.nodes:
        old = existing_by_id.get(node.screen_id)
        try:
            role = ScreenRole(node.role)
        except ValueError:
            role = ScreenRole.COMPANION
        platforms = [p.lower() for p in node.platforms if p.lower() in VALID_PLATFORMS] or ["web"]
        states = [s.lower() for s in node.states if s.lower() in VALID_STATES] or ["default"]
        if node.screen_id in transitions_map:
            transitions_to = list(transitions_map[node.screen_id])
        elif old is not None and not project.edges:
            transitions_to = list(old.transitions_to)
        else:
            transitions_to = []
        required_assets = (
            list(old.required_assets)
            if old is not None and old.required_assets
            else [a.resource_id for a in node.bound_assets if a.resource_id]
        )
        summary = node.summary or node.user_goal
        if not summary and node.spec_md.strip():
            summary = node.spec_md.strip().splitlines()[0].lstrip("# ").strip()
        wf_blocks = (
            copy.deepcopy(node.wireframe)
            if node.wireframe
            else (copy.deepcopy(old.wireframe_blocks) if old is not None else [])
        )
        prd_screens.append(
            PrdScreenSpec(
                screen_id=node.screen_id,
                title=node.title,
                route=node.route or "/",
                role=role,
                ux_scene_id=node.ux_scene_id or (old.ux_scene_id if old is not None else ""),
                platforms=platforms,
                states=states,
                summary=summary,
                key_blocks=list(node.key_blocks),
                required_assets=required_assets,
                transitions_to=transitions_to,
                binding_ids=dict(old.binding_ids) if old is not None else {},
                revisions=(
                    {ck: copy.deepcopy(chain) for ck, chain in old.revisions.items()}
                    if old is not None
                    else {}
                ),
                wireframe_blocks=wf_blocks,
            )
        )

    if project.architecture.entities:
        prd_entities = [
            PrdEntity(
                name=e.name,
                fields=[a.name for a in e.attributes],
                invariants=list(e.invariants),
            )
            for e in project.architecture.entities
        ]
    else:
        prd_entities = copy.deepcopy(bundle.prd.entities) if bundle.prd is not None else []

    if project.architecture.journeys:
        prd_journeys = [j.title for j in project.architecture.journeys if j.title.strip()]
    else:
        prd_journeys = list(bundle.prd.journeys) if bundle.prd is not None else []

    prd = ProductPRD(
        group=group,
        version=bundle.prd.version if bundle.prd is not None else "1.0",
        summary=(
            project.concept.vision
            or first_brief_line
            or project.tagline
            or (bundle.prd.summary if bundle.prd is not None else "")
        ),
        entities=prd_entities,
        journeys=prd_journeys,
        screens=prd_screens,
        ux_scene_graph_path=(
            project.ux_scene_graph_path
            or (bundle.prd.ux_scene_graph_path if bundle.prd is not None else "")
        ),
        brief=brief,
    )
    return GroupDesignBundle(
        group=group,
        product=copy.deepcopy(bundle.product),
        design_system=copy.deepcopy(bundle.design_system),
        visual_contract=copy.deepcopy(bundle.visual_contract),
        prd=prd,
        brief=brief,
    )


def sync_project_to_design_store(
    project: ProductProject,
    design_store: DesignSystemStore,
) -> GroupDesignBundle | None:
    """Explicitly project a ProductProject's concept, flow, and screens into DesignSystemStore.

    Preserves existing slot revisions, binding_ids, entities, and journeys on ProductPRD
    so `genimages suite run` and `stale` hash detection stay in sync with ProductProject.
    """
    group = project.visual_group.strip()
    if not group:
        return None

    raw_bundle = design_store.load_bundle(group, reconcile_product=False)
    projected = overlay_product_onto_bundle(raw_bundle, project)
    if projected.brief is not None:
        design_store.save_brief(group, projected.brief)
    assert projected.prd is not None
    return design_store.save_prd(projected.prd, preserve_revisions=True)


class ProductProjectStore:
    """Manages independent `ProductProject` aggregates under `<root>/_products/<id>/`."""

    def __init__(self, root_dir: str | Path) -> None:
        self.root_dir = Path(root_dir).expanduser().resolve()
        self.products_dir = self.root_dir / "_products"

    def ensure_dirs(self) -> None:
        self.products_dir.mkdir(parents=True, exist_ok=True)

    def _project_dir(self, project_id: str) -> Path:
        return self.products_dir / slugify_product_id(project_id)

    def _exists_on_disk(self, project_id: str) -> bool:
        return (self._project_dir(project_id) / "meta.json").is_file()

    def _lock_path(self, project_id: str) -> Path:
        return self.products_dir / f".{slugify_product_id(project_id)}.lock"

    @contextlib.contextmanager
    def _lock(self, project_id: str) -> Iterator[None]:
        self.ensure_dirs()
        lock_path = self._lock_path(project_id)
        with lock_path.open("a+", encoding="utf-8") as fh:
            fcntl.flock(fh.fileno(), fcntl.LOCK_EX)
            try:
                yield
            finally:
                fcntl.flock(fh.fileno(), fcntl.LOCK_UN)

    def _atomic_write_text(self, path: Path, text: str) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        fd, tmp_name = tempfile.mkstemp(dir=str(path.parent), suffix=".tmp")
        try:
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                f.write(text)
            os.replace(tmp_name, path)
        except Exception:
            if os.path.exists(tmp_name):
                os.unlink(tmp_name)
            raise

    def _atomic_write(self, path: Path, payload: dict[str, Any]) -> None:
        self._atomic_write_text(path, json.dumps(payload, ensure_ascii=False, indent=2))

    def _write_directory_aggregate(self, project: ProductProject) -> None:
        """Persist a ProductProject as a Git-native directory aggregate."""
        pdir = self._project_dir(project.id)
        screens_dir = pdir / "screens"
        pdir.mkdir(parents=True, exist_ok=True)
        screens_dir.mkdir(parents=True, exist_ok=True)

        full = project.to_dict()
        concept_meta = dict(full.get("concept") or {})
        brief_md = str(concept_meta.pop("body_md", "") or "")

        meta_payload = {
            "schema_version": full.get("schema_version", "5.0"),
            "id": full["id"],
            "title": full["title"],
            "tagline": full["tagline"],
            "visual_group": full["visual_group"],
            "live_base_url": full["live_base_url"],
            "ux_scene_graph_path": full["ux_scene_graph_path"],
            "rev": full["rev"],
            "active_iteration_id": full["active_iteration_id"],
            "created_at": full["created_at"],
            "updated_at": full["updated_at"],
            "concept": concept_meta,
        }

        stripped_nodes: list[dict[str, Any]] = []
        active_md_files: set[str] = set()
        active_proto_files: set[str] = set()
        for raw_node in (full.get("flow") or {}).get("nodes") or []:
            node_copy = dict(raw_node)
            spec_md = str(node_copy.pop("spec_md", "") or "")
            prototype_html = str(node_copy.pop("prototype_html", "") or "")
            sid = str(node_copy.get("screen_id") or "").strip()
            stripped_nodes.append(node_copy)
            if sid and spec_md.strip():
                md_name = f"{sid}.md"
                active_md_files.add(md_name)
                self._atomic_write_text(screens_dir / md_name, spec_md)
            if sid and prototype_html.strip():
                proto_name = f"{sid}.prototype.html"
                active_proto_files.add(proto_name)
                self._atomic_write_text(screens_dir / proto_name, prototype_html)

        # Remove stale screen markdown / prototype files for deleted screens or emptied specs
        for existing_md in screens_dir.glob("*.md"):
            if existing_md.name not in active_md_files:
                try:
                    existing_md.unlink()
                except OSError:
                    pass
        for existing_proto in screens_dir.glob("*.prototype.html"):
            if existing_proto.name not in active_proto_files:
                try:
                    existing_proto.unlink()
                except OSError:
                    pass

        components_dir = pdir / "components"
        stripped_components: list[dict[str, Any]] = []
        active_comp_preview_files: set[str] = set()
        for raw_comp in full.get("components") or []:
            comp_copy = dict(raw_comp)
            preview_html = str(comp_copy.pop("preview_html", "") or "")
            cid = str(comp_copy.get("component_id") or "").strip()
            stripped_components.append(comp_copy)
            if cid and preview_html.strip():
                components_dir.mkdir(parents=True, exist_ok=True)
                preview_name = f"{cid}.preview.html"
                active_comp_preview_files.add(preview_name)
                self._atomic_write_text(components_dir / preview_name, preview_html)

        if components_dir.is_dir():
            for existing_preview in components_dir.glob("*.preview.html"):
                if existing_preview.name not in active_comp_preview_files:
                    try:
                        existing_preview.unlink()
                    except OSError:
                        pass

        graph_payload = {
            "nodes": stripped_nodes,
            "edges": (full.get("flow") or {}).get("edges") or [],
            "components": stripped_components,
            "feature_space": full.get("feature_space") or {},
            "architecture": full.get("architecture") or {},
            "links": [lnk.to_dict() for lnk in derive_design_links(project)],
        }

        stream_payload = {
            "iterations": full.get("iterations") or [],
            "feedbacks": full.get("feedbacks") or [],
            "collab": full.get("collab") or {"threads": [], "decisions": [], "proposals": []},
        }

        briefs_payload = {
            "schema_version": "1.0",
            "briefs": full.get("asset_briefs") or [],
        }

        self._atomic_write_text(pdir / "brief.md", brief_md)
        self._atomic_write(pdir / "graph.json", graph_payload)
        self._atomic_write(pdir / "stream.json", stream_payload)
        self._atomic_write(pdir / "briefs.json", briefs_payload)
        self._atomic_write(pdir / "meta.json", meta_payload)

    def _load_from_directory(self, pdir: Path) -> ProductProject | None:
        meta_path = pdir / "meta.json"
        if not meta_path.is_file():
            return None
        meta = json.loads(meta_path.read_text(encoding="utf-8"))
        if not isinstance(meta, dict):
            return None

        brief_path = pdir / "brief.md"
        brief_md = brief_path.read_text(encoding="utf-8") if brief_path.is_file() else ""
        concept_data = dict(meta.get("concept") or {}) if isinstance(meta.get("concept"), dict) else {}
        if "body_md" not in concept_data or brief_path.is_file():
            concept_data["body_md"] = brief_md

        graph_path = pdir / "graph.json"
        graph = json.loads(graph_path.read_text(encoding="utf-8")) if graph_path.is_file() else {}
        if not isinstance(graph, dict):
            graph = {}

        screens_dir = pdir / "screens"
        raw_nodes: list[dict[str, Any]] = []
        for n in graph.get("nodes") or []:
            if not isinstance(n, dict):
                continue
            ncopy = dict(n)
            sid = str(ncopy.get("screen_id") or "").strip()
            if sid:
                md_file = screens_dir / f"{sid}.md"
                if md_file.is_file():
                    ncopy["spec_md"] = md_file.read_text(encoding="utf-8")
                proto_file = screens_dir / f"{sid}.prototype.html"
                if proto_file.is_file():
                    ncopy["prototype_html"] = proto_file.read_text(encoding="utf-8")
            raw_nodes.append(ncopy)

        components_dir = pdir / "components"
        raw_components: list[dict[str, Any]] = []
        for c in graph.get("components") or []:
            if not isinstance(c, dict):
                continue
            ccopy = dict(c)
            cid = str(ccopy.get("component_id") or "").strip()
            if cid:
                preview_file = components_dir / f"{cid}.preview.html"
                if preview_file.is_file():
                    ccopy["preview_html"] = preview_file.read_text(encoding="utf-8")
            raw_components.append(ccopy)

        stream_path = pdir / "stream.json"
        stream = json.loads(stream_path.read_text(encoding="utf-8")) if stream_path.is_file() else {}
        if not isinstance(stream, dict):
            stream = {}

        briefs_path = pdir / "briefs.json"
        raw_briefs: list[Any] = []
        if briefs_path.is_file():
            briefs_doc = json.loads(briefs_path.read_text(encoding="utf-8"))
            if isinstance(briefs_doc, dict) and isinstance(briefs_doc.get("briefs"), list):
                raw_briefs = briefs_doc["briefs"]
            elif isinstance(briefs_doc, list):
                raw_briefs = briefs_doc

        combined: dict[str, Any] = {
            "schema_version": meta.get("schema_version", "5.0"),
            "id": meta.get("id") or pdir.name,
            "title": meta.get("title") or meta.get("id") or pdir.name,
            "tagline": meta.get("tagline") or "",
            "visual_group": meta.get("visual_group") or "",
            "live_base_url": meta.get("live_base_url") or "",
            "ux_scene_graph_path": meta.get("ux_scene_graph_path") or "",
            "rev": meta.get("rev", 1),
            "active_iteration_id": meta.get("active_iteration_id") or "",
            "created_at": meta.get("created_at") or "",
            "updated_at": meta.get("updated_at") or "",
            "concept": concept_data,
            "flow": {
                "nodes": raw_nodes,
                "edges": graph.get("edges") or [],
            },
            "components": raw_components,
            "asset_briefs": raw_briefs,
            "feature_space": graph.get("feature_space") or {},
            "architecture": graph.get("architecture") or {},
            "iterations": stream.get("iterations") or [],
            "feedbacks": stream.get("feedbacks") or [],
            "collab": stream.get("collab") or {"threads": [], "decisions": [], "proposals": []},
        }
        return ProductProject.from_dict(combined, lenient=True)

    def _prepare_for_save(self, project: ProductProject) -> None:
        project.updated_at = _now_iso()
        project.concept.content_hash = project.concept.compute_hash()
        for node in project.nodes:
            node.content_hash = node.compute_hash()
        for feat in project.feature_space.features:
            feat.content_hash = feat.compute_hash()
        project.validate()

    def save(self, project: ProductProject) -> ProductProject:
        self._prepare_for_save(project)
        with self._lock(project.id):
            self._write_directory_aggregate(project)
        return project

    def mutate(
        self,
        project_id: str,
        fn: Callable[[ProductProject], Any],
        *,
        expected_rev: int | None = None,
        design_store: DesignSystemStore | None = None,
        reference_store: ReferenceStore | None = None,
    ) -> tuple[ProductProject, Any]:
        """Transactional Unit-of-Work: holds flock across load -> check_rev -> fn -> validate -> hash -> atomic_write."""
        with self._lock(project_id):
            project = self.load_raw(project_id)
            if project is None and design_store is not None:
                project = self.get_project(
                    project_id,
                    design_store=design_store,
                    reference_store=reference_store,
                )
            if project is None:
                raise FileNotFoundError(f"未找到产品项目：{project_id}")
            if expected_rev is not None:
                project.check_rev(expected_rev)
            result = fn(project)
            self._prepare_for_save(project)
            self._write_directory_aggregate(project)
            return project, result

    def load_raw(self, project_id: str) -> ProductProject | None:
        pdir = self._project_dir(project_id)
        if not (pdir / "meta.json").is_file():
            return None
        return self._load_from_directory(pdir)

    def load(self, project_id: str) -> ProductProject | None:
        """Load a persisted ProductProject directly from disk (read-only)."""
        return self.load_raw(project_id)

    def get_project(
        self,
        project_id: str,
        *,
        design_store: DesignSystemStore | None = None,
        reference_store: ReferenceStore | None = None,
    ) -> ProductProject | None:
        """Load a persisted ProductProject or return an in-memory legacy projection without writing to disk."""
        existing = self.load_raw(project_id)
        if existing is not None:
            return existing
        if design_store is None:
            return None
        target_slug = slugify_product_id(project_id)
        for proj in self.list_projects(design_store=design_store, reference_store=reference_store):
            if proj.id == target_slug or proj.visual_group == project_id:
                return proj
        return None

    def delete(self, project_id: str) -> bool:
        pdir = self._project_dir(project_id)
        if not pdir.is_dir():
            return False
        removed = False
        with self._lock(project_id):
            if pdir.is_dir():
                shutil.rmtree(pdir)
                removed = True
        if removed:
            self._lock_path(project_id).unlink(missing_ok=True)
        return removed

    def list_projects(
        self,
        *,
        design_store: DesignSystemStore | None = None,
        reference_store: ReferenceStore | None = None,
    ) -> list[ProductProject]:
        """List persisted directory-backed projects plus read-only in-memory projections for legacy PRD bundles (no write-on-GET)."""
        by_id: dict[str, ProductProject] = {}
        linked_groups: set[str] = set()
        if self.products_dir.is_dir():
            for entry in sorted(self.products_dir.iterdir()):
                if not entry.is_dir() or entry.name.startswith("."):
                    continue
                if not (entry / "meta.json").is_file():
                    continue
                try:
                    proj = self._load_from_directory(entry)
                    if proj is None:
                        continue
                    by_id[proj.id] = proj
                    if proj.visual_group:
                        linked_groups.add(proj.visual_group)
                except Exception:
                    continue

        # Read-only in-memory hydration for legacy PRD-backed GroupDesignBundles (never writes to disk)
        if design_store is not None:
            for bundle in design_store.list_bundles():
                if bundle.prd is None or bundle.group in linked_groups:
                    continue
                migrated = self.migrate_from_bundle(bundle, reference_store=reference_store, persist=False)
                if migrated.id not in by_id:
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
        persist: bool = False,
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
        concept.content_hash = concept.compute_hash()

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
                node.content_hash = node.compute_hash()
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

        arch_entities: list[DomainEntity] = []
        arch_journeys: list[UserJourney] = []
        if bundle.prd is not None:
            for pe in bundle.prd.entities:
                arch_entities.append(
                    DomainEntity(
                        entity_id=slugify_product_id(pe.name),
                        name=pe.name,
                        attributes=[EntityAttribute(name=f) for f in pe.fields],
                        invariants=list(pe.invariants),
                    )
                )
            for idx_j, jtext in enumerate(bundle.prd.journeys):
                if str(jtext or "").strip():
                    arch_journeys.append(
                        UserJourney(
                            journey_id=f"jrn-{idx_j + 1:02d}",
                            title=str(jtext).strip(),
                        )
                    )

        proj = ProductProject(
            id=pid,
            title=bundle.product.title or bundle.group,
            tagline=bundle.product.core_jobs[0] if bundle.product.core_jobs else "",
            visual_group=bundle.group,
            live_base_url=live_base_url,
            ux_scene_graph_path=bundle.prd.ux_scene_graph_path if bundle.prd else "",
            architecture=DomainArchitecture(entities=arch_entities, journeys=arch_journeys),
            concept=concept,
            nodes=nodes,
            edges=edges,
        )
        return self.save(proj) if persist else proj

    def create_project(
        self,
        *,
        title: str,
        tagline: str = "",
        concept_md: str = "",
        project_id: str = "",
        visual_group: str = "",
        live_base_url: str = "",
    ) -> ProductProject:
        pid = slugify_product_id(project_id or title)
        if self._exists_on_disk(pid):
            raise ValueError(f"产品项目已存在：{pid}")
        concept = ConceptSpace(vision=tagline.strip(), body_md=str(concept_md or ""))
        concept.content_hash = concept.compute_hash()
        home_node = ScreenNode(
            screen_id="home",
            title="首页入口",
            route="/",
            role="anchor",
            x=80.0,
            y=80.0,
            summary="核心价值主张与首要行动入口",
            key_blocks=["顶部导航", "主视觉价值主张", "核心行动按钮"],
        )
        home_node.content_hash = home_node.compute_hash()
        proj = ProductProject(
            id=pid,
            title=title.strip(),
            tagline=tagline.strip(),
            visual_group=visual_group.strip(),
            live_base_url=live_base_url.strip(),
            concept=concept,
            nodes=[home_node],
        )
        return self.save(proj)


def _compute_next_actions(
    project: ProductProject,
    *,
    hydrated_nodes: list[dict[str, Any]],
    todos: dict[str, Any],
    lint: dict[str, Any] | None = None,
) -> list[dict[str, str]]:
    actions: list[NextAction] = []

    # 0. Lint errors (P0) & warnings (P1)
    if lint:
        err_cnt = int(lint.get("error_count", 0) or 0)
        warn_cnt = int(lint.get("warning_count", 0) or 0)
        if err_cnt > 0:
            first_err = next((i for i in (lint.get("issues") or []) if i.get("severity") == "error"), None)
            actions.append(
                NextAction(
                    id="lint-errors",
                    stage="architecture",
                    priority="p0",
                    title=f"修复 {err_cnt} 项设计图谱一致性错误（Lint）",
                    reason=str(first_err.get("message") or "存在跨层悬空引用或状态机定义错误") if first_err else "存在一致性错误",
                    owner="agent",
                    cli_command=f"genimages product lint {project.id}",
                    prompt_hint="运行 genimages product lint 并修复所有 severity=error 的跨层不一致项。",
                )
            )
        if warn_cnt > 0:
            first_warn = next((i for i in (lint.get("issues") or []) if i.get("severity") == "warning"), None)
            actions.append(
                NextAction(
                    id="lint-warnings",
                    stage="features",
                    priority="p1",
                    title=f"收敛 {warn_cnt} 项设计图谱告警（Lint）",
                    reason=str(first_warn.get("message") or "存在未落屏 MVP、孤立实体或未分诊高优反馈") if first_warn else "存在一致性告警",
                    owner="agent",
                    cli_command=f"genimages product lint {project.id}",
                    prompt_hint="检查 genimages product lint 输出的 warning 项，补齐功能-页面-实体闭环。",
                )
            )

    # 0b. Untriaged P0/P1 feedbacks
    for fb in project.feedbacks:
        if fb.status == "new" and fb.severity in ("p0", "p1"):
            actions.append(
                NextAction(
                    id=f"feedback-{fb.feedback_id}",
                    stage="verify",
                    priority=fb.severity,
                    title=f"分诊反馈：{fb.title}",
                    reason=f"来源 {fb.source} · 目标 {fb.target_ref or '全局'} 尚未分诊或转化",
                    owner="human",
                    cli_command=f"genimages product feedback {project.id} --promote {fb.feedback_id} --target topic",
                    prompt_hint=f"评估反馈 {fb.feedback_id}，决定转为探索议题、迭代功能或更新状态。",
                )
            )

    # 0c. Exploring topics awaiting decision
    for topic in project.feature_space.topics:
        if topic.status == "exploring":
            actions.append(
                NextAction(
                    id=f"topic-{topic.topic_id}",
                    stage="features",
                    priority="p1",
                    title=f"拍板探索议题：{topic.title}",
                    reason=f"当前有 {len(topic.options)} 个候选方案待决策",
                    owner="human",
                    cli_command=f"genimages product explore {project.id} --decide {topic.topic_id} --option <option_id>",
                    prompt_hint=f"对比探索议题 {topic.topic_id} 的候选方案优缺点并拍板采纳。",
                )
            )

    # 1. Pending proposals (human review P0)
    for prop in project.proposals:
        if prop.status == "pending":
            actions.append(
                NextAction(
                    id=f"proposal-{prop.proposal_id}",
                    stage=prop.target_stage,
                    priority="p0",
                    title=f"审批提案：{prop.title}",
                    reason=prop.rationale_md.strip().splitlines()[0] if prop.rationale_md.strip() else "待确认的变更提案",
                    owner="human",
                    cli_command=f"genimages product proposal {project.id} --apply {prop.proposal_id}",
                    prompt_hint=f"审阅提案 {prop.proposal_id}（{prop.patch_type}）并决定采纳或驳回。",
                )
            )

    # 2. Hard defects on audited routes (P0)
    hard_routes = [
        (n["route"], int(n["screen_audit"].get("hard_defects", 0) or 0))
        for n in hydrated_nodes
        if n["screen_audit"].get("audited") and int(n["screen_audit"].get("hard_defects", 0) or 0) > 0
    ]
    if hard_routes:
        total_hard = sum(c for _, c in hard_routes)
        actions.append(
            NextAction(
                id="audit-hard-defects",
                stage="verify",
                priority="p0",
                title=f"修复 {total_hard} 项实机探针硬缺陷",
                reason=f"受影响路由：{', '.join(r for r, _ in hard_routes[:5])}",
                owner="agent",
                cli_command=f"genimages product show {project.id}",
                prompt_hint="查看各路由 screen_audit.findings 并优先清零所有硬缺陷。",
            )
        )

    # 3. Stale visual slots (P0)
    stale_slots = todos.get("stale_slots") or []
    if stale_slots and project.visual_group:
        stale_sids = ",".join(dict.fromkeys(str(s.get("screen_id") or "") for s in stale_slots if s.get("screen_id")))
        actions.append(
            NextAction(
                id="slots-stale",
                stage="system",
                priority="p0",
                title=f"重绘 {len(stale_slots)} 个已过期的视觉画板",
                reason=f"页面规约或设计系统变更触发过期：{stale_sids}",
                owner="agent",
                cli_command=f"genimages suite run --group {project.visual_group} --screens {stale_sids}",
                prompt_hint=f"为 {project.visual_group} 的过期页面（{stale_sids}）重新生成高保真稿。",
            )
        )

    # 4. Open discussion threads
    for thr in project.threads:
        if thr.status != "open":
            continue
        if thr.target_ref == "concept":
            st = "concept"
        elif thr.target_ref == "system":
            st = "system"
        else:
            st = "flow"
        actions.append(
            NextAction(
                id=f"thread-{thr.thread_id}",
                stage=st,
                priority="p0" if thr.kind == "issue" else "p1",
                title=f"回应讨论：{thr.title}",
                reason=f"锚点 {thr.target_ref} 存在未关闭的 {thr.kind}",
                owner="agent",
                cli_command=f"genimages product thread {project.id} --reply {thr.thread_id} --body '...'",
                prompt_hint=f"查看讨论线程 {thr.thread_id}（{thr.target_ref}）并给出方案或提交提案。",
            )
        )

    # 5. Empty concept / body_md
    if not project.concept.vision.strip() and not project.concept.body_md.strip():
        actions.append(
            NextAction(
                id="concept-draft",
                stage="concept",
                priority="p1",
                title="补充产品愿景与自由想法草稿",
                reason="Stage 01 概念空间尚无 vision 或 Markdown 叙事草稿",
                owner="human",
                cli_command=f"genimages product set-concept {project.id} --json @concept.json",
                prompt_hint=f"围绕 {project.title} 整理产品愿景、核心体验原则与用户画像，并写入 concept.body_md。",
            )
        )

    # 6. Unauthored wireframes
    unauthored = [n["screen_id"] for n in hydrated_nodes if not n.get("wireframe_authored")]
    if unauthored:
        actions.append(
            NextAction(
                id="wireframes-unauthored",
                stage="flow",
                priority="p1",
                title=f"为 {len(unauthored)} 个页面编写结构线框",
                reason=f"以下页面仍使用自动推导线框：{', '.join(unauthored[:5])}",
                owner="agent",
                cli_command=f"genimages product set-flow {project.id} --json @flow.json",
                prompt_hint=f"为页面 {', '.join(unauthored[:5])} 编写具体 WireframeBlock 布局与 spec_md。",
            )
        )

    # 7. Missing visual slots
    missing_slots = todos.get("missing_slots") or []
    if missing_slots and project.visual_group:
        actions.append(
            NextAction(
                id="slots-missing",
                stage="system",
                priority="p1",
                title=f"补齐 {len(missing_slots)} 个缺失的高保真画板",
                reason="部分页面槽位尚未生成视觉稿",
                owner="agent",
                cli_command=f"genimages suite run --group {project.visual_group} --only-missing",
                prompt_hint=f"运行多屏套件补齐 {project.visual_group} 缺失的页面槽位。",
            )
        )

    # 8. Unaudited routes
    unaudited_routes = [n["route"] for n in hydrated_nodes if not n["screen_audit"].get("audited")]
    if unaudited_routes and (project.live_base_url or any(n["screen_audit"].get("audited") for n in hydrated_nodes)):
        target_url = (
            f"{project.live_base_url.rstrip('/')}{unaudited_routes[0]}"
            if project.live_base_url
            else unaudited_routes[0]
        )
        actions.append(
            NextAction(
                id="routes-unaudited",
                stage="verify",
                priority="p1",
                title=f"对 {len(unaudited_routes)} 个未实测路由运行探针走查",
                reason=f"尚未采集探针数据：{', '.join(unaudited_routes[:5])}",
                owner="agent",
                cli_command=f"python3 ux.py probe {target_url}",
                prompt_hint=f"对未实测路由 {', '.join(unaudited_routes[:5])} 执行实机探针并归档报告。",
            )
        )

    # 9. P2 advisories on audited routes
    total_advisories = sum(
        int(n["screen_audit"].get("advisory_count", 0) or 0)
        for n in hydrated_nodes
        if n["screen_audit"].get("audited")
    )
    if total_advisories > 0:
        actions.append(
            NextAction(
                id="audit-advisories",
                stage="verify",
                priority="p2",
                title=f"排查 {total_advisories} 项 P2 走查建议",
                reason="实机探针存在可进一步打磨的视觉与交互建议",
                owner="agent",
                cli_command=f"genimages product show {project.id}",
                prompt_hint="查阅 screen_audit.findings 中的 P2 项，按影响面逐项收敛。",
            )
        )

    priority_order = {"p0": 0, "p1": 1, "p2": 2}
    actions.sort(key=lambda a: (priority_order.get(a.priority, 9), a.stage, a.id))
    return [a.to_dict() for a in actions]


VALID_HYDRATE_SECTIONS = frozenset(
    {"concept", "features", "architecture", "flow", "system", "verify", "collab"}
)


def _parse_sections(sections: str | list[str] | set[str] | None) -> list[str]:
    if not sections:
        return []
    if isinstance(sections, str):
        raw_items = [s.strip().lower() for s in sections.split(",") if s.strip()]
    else:
        raw_items = [str(s).strip().lower() for s in sections if str(s).strip()]
    invalid = [s for s in raw_items if s not in VALID_HYDRATE_SECTIONS]
    if invalid:
        raise ValueError(
            f"无效的 sections: {', '.join(invalid)}（可选：{', '.join(sorted(VALID_HYDRATE_SECTIONS))}）"
        )
    return list(dict.fromkeys(raw_items))


def _apply_sections_filter(payload: dict[str, Any], sections: list[str]) -> dict[str, Any]:
    if not sections:
        return payload
    requested = set(sections)
    envelope_keys = (
        "schema_version",
        "view",
        "id",
        "title",
        "tagline",
        "visual_group",
        "live_base_url",
        "ux_scene_graph_path",
        "rev",
        "active_iteration_id",
        "iterations",
        "stage_progress",
        "stats",
        "lint",
        "next_actions",
        "updated_at",
        "iteration_filter",
    )
    out: dict[str, Any] = {k: payload[k] for k in envelope_keys if k in payload}
    out["sections"] = list(sections)
    section_keys: dict[str, tuple[str, ...]] = {
        "concept": ("concept",),
        "features": ("feature_space",),
        "architecture": ("architecture", "entities", "journeys"),
        "flow": ("flow",),
        "system": (
            "components",
            "design_system",
            "assets",
            "assets_count",
            "baseline_regions",
            "baseline_regions_count",
            "recipes",
            "todos",
            "readiness",
        ),
        "verify": ("feedbacks", "audit_summary"),
        "collab": ("collab",),
    }
    for sec in sections:
        if sec not in requested:
            continue
        for k in section_keys[sec]:
            if k in payload:
                out[k] = payload[k]
    return out


def _strip_summary_fields(payload: dict[str, Any]) -> dict[str, Any]:
    """Produce a genuinely slim (<15 KB) low-token summary view."""
    out = dict(payload)
    out["view"] = "summary"
    out.pop("entities", None)
    out.pop("journeys", None)

    concept = dict(out.get("concept") or {})
    concept.pop("body_md", None)
    out["concept"] = concept

    out["iterations"] = [
        {k: v for k, v in it.items() if k not in ("goal_md", "scope_notes_md")}
        for it in (out.get("iterations") or [])
    ]
    out["feedbacks"] = [
        {k: v for k, v in fb.items() if k != "body_md"}
        for fb in (out.get("feedbacks") or [])
    ]

    fs = dict(out.get("feature_space") or {})
    fs.pop("overview_md", None)
    fs["topics"] = [
        {
            **{k: v for k, v in t.items() if k != "problem_md"},
            "options": [{k: v for k, v in o.items() if k != "rationale_md"} for o in (t.get("options") or [])],
        }
        for t in (fs.get("topics") or [])
    ]
    fs["features"] = [
        {k: v for k, v in f.items() if k != "description_md"}
        for f in (fs.get("features") or [])
    ]
    out["feature_space"] = fs

    arch = dict(out.get("architecture") or {})
    arch.pop("overview_md", None)
    arch["entities"] = [
        {k: v for k, v in e.items() if k != "notes_md"}
        for e in (arch.get("entities") or [])
    ]
    arch["rules"] = [
        {k: v for k, v in r.items() if k != "rule_md"}
        for r in (arch.get("rules") or [])
    ]
    arch["journeys"] = [
        {k: v for k, v in j.items() if k != "narrative_md"}
        for j in (arch.get("journeys") or [])
    ]
    out["architecture"] = arch

    flow = dict(out.get("flow") or {})
    compact_nodes: list[dict[str, Any]] = []
    for n in flow.get("nodes") or []:
        cn = {
            k: v
            for k, v in n.items()
            if k not in ("spec_md", "prototype_html", "wireframe", "wireframe_blocks", "slots")
        }
        cn["slots_count"] = len(n.get("slots") or [])
        if isinstance(cn.get("screen_audit"), dict):
            sa = dict(cn["screen_audit"])
            sa.pop("findings", None)
            cn["screen_audit"] = sa
        compact_nodes.append(cn)
    flow["nodes"] = compact_nodes
    out["flow"] = flow

    out["components"] = [
        {
            **{k: v for k, v in c.items() if k != "preview_html"},
            "has_preview": bool(str(c.get("preview_html") or "").strip()),
        }
        for c in (out.get("components") or [])
        if isinstance(c, dict)
    ]

    raw_links = out.pop("links", None) or []
    out["links_count"] = len(raw_links)

    raw_assets = out.pop("assets", None) or []
    out["assets_count"] = len(raw_assets)
    raw_regions = out.pop("baseline_regions", None) or []
    out["baseline_regions_count"] = len(raw_regions)
    out["recipes"] = [
        {
            "id": str(r.get("id") or ""),
            "title": str(r.get("title") or ""),
            "world_id": str(r.get("world_id") or ""),
        }
        for r in (out.get("recipes") or [])
        if isinstance(r, dict)
    ]

    if isinstance(out.get("audit_summary"), dict):
        audit_copy = dict(out["audit_summary"])
        if isinstance(audit_copy.get("latest_probe"), dict):
            lp = dict(audit_copy["latest_probe"])
            lp.pop("top_hard_defects", None)
            lp.pop("top_advisories", None)
            audit_copy["latest_probe"] = lp
        if isinstance(audit_copy.get("probes"), list):
            compact_probes = []
            for p in audit_copy["probes"]:
                if isinstance(p, dict):
                    pc = dict(p)
                    pc.pop("top_hard_defects", None)
                    pc.pop("top_advisories", None)
                    compact_probes.append(pc)
            audit_copy["probes"] = compact_probes
        out["audit_summary"] = audit_copy

    return out


def build_hydrated_product_project(
    project: ProductProject,
    *,
    wstore: WorkspaceStore,
    design_store: DesignSystemStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore | None = None,
    view: str = "full",
    iteration: str = "",
    sections: str | list[str] | set[str] | None = None,
) -> dict[str, Any]:
    """Hydrate a `ProductProject` with cross-workbench visual comps, tokens, lint, and route-scoped audit evidence."""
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

    # Audit summary from project's own ux_scene_graph_path, legacy_ws, OR product-local audits/
    audit_summary = legacy_ws.get("audit_summary") if legacy_ws else None
    if audit_summary is None and project.ux_scene_graph_path:
        sg_path = Path(project.ux_scene_graph_path).expanduser()
        if not sg_path.is_absolute():
            sg_path = (wstore.root_dir.parent / sg_path).resolve()
        proj_dir = sg_path.parent.parent if sg_path.parent.name == ".pm" else sg_path.parent
        if proj_dir.is_dir():
            audit_summary = summarize_project_walkthrough(proj_dir.name, proj_dir, group=project.visual_group or project.id)
    local_audits_dir = wstore.root_dir / "_products" / project.id / "audits"
    if local_audits_dir.is_dir():
        local_summary = summarize_project_walkthrough(
            project.id,
            local_audits_dir.parent,
            group=project.visual_group or project.id,
            experiments_dir=local_audits_dir,
        )
        if audit_summary is None:
            audit_summary = local_summary
        elif local_summary.get("probes") or local_summary.get("visual_diffs"):
            audit_summary = {
                **audit_summary,
                "probes": list(local_summary.get("probes") or []) + list(audit_summary.get("probes") or []),
                "visual_diffs": list(local_summary.get("visual_diffs") or []) + list(audit_summary.get("visual_diffs") or []),
            }
            if audit_summary["probes"]:
                audit_summary["latest_probe"] = audit_summary["probes"][0]
                audit_summary["total_hard_defects"] = audit_summary["probes"][0]["hard_defect_count"]

    probes_by_route: dict[str, dict[str, Any]] = {}
    probes_by_screen: dict[str, dict[str, Any]] = {}
    if audit_summary:
        sorted_probes = sorted(
            (p for p in (audit_summary.get("probes") or []) if isinstance(p, dict)),
            key=lambda p: (_parse_iso_ts(p.get("generated_at")), float(p.get("mtime") or 0.0)),
            reverse=True,
        )
        audit_summary["probes"] = sorted_probes
        if sorted_probes:
            audit_summary["latest_probe"] = sorted_probes[0]
        for probe in sorted_probes:
            if not isinstance(probe, dict):
                continue
            target_str = str(probe.get("target") or "")
            route_key = _normalize_route(target_str)
            if route_key.startswith("/api/products/") and route_key.endswith("/prototype.html"):
                prefix = f"/api/products/{project.id}/screens/"
                if route_key.startswith(prefix):
                    sid = route_key[len(prefix):-len("/prototype.html")]
                    if sid and "/" not in sid:
                        probes_by_screen.setdefault(sid, probe)
                continue
            if project.live_base_url and urlparse(target_str).netloc and urlparse(target_str).netloc != urlparse(project.live_base_url).netloc:
                continue
            if route_key:
                probes_by_route.setdefault(route_key, probe)

    # Hydrate each ScreenNode with 5 polymorphic representations & route-scoped audit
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
        if project.live_base_url and (node.live_path or node.route):
            base = project.live_base_url.rstrip("/")
            rel = node.live_path or node.route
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

        # Route-scoped probe matching (supports live routes AND Studio prototype URLs)
        node_route_key = _normalize_route(live_url or node.live_path or node.route)
        matched_probe = probes_by_route.get(node_route_key)
        if matched_probe is None and node.prototype_html.strip():
            # Even when a live_base_url exists, a probe against the Studio prototype still counts
            # as evidence for this screen (never drop it silently).
            matched_probe = probes_by_screen.get(node.screen_id)
        prototype_path = wstore.root_dir / "_products" / project.id / "screens" / f"{node.screen_id}.prototype.html"
        prototype_sha = ""
        prototype_mtime = 0.0
        if prototype_path.is_file():
            try:
                prototype_bytes = prototype_path.read_bytes()
                prototype_sha = hashlib.sha256(prototype_bytes).hexdigest()
                prototype_mtime = prototype_path.stat().st_mtime
            except OSError:
                prototype_sha = ""
                prototype_mtime = 0.0
        if matched_probe is not None:
            gaps = list(matched_probe.get("coverage_gaps") or [])
            probe_ts = _parse_iso_ts(matched_probe.get("generated_at")) or float(matched_probe.get("mtime") or 0.0)
            stale = bool(prototype_mtime and probe_ts and prototype_mtime > probe_ts + 1.0)
            stale_reason = "原型文件在探针生成之后被修改，需重新探测" if stale else ""
            screen_audit = {
                "audited": not gaps and not stale,
                "coverage_gaps": gaps,
                "stale": stale,
                "stale_reason": stale_reason,
                "probe_file": str(matched_probe.get("file") or ""),
                "target": str(matched_probe.get("target") or ""),
                "generated_at": str(matched_probe.get("generated_at") or ""),
                "prototype_sha256": prototype_sha,
                "hard_defects": int(matched_probe.get("hard_defect_count", 0) or 0),
                "advisory_count": int(matched_probe.get("advisory_count", 0) or 0),
                "findings": (
                    list(matched_probe.get("top_hard_defects") or [])
                    + list(matched_probe.get("top_advisories") or [])
                )[:30],
                "visual_diffs": screen_vdiff,
            }
        else:
            screen_audit = {
                "audited": False,
                "coverage_gaps": [],
                "stale": False,
                "stale_reason": "",
                "probe_file": "",
                "target": "",
                "generated_at": "",
                "prototype_sha256": prototype_sha,
                "hard_defects": 0,
                "advisory_count": 0,
                "findings": [],
                "visual_diffs": screen_vdiff,
            }

        has_comp = any(bool(s.get("active_revision")) for s in slots)
        has_proto = bool(node.prototype_html.strip())
        hydrated_nodes.append(
            {
                **node.to_dict(),
                "has_prototype": has_proto,
                "wireframe_authored": wf_authored,
                "wireframe_blocks": [wb.to_dict() for wb in wf_blocks],
                "slots": slots,
                "required_assets": list(legacy_sc.get("required_assets") or []) if legacy_sc else [],
                "live_url": live_url,
                "screen_audit": screen_audit,
                "representation_flags": {
                    "spec": True,
                    "wireframe": True,
                    "prototype": has_proto,
                    "visual_comp": has_comp,
                    "live": bool(live_url),
                    "audit": bool(matched_probe is not None or screen_vdiff),
                },
            }
        )

    design_system = legacy_ws.get("design_system") if legacy_ws else None
    world_id = str((design_system or {}).get("world_id") or "").strip()
    referenced_recipe_ids = {c.recipe_id.strip() for c in project.components if c.recipe_id.strip()}

    # P0 fix: Zero global recipe pollution — strictly filter to matching world_id or explicitly referenced recipe_ids
    recipes: list[dict[str, Any]] = []
    if catalog_store is not None and (world_id or referenced_recipe_ids):
        try:
            for r in catalog_store.load_recipes():
                if (world_id and r.world_id == world_id) or (r.id in referenced_recipe_ids):
                    recipes.append(r.to_dict())
        except Exception:
            recipes = []

    # P0 fix: Full context parity (entities, journeys, baseline_regions, todos, readiness)
    prd_dict = (legacy_ws.get("prd") or {}) if legacy_ws else {}
    if project.architecture.entities:
        entities = [
            {
                "name": e.name,
                "fields": [a.name for a in e.attributes],
                "invariants": list(e.invariants),
            }
            for e in project.architecture.entities
        ]
    else:
        entities = list(prd_dict.get("entities") or [])
    if project.architecture.journeys:
        journeys = [j.title for j in project.architecture.journeys if j.title.strip()]
    else:
        journeys = list(prd_dict.get("journeys") or [])
    baseline_regions = list(legacy_ws.get("baseline_regions") or []) if legacy_ws else []
    todos = (
        legacy_ws.get("todos")
        if legacy_ws and isinstance(legacy_ws.get("todos"), dict)
        else {"missing_slots": [], "stale_slots": [], "revise_requested": [], "missing_assets": []}
    )
    readiness = (
        legacy_ws.get("readiness")
        if legacy_ws and isinstance(legacy_ws.get("readiness"), dict)
        else {
            "total_slots": total_slots,
            "adopted_slots": total_adopted_slots,
            "candidate_slots": 0,
            "missing_slots": 0,
            "stale_slots": 0,
            "revise_slots": 0,
            "total_assets": 0,
            "bound_assets": 0,
            "missing_assets": 0,
            "readiness_pct": 0,
        }
    )

    lint = lint_product_project(project)
    links = [lnk.to_dict() for lnk in derive_design_links(project)]
    next_actions = _compute_next_actions(project, hydrated_nodes=hydrated_nodes, todos=todos, lint=lint)

    # Stage completion indicators for the 5-stage progression bar
    stage_progress = {
        "concept": bool(
            project.concept.body_md.strip()
            or project.concept.vision.strip()
            or project.concept.personas
            or project.concept.moodboard
        ),
        "features": bool(project.feature_space.topics or project.feature_space.features),
        "architecture": bool(
            project.architecture.entities
            or project.architecture.rules
            or project.architecture.journeys
            or project.nodes
        ),
        "flow": len(project.nodes) > 0,
        "system": bool(legacy_ws and (legacy_ws.get("design_system") or legacy_ws.get("assets"))) or len(project.components) > 0,
        "verify": bool(project.live_base_url or (audit_summary and audit_summary.get("latest_probe")) or project.feedbacks),
    }

    payload: dict[str, Any] = {
        "schema_version": "5.0",
        "view": "full",
        "id": project.id,
        "title": project.title,
        "tagline": project.tagline,
        "visual_group": project.visual_group,
        "live_base_url": project.live_base_url,
        "ux_scene_graph_path": project.ux_scene_graph_path,
        "rev": project.rev,
        "active_iteration_id": project.active_iteration_id,
        "iterations": [it.to_dict() for it in project.iterations],
        "feedbacks": [fb.to_dict() for fb in project.feedbacks],
        "feature_space": project.feature_space.to_dict(),
        "architecture": project.architecture.to_dict(),
        "links": links,
        "lint": lint,
        "concept": project.concept.to_dict(),
        "entities": entities,
        "journeys": journeys,
        "flow": {
            "nodes": hydrated_nodes,
            "edges": [e.to_dict() for e in project.edges],
        },
        "components": [c.to_dict() for c in project.components],
        "asset_briefs": [b.to_dict() for b in project.asset_briefs],
        "design_system": design_system,
        "assets": legacy_ws.get("assets", []) if legacy_ws else [],
        "baseline_regions": baseline_regions,
        "recipes": recipes,
        "audit_summary": audit_summary,
        "todos": todos,
        "readiness": readiness,
        "collab": {
            "threads": [t.to_dict() for t in project.threads],
            "decisions": [d.to_dict() for d in project.decisions],
            "proposals": [p.to_dict() for p in project.proposals],
        },
        "stage_progress": stage_progress,
        "stats": {
            "screens_count": len(hydrated_nodes),
            "edges_count": len(project.edges),
            "moodboard_count": len(project.concept.moodboard),
            "adopted_slots": total_adopted_slots,
            "total_slots": total_slots,
            "assets_count": len(legacy_ws.get("assets", [])) if legacy_ws else 0,
            "open_threads": sum(1 for t in project.threads if t.status == "open"),
            "pending_proposals": sum(1 for p in project.proposals if p.status == "pending"),
            "decisions_count": len(project.decisions),
            "iterations_count": len(project.iterations),
            "feedbacks_count": len(project.feedbacks),
            "feedbacks_open": sum(1 for fb in project.feedbacks if fb.status not in ("resolved", "verified", "wontfix")),
            "topics_count": len(project.feature_space.topics),
            "topics_exploring": sum(1 for t in project.feature_space.topics if t.status == "exploring"),
            "features_count": len(project.feature_space.features),
            "entities_count": len(project.architecture.entities),
            "briefs_count": len(project.asset_briefs),
            "briefs_open": sum(1 for b in project.asset_briefs if b.status in ("open", "in_progress")),
            "lint_score": lint["score"],
            "lint_errors": lint["error_count"],
            "lint_warnings": lint["warning_count"],
        },
        "next_actions": next_actions,
        "updated_at": project.updated_at,
    }

    requested_sections = _parse_sections(sections)

    iter_filter = str(iteration or "").strip()
    if iter_filter:
        filtered_fbs = [fb for fb in payload["feedbacks"] if fb.get("iteration_id") == iter_filter]
        fs_dict = dict(payload["feature_space"])
        filtered_topics = [t for t in (fs_dict.get("topics") or []) if t.get("iteration_id") == iter_filter]
        filtered_feats = [f for f in (fs_dict.get("features") or []) if f.get("iteration_id") == iter_filter]
        fs_dict["topics"] = filtered_topics
        fs_dict["features"] = filtered_feats
        payload["feedbacks"] = filtered_fbs
        payload["feature_space"] = fs_dict
        payload["iteration_filter"] = {
            "iteration_id": iter_filter,
            "feedback_ids": [fb["feedback_id"] for fb in filtered_fbs],
            "topic_ids": [t["topic_id"] for t in filtered_topics],
            "feature_ids": [f["feature_id"] for f in filtered_feats],
        }

    if str(view or "full").strip().lower() == "summary":
        payload = _strip_summary_fields(payload)
    if requested_sections:
        payload = _apply_sections_filter(payload, requested_sections)
    return payload


def build_resource_catalog(
    *,
    wstore: WorkspaceStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore,
    provider: str = "all",
    q: str = "",
    limit: int = 60,
    offset: int = 0,
) -> dict[str, Any]:
    """Unified cross-workbench resource catalog delegated to ResourceProviderRegistry."""
    registry = build_default_resource_registry(
        wstore=wstore,
        reference_store=reference_store,
        catalog_store=catalog_store,
    )
    return registry.query(provider=provider, q=q, limit=limit, offset=offset)
