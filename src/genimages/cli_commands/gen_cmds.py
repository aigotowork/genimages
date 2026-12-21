"""CLI handlers for `gen`, `resume`, `reprocess`, `runs`, `query`, `gallery`, and `config`."""

from __future__ import annotations

import argparse
import json
import shlex
from pathlib import Path
from typing import Any

from ..client import ImageAPIClient
from ..config import write_default_config
from ..contracts.design_system import VisualBinding, VisualRole
from ..contracts.models import (
    AppProtoSpec,
    ArtifactKind,
    DEFAULT_IMAGE_SIZE,
    DEFAULT_MODEL,
    GallerySpec,
    GenerationModeKind,
    GenerationRequest,
    RunManifest,
    SpiritsAssetsSpec,
    SpiritsGifSpec,
    parse_delay_ms,
    parse_json_arg,
)
from ..gallery.server import serve_gallery
from ..pipeline import GenerationPipeline
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore


def _build_generation_request(
    args: argparse.Namespace,
    *,
    default_model: str = DEFAULT_MODEL,
    default_image_size: str = DEFAULT_IMAGE_SIZE,
    default_aspect_ratio: str | None = None,
    default_count: int = 1,
    default_poll_interval: float = 10.0,
    default_timeout: float = 1200.0,
) -> GenerationRequest:
    modes_given = [
        name
        for name, val in (
            ("app-proto", args.app_proto),
            ("spirits-assets", args.spirits_assets),
            ("spirits-gif", args.spirits_gif),
        )
        if val is not None
    ]
    if len(modes_given) > 1:
        raise ValueError(f"模式参数互斥，不能同时指定：{', '.join(modes_given)}")

    prompt = args.prompt_opt or args.prompt_pos or ""
    app_proto = None
    spirits_assets = None
    spirits_gif = None

    if args.app_proto is not None:
        mode = GenerationModeKind.APP_PROTO
        app_proto = AppProtoSpec.from_dict(parse_json_arg(args.app_proto, "--app-proto"))
    elif args.spirits_assets is not None:
        mode = GenerationModeKind.SPIRITS_ASSETS
        spirits_assets = SpiritsAssetsSpec.from_dict(parse_json_arg(args.spirits_assets, "--spirits-assets"))
    elif args.spirits_gif is not None:
        mode = GenerationModeKind.SPIRITS_GIF
        spirits_gif = SpiritsGifSpec.from_dict(parse_json_arg(args.spirits_gif, "--spirits-gif"))
    else:
        mode = GenerationModeKind.STANDARD

    resolved_aspect = args.aspect_ratio
    if resolved_aspect is None and mode == GenerationModeKind.STANDARD and default_aspect_ratio:
        resolved_aspect = default_aspect_ratio
    resolved_count = args.count if args.count is not None else (default_count if mode == GenerationModeKind.STANDARD else 1)
    extra_context = args.context or ""
    extra_images = list(args.image or ())
    if getattr(args, "inherit_design", False) and args.group:
        dstore = DesignSystemStore(args.output_dir)
        ds = dstore.load_bundle(args.group).design_system
        ds_ctx = ds.to_prompt_context()
        if ds_ctx:
            extra_context = f"{ds_ctx}\n{extra_context}".strip() if extra_context else ds_ctx
        for anchor in ds.resolve_anchor_paths():
            if anchor not in extra_images:
                extra_images.append(anchor)
        if extra_images:
            if app_proto is not None and not app_proto.style_ref:
                app_proto = AppProtoSpec.from_dict({**app_proto.to_dict(), "style-ref": extra_images[:4]})
            elif spirits_assets is not None and not spirits_assets.style_ref:
                spirits_assets = SpiritsAssetsSpec.from_dict({**spirits_assets.to_dict(), "style-ref": extra_images[:4]})
            elif spirits_gif is not None and not spirits_gif.style_ref:
                spirits_gif = SpiritsGifSpec.from_dict({**spirits_gif.to_dict(), "style-ref": extra_images[:4]})

    return GenerationRequest(
        mode=mode,
        prompt=prompt,
        context=extra_context,
        model=args.model or default_model,
        image_size=args.image_size or default_image_size,
        aspect_ratio=resolved_aspect,
        input_fidelity=args.input_fidelity,
        count=resolved_count,
        images=tuple(extra_images),
        ref_runs=tuple(args.ref_run or ()),
        mask=args.mask,
        output_dir=args.output_dir,
        title=args.title or "",
        group=args.group or "",
        tags=tuple(args.tag or ()),
        poll_interval=args.poll_interval if args.poll_interval is not None else default_poll_interval,
        timeout=args.timeout if args.timeout is not None else default_timeout,
        dry_run=bool(args.dry_run),
        app_proto=app_proto,
        spirits_assets=spirits_assets,
        spirits_gif=spirits_gif,
    )


