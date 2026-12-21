"""Multi-screen suite planner, runner, and cross-screen palette/polarity consistency auditor."""

from __future__ import annotations

from pathlib import Path
from typing import Any

from ..annotation.annotator import extract_observed_palette
from ..client import ImageAPIClient
from ..contracts.design_system import (
    GroupDesignBundle,
    VisualBinding,
    VisualRole,
    VisualScope,
)
from ..contracts.models import (
    AppProtoSpec,
    ArtifactKind,
    GenerationModeKind,
    GenerationRequest,
)
from ..contracts.prd import (
    SuiteConsistencyItem,
    SuiteConsistencyReport,
    SuiteJob,
    SuitePlan,
)
from ..pipeline import GenerationPipeline
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore

_STATE_VISUAL_HINTS: dict[str, str] = {
    "default": "resting default interactive state with balanced visual hierarchy",
    "empty": "graceful empty state with minimal bespoke visual cue and single clear call to action",
    "loading": "refined skeleton shimmer loading state with soft placeholder bars and layout stability",
    "error": "calm inline error state with subtle muted rose indicator and clear retry action",
    "active": "active/selected state with confident accent highlight and tactile elevation",
    "disabled": "muted disabled state with reduced contrast and clear non-interactive cue",
}


def _resolve_binding_path(binding: VisualBinding | None, workspace_root: Path) -> str:
    """Resolve an existing local file path for a VisualBinding, hydrating from workspace manifests if needed."""
    if binding is None:
        return ""
    if binding.path:
        raw = Path(binding.path).expanduser()
        if raw.is_file():
            return str(raw.resolve())
        rel = (workspace_root / binding.path).resolve()
        if rel.is_file():
            return str(rel)
    if binding.run_id and binding.artifact_id:
        ws = WorkspaceStore(workspace_root)
        try:
            run_dir, manifest = ws.load_manifest(binding.run_id)
            art = next((a for a in manifest.artifacts if a.id == binding.artifact_id), None)
            if art is not None:
                candidate = (run_dir / art.path).resolve()
                if candidate.is_file():
                    return str(candidate)
        except Exception:
            return ""
    return ""


def resolve_anchor_refs(bundle: GroupDesignBundle, workspace_root: Path) -> list[str]:
    """Collect existing local image paths from DesignSystemSpec.anchor_refs and anchor screen bindings."""
    resolved: list[str] = []
    ws_root = Path(workspace_root).expanduser().resolve()

    for path_str in bundle.design_system.resolve_anchor_paths():
        if path_str not in resolved:
            resolved.append(path_str)

    for ref in bundle.design_system.anchor_refs:
        raw = ref.strip()
        if not raw:
            continue
        rel = (ws_root / raw).resolve()
        if rel.is_file():
            s = str(rel)
            if s not in resolved:
                resolved.append(s)

    if bundle.prd is not None:
        bindings_by_id = {b.binding_id: b for b in bundle.visual_contract.bindings}
        for anchor_screen in bundle.prd.anchor_screens():
            for bid in anchor_screen.binding_ids.values():
                p = _resolve_binding_path(bindings_by_id.get(bid), ws_root)
                if p and p not in resolved:
                    resolved.append(p)

    return resolved


