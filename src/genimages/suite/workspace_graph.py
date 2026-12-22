"""Hydrated Product Design Resource Graph builder for CLI (`product status`) and Studio Workspace (M20-V2 · ADR-012)."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..contracts.design_system import GroupDesignBundle, VisualRole
from ..contracts.models import RunManifest
from ..contracts.prd import ScreenRole
from ..contracts.product_workbench import (
    ProductBrief,
    RepresentationKind,
    ResourceRef,
    derive_default_wireframe,
)
from ..contracts.resource_graph import (
    DesignRevision,
    RevisionStatus,
    compute_design_hash,
    compute_screen_hash,
    evaluate_slot_freshness,
)
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from .walkthrough import summarize_project_walkthrough


def build_product_workspace(
    bundle: GroupDesignBundle,
    wstore: WorkspaceStore,
    *,
    reference_store: Any | None = None,
) -> dict[str, Any]:
    """Build a fully hydrated, JSON-serializable Product Design Resource Graph snapshot."""
    design_system_hash = compute_design_hash(bundle.design_system)
    bindings_by_id = {b.binding_id: b for b in bundle.visual_contract.bindings}
    manifest_cache: dict[str, tuple[Path, RunManifest] | None] = {}

    def _load_run(run_id: str) -> tuple[Path, RunManifest] | None:
        if not run_id:
            return None
        if run_id not in manifest_cache:
            try:
                manifest_cache[run_id] = wstore.load_manifest(run_id)
            except Exception:
                manifest_cache[run_id] = None
        return manifest_cache[run_id]

    def _hydrate_source(run_id: str, artifact_id: str, path: str) -> dict[str, Any]:
        thumb_url = ""
        file_url = ""
        abs_path = ""
        review_score: int | None = None
        review_decision: str | None = None
        review_comments_count = 0
        review_summary = ""
        run_dir_resolved: Path | None = None

        if run_id and artifact_id:
            loaded = _load_run(run_id)
            if loaded is not None:
                run_dir, manifest = loaded
                run_dir_resolved = run_dir.resolve()
                art = next((a for a in manifest.artifacts if a.id == artifact_id), None)
                if art is not None:
                    art_rel = str(art.path).strip()
                    if Path(art_rel).is_absolute():
                        try:
                            art_rel = Path(art_rel).resolve().relative_to(run_dir_resolved).as_posix()
                        except ValueError:
                            art_rel = art_rel.lstrip("/")
                    thumb_url = f"/thumb/{run_id}/{art_rel}?w=480"
                    file_url = f"/files/{run_id}/{art_rel}"
                    abs_path = str((run_dir / art.path).resolve())
                    if art.review is not None:
                        review_score = art.review.score
                        review_decision = art.review.decision.value if art.review.decision is not None else None
                        review_comments_count = len(art.review.comments)
                        review_summary = art.review.summary

        # P1 fix: If binding/revision explicitly specifies an existing processed path (e.g. processed/*_tile_1024.webp),
        # prioritize that resolved path over raw manifest artifact path.
        if path:
            raw = Path(path).expanduser()
            cand: Path | None = None
            if raw.is_file():
                cand = raw.resolve()
            else:
                if run_dir_resolved is not None:
                    in_run = (run_dir_resolved / path).resolve()
                    if in_run.is_file():
                        cand = in_run
                if cand is None:
                    in_ws = (wstore.root_dir / path).resolve()
                    if in_ws.is_file():
                        cand = in_ws
            if cand is not None:
                abs_path = str(cand)
                if run_id and run_dir_resolved is not None:
                    try:
                        rel_in_run = cand.relative_to(run_dir_resolved).as_posix()
                        file_url = f"/files/{run_id}/{rel_in_run}"
                        thumb_url = f"/thumb/{run_id}/{rel_in_run}?w=480"
                    except ValueError:
                        pass
                if not file_url:
                    try:
                        rel_ws = cand.relative_to(wstore.root_dir.resolve()).as_posix()
                        if "/" in rel_ws:
                            rid_part, sub_part = rel_ws.split("/", 1)
                            file_url = f"/files/{rid_part}/{sub_part}"
                            thumb_url = f"/thumb/{rid_part}/{sub_part}?w=480"
                    except ValueError:
                        pass
            elif not abs_path:
                abs_path = path

        return {
            "thumb_url": thumb_url,
            "file_url": file_url,
            "abs_path": abs_path,
            "review_score": review_score,
            "review_decision": review_decision,
            "review_comments_count": review_comments_count,
            "review_summary": review_summary,
        }

    anchor_revision_id = ""
    if bundle.prd is not None:
        for anchor in bundle.prd.anchor_screens():
            for plat in anchor.platforms:
                for st in anchor.states:
                    adopted = anchor.adopted_revision(plat, st)
                    if adopted is not None:
                        anchor_revision_id = adopted.revision_id
                        break
                if anchor_revision_id:
                    break
            if anchor_revision_id:
                break

    screens_out: list[dict[str, Any]] = []
    flow_edges: list[dict[str, Any]] = []
    asset_usage: dict[str, list[str]] = {}

    missing_slots: list[dict[str, Any]] = []
    stale_slots: list[dict[str, Any]] = []
    revise_requested: list[dict[str, Any]] = []
    first_candidate: tuple[str, str, str, str] | None = None

    total_slots = 0
    adopted_slots = 0
    candidate_slots = 0
    ready_slots = 0

    if bundle.prd is not None:
        screen_id_set = {s.screen_id for s in bundle.prd.screens}
        for screen in bundle.prd.screens:
            screen_hash = compute_screen_hash(screen)
            for target in screen.transitions_to:
                flow_edges.append(
                    {
                        "from": screen.screen_id,
                        "to": target,
                        "target_exists": target in screen_id_set,
                    }
                )
            for aid in screen.required_assets:
                users = asset_usage.setdefault(aid, [])
                if screen.screen_id not in users:
                    users.append(screen.screen_id)

            slots_out: list[dict[str, Any]] = []
            for plat in screen.platforms:
                for st in screen.states:
                    total_slots += 1
                    ck = screen.cell_key(plat, st)
                    binding_id = screen.binding_ids.get(ck, "")
                    raw_chain = list(screen.slot_revisions(plat, st))

                    # Hydrate virtual v1 from explicit screen.binding_ids OR matching VisualContract baseline binding
                    matched_binding = bindings_by_id.get(binding_id) if binding_id else None
                    if not raw_chain and matched_binding is None:
                        for b in bundle.visual_contract.bindings:
                            if b.role != VisualRole.BASELINE or b.scope is None:
                                continue
                            b_scene = str(b.scope.scene or "").strip().lower()
                            if b_scene != screen.screen_id.lower():
                                continue
                            b_var = str(b.scope.variant or "default").strip().lower() or "default"
                            if b_var != st.lower():
                                continue
                            b_vp = str(b.scope.viewport or "").strip().lower()
                            if b_vp:
                                is_mobile_vp = b_vp.startswith(("390x", "375x", "414x", "430x", "360x"))
                                if plat.lower() in ("ios", "android", "mobile") and not is_mobile_vp:
                                    continue
                                if plat.lower() in ("web", "desktop") and is_mobile_vp:
                                    continue
                            matched_binding = b
                            binding_id = b.binding_id
                            break
                    if not raw_chain and matched_binding is not None:
                        raw_chain = [
                            DesignRevision(
                                version=1,
                                revision_id=f"v1-{matched_binding.binding_id}",
                                run_id=matched_binding.run_id,
                                artifact_id=matched_binding.artifact_id,
                                path=matched_binding.path,
                                status=RevisionStatus.ADOPTED,
                                binding_id=matched_binding.binding_id,
                                notes=matched_binding.notes,
                                created_at=matched_binding.created_at,
                            )
                        ]

                    hydrated_revs: list[dict[str, Any]] = []
                    for r in raw_chain:
                        meta = _hydrate_source(r.run_id, r.artifact_id, r.path)
                        hydrated_revs.append({**r.to_dict(), **meta})

                    adopted_idx = next(
                        (idx for idx, r in enumerate(raw_chain) if r.status == RevisionStatus.ADOPTED),
                        None,
                    )
                    if adopted_idx is not None:
                        active_rev: DesignRevision | None = raw_chain[adopted_idx]
                        active_rev_dict: dict[str, Any] | None = hydrated_revs[adopted_idx]
                    elif raw_chain:
                        active_rev = raw_chain[-1]
                        active_rev_dict = hydrated_revs[-1]
                    else:
                        active_rev = None
                        active_rev_dict = None

                    effective_anchor_id = "" if screen.role == ScreenRole.ANCHOR else anchor_revision_id
                    stale, stale_reasons = evaluate_slot_freshness(
                        active_rev,
                        current_screen_hash=screen_hash,
                        current_design_hash=design_system_hash,
                        current_anchor_revision_id=effective_anchor_id,
                    )

                    # Check active revision and any active candidate/exploring revision (never superseded history)
                    revise_rev_dict: dict[str, Any] | None = None
                    if active_rev_dict is not None and active_rev_dict["review_decision"] == "revise":
                        revise_rev_dict = active_rev_dict
                    else:
                        for hr in reversed(hydrated_revs):
                            if hr.get("status") == "superseded":
                                continue
                            if hr["review_decision"] == "revise":
                                revise_rev_dict = hr
                                break
                    needs_revise = revise_rev_dict is not None

                    if active_rev is None:
                        slot_status = "missing"
                        missing_slots.append(
                            {
                                "screen_id": screen.screen_id,
                                "title": screen.title,
                                "route": screen.route,
                                "platform": plat,
                                "state": st,
                                "cell_key": ck,
                            }
                        )
                    else:
                        if adopted_idx is not None:
                            slot_status = "adopted"
                            adopted_slots += 1
                            if not stale and not needs_revise:
                                ready_slots += 1
                        else:
                            slot_status = "candidate"
                            candidate_slots += 1
                            if first_candidate is None:
                                first_candidate = (screen.screen_id, plat, st, active_rev.revision_id)

                        if stale:
                            stale_slots.append(
                                {
                                    "screen_id": screen.screen_id,
                                    "title": screen.title,
                                    "route": screen.route,
                                    "platform": plat,
                                    "state": st,
                                    "cell_key": ck,
                                    "revision_id": active_rev.revision_id,
                                    "reasons": stale_reasons,
                                }
                            )
                        if needs_revise and revise_rev_dict is not None:
                            revise_requested.append(
                                {
                                    "screen_id": screen.screen_id,
                                    "title": screen.title,
                                    "route": screen.route,
                                    "platform": plat,
                                    "state": st,
                                    "cell_key": ck,
                                    "revision_id": revise_rev_dict["revision_id"],
                                    "run_id": revise_rev_dict.get("run_id", ""),
                                    "artifact_id": revise_rev_dict.get("artifact_id", ""),
                                    "review_score": revise_rev_dict["review_score"],
                                    "review_comments_count": revise_rev_dict["review_comments_count"],
                                    "review_summary": revise_rev_dict["review_summary"],
                                }
                            )

                    slots_out.append(
                        {
                            "platform": plat,
                            "state": st,
                            "cell_key": ck,
                            "status": slot_status,
                            "binding_id": binding_id,
                            "stale": stale,
                            "stale_reasons": stale_reasons,
                            "needs_revise": needs_revise,
                            "active_revision": active_rev_dict,
                            "revisions": hydrated_revs,
                        }
                    )

            wf_authored = bool(screen.wireframe_blocks)
            wf_blocks = (
                list(screen.wireframe_blocks)
                if wf_authored
                else derive_default_wireframe(screen.screen_id, screen.key_blocks, title=screen.title)
            )
            representations: list[dict[str, Any]] = [
                ResourceRef(
                    resource_id=f"spec:{screen.screen_id}",
                    provider="native",
                    kind=RepresentationKind.SPEC,
                    role="spec",
                    title=f"{screen.title} 规约",
                    source_hash=screen_hash,
                ).to_dict(),
                ResourceRef(
                    resource_id=f"wf:{screen.screen_id}",
                    provider="native",
                    kind=RepresentationKind.WIREFRAME,
                    role="prototype",
                    title=f"{screen.title} 线框",
                    metadata={"authored": wf_authored, "block_count": len(wf_blocks)},
                ).to_dict(),
            ]
            for slot_item in slots_out:
                arev = slot_item.get("active_revision")
                if arev:
                    representations.append(
                        ResourceRef(
                            resource_id=str(arev.get("revision_id") or slot_item["cell_key"]),
                            provider="genimages",
                            kind=RepresentationKind.VISUAL_COMP,
                            role="baseline" if slot_item["status"] == "adopted" else "inspiration",
                            uri=str(arev.get("file_url") or arev.get("thumb_url") or ""),
                            title=f"{screen.title} ({slot_item['cell_key']})",
                            version=f"v{arev.get('version', 1)}",
                            source_hash=str(arev.get("prd_screen_hash") or ""),
                            metadata={
                                "cell_key": slot_item["cell_key"],
                                "platform": slot_item["platform"],
                                "state": slot_item["state"],
                                "status": slot_item["status"],
                                "thumb_url": arev.get("thumb_url", ""),
                            },
                        ).to_dict()
                    )

            screens_out.append(
                {
                    "screen_id": screen.screen_id,
                    "title": screen.title,
                    "route": screen.route,
                    "role": screen.role.value,
                    "ux_scene_id": screen.ux_scene_id,
                    "platforms": list(screen.platforms),
                    "states": list(screen.states),
                    "summary": screen.summary,
                    "key_blocks": list(screen.key_blocks),
                    "required_assets": list(screen.required_assets),
                    "transitions_to": list(screen.transitions_to),
                    "current_screen_hash": screen_hash,
                    "wireframe_authored": wf_authored,
                    "wireframe_blocks": [wb.to_dict() for wb in wf_blocks],
                    "representations": representations,
                    "slots": slots_out,
                }
            )

    # Merge required_assets across screens + all role=asset bindings in VisualContract
    asset_bindings = {b.binding_id: b for b in bundle.visual_contract.bindings if b.role == VisualRole.ASSET}
    all_asset_ids = list(dict.fromkeys([*asset_usage.keys(), *asset_bindings.keys()]))
    assets_out: list[dict[str, Any]] = []
    missing_assets: list[dict[str, Any]] = []
    bound_assets_count = 0

    for aid in all_asset_ids:
        binding = asset_bindings.get(aid) or bindings_by_id.get(aid)
        used_by = list(asset_usage.get(aid, []))
        if binding is not None:
            bound_assets_count += 1
            src = _hydrate_source(binding.run_id, binding.artifact_id, binding.path)
            assets_out.append(
                {
                    "asset_id": aid,
                    "status": "bound",
                    "used_by_screens": used_by,
                    "binding": binding.to_dict(),
                    "thumb_url": src["thumb_url"],
                    "file_url": src["file_url"],
                    "abs_path": src["abs_path"],
                    "label": binding.label or aid,
                }
            )
        else:
            assets_out.append(
                {
                    "asset_id": aid,
                    "status": "missing",
                    "used_by_screens": used_by,
                    "binding": None,
                    "thumb_url": "",
                    "file_url": "",
                    "abs_path": "",
                    "label": aid,
                }
            )
            missing_assets.append({"asset_id": aid, "used_by_screens": used_by})

    total_assets = len(all_asset_ids)
    total_units = total_slots + total_assets
    readiness_pct = round(((ready_slots + bound_assets_count) / total_units) * 100) if total_units > 0 else 0

    next_actions: list[str] = []
    if bundle.prd is None:
        next_actions.append(f"genimages prd set --group {bundle.group} --json @prd.json")
    else:
        for item in revise_requested[:3]:
            if item.get("run_id") and item.get("artifact_id"):
                next_actions.append(
                    f"genimages review feedback --run {item['run_id']} --artifact {item['artifact_id']}"
                )
        if missing_slots:
            next_actions.append(f"genimages suite run --group {bundle.group} --only-missing")
        if stale_slots:
            stale_sids = ",".join(dict.fromkeys(s["screen_id"] for s in stale_slots))
            next_actions.append(f"genimages suite run --group {bundle.group} --screens {stale_sids}")
        for ma in missing_assets[:3]:
            next_actions.append(
                f"genimages contract add --group {bundle.group} --id {ma['asset_id']} --role asset --path <asset_path>"
            )
        if not next_actions and first_candidate is not None:
            sid, plat, st, rev_id = first_candidate
            next_actions.append(
                f"genimages product adopt --group {bundle.group} --screen {sid} --platform {plat} --state {st} --revision {rev_id}"
            )

    brief_obj: ProductBrief = (
        bundle.brief
        if bundle.brief is not None
        else (bundle.prd.brief if bundle.prd is not None and bundle.prd.brief is not None else None)
        or ProductBrief(
            vision=(bundle.prd.summary if bundle.prd is not None and bundle.prd.summary else bundle.product.title),
            value_proposition=(bundle.product.core_jobs[0] if bundle.product.core_jobs else ""),
            experience_principles=list(bundle.product.constraints),
            personas=[],
            anti_goals=list(bundle.product.non_goals),
        )
    )

    eff_ref_store = reference_store if reference_store is not None else ReferenceStore(wstore.root_dir)
    references_out: list[dict[str, Any]] = []
    try:
        references_out = [r.to_dict() for r in eff_ref_store.list_references(group=bundle.group)]
    except Exception:
        references_out = []

    audit_summary: dict[str, Any] | None = None
    if bundle.prd is not None and bundle.prd.ux_scene_graph_path:
        sg_path = Path(bundle.prd.ux_scene_graph_path).expanduser()
        if not sg_path.is_absolute():
            sg_path = (wstore.root_dir.parent / sg_path).resolve()
        proj_dir = sg_path.parent.parent if sg_path.parent.name == ".pm" else sg_path.parent
        if proj_dir.is_dir():
            audit_summary = summarize_project_walkthrough(proj_dir.name, proj_dir, group=bundle.group)

    baseline_regions: list[dict[str, Any]] = []
    for b in bundle.visual_contract.bindings:
        if b.role != VisualRole.BASELINE:
            continue
        src = _hydrate_source(b.run_id, b.artifact_id, b.path)
        baseline_regions.append(
            {
                "binding_id": b.binding_id,
                "label": b.label or b.binding_id,
                "scope": b.scope.to_dict() if b.scope is not None else None,
                "decision_ref": b.decision_ref,
                "criteria": list(b.criteria),
                "regions": [r.to_dict() for r in b.regions],
                "thumb_url": src["thumb_url"],
                "file_url": src["file_url"],
                "abs_path": src["abs_path"],
            }
        )

    return {
        "group": bundle.group,
        "has_prd": bundle.prd is not None,
        "product": bundle.product.to_dict(),
        "design_system": bundle.design_system.to_dict(),
        "brief": brief_obj.to_dict(),
        "design_system_hash": design_system_hash,
        "anchor_revision_id": anchor_revision_id,
        "prd": bundle.prd.to_dict() if bundle.prd is not None else None,
        "baseline_regions": baseline_regions,
        "readiness": {
            "total_slots": total_slots,
            "adopted_slots": adopted_slots,
            "candidate_slots": candidate_slots,
            "missing_slots": len(missing_slots),
            "stale_slots": len(stale_slots),
            "revise_slots": len(revise_requested),
            "total_assets": total_assets,
            "bound_assets": bound_assets_count,
            "missing_assets": len(missing_assets),
            "readiness_pct": readiness_pct,
        },
        "screens": screens_out,
        "flow_edges": flow_edges,
        "assets": assets_out,
        "references": references_out,
        "audit_summary": audit_summary,
        "todos": {
            "missing_slots": missing_slots,
            "stale_slots": stale_slots,
            "revise_requested": revise_requested,
            "missing_assets": missing_assets,
        },
        "next_actions": next_actions,
    }
