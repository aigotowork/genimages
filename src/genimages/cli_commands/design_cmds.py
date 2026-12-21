"""CLI handlers for `design` and `contract` subcommands."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from ..catalog import StyleCatalogStore
from ..client import ImageAPIClient
from ..contracts.design_system import (
    ColorStrategy,
    CreativeRegister,
    DesignSystemSpec,
    ProductProfile,
    SurfaceMode,
    VisualBinding,
    VisualRegion,
    VisualRole,
    VisualScope,
)
from ..contracts.models import AppProtoSpec, GenerationModeKind, GenerationRequest, parse_json_arg
from ..contracts.token_export import export_design_tokens
from ..pipeline import GenerationPipeline
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore
from .gen_cmds import _format_run_output

ANTI_HERO_GUARDRAIL = (
    "No marketing hero landing-page banner or 'Start Designing'/'Get Started' CTA button; "
    "render the real interactive product surface directly."
)


def _parse_region_spec(raw: str) -> VisualRegion:
    parts = raw.split(":", 2)
    if len(parts) != 3:
        raise ValueError(f"--region-spec 格式须为 id:kind:x,y,w,h，收到: {raw}")
    rid, kind, box_str = parts[0].strip(), parts[1].strip().lower(), parts[2].strip()
    nums = [float(x.strip()) for x in box_str.split(",")]
    if len(nums) != 4:
        raise ValueError(f"--region-spec bbox 须含 4 个浮点数: {raw}")
    return VisualRegion(id=rid, kind=kind, bbox=(nums[0], nums[1], nums[2], nums[3]))


def _detect_prompt_language(text: str) -> str:
    return "Chinese" if any("\u4e00" <= ch <= "\u9fff" for ch in text) else "English"


def _strip_cjk_prefix(name: str, target_lang: str) -> str:
    if target_lang == "Chinese":
        return name
    if "·" in name:
        parts = [p.strip() for p in name.split("·") if p.strip()]
        latin = [p for p in parts if not any("\u4e00" <= ch <= "\u9fff" for ch in p)]
        if latin:
            return latin[0]
    return name


def _build_explore_request(
    group: str,
    bundle: Any,
    roll_res: Any,
    cfg: Any,
    *,
    output_dir: str,
    prompt_override: str = "",
    platform_override: str | None = None,
    variants_override: list[dict[str, Any]] | None = None,
    register: str = CreativeRegister.WIDE_SPECTRUM.value,
    no_refs: bool = False,
    count: int = 3,
    aspect_ratio: str = "",
    image_size: str | None = None,
    dry_run: bool = False,
) -> GenerationRequest:
    p = bundle.product
    platform = (platform_override or p.platform or "web").strip().lower()
    resolved_ratio = aspect_ratio.strip() or ("16:9" if platform in {"web", "desktop"} else "9:16")
    target_lang = _detect_prompt_language(f"{p.title} {p.audience} {' '.join(p.core_jobs)} {prompt_override}")
    lang_rule = (
        f"UI Copy Language: Render ALL on-screen labels, navigation, headings, and numerals strictly in {target_lang} "
        "(zero mixed-language UI copy)."
    )
    metaphor_rule = (
        "Domain Translation Discipline: Translate any visual world metaphor STRICTLY into surface materiality, color tension, "
        "typography, and domain-native UI mechanics for this product — NEVER draw literal unrelated scenery or fantasy objects from the metaphor."
    )
    moonshot_rule = (
        "MOONSHOT AXIOM-INVERSION DISCIPLINE: Reject conventional SaaS sidebars, tables, KPI bars, and card grids as the primary stage. "
        "Borrow physical interaction laws from a non-software medium and invent ONE unmistakable direct-manipulation primitive that makes this feel like a 10x new product species."
        if register == CreativeRegister.MOONSHOT.value
        else ""
    )
    effective_mode = (
        roll_res.mode.value
        if hasattr(getattr(roll_res, "mode", None), "value")
        else str(getattr(roll_res, "mode", p.surface_mode.value)).strip().lower()
    )
    anti_hero_rule = (
        ANTI_HERO_GUARDRAIL
        if (
            effective_mode in {SurfaceMode.OPERATE.value, SurfaceMode.EXPERIENCE.value}
            or register == CreativeRegister.MOONSHOT.value
        )
        else ""
    )
    effective_no_refs = no_refs or (register == CreativeRegister.MOONSHOT.value)

    variant_entries: list[dict[str, Any]] = []
    if variants_override:
        for item in variants_override[:5]:
            if not isinstance(item, dict):
                continue
            vname = _strip_cjk_prefix(str(item.get("name") or "Direction").strip(), target_lang)
            vdesc = str(item.get("desc") or item.get("prompt") or "").strip()
            raw_refs = [] if effective_no_refs else (item.get("refs") or [])
            vrefs = [str(r) for r in raw_refs if isinstance(r, str) and Path(r).is_file()]
            full_desc = " ".join(
                part for part in (vdesc, lang_rule, metaphor_rule, moonshot_rule, anti_hero_rule) if part
            )
            variant_entries.append(
                {
                    "name": vname,
                    "desc": full_desc,
                    "refs": vrefs,
                    "inspiration_only": bool(item.get("inspiration_only", True)),
                }
            )
    else:
        n = max(2, min(5, int(count)))
        picked = (
            roll_res.select_divergent(n)
            if hasattr(roll_res, "select_divergent")
            else [roll_res.lead, *roll_res.upstream_challengers, *roll_res.challengers][:n]
        )
        for w in picked:
            clean_name = _strip_cjk_prefix(w.name, target_lang)
            spark_part = f"Interactive mechanic spark: {w.spark}." if w.spark else ""
            base_desc = f"Material & layout grammar: {w.grammar.palette_material}. {w.grammar.type_composition}."
            desc = " ".join(
                part
                for part in (base_desc, spark_part, lang_rule, metaphor_rule, moonshot_rule, anti_hero_rule)
                if part
            )
            allow_ref = bool(getattr(w, "specimens", None) and w.specimens.allow_as_explore_ref)
            vrefs = (
                []
                if (effective_no_refs or not allow_ref)
                else ([w.reference_image] if (w.reference_image and Path(w.reference_image).is_file()) else [])
            )
            variant_entries.append(
                {
                    "name": clean_name,
                    "desc": desc,
                    "refs": vrefs,
                    "inspiration_only": True,
                }
            )

    jobs_text = "; ".join(p.core_jobs[:3]) if p.core_jobs else "clear primary user workflow"
    comp_hint = (
        f" Structural staging inspiration: {roll_res.composition.name} ({roll_res.composition.form})."
        if roll_res.composition
        else ""
    )
    base_prompt = prompt_override.strip() or (
        f"High-craft {platform} interface exploration for {p.title or group} "
        f"({p.surface_mode.value} surface, audience: {p.audience or 'discerning users'}). "
        f"Core jobs: {jobs_text}.{comp_hint} {lang_rule} "
        f"Explore bold, distinctive visual art direction with generous breathing room and zero generic template tropes."
    )
    proto_raw: dict[str, Any] = {
        "one-image-per-screen": True,
        "platform": platform,
        "aesthetic": "custom",
        "screens": [f"{p.title or group} Primary Surface"],
        "style-variants": variant_entries,
    }

    return GenerationRequest(
        mode=GenerationModeKind.APP_PROTO,
        prompt=base_prompt,
        context=f"Group={group} | Roll={roll_res.seed_ref} | Source={roll_res.source_used}",
        model=cfg.provider.resolved_model(),
        image_size=image_size or cfg.provider.default_image_size,
        aspect_ratio=resolved_ratio,
        output_dir=output_dir,
        title=f"explore-{group}-{platform}",
        group=group,
        tags=("explore", platform, roll_res.mode.value, roll_res.source_used),
        dry_run=dry_run,
        app_proto=AppProtoSpec.from_dict(proto_raw),
    )


def handle_design(args: argparse.Namespace, cfg: Any) -> int:
    dstore = DesignSystemStore(args.dir)
    action = args.design_action or "list"
    if action == "list":
        bundles = [b.to_dict() for b in dstore.list_bundles()]
        print(json.dumps({"root_dir": str(dstore.root_dir), "groups": bundles}, ensure_ascii=False, indent=2))
        return 0
    if action == "show":
        print(json.dumps(dstore.load_bundle(args.group).to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "set-product":
        if args.payload:
            raw = parse_json_arg(args.payload, "--json")
            raw.setdefault("group", args.group)
            profile = ProductProfile.from_dict(raw)
        else:
            profile = ProductProfile(
                group=args.group,
                title=args.title or args.group,
                surface_mode=SurfaceMode(args.mode),
                platform=args.platform,
                audience=args.audience,
                core_jobs=list(args.job or []),
                constraints=list(args.constraint or []),
                non_goals=list(args.non_goal or []),
            )
        bundle = dstore.save_product(profile)
        print(json.dumps(bundle.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "set-system":
        if args.payload:
            raw = parse_json_arg(args.payload, "--json")
            raw.setdefault("group", args.group)
            if args.world_id:
                raw["world_id"] = args.world_id
            if args.world_name:
                raw["world_name"] = args.world_name
            if args.color_strategy is not None:
                raw["color_strategy"] = args.color_strategy
            if args.anchor_ref:
                raw["anchor_refs"] = list(args.anchor_ref)
            spec = DesignSystemSpec.from_dict(raw)
        else:
            existing = dstore.load_bundle(args.group).design_system
            spec = DesignSystemSpec(
                group=args.group,
                world_id=args.world_id or existing.world_id,
                world_name=args.world_name or existing.world_name or args.group,
                color_strategy=ColorStrategy(args.color_strategy) if args.color_strategy else existing.color_strategy,
                grammar=existing.grammar,
                tokens=existing.tokens,
                anchor_refs=list(args.anchor_ref) if args.anchor_ref else existing.anchor_refs,
                notes=existing.notes,
            )
        bundle = dstore.save_design_system(spec)
        print(json.dumps(bundle.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "project-md":
        out_path = dstore.project_design_md(args.group, out_path=args.out)
        print(json.dumps({"group": args.group, "design_md_path": str(out_path)}, ensure_ascii=False, indent=2))
        return 0
    if action == "export-tokens":
        bundle = dstore.load_bundle(args.group)
        content = export_design_tokens(bundle.design_system, fmt=args.format)
        if args.out:
            target = Path(args.out).expanduser().resolve()
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_text(content, encoding="utf-8")
            print(
                json.dumps(
                    {
                        "group": args.group,
                        "format": args.format,
                        "out_path": str(target),
                        "bytes": len(content.encode("utf-8")),
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
        else:
            print(content, end="")
        return 0
    if action == "explore":
        bundle = dstore.load_bundle(args.group)
        target_mode = args.mode or bundle.product.surface_mode.value
        cat_dir = str(Path(args.dir).expanduser().resolve() / "_catalog")
        cstore = StyleCatalogStore(custom_dir=cat_dir)
        p = bundle.product
        product_md = (
            f"# Product: {p.title or p.group}\n\n"
            f"## Users\n{p.audience or 'Product builders and designers'}\n\n"
            f"## Core Jobs\n" + "\n".join(f"- {j}" for j in (p.core_jobs or ["Primary user workflow"])) + "\n"
        )
        roll_res = cstore.roll(
            target_mode,
            seed=args.seed,
            challenger_count=max(1, args.count - 1),
            source=args.source,
            register=args.register,
            emotions=list(args.emotions or []),
            product_md=product_md,
        )
        variants_override = None
        if args.variants_json:
            raw_str = args.variants_json.strip()
            if raw_str.startswith("@"):
                p_var = Path(raw_str[1:]).expanduser()
                if not p_var.is_file():
                    raise FileNotFoundError(f"--variants-json 文件不存在：{p_var}")
                raw_str = p_var.read_text(encoding="utf-8")
            try:
                raw_v = json.loads(raw_str)
            except json.JSONDecodeError as exc:
                raise ValueError(f"--variants-json 不是合法 JSON：{exc}") from exc
            if isinstance(raw_v, list):
                variants_override = raw_v
            elif isinstance(raw_v, dict) and isinstance(raw_v.get("variants"), list):
                variants_override = raw_v["variants"]
            else:
                raise ValueError("--variants-json 必须是 JSON 数组 [...] 或包含 variants 数组的对象")
        req = _build_explore_request(
            args.group,
            bundle,
            roll_res,
            cfg,
            output_dir=args.dir,
            prompt_override=args.prompt,
            platform_override=args.platform,
            variants_override=variants_override,
            register=args.register,
            no_refs=bool(args.no_refs),
            count=args.count,
            aspect_ratio=args.aspect_ratio,
            image_size=args.image_size or "4K",
            dry_run=args.dry_run,
        )
        wstore = WorkspaceStore(args.dir)
        pipeline = GenerationPipeline(ImageAPIClient(cfg), wstore)
        if args.dry_run:
            jobs = pipeline.plan(req)
            print(
                json.dumps(
                    {
                        "dry_run": True,
                        "group": args.group,
                        "roll": roll_res.to_dict(),
                        "jobs": [j.to_dict() for j in jobs],
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 0
        rdir, manifest = pipeline.run(req, cli_command="genimages design explore")
        summary = _format_run_output(rdir, manifest, verbose=False)
        summary["roll"] = {
            "seed_ref": roll_res.seed_ref,
            "source_used": roll_res.source_used,
            "lead_id": roll_res.lead.id,
            "upstream_ids": [w.id for w in roll_res.upstream_challengers],
        }
        print(json.dumps(summary, ensure_ascii=False, indent=2))
        return 0
    raise ValueError(f"未知 design 子命令: {action}")


def handle_contract(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    action = args.contract_action or "show"
    if action == "show":
        bundle = dstore.load_bundle(args.group)
        print(json.dumps(bundle.visual_contract.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "add":
        scope = None
        if args.scene or args.region or args.viewport:
            scope = VisualScope(
                scene=args.scene,
                region=args.region,
                viewport=args.viewport,
                variant=args.variant or "default",
            )
        regions = [_parse_region_spec(r) for r in (args.region_spec or [])]
        binding = VisualBinding(
            binding_id=args.binding_id,
            role=VisualRole(args.role),
            run_id=args.run_id,
            artifact_id=args.artifact_id,
            path=args.path,
            label=args.label,
            scope=scope,
            decision_ref=args.decision_ref,
            criteria=list(args.criteria or []),
            regions=regions,
            notes=args.notes,
        )
        bundle = dstore.upsert_binding(args.group, binding)
        print(json.dumps(bundle.visual_contract.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "remove":
        bundle, removed = dstore.remove_binding(args.group, args.binding_id)
        print(json.dumps({"removed": removed, "visual_contract": bundle.visual_contract.to_dict()}, ensure_ascii=False, indent=2))
        return 0
    if action == "export":
        contract, written = dstore.export_visual_contract(args.group, out_path=args.out)
        payload = contract.to_dict()
        if written is not None:
            payload["exported_path"] = str(written)
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0
    raise ValueError(f"未知 contract 子命令: {action}")
