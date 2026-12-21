"""CLI handlers for `product` subcommand (M20-V2 · ADR-012)."""

from __future__ import annotations

import argparse
import json

from ..storage.design_store import DesignSystemStore
from ..storage.workspace import WorkspaceStore
from ..suite import build_product_workspace


def handle_product(args: argparse.Namespace) -> int:
    dstore = DesignSystemStore(args.dir)
    wstore = WorkspaceStore(args.dir)
    action = args.product_action or "status"

    if action == "status":
        bundle = dstore.load_bundle(args.group)
        workspace = build_product_workspace(bundle, wstore)
        print(json.dumps(workspace, ensure_ascii=False, indent=2))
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
        workspace = build_product_workspace(bundle, wstore)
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
        workspace = build_product_workspace(bundle, wstore)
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
