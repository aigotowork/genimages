"""CLI handlers for `references` subcommand (V3 · ADR-015)."""

from __future__ import annotations

import argparse
import json

from ..contracts.models import parse_json_arg
from ..contracts.product_workbench import ExternalReference
from ..storage.reference_store import ReferenceStore


def handle_references(args: argparse.Namespace) -> int:
    rstore = ReferenceStore(args.dir)
    action = args.ref_action or "list"

    if action == "list":
        refs = rstore.list_references(group=getattr(args, "group", "") or "", kind=getattr(args, "kind", "") or "")
        print(json.dumps({"total": len(refs), "references": [r.to_dict() for r in refs]}, ensure_ascii=False, indent=2))
        return 0

    if action == "add":
        if getattr(args, "payload", None):
            raw = parse_json_arg(args.payload, "--json")
        else:
            tags = [t.strip() for t in (getattr(args, "tags", "") or "").split(",") if t.strip()]
            groups = [g.strip() for g in (getattr(args, "groups", "") or "").split(",") if g.strip()]
            raw = {
                "kind": getattr(args, "kind", "website") or "website",
                "title": getattr(args, "title", "") or "",
                "url": getattr(args, "url", "") or "",
                "image_url": getattr(args, "image_url", "") or "",
                "notes": getattr(args, "notes", "") or "",
                "tags": tags,
                "product_groups": groups,
            }
        ref = ExternalReference.from_dict(raw)
        saved = rstore.upsert_reference(ref)
        print(json.dumps(saved.to_dict(), ensure_ascii=False, indent=2))
        return 0

    if action == "remove":
        removed = rstore.delete_reference(args.ref_id)
        if not removed:
            raise FileNotFoundError(f"未找到外部参考：{args.ref_id}")
        print(json.dumps({"deleted": args.ref_id}, ensure_ascii=False, indent=2))
        return 0

    raise ValueError(f"未知 references 子命令: {action}")
