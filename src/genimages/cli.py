"""Unified CLI entrypoint for genimages 2.2."""

from __future__ import annotations

import argparse
import json
import os
import shlex
import sys
from pathlib import Path
from typing import Any

from .client.kaiyun import DEFAULT_BASE_URL, DEFAULT_TOKEN_PATH, KaiyunClient
from .contracts.models import (
    AppProtoSpec,
    ArtifactKind,
    DEFAULT_GALLERY_PORT,
    DEFAULT_IMAGE_SIZE,
    DEFAULT_LAN_HOST,
    DEFAULT_MODEL,
    DEFAULT_OUTPUT_DIR,
    GallerySpec,
    GenerationModeKind,
    GenerationRequest,
    ReviewStatus,
    RunManifest,
    SpiritsAssetsSpec,
    SpiritsGifSpec,
    VALID_IMAGE_SIZES,
    VALID_MODELS,
    parse_delay_ms,
    parse_json_arg,
)
from .contracts.schemas import get_schema_document
from .gallery.server import serve_gallery
from .pipeline import GenerationPipeline
from .storage.workspace import WorkspaceStore


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="genimages",
        description=(
            "面向 Agent 与设计师的结构化生图、自动切图、GIF 合成与局域网画廊工具。\n"
            "子命令：gen / resume / gallery / reprocess / runs / query / schema，"
            "也可直接 genimages --gallery='{\"port\":8765,\"dir\":\"./output\"}'。"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--gallery", metavar="JSON|@FILE", help="快捷启动局域网画廊")
    parser.add_argument("--token-file", default=str(DEFAULT_TOKEN_PATH), help=argparse.SUPPRESS)
    parser.add_argument("--base-url", default=os.environ.get("OPENAI_BASE_URL", DEFAULT_BASE_URL), help=argparse.SUPPRESS)

    sub = parser.add_subparsers(dest="command")

    # ---- gen ----
    gen_p = sub.add_parser("gen", help="生成图片、多阶段并发编排与自动后处理")
    gen_p.add_argument("prompt_pos", nargs="?", default="", help="主提示词（也可通过 --prompt 传入）")
    gen_p.add_argument("-p", "--prompt", dest="prompt_opt", default="", help="图片生成核心提示词与约束")
    gen_p.add_argument("--context", default="", help="整体背景信息（不能代替 prompt）")
    gen_p.add_argument("--app-proto", metavar="JSON|@FILE", help="移动应用原型模式 JSON 配置")
    gen_p.add_argument("--spirits-assets", metavar="JSON|@FILE", help="精灵/图标素材图集模式 JSON 配置")
    gen_p.add_argument("--spirits-gif", metavar="JSON|@FILE", help="精灵序列帧 GIF 动效模式 JSON 配置")
    gen_p.add_argument("--image", action="append", default=[], help="参考图本地路径或 URL（可重复）")
    gen_p.add_argument("--ref-run", action="append", default=[], help="引用已有 run_id 的设计系统或锚点图作风格参考")
    gen_p.add_argument("--model", choices=VALID_MODELS, default=DEFAULT_MODEL)
    gen_p.add_argument("--image-size", choices=VALID_IMAGE_SIZES, default=DEFAULT_IMAGE_SIZE)
    gen_p.add_argument("--aspect-ratio", default=None, help="画面比例（省略时按模式自动选择）")
    gen_p.add_argument("--input-fidelity", default="high")
    gen_p.add_argument("--count", type=int, default=1, help="重复生成次数")
    gen_p.add_argument("--mask", default=None)
    gen_p.add_argument("-o", "--output-dir", "--dir", dest="output_dir", default=DEFAULT_OUTPUT_DIR, help="工作目录（默认 output，与 --dir 等价）")
    gen_p.add_argument("--title", default="", help="本次生成标题")
    gen_p.add_argument("--group", default="", help="归属项目分组名（自动创建）")
    gen_p.add_argument("--tag", action="append", default=[], help="标签（可重复）")
    gen_p.add_argument("--poll-interval", type=float, default=10.0)
    gen_p.add_argument("--timeout", type=float, default=1200.0)
    gen_p.add_argument("--dry-run", action="store_true", help="仅预览分阶段任务计划，不调用远端 API")
    gen_p.add_argument("--verbose", action="store_true", help="输出完整 jobs/prompt 详情（默认精简以节省 token）")
    gen_p.add_argument("--gallery", dest="gen_gallery", metavar="JSON|@FILE", help="生成完成后直接启动画廊")

    # ---- resume ----
    res_p = sub.add_parser("resume", help="对中断或部分失败的 run_id 断点续跑")
    res_p.add_argument("run_id", help="run_id 或 run 目录路径")
    res_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    res_p.add_argument("--poll-interval", type=float, default=10.0)
    res_p.add_argument("--timeout", type=float, default=1200.0)
    res_p.add_argument("--verbose", action="store_true")

    # ---- gallery ----
    gal_p = sub.add_parser("gallery", help="启动局域网资源画廊 Web 服务")
    gal_p.add_argument("--port", type=int, default=DEFAULT_GALLERY_PORT)
    gal_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    gal_p.add_argument("--host", default="0.0.0.0")
    gal_p.add_argument("--lan-ip", default=DEFAULT_LAN_HOST)

    # ---- reprocess ----
    rep_p = sub.add_parser("reprocess", help="对已有 run 目录离线重新切图/抠图/合成 GIF")
    rep_p.add_argument("run_id", help="run_id 或 run 目录路径")
    rep_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    rep_p.add_argument("--tolerance", type=int, default=None)
    rep_p.add_argument("--padding", type=int, default=None)
    rep_p.add_argument("--bg-color", default=None)
    rep_p.add_argument("--remove-holes", action="store_true", default=None, help="开启智能抠内部空洞")
    rep_p.add_argument("--no-remove-holes", dest="remove_holes", action="store_false", help="关闭抠内部空洞")
    rep_p.add_argument("--delay", default=None, help="GIF 帧延迟，如 30ms")
    rep_p.add_argument("--align", choices=("center", "bottom-center", "cell"), default=None)
    rep_p.add_argument("--ping-pong", action="store_true", default=None, help="开启往返循环")
    rep_p.add_argument("--no-ping-pong", dest="ping_pong", action="store_false", help="关闭往返循环")

    # ---- runs ----
    runs_p = sub.add_parser("runs", help="列出已生成的 run 记录、审阅结果、分组与精选集")
    runs_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    runs_p.add_argument("--group", default="")
    runs_p.add_argument("--mode", default="")
    runs_p.add_argument("--status", choices=[s.value for s in ReviewStatus], default="")
    runs_p.add_argument("--include-archived", action="store_true")
    runs_p.add_argument("--boards", action="store_true", help="一并输出精选集及资产绝对路径")

    # ---- query ----
    qry_p = sub.add_parser("query", help="查询并下载已有异步 task_id")
    qry_p.add_argument("task_id")
    qry_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    qry_p.add_argument("--poll-interval", type=float, default=10.0)
    qry_p.add_argument("--timeout", type=float, default=1200.0)

    # ---- schema ----
    sch_p = sub.add_parser("schema", help="输出机器可读 JSON Schema（供 Agent 自发现）")
    sch_p.add_argument("mode", nargs="?", default=None)

    return parser


def _build_generation_request(args: argparse.Namespace) -> GenerationRequest:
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

    return GenerationRequest(
        mode=mode,
        prompt=prompt,
        context=args.context or "",
        model=args.model,
        image_size=args.image_size,
        aspect_ratio=args.aspect_ratio,
        input_fidelity=args.input_fidelity,
        count=args.count,
        images=tuple(args.image or ()),
        ref_runs=tuple(args.ref_run or ()),
        mask=args.mask,
        output_dir=args.output_dir,
        title=args.title or "",
        group=args.group or "",
        tags=tuple(args.tag or ()),
        poll_interval=args.poll_interval,
        timeout=args.timeout,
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
    # Compact agent-friendly summary: paths + dimensions only, no prompt bloat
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


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    args = parser.parse_args(raw_argv)

    try:
        if args.gallery and not args.command:
            spec = GallerySpec.from_dict(parse_json_arg(args.gallery, "--gallery"))
            serve_gallery(spec.dir, port=spec.port, host=spec.host, lan_ip=spec.lan_ip)
            return 0

        if args.command == "schema":
            print(json.dumps(get_schema_document(args.mode), ensure_ascii=False, indent=2))
            return 0

        if args.command == "gallery":
            serve_gallery(args.dir, port=args.port, host=args.host, lan_ip=args.lan_ip)
            return 0

        if args.command == "runs":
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
                    if r.review_status == args.status
                    or any(a.review_status == args.status for a in r.artifacts)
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

        if args.command == "reprocess":
            store = WorkspaceStore(args.dir)
            pipeline = GenerationPipeline(KaiyunClient(args.token_file, args.base_url), store)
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

        if args.command == "resume":
            store = WorkspaceStore(args.dir)
            client = KaiyunClient(args.token_file, args.base_url, args.poll_interval, args.timeout)
            pipeline = GenerationPipeline(client, store)
            run_dir, manifest = pipeline.resume(args.run_id)
            print(json.dumps(_format_run_output(run_dir, manifest, verbose=args.verbose), ensure_ascii=False, indent=2))
            return 0

        if args.command == "query":
            client = KaiyunClient(args.token_file, args.base_url, args.poll_interval, args.timeout)
            out_dir = Path(args.dir).expanduser().resolve()
            res = client.query(args.task_id, out_dir)
            print(
                json.dumps(
                    {"task_id": res.task_id, "paths": [str(p) for p in res.saved_paths]},
                    ensure_ascii=False,
                    indent=2,
                )
            )
            return 0

        if args.command == "gen":
            req = _build_generation_request(args)
            store = WorkspaceStore(req.output_dir)
            client = KaiyunClient(args.token_file, args.base_url, req.poll_interval, req.timeout)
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
            print(json.dumps(_format_run_output(run_dir, manifest, verbose=args.verbose), ensure_ascii=False, indent=2))
            if args.gen_gallery:
                spec = GallerySpec.from_dict(parse_json_arg(args.gen_gallery, "--gallery"))
                serve_gallery(spec.dir or req.output_dir, port=spec.port, host=spec.host, lan_ip=spec.lan_ip)
            return 0

        parser.print_help()
        return 0
    except (ValueError, FileNotFoundError, OSError, RuntimeError, TimeoutError) as exc:
        print(f"错误：{exc}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
