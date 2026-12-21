"""CLI handlers for `catalog` subcommands."""

from __future__ import annotations

import argparse
import json
from pathlib import Path
from typing import Any

from ..annotation import load_tag_aliases, save_tag_alias
from ..catalog import StyleCatalogStore
from ..catalog.store import default_global_catalog_dir
from ..contracts.design_system import (
    ColorStrategy,
    ConceptWorld,
    DesignTokens,
    StyleFacets,
    SurfaceMode,
    VisualGrammar,
    WorldGovernance,
    WorldLifecycle,
    WorldSpecimens,
    infer_style_facets,
)
from ..contracts.models import ReviewStatus, parse_json_arg
from ..contracts.token_export import CodeRecipe
from ..storage.asset_index import AssetIndex
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore


def handle_catalog(args: argparse.Namespace) -> int:
    cat_dir = args.catalog_dir or str(Path(args.dir).expanduser().resolve() / "_catalog")
    cstore = StyleCatalogStore(custom_dir=cat_dir)
    action = args.catalog_action or "list"
    if action == "list":
        worlds = cstore.filter_worlds(
            mode=args.mode,
            lineage=args.lineage,
            emotion=args.emotion,
            polarity=args.polarity,
            topology=args.topology,
            lifecycle=args.lifecycle,
            q=args.q,
        )
        comps = cstore.load_compositions()
        if args.mode:
            target_mode = SurfaceMode(args.mode)
            comps = [c for c in comps if c.surface == target_mode]
        print(
            json.dumps(
                {
                    "worlds": [w.to_dict() for w in worlds],
                    "compositions": [c.to_dict() for c in comps],
                    "taxonomy": cstore.taxonomy_store().to_dict(),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    if action == "roll":
        product_md = ""
        if args.group:
            bundle = DesignSystemStore(args.dir).load_bundle(args.group)
            p = bundle.product
            product_md = (
                f"# Product: {p.title or p.group}\n\n"
                f"## Users\n{p.audience or 'Product builders and designers'}\n\n"
                f"## Core Jobs\n" + "\n".join(f"- {j}" for j in (p.core_jobs or ["Primary user workflow"])) + "\n"
            )
        res = cstore.roll(
            args.mode,
            seed=args.seed,
            challenger_count=args.challengers,
            source=args.source,
            register=args.register,
            emotions=list(args.emotions or []),
            product_md=product_md,
            fetch_cards=not bool(args.no_fetch_cards),
        )
        cstore.record_usage([res.lead.id, *[w.id for w in res.challengers]])
        print(json.dumps(res.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "synthesize":
        synths = cstore.synthesize(
            args.mode,
            count=args.count,
            register=args.register,
            emotions=list(args.emotions or []),
            seed=args.seed,
        )
        print(
            json.dumps(
                {"mode": args.mode, "register": args.register, "worlds": [w.to_dict() for w in synths]},
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    if action == "taxonomy":
        tstore = cstore.taxonomy_store()
        if args.add_axis and args.term:
            target_base = cstore.global_dir if args.save_global else cstore.custom_dir
            if target_base is None:
                raise ValueError("未配置目录，请传入 --global 或 --dir")
            axes = tstore.add_term(target_base / "taxonomy.json", args.add_axis, args.term)
            print(json.dumps({"axes": axes, "saved_to": str(target_base / "taxonomy.json")}, ensure_ascii=False, indent=2))
            return 0
        print(json.dumps(tstore.to_dict(), ensure_ascii=False, indent=2))
        return 0
    if action == "add-world":
        raw = parse_json_arg(args.payload, "--json")
        world = ConceptWorld.from_dict(raw)
        similar = cstore.find_similar_worlds(world)
        saved = cstore.add_world(world, scope="global" if args.save_global else "local")
        print(json.dumps({"saved_path": str(saved), "world": world.to_dict(), "similar_worlds": similar}, ensure_ascii=False, indent=2))
        return 0
    if action == "promote":
        ref_img = str(args.reference_image or "").strip()
        if not ref_img and args.run_id:
            wstore = WorkspaceStore(args.dir)
            rdir, manifest = wstore.load_manifest(args.run_id)
            picked = None
            if args.artifact_id:
                picked = next((a for a in manifest.artifacts if a.id == args.artifact_id), None)
                if picked is None:
                    raise FileNotFoundError(f"Run {args.run_id} 中找不到 artifact: {args.artifact_id}")
            else:
                picked = next((a for a in manifest.artifacts if a.review_status == ReviewStatus.APPROVED.value), None) or (
                    manifest.artifacts[0] if manifest.artifacts else None
                )
            if picked is not None:
                ref_img = str((rdir / picked.path).resolve())
        grammar = VisualGrammar()
        tokens = DesignTokens()
        color_strategy = ColorStrategy.RESTRAINED
        if args.group:
            bundle = DesignSystemStore(args.dir).load_bundle(args.group)
            grammar = bundle.design_system.grammar
            tokens = bundle.design_system.tokens
            color_strategy = bundle.design_system.color_strategy
        inferred = infer_style_facets(
            world_id=args.world_id,
            form=args.form,
            palette_material=grammar.palette_material,
            topology_navigation=grammar.topology_navigation,
            tags=list(args.tag or []),
            bg_hex=tokens.colors.get("bg") or tokens.colors.get("ground") or "",
        )
        facets = StyleFacets(
            lineage=args.lineage.strip().lower() or inferred.lineage,
            medium=[m.strip().lower() for m in args.mediums if m.strip()] or inferred.medium,
            emotion=[e.strip().lower() for e in args.emotions if e.strip()] or inferred.emotion,
            polarity=args.polarity.strip().lower() or inferred.polarity,
            topology=args.topology.strip().lower() or inferred.topology,
        )
        world = ConceptWorld(
            id=args.world_id,
            name=args.name,
            tier=args.tier,
            modes=[SurfaceMode(m) for m in args.modes],
            form=args.form,
            color_strategy=color_strategy,
            grammar=grammar,
            tokens=tokens,
            tags=list(args.tag or []),
            facets=facets,
            specimens=WorldSpecimens(mood_card=ref_img, hero_sample=ref_img, allow_as_explore_ref=False),
            governance=WorldGovernance(lifecycle=WorldLifecycle(args.lifecycle)),
            family_id=args.family_id.strip().lower() or facets.lineage,
            scene_domain=args.scene_domain.strip().lower(),
            reference_image=ref_img,
            hero_image=ref_img,
            spark=args.spark.strip(),
            source="user-global" if args.save_global else "local",
        )
        similar = cstore.find_similar_worlds(world)
        saved = cstore.add_world(world, scope="global" if args.save_global else "local")
        cstore.record_usage([world.id], win=True)
        print(json.dumps({"saved_path": str(saved), "world": world.to_dict(), "similar_worlds": similar}, ensure_ascii=False, indent=2))
        return 0
    if action == "families":
        tree = cstore.build_family_tree()
        if getattr(args, "compact", False):
            tree = [
                {
                    "id": f["id"],
                    "name": f["name"],
                    "lineage": f["lineage"],
                    "world_count": f["world_count"],
                    "scene_coverage": f["scene_coverage"],
                    "world_ids": [w["id"] for w in (f.get("worlds") or [])],
                }
                for f in tree
            ]
        print(json.dumps({"families": tree, "total_families": len(tree)}, ensure_ascii=False, indent=2))
        return 0
    if action == "tags":
        ws_root = Path(args.dir).expanduser().resolve()
        gdir = default_global_catalog_dir()
        if args.add_alias:
            if "=" not in args.add_alias:
                raise ValueError("--add-alias 格式必须为 from=to，例如 element:chalk=element:chalkboard")
            src_t, dst_t = args.add_alias.split("=", 1)
            target_dir = gdir if args.save_global else (ws_root / "_catalog")
            aliases = save_tag_alias(target_dir, src_t, dst_t)
            print(json.dumps({"aliases": aliases, "saved_dir": str(target_dir)}, ensure_ascii=False, indent=2))
            return 0
        idx = AssetIndex(ws_root)
        if not idx.db_path.is_file() and (ws_root / "runs").is_dir():
            idx.rebuild_all(WorkspaceStore(ws_root).list_runs(include_archived=False))
        grouped = idx.list_tags(namespace=args.namespace)
        aliases = load_tag_aliases(ws_root, gdir)
        payload: dict[str, Any] = {"namespaces": grouped, "aliases": aliases}
        if args.governance:
            payload["governance"] = idx.tag_governance_report(
                min_count=args.min_count,
                taxonomy=cstore.taxonomy_store().load(),
                aliases=aliases,
            )
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0
    if action == "gaps":
        ws_root = Path(args.dir).expanduser().resolve()
        idx = AssetIndex(ws_root)
        if not idx.db_path.is_file() and (ws_root / "runs").is_dir():
            idx.rebuild_all(WorkspaceStore(ws_root).list_runs(include_archived=False))
        pending_cnt = idx.list_pending(limit=1)["total_pending"] if idx.db_path.is_file() else 0
        gaps = cstore.compute_gaps(pending_review_artifacts=pending_cnt, workspace_dir=args.dir)
        print(json.dumps(gaps, ensure_ascii=False, indent=2))
        return 0
    if action == "ingest":
        raw = parse_json_arg(args.payload, "--json")
        res = cstore.ingest_reference(
            args.image,
            raw,
            scope="global" if args.save_global else "local",
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if action == "export":
        scope = "local" if getattr(args, "local", False) else "global"
        res = cstore.export_snapshot(args.out, scope=scope)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if action == "import":
        scope = "local" if getattr(args, "local", False) else "global"
        merge = not bool(getattr(args, "replace", False))
        res = cstore.import_snapshot(args.archive, scope=scope, merge=merge)
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0
    if action == "add-recipe":
        raw = parse_json_arg(args.payload, "--json")
        recipe = CodeRecipe.from_dict(raw)
        saved = cstore.add_recipe(recipe, scope="global" if args.save_global else "local")
        print(json.dumps({"saved_path": str(saved), "recipe": recipe.to_dict()}, ensure_ascii=False, indent=2))
        return 0
    if action == "recipes":
        recipes = cstore.load_recipes(
            family_id=getattr(args, "family", "") or "",
            world_id=getattr(args, "world", "") or "",
        )
        print(
            json.dumps(
                {"recipes": [r.to_dict() for r in recipes], "total": len(recipes)},
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0
    raise ValueError(f"未知 catalog 子命令: {action}")