def plan_suite(
    bundle: GroupDesignBundle,
    workspace_root: Path,
    *,
    platforms: list[str] | None = None,
    screen_ids: list[str] | None = None,
    only_missing: bool = False,
) -> SuitePlan:
    """Expand ProductPRD screens x platforms x states into an executable 4K SuitePlan."""
    if bundle.prd is None or not bundle.prd.screens:
        raise ValueError(f"Group {bundle.group} 尚未配置包含 screens 的 ProductPRD，无法规划多屏套件")

    ws_root = Path(workspace_root).expanduser().resolve()
    anchor_refs = resolve_anchor_refs(bundle, ws_root)
    warnings: list[str] = []
    if not anchor_refs:
        warnings.append(
            "尚未锁定任何 anchor 参考图（建议先在 DesignSystemSpec.anchor_refs 或 anchor 屏绑定视觉稿，否则跨页视觉可能漂移）"
        )

    wanted_platforms = (
        {p.strip().lower() for p in platforms if p.strip()} if platforms else None
    )
    wanted_screens = (
        {s.strip().lower() for s in screen_ids if s.strip()} if screen_ids else None
    )
    design_ctx_full = bundle.design_system.to_prompt_context(include_topology=True)
    design_ctx_style_only = bundle.design_system.to_prompt_context(include_topology=False)
    anchor_platform = (bundle.product.platform or "web").strip().lower()
    wstore_for_reviews = WorkspaceStore(ws_root)

    def _collect_revise_notes(screen_obj: Any, plat_str: str, st_str: str) -> list[str]:
        notes: list[str] = []
        for rev in reversed(screen_obj.slot_revisions(plat_str, st_str)):
            if not (rev.run_id and rev.artifact_id):
                continue
            try:
                _, mf = wstore_for_reviews.load_manifest(rev.run_id)
                art = next((a for a in mf.artifacts if a.id == rev.artifact_id), None)
                if art and art.review and art.review.decision and art.review.decision.value == "revise":
                    if art.review.summary:
                        notes.append(art.review.summary)
                    for cmt in art.review.comments:
                        if not cmt.resolved and cmt.text:
                            notes.append(cmt.text)
                    break
            except Exception:
                continue
        return notes

    jobs: list[SuiteJob] = []
    skipped_bound = 0

    for screen in bundle.prd.screens:
        if wanted_screens is not None and screen.screen_id not in wanted_screens:
            continue
        for plat in screen.platforms:
            plat_norm = plat.strip().lower()
            if wanted_platforms is not None and plat_norm not in wanted_platforms:
                continue
            is_mobile = plat_norm in {"mobile", "ios", "android"}
            aspect_ratio = "16:9" if not is_mobile else "9:16"
            same_as_anchor_layout = screen.role.value == "anchor" and plat_norm == anchor_platform
            for st in screen.states:
                st_norm = st.strip().lower()
                ck = screen.cell_key(plat_norm, st_norm)
                existing_bid = screen.binding_ids.get(ck, "")
                if only_missing and existing_bid:
                    skipped_bound += 1
                    continue

                state_hint = _STATE_VISUAL_HINTS.get(st_norm, f"{st_norm} interactive state")
                blocks_str = "; ".join(screen.key_blocks) if screen.key_blocks else "core functional blocks"
                prompt_parts = [
                    f"High-craft 4K {plat_norm} UI screen for '{screen.title}' (route: {screen.route}, role: {screen.role.value}).",
                ]
                if is_mobile:
                    prompt_parts.append(
                        "STRICT MOBILE SINGLE-COLUMN PORTRAIT LAYOUT (390px viewport): stack sections cleanly top-to-bottom with generous touch targets and a compact mobile top bar. NEVER compress or copy a desktop multi-column sidebar/rail layout onto this portrait screen."
                    )
                if screen.summary:
                    prompt_parts.append(f"Screen intent: {screen.summary}.")
                prompt_parts.append(f"Mandatory key blocks (do not omit): {blocks_str}.")
                prompt_parts.append(f"Visual state ({st_norm}): {state_hint}.")
                revise_notes = _collect_revise_notes(screen, plat_norm, st_norm)
                if revise_notes:
                    prompt_parts.append(
                        "MANDATORY FIXES FROM PREVIOUS HUMAN REVIEW: " + " | ".join(revise_notes)
                    )
                active_design_ctx = design_ctx_full if same_as_anchor_layout else design_ctx_style_only
                if active_design_ctx:
                    prompt_parts.append(active_design_ctx)
                if same_as_anchor_layout:
                    prompt_parts.append(
                        "Maintain strict visual world continuity (palette polarity, surface materiality, typography hierarchy, and chrome rhythm) with the locked anchor screen."
                    )
                else:
                    prompt_parts.append(
                        f"Use the attached anchor image STRICTLY as a visual style reference (palette polarity, lighting, film grain, typography, and button craft) — NEVER copy the anchor screen's desktop columns, homepage headline, or primary CTA copy; tailor all headings and controls strictly to '{screen.title}'."
                    )

                jobs.append(
                    SuiteJob(
                        screen_id=screen.screen_id,
                        title=screen.title,
                        route=screen.route,
                        role=screen.role.value,
                        platform=plat_norm,
                        state=st_norm,
                        aspect_ratio=aspect_ratio,
                        prompt=" ".join(prompt_parts),
                        anchor_refs=tuple(anchor_refs),
                        existing_binding_id=existing_bid,
                        status="bound" if existing_bid else "pending",
                    )
                )

    return SuitePlan(
        group=bundle.group,
        anchor_refs=anchor_refs,
        jobs=jobs,
        skipped_bound=skipped_bound,
        warnings=warnings,
    )


