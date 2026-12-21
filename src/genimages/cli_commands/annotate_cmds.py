"""CLI handlers for `annotate` and `search` subcommands."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from ..annotation import annotate_run, load_tag_aliases
from ..catalog.store import default_global_catalog_dir
from ..storage.asset_index import AssetIndex
from ..storage.workspace import WorkspaceStore


def handle_annotate(args: argparse.Namespace) -> int:
    wstore = WorkspaceStore(args.dir)
    aliases = load_tag_aliases(wstore.root_dir, default_global_catalog_dir())
    if args.annotate_action == "pending":
        idx = AssetIndex(wstore.root_dir)
        if not idx.db_path.is_file():
            idx.rebuild_all(wstore.list_runs(include_archived=False))
        pending = idx.list_pending(
            max_source=args.max_source,
            group=args.group,
            limit=args.limit,
        )
        print(json.dumps(pending, ensure_ascii=False, indent=2))
        return 0
    if args.annotate_action == "set":
        if not args.payload:
            raise ValueError("annotate set 必须提供 --json JSON|@FILE（单条对象或对象数组）")
        raw_str = args.payload.strip()
        if raw_str.startswith("@"):
            p_json = Path(raw_str[1:]).expanduser()
            if not p_json.is_file():
                raise FileNotFoundError(f"--json 文件不存在：{p_json}")
            raw_str = p_json.read_text(encoding="utf-8")
        parsed = json.loads(raw_str)
        if isinstance(parsed, dict) and isinstance(parsed.get("items"), list):
            entries = parsed["items"]
        elif isinstance(parsed, list):
            entries = parsed
        elif isinstance(parsed, dict):
            entries = [parsed]
        else:
            raise ValueError("--json 必须是对象、对象数组或含 items 数组的对象")
        res = wstore.batch_update_annotations(
            entries,
            aliases=aliases,
            default_source=args.source,
            default_actor=args.actor,
            default_force=bool(args.force),
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 1 if (res["updated"] == 0 and res["errors"]) else 0
    if args.run_id and args.artifact_id:
        manifest, art = wstore.update_artifact_annotation(
            args.run_id,
            args.artifact_id,
            visual_summary=args.summary,
            add_tags=list(args.add_tags or []),
            remove_tags=list(args.remove_tags or []),
            reuse_hints=list(args.reuse_hints or []) if args.reuse_hints else None,
            source=args.source,
            actor=args.actor,
            aliases=aliases,
            force=bool(args.force),
        )
        print(json.dumps({"run_id": manifest.run_id, "artifact": art.to_dict()}, ensure_ascii=False, indent=2))
        return 0
    if args.run_id:
        rdir, manifest = wstore.load_manifest(args.run_id)
        updated = annotate_run(rdir, manifest, aliases=aliases, force=bool(args.force))
        wstore.save_manifest(rdir, manifest)
        print(json.dumps({"run_id": manifest.run_id, "updated_artifacts": updated}, ensure_ascii=False, indent=2))
        return 0
    if args.all_runs:
        runs = wstore.list_runs(include_archived=True)
        total_updated = 0
        for m in runs:
            rdir = wstore.run_dir_for(m.run_id)
            cnt = annotate_run(rdir, m, aliases=aliases, force=bool(args.force))
            if cnt > 0:
                wstore.save_manifest(rdir, m)
                total_updated += cnt
        rebuilt = AssetIndex(wstore.root_dir).rebuild_all(wstore.list_runs(include_archived=False))
        print(json.dumps({"runs_scanned": len(runs), "artifacts_annotated": total_updated, "indexed": rebuilt}, ensure_ascii=False, indent=2))
        return 0
    raise ValueError("请指定 --run <run_id> 或 --all")


def handle_search(args: argparse.Namespace) -> int:
    idx = AssetIndex(args.dir)
    if not idx.db_path.is_file():
        wstore = WorkspaceStore(args.dir)
        idx.rebuild_all(wstore.list_runs(include_archived=False))
    res = idx.search(
        q=args.query,
        tags=list(args.tags or []),
        namespace=args.namespace,
        polarity=args.polarity,
        group=args.group,
        mode=args.mode,
        limit=args.limit,
    )
    print(json.dumps(res, ensure_ascii=False, indent=2))
    return 0
