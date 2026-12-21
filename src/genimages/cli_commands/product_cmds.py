"""CLI handlers for `product` subcommand (M20-V2 · ADR-012 / V3.2 · ADR-015)."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ..catalog import StyleCatalogStore
from ..contracts.models import parse_json_arg
from ..contracts.product_project import ConceptSpace, FlowEdge, ScreenNode
from ..contracts.product_workbench import ProductBrief, WireframeBlock
from ..storage.design_store import DesignSystemStore
from ..storage.product_store import ProductProjectStore, build_hydrated_product_project
from ..storage.reference_store import ReferenceStore
from ..storage.workspace import WorkspaceStore
from ..suite import build_product_workspace


def handle_product(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    pstore = ProductProjectStore(args.dir)
    wstore = WorkspaceStore(args.dir)
    rstore = ReferenceStore(args.dir)
    cstore = StyleCatalogStore(wstore.root_dir / "_catalog")
    action = args.product_action or "list"

    if action == "list":
        projects = pstore.list_projects(design_store=dstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "total": len(projects),
                    "products": [
                        {
                            "id": p.id,
                            "title": p.title,
                            "tagline": p.tagline,
                            "visual_group": p.visual_group,
                            "live_base_url": p.live_base_url,
                            "screens_count": len(p.nodes),
                        }
                        for p in projects
                    ],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "create":
        proj = pstore.create_project(
            title=args.title,
            tagline=getattr(args, "tagline", "") or "",
            project_id=getattr(args, "project_id", "") or "",
            visual_group=getattr(args, "visual_group", "") or "",
            live_base_url=getattr(args, "live_base_url", "") or "",
        )
        hydrated = build_hydrated_product_project(
            proj, wstore=wstore, design_store=dstore, reference_store=rstore, catalog_store=cstore
        )
        print(json.dumps(hydrated, ensure_ascii=False, indent=2))
        return 0

    if action == "show":
        proj = pstore.load_raw(args.project_id)
        if proj is None:
            pstore.list_projects(design_store=dstore, reference_store=rstore)
            proj = pstore.load_raw(args.project_id)
        if proj is None:
            raise FileNotFoundError(f"未找到产品项目：{args.project_id}")
        hydrated = build_hydrated_product_project(
            proj, wstore=wstore, design_store=dstore, reference_store=rstore, catalog_store=cstore
        )
        print(json.dumps(hydrated, ensure_ascii=False, indent=2))
        return 0

    if action == "set-concept":
        proj = pstore.load_raw(args.project_id)
        if proj is None:
            raise FileNotFoundError(f"未找到产品项目：{args.project_id}")
        raw = parse_json_arg(args.payload, "--json")
        proj.concept = ConceptSpace.from_dict(raw, lenient=False)
        saved = pstore.save(proj)
        print(json.dumps({"id": saved.id, "concept": saved.concept.to_dict()}, ensure_ascii=False, indent=2))
        return 0

    if action == "set-flow":
        proj = pstore.load_raw(args.project_id)
        if proj is None:
            raise FileNotFoundError(f"未找到产品项目：{args.project_id}")
        raw = parse_json_arg(args.payload, "--json")
        if "nodes" in raw:
            if not isinstance(raw["nodes"], list):
                raise ValueError("nodes 必须是数组")
            proj.nodes = [ScreenNode.from_dict(n, lenient=False) for n in raw["nodes"]]
        if "edges" in raw:
            if not isinstance(raw["edges"], list):
                raise ValueError("edges 必须是数组")
            proj.edges = [FlowEdge.from_dict(e, lenient=False) for e in raw["edges"]]
        saved = pstore.save(proj)
        print(
            json.dumps(
                {
                    "id": saved.id,
                    "screens_count": len(saved.nodes),
                    "edges_count": len(saved.edges),
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "status":
        bundle = dstore.load_bundle(args.group)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(json.dumps(workspace, ensure_ascii=False, indent=2))
        return 0

    if action == "set-brief":
        raw = parse_json_arg(args.payload, "--json")
        brief = ProductBrief.from_dict(raw)
        if brief is None:
            raise ValueError("brief JSON 不能为空")
        bundle = dstore.save_brief(args.group, brief)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(json.dumps({"group": bundle.group, "brief": workspace["brief"], "has_prd": workspace["has_prd"]}, ensure_ascii=False, indent=2))
        return 0

    if action == "set-wireframe":
        raw_arg = str(args.payload or "").strip()
        if raw_arg.startswith("@"):
            raw_text = Path(raw_arg[1:]).expanduser().read_text(encoding="utf-8")
        else:
            raw_text = raw_arg
        try:
            raw = json.loads(raw_text)
        except json.JSONDecodeError as exc:
            raise ValueError(f"--json 不是有效的 JSON：{exc}") from exc
        raw_blocks = raw.get("blocks") if isinstance(raw, dict) else raw
        if not isinstance(raw_blocks, list):
            raise ValueError("wireframe JSON 必须包含 blocks 数组或本身为数组")
        blocks = [WireframeBlock.from_dict(b) for b in raw_blocks]
        bundle = dstore.save_screen_wireframe(args.group, args.screen, blocks)
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        screen_out = next((s for s in workspace["screens"] if s["screen_id"] == args.screen), None)
        print(json.dumps({"group": bundle.group, "screen_id": args.screen, "wireframe_blocks": screen_out["wireframe_blocks"] if screen_out else []}, ensure_ascii=False, indent=2))
        return 0

    if action == "add-revision":
        bundle, rev = dstore.append_screen_revision(
            args.group,
            args.screen,
            args.platform,
            args.state,
            run_id=args.run_id,
            artifact_id=args.artifact_id,
            path=args.path,
            adopt=bool(args.adopt),
            notes=args.notes,
        )
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "group": bundle.group,
                    "screen_id": args.screen,
                    "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                    "revision": rev.to_dict(),
                    "readiness": workspace["readiness"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "adopt":
        try:
            bundle, rev = dstore.adopt_screen_revision(
                args.group,
                args.screen,
                args.platform,
                args.state,
                args.revision,
            )
        except KeyError as exc:
            raise ValueError(str(exc)) from exc
        workspace = build_product_workspace(bundle, wstore, reference_store=rstore)
        print(
            json.dumps(
                {
                    "group": bundle.group,
                    "screen_id": args.screen,
                    "cell_key": f"{args.platform.strip().lower()}:{args.state.strip().lower()}",
                    "revision": rev.to_dict(),
                    "readiness": workspace["readiness"],
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    raise ValueError(f"未知 product 子命令: {action}")