def run_suite(
    bundle: GroupDesignBundle,
    wstore: WorkspaceStore,
    dstore: DesignSystemStore,
    cfg: Any,
    *,
    platforms: list[str] | None = None,
    screen_ids: list[str] | None = None,
    only_missing: bool = True,
    dry_run: bool = False,
    auto_role: str = "inspiration",
) -> dict[str, Any]:
    """Execute a planned multi-screen suite via GenerationPipeline and bind produced artifacts back to PRD & VisualContract."""
    plan = plan_suite(
        bundle,
        wstore.root_dir,
        platforms=platforms,
        screen_ids=screen_ids,
        only_missing=only_missing,
    )
    if dry_run:
        return {"dry_run": True, "plan": plan.to_dict()}

    jobs_to_run = [j for j in plan.jobs if j.status == "pending"] if only_missing else list(plan.jobs)
    if not jobs_to_run:
        return {
            "dry_run": False,
            "group": bundle.group,
            "plan": plan.to_dict(),
            "runs": [],
            "bound_cells": [],
        }

    grouped: dict[tuple[str, str], list[SuiteJob]] = {}
    for job in jobs_to_run:
        grouped.setdefault((job.platform, job.aspect_ratio), []).append(job)

    role_enum = VisualRole(auto_role.strip().lower())
    pipeline = GenerationPipeline(ImageAPIClient(cfg), wstore)
    runs_summary: list[dict[str, Any]] = []
    bound_cells: list[dict[str, Any]] = []

    for (plat, aspect_ratio), group_jobs in grouped.items():
        screens_payload = [
            {
                "id": f"{j.screen_id}-{j.state}",
                "title": f"{j.title} ({j.state})",
                "desc": j.prompt,
            }
            for j in group_jobs
        ]
        proto_raw: dict[str, Any] = {
            "one-image-per-screen": True,
            "platform": plat,
            "aesthetic": "custom",
            "screens": screens_payload,
        }
        if plan.anchor_refs:
            # Pass only the primary style anchor to avoid pulling homepage copy into companion screens
            proto_raw["style-ref"] = [plan.anchor_refs[0]]

        req = GenerationRequest(
            mode=GenerationModeKind.APP_PROTO,
            prompt=(
                f"Multi-screen 4K product suite for {bundle.group} ({plat}). "
                f"{bundle.design_system.to_prompt_context(include_topology=(plat == (bundle.product.platform or 'web').strip().lower()))}"
            ).strip(),
            context=f"Group={bundle.group} | Suite={plat} | Ratio={aspect_ratio}",
            model=cfg.provider.resolved_model(),
            image_size="4K",
            aspect_ratio=aspect_ratio,
            images=tuple(plan.anchor_refs[:1]),
            output_dir=str(wstore.root_dir),
            title=f"suite-{bundle.group}-{plat}",
            group=bundle.group,
            tags=("suite", plat, bundle.group),
            app_proto=AppProtoSpec.from_dict(proto_raw),
        )
        rdir, manifest = pipeline.run(
            req,
            cli_command=f"genimages suite run --group {bundle.group} --platform {plat}",
        )
        proto_arts = [a for a in manifest.artifacts if a.kind == ArtifactKind.PROTO_FRAME]
        candidate_arts = proto_arts or [a for a in manifest.artifacts if a.kind == ArtifactKind.RAW]

        for job, art in zip(group_jobs, candidate_arts):
            binding_id = f"{job.screen_id}-{job.platform}-{job.state}"
            art_path = str((rdir / art.path).resolve())
            scope = None
            decision_ref = ""
            criteria: list[str] = []
            if role_enum == VisualRole.BASELINE:
                viewport = "1440x900" if job.platform in {"web", "desktop"} else "390x844"
                scope = VisualScope(
                    scene=job.screen_id,
                    region="full-page",
                    viewport=viewport,
                    variant=job.state,
                )
                decision_ref = f"suite-run:{manifest.run_id}"
                criteria = ["visual-world-consistency"]
            binding = VisualBinding(
                binding_id=binding_id,
                role=role_enum,
                run_id=manifest.run_id,
                artifact_id=art.id,
                path=art_path,
                label=f"{job.title} ({job.platform}:{job.state})",
                scope=scope,
                decision_ref=decision_ref,
                criteria=criteria,
            )
            dstore.upsert_binding(bundle.group, binding)
            dstore.bind_prd_screen_cell(bundle.group, job.screen_id, job.platform, job.state, binding_id)
            _, rev = dstore.append_screen_revision(
                bundle.group,
                job.screen_id,
                job.platform,
                job.state,
                run_id=manifest.run_id,
                artifact_id=art.id,
                path=art_path,
                adopt=True,
                notes="Generated via suite run",
                auto_bind_contract=True,
            )
            bound_cells.append(
                {
                    "screen_id": job.screen_id,
                    "cell_key": f"{job.platform}:{job.state}",
                    "binding_id": binding_id,
                    "revision_id": rev.revision_id,
                    "run_id": manifest.run_id,
                    "artifact_id": art.id,
                    "path": art_path,
                }
            )

        runs_summary.append(
            {
                "platform": plat,
                "aspect_ratio": aspect_ratio,
                "run_id": manifest.run_id,
                "run_dir": str(rdir),
                "artifact_count": len(manifest.artifacts),
            }
        )

    return {
        "dry_run": False,
        "group": bundle.group,
        "plan": plan.to_dict(),
        "runs": runs_summary,
        "bound_cells": bound_cells,
    }


