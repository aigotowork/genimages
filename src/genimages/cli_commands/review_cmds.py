"""CLI handlers for `review` subcommand (set, feedback, list)."""

from __future__ import annotations

import argparse
import json
from typing import Any

from ..storage.asset_index import AssetIndex
from ..storage.workspace import WorkspaceStore


def _parse_floats_csv(raw: str, expected_len: int, label: str) -> list[float]:
    parts = [p.strip() for p in raw.split(",") if p.strip()]
    if len(parts) != expected_len:
        raise ValueError(f"--{label} 需要 {expected_len} 个逗号分隔的归一化浮点数，收到：{raw!r}")
    try:
        return [float(p) for p in parts]
    except ValueError as exc:
        raise ValueError(f"--{label} 包含非法数值：{raw!r}") from exc


def handle_review(args: argparse.Namespace) -> int:
    wstore = WorkspaceStore(args.dir)
    action = getattr(args, "review_action", None)

    if action == "set":
        if (args.bbox or args.point) and not args.comment:
            raise ValueError("--bbox / --point 必须与 --comment 一起使用")
        if args.bbox and args.point:
            raise ValueError("--bbox 与 --point 不能同时指定，请二选一")
        comment_payload: dict[str, Any] | None = None
        if args.comment:
            comment_payload = {
                "text": args.comment,
                "severity": args.severity or "issue",
            }
            if args.bbox:
                comment_payload["bbox"] = _parse_floats_csv(args.bbox, 4, "bbox")
            if args.point:
                comment_payload["point"] = _parse_floats_csv(args.point, 2, "point")

        reasons = list(args.reasons or []) or None
        if args.artifact_id:
            manifest, art = wstore.update_artifact_review(
                args.run_id,
                args.artifact_id,
                score=args.score,
                decision=args.decision,
                add_reasons=reasons,
                summary=args.summary,
                add_comment=comment_payload,
                world_id=args.world_id or None,
            )
            pkt = wstore.build_feedback_packet(manifest.run_id, art.id, workspace_dir=args.dir)
            print(
                json.dumps(
                    {
                        "run_id": manifest.run_id,
                        "artifact": art.to_dict(),
                        "feedback": pkt,
                    },
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 0

        manifest = wstore.update_run_review(
            args.run_id,
            score=args.score,
            decision=args.decision,
            add_reasons=reasons,
            summary=args.summary,
            add_comment=comment_payload,
        )
        pkt = wstore.build_feedback_packet(manifest.run_id, workspace_dir=args.dir)
        print(
            json.dumps(
                {
                    "run_id": manifest.run_id,
                    "review_status": manifest.review_status,
                    "review": manifest.review.to_dict() if manifest.review else None,
                    "feedback": pkt,
                },
                ensure_ascii=False,
                indent=2,
            )
        )
        return 0

    if action == "feedback":
        pkt = wstore.build_feedback_packet(args.run_id, args.artifact_id or "", workspace_dir=args.dir)
        if args.format == "markdown":
            print(pkt["markdown"], end="")
        else:
            print(json.dumps(pkt, ensure_ascii=False, indent=2))
        return 0

    if action == "list":
        idx = AssetIndex(wstore.root_dir)
        if not idx.db_path.is_file():
            idx.rebuild_all(wstore.list_runs(include_archived=False))
        res = idx.list_reviews(
            group=args.group,
            decision=args.decision,
            min_score=args.min_score,
            limit=args.limit,
        )
        print(json.dumps(res, ensure_ascii=False, indent=2))
        return 0

    raise ValueError("请指定 review 子动作：set | feedback | list")
