"""CLI handlers for `asset` atomic visual asset kit pipelines (M22 · ADR-013)."""

from __future__ import annotations

import argparse
import json
import re
from typing import Any

from ..client import ImageAPIClient
from ..contracts.asset_kit import (
    DEFAULT_STATE_SLUGS,
    IconKitSpec,
    StateIllustrationSpec,
    TextureAssetSpec,
)
from ..contracts.design_system import VisualBinding, VisualRole
from ..contracts.models import (
    ArtifactKind,
    GenerationModeKind,
    GenerationRequest,
    SpiritsAssetsSpec,
)
from ..pipeline import GenerationPipeline
from ..processors.asset_kit_processor import (
    export_svg_candidate,
    make_seamless_tile,
    measure_seam_continuity,
)
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore
from .gen_cmds import _format_run_output

_NON_SLUG_RE = re.compile(r"[^a-z0-9]+")


def _slugify(text: str, fallback: str = "asset") -> str:
    slug = _NON_SLUG_RE.sub("-", text.strip().lower()).strip("-")
    return slug[:64] if slug else fallback


def _load_group_context(output_dir: str, group: str) -> tuple[str, list[str], Any]:
    """Load DesignSystemSpec prompt context, anchor reference paths, and full GroupDesignBundle."""
    dstore = DesignSystemStore(output_dir)
    bundle = dstore.load_bundle(group)
    ds = bundle.design_system
    ds_ctx = ds.to_prompt_context()
    anchors = ds.resolve_anchor_paths()[:4]
    return ds_ctx, anchors, bundle


def _product_context_line(bundle: Any) -> str:
    p = bundle.product
    parts: list[str] = []
    if p.title:
        parts.append(f"Product: {p.title}")
    if p.audience:
        parts.append(f"Audience: {p.audience}")
    if p.core_jobs:
        parts.append("Core jobs: " + "; ".join(p.core_jobs[:4]))
    return " | ".join(parts)


