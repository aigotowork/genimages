"""CLI handlers for `prd` and `suite` subcommands (M20 · ADR-010)."""

from __future__ import annotations

import argparse
import json
from typing import Any

from ..contracts.models import parse_json_arg
from ..contracts.prd import ProductPRD, lint_prd_against_scene_graph
from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore
from ..suite import audit_suite_consistency, plan_suite, run_suite


def handle_prd(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    action = args.prd_action or "show"

    if action == "set":
        raw = parse_json_arg(args.payload, "--json")
        raw["group"] = args.group
        prd = ProductPRD.from_dict(raw)
        if prd is None:
            raise ValueError("PRD JSON 不能为空")
        bundle = dstore.save_prd(prd)
        print(json.dumps(bundle.to_dict(), ensure_ascii=False, indent=2))
        return 0

    if action == "show":
        bundle = dstore.load_bundle(args.group)
        if args.format == "markdown":
            if bundle.prd is None:
                print(f"# Product PRD — {args.group}\n\n(Not configured)\n", end="")
            else:
                print(bundle.prd.project_markdown(), end="")
            return 0
        payload = bundle.prd.to_dict() if bundle.prd is not None else {"group": args.group, "prd": None}
        print(json.dumps(payload, ensure_ascii=False, indent=2))
        return 0

    if action == "lint":
        bundle = dstore.load_bundle(args.group)
        if bundle.prd is None:
            print(
                json.dumps(
                    {
                        "ok": False,
                        "group": args.group,
                        "screen_count": 0,
                        "scene_graph_checked": False,
                        "errors": [f"Group {args.group} 尚未配置 ProductPRD"],
                        "warnings": [],
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 1
        result = lint_prd_against_scene_graph(bundle.prd, scene_graph_path=args.scene_graph)
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0 if result["ok"] else 1

    raise ValueError(f"未知 prd 子命令: {action}")


def handle_suite(args: argparse.Namespace, cfg: Any) -> int:
    dstore = DesignSystemStore(args.dir)
    wstore = WorkspaceStore(args.dir)
    bundle = dstore.load_bundle(args.group)
    action = args.suite_action or "plan"

    platforms = [args.platform] if getattr(args, "platform", None) else None
    raw_screens = getattr(args, "screens", None) or ""
    screen_ids = [s.strip() for s in raw_screens.split(",") if s.strip()] or None

    if action == "plan":
        plan = plan_suite(
            bundle,
            wstore.root_dir,
            platforms=platforms,
            screen_ids=screen_ids,
            only_missing=bool(args.only_missing),
        )
        print(json.dumps(plan.to_dict(), ensure_ascii=False, indent=2))
        return 0

    if action == "run":
        result = run_suite(
            bundle,
            wstore,
            dstore,
            cfg,
            platforms=platforms,
            screen_ids=screen_ids,
            only_missing=bool(args.only_missing),
            dry_run=bool(args.dry_run),
        )
        print(json.dumps(result, ensure_ascii=False, indent=2))
        return 0

    if action == "audit":
        report = audit_suite_consistency(bundle, wstore.root_dir)
        print(json.dumps(report.to_dict(), ensure_ascii=False, indent=2))
        return 0

    raise ValueError(f"未知 suite 子命令: {action}")
