"""CLI handlers for `comp` subcommands."""

from __future__ import annotations

import argparse
import json
from typing import Any

from ..client import ImageAPIClient
from ..contracts.design_system import VisualBinding, VisualRole
from ..contracts.models import GenerationModeKind, GenerationRequest
from ..engines import ImpeccableAdapter
from ..pipeline import GenerationPipeline
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore


def _nearest_aspect_ratio(width: int, height: int) -> str:
    if width <= 0 or height <= 0:
        return "1:1"
    ratio = width / height
    candidates = [
        ("16:9", 16 / 9),
        ("3:2", 3 / 2),
        ("4:3", 4 / 3),
        ("1:1", 1.0),
        ("3:4", 3 / 4),
        ("2:3", 2 / 3),
        ("9:16", 9 / 16),
    ]
    return min(candidates, key=lambda c: abs(c[1] - ratio))[0]


def handle_comp(args: argparse.Namespace, cfg: Any) -> int:
    adapter = ImpeccableAdapter()
    action = args.comp_action or "status"
    if action == "status":
        print(json.dumps(adapter.status().to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "grid":
        res = adapter.generate_comp_grid(args.comp, args.out, divisions=args.divisions)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if action == "crop":
        parts = [float(p.strip()) for p in str(args.bbox).split(",")]
        if len(parts) != 4:
            raise ValueError("--bbox 必须包含 4 个逗号分隔的归一化浮点数: x,y,w,h")
        res = adapter.crop_region(args.comp, (parts[0], parts[1], parts[2], parts[3]), args.out)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if action == "plate":
        parts = [float(p.strip()) for p in str(args.bbox).split(",")]
        if len(parts) != 4:
            raise ValueError("--bbox 必须包含 4 个逗号分隔的归一化浮点数: x,y,w,h")
        crop_res = adapter.crop_region(args.comp, (parts[0], parts[1], parts[2], parts[3]), args.out)
        final_path = crop_res["crop_path"]
        redraw_run_id = ""
        redraw_artifact_id = ""
        redraw_plan = None
        if args.redraw:
            bg_clause = (
                "isolated subject on clean transparent-ready solid background, "
                if args.transparent
                else "seamless edge-to-edge editorial artwork, "
            )
            redraw_prompt = (
                args.prompt.strip()
                or f"Clean high-resolution text-free visual plate faithful to reference composition, {bg_clause}remove all UI text, labels, buttons, and typography"
            )
            ds_ctx = DesignSystemStore(args.dir).load_bundle(args.group).design_system.to_prompt_context()
            cw, ch = crop_res.get("crop_size", [1, 1])
            plate_ratio = _nearest_aspect_ratio(int(cw), int(ch))
            req = GenerationRequest(
                mode=GenerationModeKind.STANDARD,
                prompt=redraw_prompt,
                context=ds_ctx,
                model=cfg.provider.resolved_model(),
                image_size=cfg.provider.default_image_size,
                aspect_ratio=plate_ratio,
                images=(final_path,),
                output_dir=args.dir,
                title=f"plate-{args.binding_id}",
                group=args.group,
                tags=("plate", "asset"),
                dry_run=args.dry_run,
            )
            wstore = WorkspaceStore(args.dir)
            pipeline = GenerationPipeline(ImageAPIClient(cfg), wstore)
            if args.dry_run:
                redraw_plan = [j.to_dict() for j in pipeline.plan(req)]
            else:
                rdir, manifest = pipeline.run(req, cli_command="genimages comp plate")
                redraw_run_id = manifest.run_id
                if manifest.artifacts:
                    redraw_artifact_id = manifest.artifacts[0].id
                    final_path = str((rdir / manifest.artifacts[0].path).resolve())
        dstore = DesignSystemStore(args.dir)
        binding = VisualBinding(
            binding_id=args.binding_id,
            role=VisualRole.ASSET,
            run_id=redraw_run_id,
            artifact_id=redraw_artifact_id,
            path=final_path,
            label=args.label or f"Plate {args.binding_id}",
            notes=f"comp_crop:{args.bbox} from {args.comp}",
        )
        bundle = dstore.upsert_binding(args.group, binding)
        out_payload: dict[str, Any] = {
            "crop": crop_res,
            "binding": binding.to_dict(),
            "visual_contract_count": len(bundle.visual_contract.bindings),
        }
        if redraw_plan is not None:
            out_payload["redraw_dry_run_plan"] = redraw_plan
        print(json.dumps(out_payload, ensure_ascii=False, indent=2))
        return 0
    raise ValueError(f"未知 comp 子命令: {action}")
