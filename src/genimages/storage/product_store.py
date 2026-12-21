"""ProductProject persistence, bidirectional PRD sync, V4 hydration, and cross-workbench Resource Catalog."""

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
from urllib.parse import urlparse

from ..catalog import StyleCatalogStore
from ..contracts.collab import NextAction
from ..contracts.design_system import GroupDesignBundle
from ..contracts.prd import VALID_PLATFORMS, VALID_STATES, PrdScreenSpec, ProductPRD, ScreenRole
from ..contracts.product_project import (
    ConceptSpace,
    FlowEdge,
    MoodboardItem,
    ProductProject,
    ScreenNode,
    slugify_product_id,
)
from ..contracts.product_workbench import RepresentationKind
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

    brief = project.concept.to_brief()
    design_store.save_brief(group, brief)
    bundle = design_store.load_bundle(group)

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
            transitions_to = transitions_map[node.screen_id]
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
        wf_blocks = list(node.wireframe) if node.wireframe else (list(old.wireframe_blocks) if old is not None else [])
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
                revisions={ck: list(chain) for ck, chain in old.revisions.items()} if old is not None else {},
                wireframe_blocks=wf_blocks,
            )
        )

    prd = ProductPRD(
        group=group,
        version=bundle.prd.version if bundle.prd is not None else "1.0",
        summary=project.concept.vision or project.tagline or (bundle.prd.summary if bundle.prd is not None else ""),
        entities=list(bundle.prd.entities) if bundle.prd is not None else [],
        journeys=list(bundle.prd.journeys) if bundle.prd is not None else [],
        screens=prd_screens,
        ux_scene_graph_path=(
            project.ux_scene_graph_path
            or (bundle.prd.ux_scene_graph_path if bundle.prd is not None else "")
        ),
        brief=brief,
    )
    return design_store.save_prd(prd, preserve_revisions=True)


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
        project.concept.content_hash = project.concept.compute_hash()
        for node in project.nodes:
            node.content_hash = node.compute_hash()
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
        """List persisted projects plus read-only in-memory projections for legacy PRD bundles (no write-on-GET)."""
        by_id: dict[str, ProductProject] = {}
        linked_groups: set[str] = set()
        if self.products_dir.is_dir():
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
        if self._project_path(pid).is_file():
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
) -> list[dict[str, str]]:
    actions: list[NextAction] = []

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


def build_hydrated_product_project(
    project: ProductProject,
    *,
    wstore: WorkspaceStore,
    design_store: DesignSystemStore,
    reference_store: ReferenceStore,
    catalog_store: StyleCatalogStore | None = None,
) -> dict[str, Any]:
    """Hydrate a `ProductProject` with cross-workbench visual comps, tokens, filtered recipes, and route-scoped audit evidence."""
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

    probes_by_route: dict[str, dict[str, Any]] = {}
    if audit_summary:
        for probe in audit_summary.get("probes") or []:
            if not isinstance(probe, dict):
                continue
            route_key = _normalize_route(str(probe.get("target") or ""))
            if route_key and route_key not in probes_by_route:
                probes_by_route[route_key] = probe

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

        # Route-scoped probe matching (P1 fix: never clone root probe onto unaudited screens)
        node_route_key = _normalize_route(node.live_path or node.route or "/")
        matched_probe = probes_by_route.get(node_route_key)
        if matched_probe is not None:
            screen_audit = {
                "audited": True,
                "probe_file": str(matched_probe.get("file") or ""),
                "target": str(matched_probe.get("target") or ""),
                "hard_defects": int(matched_probe.get("hard_defect_count", 0) or 0),
                "advisory_count": int(matched_probe.get("advisory_count", 0) or 0),
                "findings": list(matched_probe.get("top_advisories") or [])[:30],
                "visual_diffs": screen_vdiff,
            }
        else:
            screen_audit = {
                "audited": False,
                "hard_defects": 0,
                "advisory_count": 0,
                "findings": [],
                "visual_diffs": screen_vdiff,
            }

        has_comp = any(bool(s.get("active_revision")) for s in slots)
        hydrated_nodes.append(
            {
                **node.to_dict(),
                "wireframe_authored": wf_authored,
                "wireframe_blocks": [wb.to_dict() for wb in wf_blocks],
                "slots": slots,
                "required_assets": list(legacy_sc.get("required_assets") or []) if legacy_sc else [],
                "live_url": live_url,
                "screen_audit": screen_audit,
                "representation_flags": {
                    "spec": True,
                    "wireframe": True,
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
    entities = list(prd_dict.get("entities") or [])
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

    next_actions = _compute_next_actions(project, hydrated_nodes=hydrated_nodes, todos=todos)

    # Stage completion indicators for the 4-stage progression bar
    stage_progress = {
        "concept": bool(
            project.concept.body_md.strip()
            or project.concept.vision.strip()
            or project.concept.personas
            or project.concept.moodboard
        ),
        "flow": len(project.nodes) > 0,
        "system": bool(legacy_ws and (legacy_ws.get("design_system") or legacy_ws.get("assets"))) or len(project.components) > 0,
        "verify": bool(project.live_base_url or (audit_summary and audit_summary.get("latest_probe"))),
    }

    return {
        "schema_version": "4.0",
        "id": project.id,
        "title": project.title,
        "tagline": project.tagline,
        "visual_group": project.visual_group,
        "live_base_url": project.live_base_url,
        "ux_scene_graph_path": project.ux_scene_graph_path,
        "concept": project.concept.to_dict(),
        "entities": entities,
        "journeys": journeys,
        "flow": {
            "nodes": hydrated_nodes,
            "edges": [e.to_dict() for e in project.edges],
        },
        "components": [c.to_dict() for c in project.components],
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
        },
        "next_actions": next_actions,
        "updated_at": project.updated_at,
    }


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
    """Unified cross-workbench resource catalog with pagination and clean <=72-char titles."""
    prov = (provider or "all").strip().lower()
    query = (q or "").strip().lower()
    eff_limit = max(1, min(int(limit or 60), 200))
    eff_offset = max(0, int(offset or 0))
    items: list[dict[str, Any]] = []

    if prov in ("all", "references"):
        for ref in reference_store.list_references():
            items.append(
                {
                    "provider": "references",
                    "kind": RepresentationKind.EXTERNAL_REF.value,
                    "resource_id": ref.ref_id,
                    "title": _truncate_title(ref.title),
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
                    "title": _truncate_title(wdict.get("name", wdict.get("id", ""))),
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
                        "title": _truncate_title(art.label or run.title or art.id),
                        "subtitle": f"{run.group or '默认'} · {art.kind.value}",
                        "url": "",
                        "image_url": f"/thumb/{run.run_id}/{rel}",
                        "tags": [run.group] if run.group else [],
                        "note": f"{run.run_id}/{art.id}",
                    }
                )
                if len(items) >= 240:
                    break
            if len(items) >= 240:
                break

    if prov in ("all", "components"):
        for rec in catalog_store.load_recipes():
            rd = rec.to_dict()
            items.append(
                {
                    "provider": "components",
                    "kind": RepresentationKind.LIVE_COMPONENT.value,
                    "resource_id": rd.get("id", ""),
                    "title": _truncate_title(rd.get("title", rd.get("id", ""))),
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

    return {
        "total": len(items),
        "limit": eff_limit,
        "offset": eff_offset,
        "items": items[eff_offset : eff_offset + eff_limit],
    }