def audit_suite_consistency(
    bundle: GroupDesignBundle,
    workspace_root: Path,
) -> SuiteConsistencyReport:
    """Compare observed palette & polarity of every bound PRD screen cell against the locked anchor."""
    if bundle.prd is None:
        raise ValueError(f"Group {bundle.group} 尚未配置 ProductPRD，无法执行跨页一致性体检")

    ws_root = Path(workspace_root).expanduser().resolve()
    anchor_refs = resolve_anchor_refs(bundle, ws_root)
    if not anchor_refs:
        raise ValueError(
            f"Group {bundle.group} 尚未锁定任何可读取的 anchor 参考图，无法执行跨页一致性体检"
        )

    anchor_path = anchor_refs[0]
    anchor_obs = extract_observed_palette(Path(anchor_path))
    anchor_broad_pol = anchor_obs.observed_polarity.split("-")[0]

    bindings_by_id = {b.binding_id: b for b in bundle.visual_contract.bindings}
    items: list[SuiteConsistencyItem] = []
    missing_cells: list[str] = []
    drift_count = 0

    for screen in bundle.prd.screens:
        for plat in screen.platforms:
            for st in screen.states:
                ck = screen.cell_key(plat, st)
                bid = screen.binding_ids.get(ck, "")
                if not bid:
                    missing_cells.append(f"{screen.screen_id}@{ck}")
                    continue
                resolved = _resolve_binding_path(bindings_by_id.get(bid), ws_root)
                if not resolved:
                    missing_cells.append(f"{screen.screen_id}@{ck}")
                    continue

                obs = extract_observed_palette(Path(resolved))
                delta_lum = abs(obs.mean_luminance - anchor_obs.mean_luminance)
                delta_warm = abs(obs.warmth - anchor_obs.warmth)
                pol_match = obs.observed_polarity.split("-")[0] == anchor_broad_pol
                drift_warning = (not pol_match) or (delta_lum > 0.25) or (delta_warm > 0.35)

                reasons: list[str] = []
                if not pol_match:
                    reasons.append(
                        f"极性漂移（锚点 {anchor_obs.observed_polarity} vs 当前 {obs.observed_polarity}）"
                    )
                if delta_lum > 0.25:
                    reasons.append(f"亮度差过大（ΔL={delta_lum:.2f} > 0.25）")
                if delta_warm > 0.35:
                    reasons.append(f"冷暖偏移过大（ΔWarmth={delta_warm:.2f} > 0.35）")

                if drift_warning:
                    drift_count += 1

                items.append(
                    SuiteConsistencyItem(
                        screen_id=screen.screen_id,
                        cell_key=ck,
                        binding_id=bid,
                        path=resolved,
                        observed_polarity=obs.observed_polarity,
                        mean_luminance=obs.mean_luminance,
                        warmth=obs.warmth,
                        delta_luminance=delta_lum,
                        delta_warmth=delta_warm,
                        polarity_match=pol_match,
                        drift_warning=drift_warning,
                        reason="；".join(reasons),
                    )
                )

    return SuiteConsistencyReport(
        group=bundle.group,
        anchor_path=anchor_path,
        anchor_polarity=anchor_obs.observed_polarity,
        anchor_luminance=anchor_obs.mean_luminance,
        anchor_warmth=anchor_obs.warmth,
        items=items,
        drift_count=drift_count,
        missing_cells=missing_cells,
    )