def _format_run_output(run_dir: Path, manifest: RunManifest, verbose: bool = False) -> dict[str, Any]:
    if verbose:
        return {
            "run_id": manifest.run_id,
            "run_dir": str(run_dir),
            "manifest": str(run_dir / "manifest.json"),
            "mode": manifest.mode.value,
            "group": manifest.group,
            "processing_policy": manifest.processing_policy,
            "jobs": [j.to_dict() for j in manifest.jobs],
            "artifacts": [a.to_dict() for a in manifest.artifacts],
        }
    by_kind: dict[str, list[dict[str, Any]]] = {}
    for a in manifest.artifacts:
        by_kind.setdefault(a.kind.value, []).append(
            {
                "id": a.id,
                "label": a.label,
                "path": str((run_dir / a.path).resolve()),
                "size": f"{a.width}x{a.height}",
            }
        )
    return {
        "run_id": manifest.run_id,
        "run_dir": str(run_dir),
        "mode": manifest.mode.value,
        "group": manifest.group,
        "job_count": len(manifest.jobs),
        "artifact_count": len(manifest.artifacts),
        "artifacts": by_kind,
    }


def handle_config(args: argparse.Namespace, cfg: Any) -> int:
    action = args.config_action or "show"
    if action == "init":
        created = write_default_config(args.config, force=bool(getattr(args, "force", False)))
        print(json.dumps({"config_path": str(created), "status": "created"}, ensure_ascii=False, indent=2))
        return 0
    if action == "path":
        print(str(cfg.config_path))
        return 0
    print(json.dumps(cfg.to_redacted_dict(), ensure_ascii=False, indent=2))
    return 0


def handle_gallery(args: argparse.Namespace, cfg: Any) -> int:
    serve_gallery(
        args.dir,
        port=args.port if args.port is not None else cfg.gallery.port,
        host=args.host or cfg.gallery.host,
        lan_ip=args.lan_ip if args.lan_ip is not None else cfg.gallery.lan_ip,
        config=cfg,
    )
    return 0


def handle_runs(args: argparse.Namespace) -> int:
    store = WorkspaceStore(args.dir)
    runs = store.list_runs(include_archived=args.include_archived)
    if args.group:
        runs = [r for r in runs if r.group == args.group]
    if args.mode:
        runs = [r for r in runs if r.mode.value == args.mode]
    if args.status:
        runs = [
            r
            for r in runs
            if r.review_status == args.status or any(a.review_status == args.status for a in r.artifacts)
        ]
    run_items: list[dict[str, Any]] = []
    for r in runs:
        rdir = store.run_dir_for(r.run_id)
        entry: dict[str, Any] = {
            "run_id": r.run_id,
            "mode": r.mode.value,
            "title": r.title,
            "group": r.group,
            "tags": r.tags,
            "review_status": r.review_status,
            "starred": r.starred,
            "created_at": r.created_at,
            "artifact_count": len(r.artifacts),
        }
        if args.status:
            entry["matched_artifacts"] = [
                {"id": a.id, "kind": a.kind.value, "label": a.label, "path": str((rdir / a.path).resolve())}
                for a in r.artifacts
                if a.review_status == args.status or (r.review_status == args.status and a.kind != ArtifactKind.RAW)
            ]
        run_items.append(entry)
    out: dict[str, Any] = {
        "root_dir": str(store.root_dir),
        "groups": [g.to_dict() for g in store.list_groups()],
        "runs": run_items,
    }
    if args.boards:
        out["boards"] = [store.resolve_board(b.id) for b in store.list_boards()]
    print(json.dumps(out, ensure_ascii=False, indent=2))
    return 0


