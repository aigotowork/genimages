"""Unified transactional Application Service for V5 ProductProject (consumed by BOTH REST and CLI)."""

from __future__ import annotations

from collections.abc import Callable
import copy
from typing import Any

from ..catalog import StyleCatalogStore
from ..contracts.asset_brief import AssetBrief
from ..contracts.collab import ActorRef, AgentProposal, CollabThread, DesignDecision
from ..contracts.design_graph import ChangeSetOp, TypedRef, derive_design_links
from ..contracts.domain_model import (
    BusinessRule,
    DomainArchitecture,
    DomainEntity,
    UserJourney,
    export_typescript_contracts,
)
from ..contracts.feature_space import ExplorationTopic, FeatureSpace, FeatureSpec
from ..contracts.feedback import FeedbackItem
from ..contracts.iteration import Iteration
from ..contracts.product_project import ComponentSpec, ConceptSpace, MoodboardItem, ProductProject, ScreenNode
from ..storage.design_store import DesignSystemStore
from ..storage.product_store import (
    ProductProjectStore,
    build_hydrated_product_project,
    build_resource_catalog,
    sync_project_to_design_store,
)
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from .product_lint import analyze_product_impact, lint_product_project


class ProductService:
    """Single transactional Application Service encapsulating all ProductProject mutations and queries."""

    def __init__(
        self,
        product_store: ProductProjectStore,
        wstore: WorkspaceStore,
        design_store: DesignSystemStore,
        reference_store: ReferenceStore,
        catalog_store: StyleCatalogStore | None = None,
    ) -> None:
        self.product_store = product_store
        self.wstore = wstore
        self.design_store = design_store
        self.reference_store = reference_store
        self.catalog_store = catalog_store

    def _mutate(
        self,
        project_id: str,
        fn: Callable[[ProductProject], Any],
        *,
        expected_rev: int | None = None,
        sync_design: bool = False,
    ) -> tuple[ProductProject, Any]:
        saved, result = self.product_store.mutate(
            project_id,
            fn,
            expected_rev=expected_rev,
            design_store=self.design_store,
            reference_store=self.reference_store,
        )
        if sync_design and saved.visual_group:
            sync_project_to_design_store(saved, self.design_store)
        return saved, result

    # ---- Queries ----

    def list_projects(self) -> list[ProductProject]:
        return self.product_store.list_projects(
            design_store=self.design_store,
            reference_store=self.reference_store,
        )

    def get_project(self, project_id: str) -> ProductProject:
        proj = self.product_store.get_project(
            project_id,
            design_store=self.design_store,
            reference_store=self.reference_store,
        )
        if proj is None:
            raise FileNotFoundError(f"未找到产品项目：{project_id}")
        return proj

    def _load_design_tokens(self, project: ProductProject) -> dict[str, Any] | None:
        if not project.visual_group:
            return None
        try:
            bundle = self.design_store.load_bundle(project.visual_group)
            if bundle.design_system is not None:
                return bundle.design_system.tokens.to_dict()
        except Exception:
            return None
        return None

    def _load_visual_bindings(self, project: ProductProject) -> list[dict[str, Any]]:
        if not project.visual_group:
            return []
        try:
            bundle = self.design_store.load_bundle(project.visual_group)
            out: list[dict[str, Any]] = []
            for b in bundle.visual_contract.bindings:
                if not b.regions:
                    continue
                out.append(
                    {
                        "binding_id": b.binding_id,
                        "label": b.label or b.binding_id,
                        "scene": (b.scope.scene if b.scope is not None else ""),
                        "regions": [r.to_dict() for r in b.regions],
                    }
                )
            return out
        except Exception:
            return []

    def hydrate(
        self,
        project: ProductProject,
        *,
        view: str = "full",
        iteration: str = "",
        sections: str | list[str] | set[str] | None = None,
    ) -> dict[str, Any]:
        payload = build_hydrated_product_project(
            project,
            wstore=self.wstore,
            design_store=self.design_store,
            reference_store=self.reference_store,
            catalog_store=self.catalog_store,
            view=view,
            iteration=iteration,
            sections=sections,
        )

        # V7: Re-evaluate lint with design_tokens when linked design system exists (LINT-019)
        design_tokens = self._load_design_tokens(project)
        if design_tokens is not None:
            lint = lint_product_project(project, design_tokens=design_tokens)
            if "lint" in payload:
                payload["lint"] = lint
            if isinstance(payload.get("stats"), dict):
                payload["stats"]["lint_score"] = lint["score"]
                payload["stats"]["lint_errors"] = lint["error_count"]
                payload["stats"]["lint_warnings"] = lint["warning_count"]

        # V7: Bidirectional effective_components & visual_contract.regions hydration on every screen node
        flow = payload.get("flow")
        if isinstance(flow, dict) and isinstance(flow.get("nodes"), list):
            comps_by_id = {c.component_id: c for c in project.components}
            visual_bindings = self._load_visual_bindings(project)
            for hnode in flow["nodes"]:
                if not isinstance(hnode, dict):
                    continue
                sid = str(hnode.get("screen_id") or "").strip().lower()
                ux_scene_id = str(hnode.get("ux_scene_id") or "").strip().lower()
                role = str(hnode.get("role") or "").strip().lower()

                # 1. Merge project.components (used_by_screens / region_bindings) + node.bound_components
                eff_comps: list[dict[str, Any]] = []
                seen_cids: set[str] = set()
                for comp in project.components:
                    matches_screen = sid in [s.lower() for s in comp.used_by_screens]
                    matches_region = any(rb.lower().startswith(f"{sid}#") for rb in comp.region_bindings)
                    if (matches_screen or matches_region) and comp.component_id not in seen_cids:
                        seen_cids.add(comp.component_id)
                        eff_comps.append(comp.to_dict())
                for bref in hnode.get("bound_components") or []:
                    if not isinstance(bref, dict):
                        continue
                    cid = str(bref.get("resource_id") or "").strip().lower()
                    if not cid or cid in seen_cids:
                        continue
                    seen_cids.add(cid)
                    if cid in comps_by_id:
                        eff_comps.append(comps_by_id[cid].to_dict())
                    else:
                        eff_comps.append(
                            {
                                "component_id": cid,
                                "name": str(bref.get("title") or cid),
                                "purpose": "",
                                "props_ts": "",
                                "states": [],
                                "a11y_rules": [],
                                "visual_crop_url": "",
                                "region_bindings": [],
                                "code_snippet": "",
                                "preview_html": "",
                                "recipe_id": "",
                                "used_by_screens": [sid],
                            }
                        )
                hnode["effective_components"] = eff_comps

                # 2. Bind matching visual_contract.regions with exact bbox & component bindings
                sid_underscore = sid.replace("-", "_")
                sid_tokens = [t for t in sid_underscore.split("_") if len(t) >= 4]
                screen_regions: list[dict[str, Any]] = []
                seen_rids: set[str] = set()
                for vb in visual_bindings:
                    scene = str(vb.get("scene") or "").strip().lower()
                    bid = str(vb.get("binding_id") or "").strip().lower()
                    scene_tokens = {t for t in scene.split("_") if len(t) >= 4}
                    matched = (
                        (ux_scene_id and scene == ux_scene_id)
                        or (scene and scene in (sid, sid_underscore))
                        or (sid and sid in bid)
                        or (role == "anchor" and "home" in bid)
                        or (bool(sid_tokens) and bool(scene_tokens) and any(t in scene_tokens for t in sid_tokens))
                    )
                    if not matched:
                        continue
                    for reg in vb.get("regions") or []:
                        rid = str(reg.get("id") or "").strip()
                        if not rid or rid in seen_rids:
                            continue
                        seen_rids.add(rid)
                        rkey = f"{sid}#{rid}".lower()
                        bound_cids = [
                            c["component_id"]
                            for c in eff_comps
                            if any(rb.lower() == rkey for rb in (c.get("region_bindings") or []))
                        ]
                        screen_regions.append(
                            {
                                "id": rid,
                                "region_id": rid,
                                "label": rid,
                                "kind": str(reg.get("kind") or ""),
                                "role": str(reg.get("kind") or ""),
                                "notes": str(reg.get("note") or ""),
                                "bbox": list(reg.get("bbox") or []),
                                "binding_id": vb["binding_id"],
                                "bound_components": bound_cids,
                            }
                        )
                hnode["regions"] = screen_regions

        return payload

    def show(
        self,
        project_id: str,
        *,
        view: str = "full",
        iteration: str = "",
        sections: str | list[str] | set[str] | None = None,
    ) -> dict[str, Any]:
        proj = self.get_project(project_id)
        return self.hydrate(proj, view=view, iteration=iteration, sections=sections)

    def lint(self, project_id: str) -> dict[str, Any]:
        proj = self.get_project(project_id)
        return lint_product_project(proj, design_tokens=self._load_design_tokens(proj))

    def export_typescript_types(self, project_id: str) -> dict[str, str]:
        proj = self.get_project(project_id)
        return {
            "project_id": proj.id,
            "filename": f"{proj.id}.contracts.ts",
            "typescript": export_typescript_contracts(proj),
        }

    def impact(self, project_id: str, ref: str) -> dict[str, Any]:
        return analyze_product_impact(self.get_project(project_id), ref)

    def resource_catalog(
        self,
        *,
        provider: str = "all",
        q: str = "",
        limit: int = 60,
        offset: int = 0,
    ) -> dict[str, Any]:
        if self.catalog_store is None:
            raise RuntimeError("catalog_store 未初始化")
        return build_resource_catalog(
            wstore=self.wstore,
            reference_store=self.reference_store,
            catalog_store=self.catalog_store,
            provider=provider,
            q=q,
            limit=limit,
            offset=offset,
        )

    # ---- Project lifecycle ----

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
        proj = self.product_store.create_project(
            title=title,
            tagline=tagline,
            concept_md=concept_md,
            project_id=project_id,
            visual_group=visual_group,
            live_base_url=live_base_url,
        )
        if proj.visual_group:
            sync_project_to_design_store(proj, self.design_store)
        return proj

    def delete_project(self, project_id: str) -> bool:
        removed = self.product_store.delete(project_id)
        if not removed:
            raise FileNotFoundError(f"未找到产品项目：{project_id}")
        return True

    # ---- Meta, Concept, Flow, Screens ----

    def patch_meta(
        self, project_id: str, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> ProductProject:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        saved, _ = self._mutate(
            project_id,
            lambda p: p.apply_meta_patch(body, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )
        return saved

    def patch_concept(
        self,
        project_id: str,
        body: dict[str, Any],
        *,
        merge: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, ConceptSpace]:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.apply_concept_patch(body, merge=merge, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )

    def patch_flow(
        self, project_id: str, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> ProductProject:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        saved, _ = self._mutate(
            project_id,
            lambda p: p.apply_flow_patch(body, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )
        return saved

    def upsert_screen(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        screen_id: str = "",
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, ScreenNode]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.upsert_screen(data, screen_id=screen_id, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )

    def patch_screen(
        self,
        project_id: str,
        screen_id: str,
        body: dict[str, Any],
        *,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, ScreenNode]:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.apply_screen_patch(screen_id, body, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )

    def delete_screen(
        self, project_id: str, screen_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_screen(screen_id, expected_rev=None),
            expected_rev=expected_rev,
            sync_design=True,
        )
        return saved

    # ---- Components ----

    def upsert_component(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        component_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, ComponentSpec]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> ComponentSpec:
            if require_existing and p.get_component(component_id) is None:
                raise FileNotFoundError(f"产品 {p.id} 中未找到组件：{component_id}")
            return p.upsert_component(data, component_id=component_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_component(
        self, project_id: str, component_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_component(component_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    # ---- Asset Briefs (T-92 · ADR-025) ----

    def list_briefs(self, project_id: str) -> list[AssetBrief]:
        proj = self.get_project(project_id)
        return list(proj.asset_briefs)

    def create_brief(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, AssetBrief]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.upsert_brief(data, expected_rev=None),
            expected_rev=exp,
        )

    def patch_brief(
        self,
        project_id: str,
        brief_id: str,
        data: dict[str, Any],
        *,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, AssetBrief]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> AssetBrief:
            if p.get_brief(brief_id) is None:
                raise FileNotFoundError(f"产品 {p.id} 中未找到简报：{brief_id}")
            return p.upsert_brief(data, brief_id=brief_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_brief(
        self,
        project_id: str,
        brief_id: str,
        *,
        expected_rev: int | None = None,
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_brief(brief_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    def reconcile_brief_for_agent_run(
        self,
        project_id: str,
        brief_id: str,
        *,
        run_id: str,
        run_status: str,
        expected_rev: int | None = None,
        gen_run_id: str = "",
        artifact_id: str = "",
    ) -> AssetBrief | None:
        if not project_id.strip() or not brief_id.strip():
            return None

        def _op(p: ProductProject) -> AssetBrief | None:
            produced_changes = expected_rev is not None and int(p.rev) > int(expected_rev)
            return p.reconcile_brief_on_run_terminal(
                brief_id,
                run_id=run_id,
                run_status=run_status,
                produced_changes=produced_changes,
                gen_run_id=gen_run_id,
                artifact_id=artifact_id,
            )

        _, updated = self._mutate(project_id, _op, expected_rev=None)
        return updated

    def pin_moodboard_item(
        self,
        project_id: str,
        *,
        provider: str = "references",
        resource_id: str = "",
        title: str,
        image_url: str = "",
        url: str = "",
        note: str = "",
        tags: list[str] | None = None,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, MoodboardItem]:
        clean_tags = [str(t).strip() for t in (tags or []) if str(t).strip()]

        def _op(p: ProductProject) -> MoodboardItem:
            existing = next(
                (
                    m
                    for m in p.concept.moodboard
                    if (image_url and m.image_url == image_url)
                    or (
                        resource_id
                        and m.provider == provider
                        and m.resource_id == resource_id
                        and (not image_url or m.image_url == image_url)
                    )
                ),
                None,
            )
            if existing is not None:
                changed = False
                for t in clean_tags:
                    if t not in existing.tags:
                        existing.tags.append(t)
                        changed = True
                if note and not existing.note:
                    existing.note = note
                    changed = True
                if changed:
                    p.concept.refresh_hash(bump_rev=True)
                    p._bump_rev()
                return existing
            item = MoodboardItem.from_dict(
                {
                    "provider": provider,
                    "resource_id": resource_id,
                    "title": title,
                    "url": url,
                    "image_url": image_url,
                    "note": note,
                    "tags": clean_tags,
                },
                lenient=False,
            )
            p.concept.moodboard.append(item)
            p.concept.refresh_hash(bump_rev=True)
            p._bump_rev()
            return item

        return self._mutate(project_id, _op, expected_rev=expected_rev)

    # ---- Iterations ----

    def upsert_iteration(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        iteration_id: str = "",
        set_active: bool = False,
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, Iteration]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> Iteration:
            if require_existing and p.get_iteration(iteration_id) is None:
                raise FileNotFoundError(f"未找到迭代：{iteration_id}")
            return p.upsert_iteration(data, iteration_id=iteration_id, set_active=set_active, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def set_active_iteration(
        self, project_id: str, iteration_id: str, *, expected_rev: int | None = None
    ) -> tuple[ProductProject, Iteration]:
        return self._mutate(
            project_id,
            lambda p: p.set_active_iteration(iteration_id, expected_rev=None),
            expected_rev=expected_rev,
        )

    def delete_iteration(
        self, project_id: str, iteration_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_iteration(iteration_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    # ---- Feedbacks ----

    def upsert_feedback(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        feedback_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, FeedbackItem]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> FeedbackItem:
            if require_existing and p.get_feedback(feedback_id) is None:
                raise FileNotFoundError(f"未找到反馈：{feedback_id}")
            return p.upsert_feedback(data, feedback_id=feedback_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_feedback(
        self, project_id: str, feedback_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_feedback(feedback_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    def promote_feedback(
        self,
        project_id: str,
        feedback_id: str,
        *,
        target: str = "topic",
        title: str = "",
        scope: str = "mvp",
        iteration_id: str = "",
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, str]:
        return self._mutate(
            project_id,
            lambda p: p.promote_feedback(
                feedback_id,
                target=target,
                title=title,
                scope=scope,
                iteration_id=iteration_id,
                expected_rev=None,
            ),
            expected_rev=expected_rev,
        )

    # ---- Explorations & Features ----

    def upsert_exploration(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        topic_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, ExplorationTopic]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> ExplorationTopic:
            if require_existing and p.get_exploration(topic_id) is None:
                raise FileNotFoundError(f"未找到探索议题：{topic_id}")
            return p.upsert_exploration(data, topic_id=topic_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_exploration(
        self, project_id: str, topic_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_exploration(topic_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    def decide_exploration(
        self,
        project_id: str,
        topic_id: str,
        option_id: str,
        *,
        rationale_md: str = "",
        actor_name: str = "Product Lead",
        actor_kind: str = "human",
        promote_to_screen_id: str = "",
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, DesignDecision]:
        return self._mutate(
            project_id,
            lambda p: p.decide_exploration(
                topic_id,
                option_id,
                rationale_md=rationale_md,
                actor_name=actor_name,
                actor_kind=actor_kind,
                promote_to_screen_id=promote_to_screen_id,
                expected_rev=None,
            ),
            expected_rev=expected_rev,
            sync_design=True,
        )

    def upsert_feature(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        feature_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, FeatureSpec]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> FeatureSpec:
            if require_existing and p.get_feature(feature_id) is None:
                raise FileNotFoundError(f"未找到功能规格：{feature_id}")
            return p.upsert_feature(data, feature_id=feature_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_feature(
        self, project_id: str, feature_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_feature(feature_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    def patch_features(
        self, project_id: str, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> tuple[ProductProject, FeatureSpace]:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.apply_features_patch(body, expected_rev=None),
            expected_rev=exp,
        )

    # ---- Architecture (Entities, Rules, Journeys) ----

    def upsert_entity(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        entity_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, DomainEntity]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> DomainEntity:
            if require_existing and p.get_entity(entity_id) is None:
                raise FileNotFoundError(f"未找到领域实体：{entity_id}")
            return p.upsert_entity(data, entity_id=entity_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp, sync_design=True)

    def delete_entity(
        self, project_id: str, entity_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_entity(entity_id, expected_rev=None),
            expected_rev=expected_rev,
            sync_design=True,
        )
        return saved

    def upsert_rule(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        rule_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, BusinessRule]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> BusinessRule:
            if require_existing and p.get_rule(rule_id) is None:
                raise FileNotFoundError(f"未找到业务规则：{rule_id}")
            return p.upsert_rule(data, rule_id=rule_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp)

    def delete_rule(
        self, project_id: str, rule_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_rule(rule_id, expected_rev=None),
            expected_rev=expected_rev,
        )
        return saved

    def upsert_journey(
        self,
        project_id: str,
        data: dict[str, Any],
        *,
        journey_id: str = "",
        require_existing: bool = False,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, UserJourney]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")

        def _op(p: ProductProject) -> UserJourney:
            if require_existing and p.get_journey(journey_id) is None:
                raise FileNotFoundError(f"未找到用户旅程：{journey_id}")
            return p.upsert_journey(data, journey_id=journey_id, expected_rev=None)

        return self._mutate(project_id, _op, expected_rev=exp, sync_design=True)

    def delete_journey(
        self, project_id: str, journey_id: str, *, expected_rev: int | None = None
    ) -> ProductProject:
        saved, _ = self._mutate(
            project_id,
            lambda p: p.delete_journey(journey_id, expected_rev=None),
            expected_rev=expected_rev,
            sync_design=True,
        )
        return saved

    def patch_architecture(
        self, project_id: str, body: dict[str, Any], *, expected_rev: int | None = None
    ) -> tuple[ProductProject, DomainArchitecture]:
        exp = expected_rev if expected_rev is not None else body.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.apply_architecture_patch(body, expected_rev=None),
            expected_rev=exp,
            sync_design=True,
        )

    # ---- Collaboration ----

    def add_thread(
        self, project_id: str, data: dict[str, Any], *, expected_rev: int | None = None
    ) -> tuple[ProductProject, CollabThread]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.add_thread(data, expected_rev=None),
            expected_rev=exp,
        )

    def reply_thread(
        self,
        project_id: str,
        thread_id: str,
        *,
        author: ActorRef | dict[str, Any] | str,
        body_md: str,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, CollabThread]:
        return self._mutate(
            project_id,
            lambda p: p.reply_thread(thread_id, author=author, body_md=body_md, expected_rev=None),
            expected_rev=expected_rev,
        )

    def toggle_thread(
        self,
        project_id: str,
        thread_id: str,
        *,
        status: str | None = None,
        title: str | None = None,
        expected_rev: int | None = None,
    ) -> tuple[ProductProject, CollabThread]:
        return self._mutate(
            project_id,
            lambda p: p.toggle_thread(thread_id, status=status, title=title, expected_rev=None),
            expected_rev=expected_rev,
        )

    def add_decision(
        self, project_id: str, data: dict[str, Any], *, expected_rev: int | None = None
    ) -> tuple[ProductProject, DesignDecision]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.add_decision(data, expected_rev=None),
            expected_rev=exp,
        )

    def add_proposal(
        self, project_id: str, data: dict[str, Any], *, expected_rev: int | None = None
    ) -> tuple[ProductProject, AgentProposal]:
        exp = expected_rev if expected_rev is not None else data.get("expected_rev")
        return self._mutate(
            project_id,
            lambda p: p.add_proposal(data, expected_rev=None),
            expected_rev=exp,
        )

    def apply_proposal(
        self, project_id: str, proposal_id: str, *, expected_rev: int | None = None
    ) -> tuple[ProductProject, AgentProposal]:
        return self._mutate(
            project_id,
            lambda p: p.apply_proposal(proposal_id, expected_rev=None),
            expected_rev=expected_rev,
            sync_design=True,
        )

    def reject_proposal(
        self, project_id: str, proposal_id: str, *, expected_rev: int | None = None
    ) -> tuple[ProductProject, AgentProposal]:
        return self._mutate(
            project_id,
            lambda p: p.reject_proposal(proposal_id, expected_rev=None),
            expected_rev=expected_rev,
        )

    # ---- Intent-Level Agent Primitives (ADR-018 Wave A) ----

    @staticmethod
    def _truncate_md(text: str, limit: int) -> str:
        raw = str(text or "").strip()
        if len(raw) <= limit:
            return raw
        cut = raw[:limit]
        if "\n" in cut and cut.rfind("\n") > limit // 2:
            cut = cut[: cut.rfind("\n")]
        elif " " in cut and cut.rfind(" ") > limit // 2:
            cut = cut[: cut.rfind(" ")]
        return cut.rstrip(" \t\r\n-*#`") + "…"

    def get_focused_context(self, project_id: str, focus: str = "") -> dict[str, Any]:
        """Return a compact (<8 KB) focus-sliced context packet for external Agents."""
        project = self.get_project(project_id)
        hydrated = self.hydrate(project, view="full")
        lint = hydrated["lint"]
        all_links = [lnk.to_dict() for lnk in derive_design_links(project)]

        active_iter_obj = project.get_iteration(project.active_iteration_id) if project.active_iteration_id else None
        active_iteration = (
            {
                "iteration_id": active_iter_obj.iteration_id,
                "title": active_iter_obj.title,
                "status": active_iter_obj.status,
                "goal_md": self._truncate_md(active_iter_obj.goal_md, 240),
            }
            if active_iter_obj is not None
            else None
        )

        locked_decisions = [
            {
                "decision_id": d.decision_id,
                "title": d.title,
                "rationale_md": self._truncate_md(d.rationale_md, 200),
                "affected_refs": list(d.affected_refs),
            }
            for d in project.decisions
            if d.status == "accepted"
        ][:10]

        lint_summary = {
            "valid": bool(lint.get("valid", True)),
            "score": int(lint.get("score", 100)),
            "error_count": int(lint.get("error_count", 0)),
            "warning_count": int(lint.get("warning_count", 0)),
        }

        blockers: list[dict[str, str]] = [
            {
                "source": "lint",
                "code": str(it.get("rule_id") or ""),
                "target_ref": str(it.get("target_ref") or ""),
                "message": str(it.get("message") or ""),
            }
            for it in (lint.get("issues") or [])
            if it.get("severity") == "error"
        ]
        for act in hydrated.get("next_actions") or []:
            if act.get("priority") == "p0" and act.get("id") != "lint-errors":
                blockers.append(
                    {
                        "source": "action",
                        "code": str(act.get("id") or ""),
                        "target_ref": str(act.get("stage") or ""),
                        "message": str(act.get("title") or ""),
                    }
                )

        top_actions = [
            {
                "id": a.get("id", ""),
                "priority": a.get("priority", "p1"),
                "stage": a.get("stage", ""),
                "title": a.get("title", ""),
                "owner": a.get("owner", "agent"),
                "cli_command": a.get("cli_command", ""),
            }
            for a in (hydrated.get("next_actions") or [])[:5]
        ]

        raw_focus = str(focus or "").strip()
        focus_data: dict[str, Any]
        scoped_links: list[dict[str, str]]

        if not raw_focus:
            focus_data = {
                "kind": "overview",
                "screens": [
                    {
                        "screen_id": n.screen_id,
                        "title": n.title,
                        "route": n.route,
                        "role": n.role,
                        "status": n.status,
                    }
                    for n in project.nodes
                ],
                "counts": {
                    "screens": len(project.nodes),
                    "edges": len(project.edges),
                    "features": len(project.feature_space.features),
                    "entities": len(project.architecture.entities),
                    "topics_exploring": sum(1 for t in project.feature_space.topics if t.status == "exploring"),
                    "feedbacks_open": sum(
                        1 for fb in project.feedbacks if fb.status not in ("resolved", "verified", "wontfix")
                    ),
                    "pending_proposals": sum(1 for p in project.proposals if p.status == "pending"),
                },
            }
            scoped_links = [
                {"from_ref": l["from_ref"], "to_ref": l["to_ref"], "relation": l["relation"]}
                for l in all_links[:40]
            ]
        else:
            ref = TypedRef.parse(raw_focus)
            if ref.kind == "brief":
                open_explorations = [
                    {
                        "topic_id": t.topic_id,
                        "title": t.title,
                        "status": t.status,
                        "options_count": len(t.options),
                    }
                    for t in project.feature_space.topics
                    if t.status == "exploring"
                ]
                open_feedbacks = [
                    {
                        "feedback_id": fb.feedback_id,
                        "title": fb.title,
                        "severity": fb.severity,
                        "status": fb.status,
                        "target_ref": fb.target_ref,
                    }
                    for fb in project.feedbacks
                    if fb.status not in ("resolved", "verified", "wontfix")
                ]
                focus_data = {
                    "kind": "brief",
                    "body_md": project.concept.body_md,
                    "vision": project.concept.vision,
                    "value_proposition": project.concept.value_proposition,
                    "audience": project.concept.audience,
                    "experience_principles": list(project.concept.experience_principles),
                    "anti_goals": list(project.concept.anti_goals),
                    "status": project.concept.status,
                    "open_explorations": open_explorations,
                    "open_feedbacks": open_feedbacks,
                }
                scoped_links = [
                    l
                    for l in all_links
                    if l["from_ref"].startswith(("feedback:", "topic:", "decision:"))
                    or l["to_ref"] == "concept"
                ][:40]
            elif ref.kind == "screen":
                node = project.get_node(ref.id)
                if node is None:
                    raise FileNotFoundError(f"产品 {project.id} 中未找到页面：{ref.id}")
                h_node = next(
                    (hn for hn in (hydrated.get("flow") or {}).get("nodes") or [] if hn.get("screen_id") == node.screen_id),
                    {},
                )
                features_by_id = {f.feature_id: f for f in project.feature_space.features}
                entities_by_id = {e.entity_id: e for e in project.architecture.entities}
                resolved_features = [
                    {
                        "feature_id": fid,
                        "title": features_by_id[fid].title if fid in features_by_id else fid,
                        "scope": features_by_id[fid].scope if fid in features_by_id else "",
                        "priority": features_by_id[fid].priority if fid in features_by_id else "",
                        "acceptance_criteria": list(features_by_id[fid].acceptance_criteria)
                        if fid in features_by_id
                        else [],
                    }
                    for fid in node.implements_features
                ]
                resolved_entities = [
                    {
                        "entity_id": eid,
                        "name": entities_by_id[eid].name if eid in entities_by_id else eid,
                        "summary": self._truncate_md(entities_by_id[eid].summary, 140) if eid in entities_by_id else "",
                        "state_machine": {
                            "initial": entities_by_id[eid].state_machine.initial,
                            "states": list(entities_by_id[eid].state_machine.states),
                            "transitions_count": len(entities_by_id[eid].state_machine.transitions),
                        }
                        if eid in entities_by_id and entities_by_id[eid].state_machine is not None
                        else None,
                    }
                    for eid in node.touches_entities
                ]
                incoming_edges = [
                    {"from_screen": e.from_screen, "trigger": e.trigger, "kind": e.kind}
                    for e in project.edges
                    if e.to_screen == node.screen_id
                ]
                outgoing_edges = [
                    {"to_screen": e.to_screen, "trigger": e.trigger, "kind": e.kind}
                    for e in project.edges
                    if e.from_screen == node.screen_id
                ]
                target_prefix = f"screen:{node.screen_id}"
                screen_feedbacks = [
                    {
                        "feedback_id": fb.feedback_id,
                        "title": fb.title,
                        "severity": fb.severity,
                        "status": fb.status,
                        "target_ref": fb.target_ref,
                    }
                    for fb in project.feedbacks
                    if fb.target_ref == target_prefix or fb.target_ref.startswith(f"{target_prefix}#")
                ]
                sa = dict(h_node.get("screen_audit") or {})
                sa_summary = {
                    "audited": bool(sa.get("audited", False)),
                    "hard_defects": int(sa.get("hard_defects", 0) or 0),
                    "advisory_count": int(sa.get("advisory_count", 0) or 0),
                    "target": str(sa.get("target") or ""),
                }
                wf_blocks, _ = node.effective_wireframe()
                focus_data = {
                    "kind": "screen",
                    "screen_id": node.screen_id,
                    "title": node.title,
                    "route": node.route,
                    "role": node.role,
                    "status": node.status,
                    "summary": node.summary,
                    "user_goal": node.user_goal,
                    "spec_md": self._truncate_md(node.spec_md, 1000),
                    "wireframe": [{"label": wb.label, "kind": wb.kind, "span": wb.span} for wb in wf_blocks[:12]],
                    "implements_features": resolved_features,
                    "touches_entities": resolved_entities,
                    "incoming_edges": incoming_edges,
                    "outgoing_edges": outgoing_edges,
                    "feedbacks": screen_feedbacks,
                    "screen_audit": sa_summary,
                }
                scoped_links = [
                    {"from_ref": l["from_ref"], "to_ref": l["to_ref"], "relation": l["relation"]}
                    for l in all_links
                    if l["from_ref"] == target_prefix
                    or l["to_ref"] == target_prefix
                    or l["to_ref"].startswith(f"{target_prefix}#")
                ][:20]
            elif ref.kind == "feature":
                feat = project.get_feature(ref.id)
                if feat is None:
                    raise FileNotFoundError(f"产品 {project.id} 中未找到功能规格：{ref.id}")
                target_ref = f"feature:{feat.feature_id}"
                impact = analyze_product_impact(project, target_ref)
                linked_screens = [
                    {"screen_id": n.screen_id, "title": n.title, "route": n.route, "status": n.status}
                    for n in project.nodes
                    if feat.feature_id in n.implements_features
                ]
                focus_data = {
                    "kind": "feature",
                    "feature": feat.to_dict(),
                    "impact": impact,
                    "linked_screens": linked_screens,
                }
                scoped_links = [l for l in all_links if l["from_ref"] == target_ref or l["to_ref"] == target_ref]
            elif ref.kind == "entity":
                ent = project.get_entity(ref.id)
                if ent is None:
                    raise FileNotFoundError(f"产品 {project.id} 中未找到领域实体：{ref.id}")
                target_ref = f"entity:{ent.entity_id}"
                impact = analyze_product_impact(project, target_ref)
                linked_screens = [
                    {"screen_id": n.screen_id, "title": n.title, "route": n.route, "status": n.status}
                    for n in project.nodes
                    if ent.entity_id in n.touches_entities
                ]
                focus_data = {
                    "kind": "entity",
                    "entity": ent.to_dict(),
                    "impact": impact,
                    "linked_screens": linked_screens,
                }
                scoped_links = [l for l in all_links if l["from_ref"] == target_ref or l["to_ref"] == target_ref]
            elif ref.kind == "slice":
                slice_id = ref.id.strip()
                if not slice_id:
                    raise ValueError("slice focus 必须指定 iteration_id 或 journey_id（例如 slice:iter-v1-1）")
                matched_iter = project.get_iteration(slice_id)
                matched_jrn = project.get_journey(slice_id) if matched_iter is None else None
                if matched_iter is None and matched_jrn is None:
                    raise FileNotFoundError(f"产品 {project.id} 中未找到迭代或用户旅程：{slice_id}")

                hydrated_by_sid = {
                    str(hn.get("screen_id") or ""): hn
                    for hn in ((hydrated.get("flow") or {}).get("nodes") or [])
                    if isinstance(hn, dict)
                }
                slice_screen_ids: list[str] = []
                slice_feature_ids: set[str] = set()
                slice_topic_ids: set[str] = set()

                def _add_sid(sid: str) -> None:
                    clean = str(sid or "").strip().lower()
                    if clean and clean not in slice_screen_ids and project.get_node(clean) is not None:
                        slice_screen_ids.append(clean)

                if matched_iter is not None:
                    slice_kind = "iteration"
                    slice_meta = {
                        "id": matched_iter.iteration_id,
                        "title": matched_iter.title,
                        "status": matched_iter.status,
                        "goal_md": self._truncate_md(matched_iter.goal_md, 200),
                    }
                    for f in project.feature_space.features:
                        if f.iteration_id == matched_iter.iteration_id:
                            slice_feature_ids.add(f.feature_id)
                    for t in project.feature_space.topics:
                        if t.iteration_id == matched_iter.iteration_id:
                            slice_topic_ids.add(t.topic_id)
                    for f in project.feature_space.features:
                        if f.topic_id and f.topic_id in slice_topic_ids:
                            slice_feature_ids.add(f.feature_id)
                    for n in project.nodes:
                        if any(fid in slice_feature_ids for fid in n.implements_features):
                            _add_sid(n.screen_id)
                    for fb in project.feedbacks:
                        if fb.iteration_id == matched_iter.iteration_id and fb.target_ref.lower().startswith("screen:"):
                            _add_sid(fb.target_ref.split(":", 1)[1].split("#", 1)[0])
                    if not slice_screen_ids:
                        for n in project.nodes:
                            if n.role == "anchor":
                                _add_sid(n.screen_id)
                else:
                    assert matched_jrn is not None
                    slice_kind = "journey"
                    slice_meta = {
                        "id": matched_jrn.journey_id,
                        "title": matched_jrn.title,
                        "persona_id": matched_jrn.persona_id,
                        "goal": self._truncate_md(matched_jrn.goal, 200),
                    }
                    for step in matched_jrn.steps:
                        _add_sid(step.screen_id)
                    slice_feature_ids.update(matched_jrn.linked_feature_ids)
                    for sid in slice_screen_ids:
                        node = project.get_node(sid)
                        if node is not None:
                            slice_feature_ids.update(node.implements_features)
                    for f in project.feature_space.features:
                        if f.feature_id in slice_feature_ids and f.topic_id:
                            slice_topic_ids.add(f.topic_id)
                    for fb in project.feedbacks:
                        if fb.target_ref.lower().startswith("screen:"):
                            fb_sid = fb.target_ref.split(":", 1)[1].split("#", 1)[0].lower()
                            if fb_sid in slice_screen_ids:
                                for pref in fb.promoted_to:
                                    if pref.startswith("topic:"):
                                        slice_topic_ids.add(pref.split(":", 1)[1])

                slice_screen_set = set(slice_screen_ids)
                slice_entity_ids: list[str] = []
                slice_screens: list[dict[str, Any]] = []
                for sid in slice_screen_ids:
                    node = project.get_node(sid)
                    if node is None:
                        continue
                    for eid in node.touches_entities:
                        if eid not in slice_entity_ids:
                            slice_entity_ids.append(eid)
                    hn = hydrated_by_sid.get(sid) or {}
                    wf_blocks, _ = node.effective_wireframe()
                    out_edges = [
                        {"to_screen": e.to_screen, "trigger": e.trigger, "kind": e.kind}
                        for e in project.edges
                        if e.from_screen == sid
                    ]
                    slice_screens.append(
                        {
                            "screen_id": node.screen_id,
                            "title": node.title,
                            "route": node.route,
                            "role": node.role,
                            "status": node.status,
                            "user_goal": self._truncate_md(node.user_goal, 120),
                            "states": list(node.states)[:6],
                            "has_prototype": bool(node.prototype_html.strip()),
                            "breadboard": {
                                "affordances": [self._truncate_md(wb.label, 72) for wb in wf_blocks[:6]],
                                "outgoing_edges": out_edges[:5],
                            },
                            "regions": [
                                {
                                    "id": str(r.get("id") or ""),
                                    "bbox": list(r.get("bbox") or []),
                                    **(
                                        {"bound_components": list(r["bound_components"])}
                                        if r.get("bound_components")
                                        else {}
                                    ),
                                }
                                for r in (hn.get("regions") or [])[:4]
                            ],
                            "effective_components": [
                                {
                                    "component_id": str(c.get("component_id") or ""),
                                    "props_ts": self._truncate_md(" ".join(str(c.get("props_ts") or "").split()), 88),
                                    "states": list(c.get("states") or [])[:4],
                                    "has_preview": bool(str(c.get("preview_html") or "").strip()),
                                }
                                for c in (hn.get("effective_components") or [])[:3]
                            ],
                        }
                    )

                slice_features = [
                    {
                        "feature_id": f.feature_id,
                        "title": f.title,
                        "scope": f.scope,
                        "priority": f.priority,
                        "status": f.status,
                        "acceptance_criteria": [self._truncate_md(ac, 160) for ac in f.acceptance_criteria[:3]],
                    }
                    for f in project.feature_space.features
                    if f.feature_id in slice_feature_ids
                ]

                slice_entities = []
                for eid in slice_entity_ids:
                    ent = project.get_entity(eid)
                    if ent is None:
                        continue
                    slice_entities.append(
                        {
                            "entity_id": ent.entity_id,
                            "name": ent.name,
                            "attributes": [f"{a.name}:{a.type}" for a in ent.attributes[:6]],
                            "invariants": [self._truncate_md(inv, 120) for inv in ent.invariants[:3]],
                            "commands": [
                                {
                                    "name": str(cmd.get("name") or ""),
                                    "method": str(cmd.get("method") or ""),
                                    "endpoint": str(cmd.get("endpoint") or ""),
                                }
                                for cmd in (ent.commands or [])[:4]
                            ],
                            "state_machine": {
                                "initial": ent.state_machine.initial,
                                "states": list(ent.state_machine.states),
                                "transitions": [
                                    f"{tr.from_state}->{tr.to_state} ({tr.trigger})"
                                    for tr in ent.state_machine.transitions[:6]
                                ],
                            }
                            if ent.state_machine is not None
                            else None,
                        }
                    )

                slice_ref_prefixes = (
                    {f"screen:{s}" for s in slice_screen_set}
                    | {f"feature:{f}" for f in slice_feature_ids}
                    | {f"entity:{e}" for e in slice_entity_ids}
                    | {f"topic:{t}" for t in slice_topic_ids}
                )
                slice_rules = [
                    {
                        "rule_id": r.rule_id,
                        "title": r.title,
                        "scope": r.scope,
                        "severity": r.severity,
                        "rule_md": self._truncate_md(r.rule_md, 320),
                    }
                    for r in project.architecture.rules
                    if r.scope == "global"
                    or r.scope.lower() in slice_ref_prefixes
                    or any(lr.lower().split("#", 1)[0] in slice_ref_prefixes for lr in r.linked_refs)
                ]

                slice_explorations = [
                    {
                        "topic_id": t.topic_id,
                        "title": t.title,
                        "status": t.status,
                        "chosen_option_id": t.chosen_option_id,
                        "options": [
                            {
                                "option_id": o.option_id,
                                "title": self._truncate_md(o.title, 48),
                                "attachments_count": len(o.attachments),
                            }
                            for o in t.options
                        ],
                    }
                    for t in project.feature_space.topics
                    if t.topic_id in slice_topic_ids
                ]

                slice_decisions = [
                    {
                        "decision_id": d.decision_id,
                        "title": self._truncate_md(d.title, 72),
                        "rationale_md": self._truncate_md(d.rationale_md, 100),
                        "affected_refs": list(d.affected_refs)[:4],
                    }
                    for d in project.decisions
                    if d.status == "accepted"
                    and any(ar.lower().split("#", 1)[0] in slice_ref_prefixes for ar in d.affected_refs)
                ]
                locked_decisions = slice_decisions[:5]
                top_actions = top_actions[:3]

                pinned_ref_ids = {
                    m.resource_id for m in project.concept.moodboard if m.provider == "references" and m.resource_id
                }
                for t in project.feature_space.topics:
                    if t.topic_id in slice_topic_ids:
                        for o in t.options:
                            for att in o.attachments:
                                if att.provider == "references" and att.resource_id:
                                    pinned_ref_ids.add(att.resource_id)
                if project.visual_group:
                    all_refs = self.reference_store.list_references(group=project.visual_group)
                elif pinned_ref_ids:
                    all_refs = [
                        r for r in self.reference_store.list_references() if r.ref_id in pinned_ref_ids
                    ]
                else:
                    all_refs = []
                ref_annotations: list[dict[str, Any]] = []
                for r in all_refs:
                    if r.annotations or r.ref_id in pinned_ref_ids:
                        ref_annotations.append(
                            {
                                "ref_id": r.ref_id,
                                "title": self._truncate_md(r.title, 56),
                                "pattern_type": r.pattern_type,
                                "annotations": [
                                    {
                                        "id": str(a.get("id") or ""),
                                        "label": self._truncate_md(str(a.get("label") or ""), 48),
                                        "takeaway": self._truncate_md(str(a.get("takeaway") or ""), 84),
                                        "bbox": list(a.get("bbox") or []),
                                        **({"crop_url": a["crop_url"]} if a.get("crop_url") else {}),
                                    }
                                    for a in (r.annotations or [])[:3]
                                ],
                            }
                        )

                focus_data = {
                    "kind": "slice",
                    "slice_kind": slice_kind,
                    "slice": slice_meta,
                    "screens": slice_screens,
                    "features": slice_features,
                    "entities": slice_entities,
                    "rules": slice_rules,
                    "explorations": slice_explorations,
                    "reference_annotations": ref_annotations[:5],
                }
                scoped_links = [
                    {"from_ref": l["from_ref"], "to_ref": l["to_ref"], "relation": l["relation"]}
                    for l in all_links
                    if l["from_ref"].lower().split("#", 1)[0] in slice_ref_prefixes
                    or l["to_ref"].lower().split("#", 1)[0] in slice_ref_prefixes
                ][:8]
            else:
                raise ValueError(
                    f"不支持的 focus 类型：{raw_focus}（可选：brief、screen:<sid>、feature:<fid>、entity:<eid>、slice:<iter_or_journey_id>）"
                )

        return {
            "id": project.id,
            "title": project.title,
            "tagline": project.tagline,
            "rev": project.rev,
            "active_iteration": active_iteration,
            "locked_decisions": locked_decisions,
            "focus": raw_focus or "overview",
            "focus_data": focus_data,
            "links": scoped_links,
            "lint_summary": lint_summary,
            "blockers": blockers,
            "next_actions": top_actions,
        }

    def propose_changeset(
        self,
        project_id: str,
        title: str,
        rationale_md: str,
        ops: list[Any],
        *,
        apply: bool = False,
        author_name: str = "Agent",
        author_kind: str = "agent",
        expected_rev: int | None = None,
    ) -> dict[str, Any]:
        """Validate/preflight a multi-layer ChangeSet and either apply it atomically or enqueue as an AgentProposal."""
        clean_title = str(title or "").strip()
        if not clean_title:
            raise ValueError("ChangeSet title 不能为空")
        if not isinstance(ops, list) or not ops:
            raise ValueError("ChangeSet ops 必须是非空数组")
        normalized_ops = [ChangeSetOp.from_dict(item).to_dict() for item in ops]

        current = self.get_project(project_id)
        if expected_rev is not None:
            current.check_rev(expected_rev)
        lint_before = lint_product_project(current)
        preview = copy.deepcopy(current)
        ops_summary = preview.apply_changeset(normalized_ops, expected_rev=None)
        lint_after = lint_product_project(preview)

        if apply:
            saved, exec_summary = self._mutate(
                project_id,
                lambda p: p.apply_changeset(normalized_ops, expected_rev=None),
                expected_rev=expected_rev,
                sync_design=True,
            )
            return {
                "applied": True,
                "rev": saved.rev,
                "ops_count": len(normalized_ops),
                "ops_summary": exec_summary,
                "lint_before": lint_before,
                "lint_after": lint_after,
                "product": self.hydrate(saved),
            }

        proposal_data = {
            "title": clean_title,
            "rationale_md": str(rationale_md or ""),
            "author": {"kind": str(author_kind or "agent").strip().lower(), "name": str(author_name or "Agent").strip()},
            "target_stage": "flow",
            "patch_type": "changeset",
            "patch_payload": {"ops": normalized_ops},
        }
        saved, prop = self._mutate(
            project_id,
            lambda p: p.add_proposal(proposal_data, expected_rev=None),
            expected_rev=expected_rev,
        )
        return {
            "applied": False,
            "rev": saved.rev,
            "ops_count": len(normalized_ops),
            "ops_summary": ops_summary,
            "proposal": prop.to_dict(),
            "lint_before": lint_before,
            "lint_after": lint_after,
        }

    def verify_project(self, project_id: str) -> dict[str, Any]:
        """Unified deterministic verification gate combining structural lint, visual slot readiness, and runtime probes."""
        project = self.get_project(project_id)
        hydrated = self.hydrate(project, view="full")
        lint = hydrated["lint"]
        readiness = hydrated.get("readiness") or {}
        todos = hydrated.get("todos") or {}
        nodes = (hydrated.get("flow") or {}).get("nodes") or []

        blockers: list[dict[str, str]] = []
        warnings: list[dict[str, str]] = []

        for issue in lint.get("issues") or []:
            entry = {
                "layer": "structural",
                "code": str(issue.get("rule_id") or ""),
                "target_ref": str(issue.get("target_ref") or ""),
                "message": str(issue.get("message") or ""),
            }
            if issue.get("severity") == "error":
                blockers.append(entry)
            else:
                warnings.append(entry)

        total_slots = int(readiness.get("total_slots", 0) or 0)
        adopted_slots = int(readiness.get("adopted_slots", 0) or 0)
        stale_slots = list(todos.get("stale_slots") or [])
        missing_slots = list(todos.get("missing_slots") or [])
        readiness_pct = int(readiness.get("readiness_pct", 0) or 0)
        if total_slots > 0 and readiness_pct == 0 and adopted_slots > 0:
            readiness_pct = int(round(adopted_slots * 100 / total_slots))

        for slot in stale_slots:
            warnings.append(
                {
                    "layer": "visual",
                    "code": "VISUAL_STALE",
                    "target_ref": f"screen:{slot.get('screen_id', '')}",
                    "message": f"视觉画板已过期：{slot.get('screen_id', '')} ({slot.get('cell_key', '')})",
                }
            )
        proto_screen_ids = {str(n.get("screen_id") or "") for n in nodes if n.get("has_prototype")}
        for slot in missing_slots:
            sid = str(slot.get("screen_id") or "")
            st = str(slot.get("state") or "default").strip().lower()
            # Non-default states (loading/empty/error) are covered by interactive Living Prototypes
            # and should not flood verify with missing 4K static comp warnings.
            if st != "default" and sid in proto_screen_ids:
                continue
            warnings.append(
                {
                    "layer": "visual",
                    "code": "VISUAL_MISSING",
                    "target_ref": f"screen:{sid}",
                    "message": f"视觉画板缺失：{sid} ({slot.get('cell_key', '')})",
                }
            )

        audited_screens = 0
        hard_defect_count = 0
        advisory_count = 0
        probe_required_screens: list[str] = []
        missing_probe_screens: list[str] = []
        stale_probe_screens: list[str] = []
        incomplete_probe_screens: list[str] = []
        for n in nodes:
            sa = n.get("screen_audit") or {}
            sid = str(n.get("screen_id") or "")
            needs_probe = bool(n.get("has_prototype") or n.get("live_url"))
            if needs_probe:
                probe_required_screens.append(sid)
            if sa.get("coverage_gaps"):
                incomplete_probe_screens.append(sid)
                blockers.append({
                    "layer": "runtime",
                    "code": "RUNTIME_PROBE_INCOMPLETE",
                    "target_ref": f"screen:{sid}",
                    "message": f"{sa.get('target') or sid} 探针未完成：{'；'.join(sa['coverage_gaps'])}。请重新探测。",
                })
            if sa.get("stale"):
                stale_probe_screens.append(sid)
                blockers.append({
                    "layer": "runtime",
                    "code": "RUNTIME_PROBE_STALE",
                    "target_ref": f"screen:{sid}",
                    "message": f"{sa.get('target') or sid} 探针证据已过期：{sa.get('stale_reason') or '目标在探针生成后被修改'}。请重新探测。",
                })
            elif needs_probe and not sa.get("audited") and not sa.get("coverage_gaps") and not sa.get("probe_file"):
                missing_probe_screens.append(sid)
                blockers.append({
                    "layer": "runtime",
                    "code": "RUNTIME_PROBE_MISSING",
                    "target_ref": f"screen:{sid}",
                    "message": f"页面 {sid} 尚未完成实机探测：请运行双视口 5 引擎 --stress 探针并写入 output/_products/{project.id}/audits/{sid}-probe.json",
                })
            if sa.get("audited"):
                audited_screens += 1
            if sa.get("audited") or sa.get("coverage_gaps") or sa.get("stale") or sa.get("probe_file"):
                hd = int(sa.get("hard_defects", 0) or 0)
                adv = int(sa.get("advisory_count", 0) or 0)
                hard_defect_count += hd
                advisory_count += adv
                if hd > 0:
                    blockers.append(
                        {
                            "layer": "runtime",
                            "code": "RUNTIME_HARD_DEFECT",
                            "target_ref": f"screen:{sid}",
                            "message": f"路由 {n.get('route', '')} 存在 {hd} 项实机探针硬缺陷",
                        }
                    )
                if adv > 0:
                    warnings.append(
                        {
                            "layer": "runtime",
                            "code": "RUNTIME_ADVISORY",
                            "target_ref": f"screen:{sid}",
                            "message": f"路由 {n.get('route', '')} 存在 {adv} 项探针建议",
                        }
                    )

        passed = len(blockers) == 0
        if blockers:
            gate_status = "blocked"
        elif warnings:
            gate_status = "needs_attention"
        else:
            gate_status = "ready"

        return {
            "project_id": project.id,
            "rev": project.rev,
            "passed": passed,
            "gate_status": gate_status,
            "structural": {
                "valid": bool(lint.get("valid", True)),
                "score": int(lint.get("score", 100)),
                "error_count": int(lint.get("error_count", 0)),
                "warning_count": int(lint.get("warning_count", 0)),
            },
            "visual": {
                "total_slots": total_slots,
                "adopted_slots": adopted_slots,
                "stale_slots": len(stale_slots),
                "missing_slots": len(missing_slots),
                "readiness_pct": readiness_pct,
            },
            "runtime": {
                "total_screens": len(nodes),
                "audited_screens": audited_screens,
                "probe_required_screens": len(probe_required_screens),
                "missing_screens": missing_probe_screens,
                "stale_screens": stale_probe_screens,
                "incomplete_screens": incomplete_probe_screens,
                "hard_defect_count": hard_defect_count,
                "advisory_count": advisory_count,
                "live_base_url": project.live_base_url,
            },
            "evidence": {
                "required_screens": probe_required_screens,
                "audited_screens": audited_screens,
                "missing_screens": missing_probe_screens,
                "stale_screens": stale_probe_screens,
                "incomplete_screens": incomplete_probe_screens,
                "complete": not missing_probe_screens and not stale_probe_screens and not incomplete_probe_screens,
            },
            "blockers": blockers,
            "warnings": warnings,
        }