def _handle_texture(args: argparse.Namespace, cfg: Any) -> int:
    spec = TextureAssetSpec(
        material=str(args.material or "").strip(),
        seamless=bool(args.seamless),
        tile_size=int(args.tile_size),
        blend_seam=bool(args.blend_seam),
        export_webp=True,
        asset_id=str(args.asset_id or "").strip().lower(),
    )
    spec.validate()

    ds_ctx, anchors, _ = _load_group_context(args.dir, args.group)
    seamless_clause = (
        "Strictly seamless tileable surface texture with perfectly continuous opposing edges, "
        "uniform overhead flat lighting with zero vignette or directional shadow falloff"
        if spec.seamless
        else "High-resolution macro surface texture with even flat lighting"
    )
    prompt = (
        f"4K material texture asset: {spec.material}. "
        f"{seamless_clause}. Full-bleed edge-to-edge surface, no text, no watermark, no frame, no UI elements."
    )

    req = GenerationRequest(
        mode=GenerationModeKind.STANDARD,
        prompt=prompt,
        context=ds_ctx,
        model=cfg.provider.resolved_model(),
        image_size="4K",
        aspect_ratio="1:1",
        input_fidelity="high",
        count=1,
        images=tuple(anchors),
        output_dir=args.dir,
        title=f"Texture · {spec.material[:40]}",
        group=args.group,
        tags=("asset-kit:texture", "element:texture"),
        poll_interval=cfg.provider.poll_interval,
        timeout=cfg.provider.timeout,
        dry_run=bool(args.dry_run),
    )

    store = WorkspaceStore(req.output_dir)
    client = ImageAPIClient(cfg, poll_interval=req.poll_interval, timeout=req.timeout)
    pipeline = GenerationPipeline(client, store)

    if req.dry_run:
        planned = pipeline.plan(req)
        print(
            json.dumps(
                {
                    "dry_run": True,
                    "kind": "texture",
                    "group": args.group,
                    "spec": spec.to_dict(),
                    "prompt": req.prompt,
                    "context": req.context,
                    "anchor_refs": anchors,
                    "planned_jobs": [j.to_dict() for j in planned],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    run_dir, manifest = pipeline.run(req, cli_command=f"genimages asset texture --group {args.group}")
    out_data = _format_run_output(run_dir, manifest, verbose=False)
    out_data["kind"] = "texture"
    out_data["spec"] = spec.to_dict()

    if manifest.artifacts:
        picked = next((a for a in manifest.artifacts if a.kind != ArtifactKind.RAW), manifest.artifacts[0])
        src_path = (run_dir / picked.path).resolve()
        final_path = src_path
        if spec.blend_seam:
            tile_out = run_dir / "processed" / f"{src_path.stem}_tile_{spec.tile_size}.webp"
            final_path, seam_report = make_seamless_tile(src_path, tile_out, tile_size=spec.tile_size)
        else:
            seam_report = measure_seam_continuity(src_path)
        out_data["seam_report"] = seam_report.to_dict()
        out_data["tile_path"] = str(final_path)

        if args.auto_bind and args.group:
            dstore = DesignSystemStore(req.output_dir)
            bid = spec.asset_id or _slugify(spec.material, fallback="texture")
            binding = VisualBinding(
                binding_id=bid,
                role=VisualRole.ASSET,
                run_id=manifest.run_id,
                artifact_id=picked.id,
                path=str(final_path),
                label=f"Texture · {spec.material[:40]}",
                notes=f"asset_kit:texture;seam_score={seam_report.overall_score:.3f}",
            )
            dstore.upsert_binding(args.group, binding)
            out_data["auto_bound"] = binding.to_dict()

    print(json.dumps(out_data, ensure_ascii=False, indent=2))
    return 0


def _handle_icons(args: argparse.Namespace, cfg: Any) -> int:
    raw_items = str(args.items or "").strip()
    items = tuple(x.strip() for x in raw_items.split(",") if x.strip()) if raw_items else ()
    effective_count = len(items) if items else int(args.count)
    spec = IconKitSpec(
        items=items,
        count=effective_count,
        export_svg=bool(args.svg),
        style_note=str(args.style_note or "").strip(),
        asset_prefix=str(args.asset_prefix or "icon").strip().lower() or "icon",
    )
    spec.validate()

    ds_ctx, anchors, _ = _load_group_context(args.dir, args.group)
    item_desc = ", ".join(spec.items) if spec.items else f"{spec.count} cohesive product UI icons"
    style_clause = f" Style direction: {spec.style_note}." if spec.style_note else ""
    prompt = (
        f"Cohesive 4K icon and badge asset kit for group '{args.group}': {item_desc}.{style_clause} "
        "Consistent stroke weight, optical balance, clean isolated silhouettes on uniform flat removable background, "
        "no text labels, no grid borders, crisp edges."
    )

    sa_spec = SpiritsAssetsSpec.from_dict(
        {
            "count": effective_count,
            "items": list(spec.items),
            "style-ref": list(anchors),
        }
    )

    req = GenerationRequest(
        mode=GenerationModeKind.SPIRITS_ASSETS,
        prompt=prompt,
        context=ds_ctx,
        model=cfg.provider.resolved_model(),
        image_size="4K",
        input_fidelity="high",
        count=1,
        images=tuple(anchors),
        output_dir=args.dir,
        title=f"Icon Kit ({effective_count}) · {args.group}",
        group=args.group,
        tags=("asset-kit:icons", "element:icon"),
        poll_interval=cfg.provider.poll_interval,
        timeout=cfg.provider.timeout,
        dry_run=bool(args.dry_run),
        spirits_assets=sa_spec,
    )

    store = WorkspaceStore(req.output_dir)
    client = ImageAPIClient(cfg, poll_interval=req.poll_interval, timeout=req.timeout)
    pipeline = GenerationPipeline(client, store)

    if req.dry_run:
        planned = pipeline.plan(req)
        print(
            json.dumps(
                {
                    "dry_run": True,
                    "kind": "icons",
                    "group": args.group,
                    "spec": spec.to_dict(),
                    "prompt": req.prompt,
                    "context": req.context,
                    "anchor_refs": anchors,
                    "planned_jobs": [j.to_dict() for j in planned],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    run_dir, manifest = pipeline.run(req, cli_command=f"genimages asset icons --group {args.group}")
    out_data = _format_run_output(run_dir, manifest, verbose=False)
    out_data["kind"] = "icons"
    out_data["spec"] = spec.to_dict()

    sprites = [a for a in manifest.artifacts if a.kind == ArtifactKind.SPRITE_ASSET]
    if not sprites:
        sprites = [a for a in manifest.artifacts if a.kind != ArtifactKind.RAW] or list(manifest.artifacts)

    svg_paths: list[str] = []
    bound_items: list[dict[str, Any]] = []
    dstore = DesignSystemStore(req.output_dir) if (args.auto_bind and args.group) else None

    for idx, art in enumerate(sprites):
        art_path = (run_dir / art.path).resolve()
        if spec.export_svg and art_path.is_file():
            svg_out = art_path.with_suffix(".svg")
            export_svg_candidate(art_path, svg_out)
            svg_paths.append(str(svg_out))
        if dstore is not None:
            raw_name = spec.items[idx] if idx < len(spec.items) else (art.label or f"{idx + 1:02d}")
            bid = f"{spec.asset_prefix}-{_slugify(raw_name, fallback=f'{idx + 1:02d}')}"
            binding = VisualBinding(
                binding_id=bid,
                role=VisualRole.ASSET,
                run_id=manifest.run_id,
                artifact_id=art.id,
                path=str(art_path),
                label=raw_name,
                notes="asset_kit:icons",
            )
            dstore.upsert_binding(args.group, binding)
            bound_items.append(binding.to_dict())

    if svg_paths:
        out_data["svg_candidates"] = svg_paths
    if bound_items:
        out_data["auto_bound"] = bound_items

    print(json.dumps(out_data, ensure_ascii=False, indent=2))
    return 0


def _handle_states(args: argparse.Namespace, cfg: Any) -> int:
    raw_states = str(args.states or "").strip()
    states = tuple(x.strip().lower() for x in raw_states.split(",") if x.strip()) if raw_states else DEFAULT_STATE_SLUGS

    ds_ctx, anchors, bundle = _load_group_context(args.dir, args.group)
    product_ctx = _product_context_line(bundle)

    spec = StateIllustrationSpec(
        states=states,
        product_context=product_ctx,
        transparent_bg=bool(args.transparent),
        asset_prefix=str(args.asset_prefix or "state").strip().lower() or "state",
    )
    spec.validate()

    combined_ctx = "\n".join(x for x in (ds_ctx, product_ctx) if x).strip()
    state_items = [f"{st} state editorial illustration" for st in spec.states]

    if spec.transparent_bg:
        prompt = (
            f"Cohesive 4K product state illustration kit for '{args.group}': {', '.join(spec.states)}. "
            "Unified editorial art direction matching the locked DesignSystemSpec, clean isolated spot illustrations "
            "on uniform flat removable background, expressive and tasteful, no UI chrome or text."
        )
        sa_spec = SpiritsAssetsSpec.from_dict(
            {
                "count": len(spec.states),
                "items": state_items,
                "style-ref": list(anchors),
            }
        )
        req = GenerationRequest(
            mode=GenerationModeKind.SPIRITS_ASSETS,
            prompt=prompt,
            context=combined_ctx,
            model=cfg.provider.resolved_model(),
            image_size="4K",
            input_fidelity="high",
            count=1,
            images=tuple(anchors),
            output_dir=args.dir,
            title=f"State Illustrations ({len(spec.states)}) · {args.group}",
            group=args.group,
            tags=("asset-kit:states", "element:state-illustration"),
            poll_interval=cfg.provider.poll_interval,
            timeout=cfg.provider.timeout,
            dry_run=bool(args.dry_run),
            spirits_assets=sa_spec,
        )
    else:
        prompt = (
            f"Cohesive 4K product state illustration for '{args.group}' covering states ({', '.join(spec.states)}). "
            "Rich atmospheric composition locked to the group's DesignSystemSpec palette and materiality, "
            "clean full-bleed artwork with no text or UI chrome."
        )
        req = GenerationRequest(
            mode=GenerationModeKind.STANDARD,
            prompt=prompt,
            context=combined_ctx,
            model=cfg.provider.resolved_model(),
            image_size="4K",
            aspect_ratio="4:3",
            input_fidelity="high",
            count=len(spec.states),
            images=tuple(anchors),
            output_dir=args.dir,
            title=f"State Illustrations ({len(spec.states)}) · {args.group}",
            group=args.group,
            tags=("asset-kit:states", "element:state-illustration"),
            poll_interval=cfg.provider.poll_interval,
            timeout=cfg.provider.timeout,
            dry_run=bool(args.dry_run),
        )

    store = WorkspaceStore(req.output_dir)
    client = ImageAPIClient(cfg, poll_interval=req.poll_interval, timeout=req.timeout)
    pipeline = GenerationPipeline(client, store)

    if req.dry_run:
        planned = pipeline.plan(req)
        print(
            json.dumps(
                {
                    "dry_run": True,
                    "kind": "states",
                    "group": args.group,
                    "spec": spec.to_dict(),
                    "prompt": req.prompt,
                    "context": req.context,
                    "anchor_refs": anchors,
                    "planned_jobs": [j.to_dict() for j in planned],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    run_dir, manifest = pipeline.run(req, cli_command=f"genimages asset states --group {args.group}")
    out_data = _format_run_output(run_dir, manifest, verbose=False)
    out_data["kind"] = "states"
    out_data["spec"] = spec.to_dict()

    if args.auto_bind and args.group and manifest.artifacts:
        dstore = DesignSystemStore(req.output_dir)
        candidates = [a for a in manifest.artifacts if a.kind == ArtifactKind.SPRITE_ASSET]
        if not candidates:
            candidates = [a for a in manifest.artifacts if a.kind != ArtifactKind.RAW] or list(manifest.artifacts)
        bound_items: list[dict[str, Any]] = []
        for idx, art in enumerate(candidates):
            st_slug = spec.states[idx] if idx < len(spec.states) else f"{idx + 1:02d}"
            bid = f"{spec.asset_prefix}-{st_slug}"
            binding = VisualBinding(
                binding_id=bid,
                role=VisualRole.ASSET,
                run_id=manifest.run_id,
                artifact_id=art.id,
                path=str((run_dir / art.path).resolve()),
                label=f"State · {st_slug}",
                notes="asset_kit:states",
            )
            dstore.upsert_binding(args.group, binding)
            bound_items.append(binding.to_dict())
        out_data["auto_bound"] = bound_items

    print(json.dumps(out_data, ensure_ascii=False, indent=2))
    return 0


def _handle_check_seam(args: argparse.Namespace) -> int:
    if args.blend_out:
        _, report = make_seamless_tile(
            args.image_path,
            args.blend_out,
            tile_size=int(args.tile_size),
        )
    else:
        report = measure_seam_continuity(args.image_path)
    print(json.dumps(report.to_dict(), ensure_ascii=False, indent=2))
    return 0


def handle_asset(args: argparse.Namespace, cfg: Any) -> int:
    action = getattr(args, "asset_action", None) or ""
    if action == "texture":
        return _handle_texture(args, cfg)
    if action == "icons":
        return _handle_icons(args, cfg)
    if action == "states":
        return _handle_states(args, cfg)
    if action == "check-seam":
        return _handle_check_seam(args)
    raise ValueError(f"未知 asset 子命令：{action or '(未指定)'}（可选：texture / icons / states / check-seam）")


__all__ = ["handle_asset"]