def handle_reprocess(args: argparse.Namespace, cfg: Any) -> int:
    store = WorkspaceStore(args.dir)
    pipeline = GenerationPipeline(ImageAPIClient(cfg), store)
    overrides: dict[str, Any] = {
        "tolerance": args.tolerance,
        "padding": args.padding,
        "bg_color": args.bg_color,
        "remove_holes": args.remove_holes,
        "align": args.align,
        "ping_pong": args.ping_pong,
    }
    if args.delay is not None:
        overrides["delay_ms"] = parse_delay_ms(args.delay)
    run_dir, manifest = pipeline.reprocess(args.run_id, overrides=overrides)
    print(json.dumps(_format_run_output(run_dir, manifest, verbose=False), ensure_ascii=False, indent=2))
    return 0


def handle_resume(args: argparse.Namespace, cfg: Any) -> int:
    store = WorkspaceStore(args.dir)
    client = ImageAPIClient(cfg, poll_interval=args.poll_interval, timeout=args.timeout)
    pipeline = GenerationPipeline(client, store)
    run_dir, manifest = pipeline.resume(args.run_id)
    print(json.dumps(_format_run_output(run_dir, manifest, verbose=args.verbose), ensure_ascii=False, indent=2))
    return 0


def handle_query(args: argparse.Namespace, cfg: Any) -> int:
    client = ImageAPIClient(cfg, poll_interval=args.poll_interval, timeout=args.timeout)
    out_dir = Path(args.dir).expanduser().resolve()
    res = client.query(args.task_id, out_dir)
    print(json.dumps({"task_id": res.task_id, "paths": [str(p) for p in res.saved_paths]}, ensure_ascii=False, indent=2))
    return 0


def handle_gen(args: argparse.Namespace, cfg: Any, raw_argv: list[str]) -> int:
    req = _build_generation_request(
        args,
        default_model=cfg.provider.resolved_model(),
        default_image_size=cfg.provider.default_image_size,
        default_aspect_ratio=cfg.defaults.standard.aspect_ratio or None,
        default_count=cfg.defaults.standard.count,
        default_poll_interval=cfg.provider.poll_interval,
        default_timeout=cfg.provider.timeout,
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
                    "mode": req.mode.value,
                    "output_dir": str(store.root_dir),
                    "mode_config": req.mode_config_dict(),
                    "planned_jobs": [j.to_dict() for j in planned],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    cli_cmd = "genimages " + " ".join(shlex.quote(x) for x in raw_argv)
    run_dir, manifest = pipeline.run(req, cli_command=cli_cmd)
    out_data = _format_run_output(run_dir, manifest, verbose=args.verbose)
    auto_role = getattr(args, "auto_bind", "") or ""
    if auto_role and req.group and manifest.artifacts:
        dstore = DesignSystemStore(req.output_dir)
        picked = next((a for a in manifest.artifacts if a.kind != ArtifactKind.RAW), manifest.artifacts[0])
        binding = VisualBinding(
            binding_id=f"{manifest.run_id}-{picked.id}",
            role=VisualRole(auto_role),
            run_id=manifest.run_id,
            artifact_id=picked.id,
            path=str((run_dir / picked.path).resolve()),
            label=picked.label or req.title or manifest.run_id,
            notes=f"auto_bound_from:{manifest.mode.value}",
        )
        dstore.upsert_binding(req.group, binding)
        out_data["auto_bound"] = binding.to_dict()
    print(json.dumps(out_data, ensure_ascii=False, indent=2))
    if args.gen_gallery:
        spec = GallerySpec.from_dict(parse_json_arg(args.gen_gallery, "--gallery"))
        serve_gallery(
            spec.dir or req.output_dir,
            port=spec.port,
            host=spec.host,
            lan_ip=spec.lan_ip or cfg.gallery.lan_ip,
            config=cfg,
        )
    return 0
