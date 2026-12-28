"""Unified CLI entrypoint for genimages 2.3."""

from __future__ import annotations

import argparse
import json
import sys

from .cli_commands import (
    _build_explore_request,
    _build_generation_request,
    _detect_prompt_language,
    _format_run_output,
    _nearest_aspect_ratio,
    _parse_region_spec,
    _strip_cjk_prefix,
    handle_annotate,
    handle_asset,
    handle_catalog,
    handle_comp,
    handle_config,
    handle_contract,
    handle_design,
    handle_doctor,
    handle_gallery,
    handle_gen,
    handle_hook,
    handle_prd,
    handle_product,
    handle_query,
    handle_references,
    handle_reprocess,
    handle_resume,
    handle_review,
    handle_runs,
    handle_search,
    handle_suite,
)
from .config import DEFAULT_CONFIG_PATH, load_config
from .contracts.design_system import ColorStrategy, CreativeRegister, SurfaceMode, VisualRole, WorldLifecycle
from .contracts.models import (
    DEFAULT_OUTPUT_DIR,
    GallerySpec,
    ReviewStatus,
    VALID_IMAGE_SIZES,
    VALID_MODELS,
    parse_json_arg,
)
from .contracts.product_project import RevisionConflictError
from .contracts.schemas import get_schema_document
from .gallery.server import serve_gallery


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="genimages",
        description=(
            "面向 Agent 与设计师的结构化生图、多 Group 设计体系、视觉契约与局域网画廊工具。\n"
            "子命令：gen / resume / gallery / reprocess / runs / query / config / schema / doctor / design / contract / catalog / comp / annotate / search / review / prd / suite / product / references / hook / asset，"
            "也可直接 genimages --gallery='{\"port\":8765,\"dir\":\"./output\"}'。"
        ),
        formatter_class=argparse.RawDescriptionHelpFormatter,
    )
    parser.add_argument("--gallery", metavar="JSON|@FILE", help="快捷启动局域网画廊")
    parser.add_argument("--config", default=None, help=f"配置文件路径（默认 {DEFAULT_CONFIG_PATH}）")
    parser.add_argument("--json-errors", dest="json_errors", action="store_true", default=False, help="错误时以结构化 JSON 输出到 stdout 并返回退出码 1")
    parser.add_argument("--base-url", default=None, help=argparse.SUPPRESS)
    parser.add_argument("--api-key", default=None, help=argparse.SUPPRESS)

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
    gen_p.add_argument("--model", choices=VALID_MODELS, default=None)
    gen_p.add_argument("--image-size", choices=VALID_IMAGE_SIZES, default=None)
    gen_p.add_argument("--aspect-ratio", default=None, help="画面比例（省略时按模式自动选择）")
    gen_p.add_argument("--input-fidelity", default="high")
    gen_p.add_argument("--count", type=int, default=None, help="重复生成次数")
    gen_p.add_argument("--mask", default=None)
    gen_p.add_argument("-o", "--output-dir", "--dir", dest="output_dir", default=DEFAULT_OUTPUT_DIR, help="工作目录（默认 output，与 --dir 等价）")
    gen_p.add_argument("--title", default="", help="本次生成标题")
    gen_p.add_argument("--group", default="", help="归属项目分组名（自动创建）")
    gen_p.add_argument("--inherit-design", action="store_true", help="自动继承 --group 已锁定的 DesignSystemSpec 视觉语法与锚点参考图")
    gen_p.add_argument("--auto-bind", choices=("", "inspiration", "asset"), default="", help="生成完成后自动将主产物登记入 Group 的 VisualContract")
    gen_p.add_argument("--tag", action="append", default=[], help="标签（可重复）")
    gen_p.add_argument("--poll-interval", type=float, default=None)
    gen_p.add_argument("--timeout", type=float, default=None)
    gen_p.add_argument("--dry-run", action="store_true", help="仅预览分阶段任务计划，不调用远端 API")
    gen_p.add_argument("--verbose", action="store_true", help="输出完整 jobs/prompt 详情（默认精简以节省 token）")
    gen_p.add_argument("--gallery", dest="gen_gallery", metavar="JSON|@FILE", help="生成完成后直接启动画廊")

    # ---- resume ----
    res_p = sub.add_parser("resume", help="对中断或部分失败的 run_id 断点续跑")
    res_p.add_argument("run_id", help="run_id 或 run 目录路径")
    res_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    res_p.add_argument("--poll-interval", type=float, default=None)
    res_p.add_argument("--timeout", type=float, default=None)
    res_p.add_argument("--verbose", action="store_true")

    # ---- gallery ----
    gal_p = sub.add_parser("gallery", help="启动局域网资源画廊 Web 服务")
    gal_p.add_argument("--port", type=int, default=None)
    gal_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)
    gal_p.add_argument("--host", default=None)
    gal_p.add_argument("--lan-ip", default=None)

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
    qry_p.add_argument("--poll-interval", type=float, default=None)
    qry_p.add_argument("--timeout", type=float, default=None)

    # ---- config ----
    cfg_p = sub.add_parser("config", help="初始化或查看 ~/.config/genimages/config.toml 配置")
    cfg_sub = cfg_p.add_subparsers(dest="config_action")
    cfg_init = cfg_sub.add_parser("init", help="生成默认配置模板")
    cfg_init.add_argument("--force", action="store_true", help="覆盖已有配置文件")
    cfg_sub.add_parser("show", help="查看当前生效配置（自动脱敏 api_key）")
    cfg_sub.add_parser("path", help="输出当前配置文件路径")

    # ---- schema ----
    sch_p = sub.add_parser("schema", help="输出机器可读 JSON Schema（供 Agent 自发现）")
    sch_p.add_argument("mode", nargs="?", default=None)

    # ---- doctor ----
    doc_p = sub.add_parser("doctor", help="只读检查运行环境、配置、工作区与外部依赖就绪状态")
    doc_p.add_argument("--json", dest="as_json", action="store_true", help="输出结构化 JSON 诊断报告")
    doc_p.add_argument("--strict", action="store_true", help="严格模式：存在 warn 亦返回非零退出码")
    doc_p.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR, help="工作区目录（默认 output）")

    # ---- design ----
    des_p = sub.add_parser("design", help="管理多 Group 的 ProductProfile、DesignSystemSpec 与临时 DESIGN.md 投影")
    des_sub = des_p.add_subparsers(dest="design_action")

    des_list = des_sub.add_parser("list", help="列出工作区内所有 Group 的设计包")
    des_list.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_show = des_sub.add_parser("show", help="查看指定 Group 的完整设计包")
    des_show.add_argument("--group", required=True)
    des_show.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_prod = des_sub.add_parser("set-product", help="设置或更新指定 Group 的 ProductProfile")
    des_prod.add_argument("--group", required=True)
    des_prod.add_argument("--title", default="")
    des_prod.add_argument("--mode", choices=[m.value for m in SurfaceMode], default=SurfaceMode.OPERATE.value)
    des_prod.add_argument("--platform", choices=("web", "ios", "android", "adaptive", "desktop"), default="web")
    des_prod.add_argument("--audience", default="")
    des_prod.add_argument("--job", "--core-job", dest="job", action="append", default=[], help="核心任务（可重复）")
    des_prod.add_argument("--constraint", action="append", default=[], help="硬约束（可重复）")
    des_prod.add_argument("--non-goal", dest="non_goal", action="append", default=[], help="明确不做的范围（可重复）")
    des_prod.add_argument("--json", dest="payload", metavar="JSON|@FILE", default=None, help="直接传完整 JSON 覆盖")
    des_prod.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_sys = des_sub.add_parser("set-system", help="设置或更新指定 Group 的 DesignSystemSpec")
    des_sys.add_argument("--group", required=True)
    des_sys.add_argument("--world-id", default="")
    des_sys.add_argument("--world-name", default="")
    des_sys.add_argument("--color-strategy", choices=[c.value for c in ColorStrategy], default=None)
    des_sys.add_argument("--anchor-ref", action="append", default=[])
    des_sys.add_argument("--json", "--spec-json", dest="payload", metavar="JSON|@FILE", default=None, help="完整 grammar/tokens JSON")
    des_sys.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_proj = des_sub.add_parser("project-md", help="将指定 Group 的设计系统按需投影为 DESIGN.md")
    des_proj.add_argument("--group", required=True)
    des_proj.add_argument("--out", default=None, help="输出文件路径（省略则写入 _design/_projected/<group>/DESIGN.md）")
    des_proj.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_tok = des_sub.add_parser("export-tokens", help="将指定 Group 的 DesignTokens 导出为 CSS / Tailwind v4 / W3C DTCG JSON")
    des_tok.add_argument("--group", required=True)
    des_tok.add_argument("--format", choices=("css", "tailwind", "w3c-json"), default="css")
    des_tok.add_argument("--out", default=None, help="可选：写入文件路径（省略则输出到 stdout）")
    des_tok.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    des_exp = des_sub.add_parser("explore", help="基于 Group 产品画像与防收敛抽签（含上游参考卡），一键发起多方向视觉探索生图")
    des_exp.add_argument("--group", required=True)
    des_exp.add_argument("--prompt", default="", help="可选：补充本次探索的聚焦画面/命题（默认自动从 ProductProfile 生成）")
    des_exp.add_argument("--mode", choices=[m.value for m in SurfaceMode], default=None, help="覆盖 ProductProfile 的 surface_mode")
    des_exp.add_argument("--platform", choices=("web", "desktop", "ios", "android", "mobile", "adaptive"), default=None, help="覆盖画幅平台（web/desktop 走 16:9 全出血桌面，ios/android/mobile 走 9:16 移动端）")
    des_exp.add_argument("--source", choices=("hybrid", "local", "upstream"), default="hybrid")
    des_exp.add_argument("--register", choices=[r.value for r in CreativeRegister], default=CreativeRegister.WIDE_SPECTRUM.value, help="创意寄存器：grounded | wide-spectrum(默认) | moonshot(10x 破界)")
    des_exp.add_argument("--emotion", dest="emotions", action="append", default=[], help="锚定情感气质标签（可重复，如 --emotion romantic --emotion poetic）")
    des_exp.add_argument("--seed", default=None)
    des_exp.add_argument("--count", type=int, default=3, help="探索方向数量（2..5，默认 3）")
    des_exp.add_argument("--variants-json", default=None, metavar="JSON|@FILE", help="可选：传入经领域转译后的自定义变体数组 [{name,desc,refs,inspiration_only}]，替代原始隐喻直出")
    des_exp.add_argument("--no-refs", action="store_true", help="纯无参考图创意探索：忽略所有参考图，释放生图模型原创想象力")
    des_exp.add_argument("--aspect-ratio", default="", help="探索画幅比例（省略时按平台自动：桌面 16:9，移动 9:16）")
    des_exp.add_argument("--image-size", choices=VALID_IMAGE_SIZES, default=None)
    des_exp.add_argument("--dry-run", action="store_true")
    des_exp.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- contract ----
    con_p = sub.add_parser("contract", help="管理 Group 的 VisualContract（区分 inspiration / asset / baseline）")
    con_sub = con_p.add_subparsers(dest="contract_action")

    con_show = con_sub.add_parser("show", help="查看指定 Group 的 VisualContract")
    con_show.add_argument("--group", required=True)
    con_show.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    con_add = con_sub.add_parser("add", help="新增或更新一条视觉资产绑定")
    con_add.add_argument("--group", required=True)
    con_add.add_argument("--id", dest="binding_id", required=True)
    con_add.add_argument("--role", choices=[r.value for r in VisualRole], required=True)
    con_add.add_argument("--run-id", default="")
    con_add.add_argument("--artifact-id", default="")
    con_add.add_argument("--path", default="")
    con_add.add_argument("--label", default="")
    con_add.add_argument("--scene", default="")
    con_add.add_argument("--region", default="")
    con_add.add_argument("--viewport", default="")
    con_add.add_argument("--variant", default="default")
    con_add.add_argument("--decision", "--decision-ref", dest="decision_ref", default="")
    con_add.add_argument("--criteria", action="append", default=[])
    con_add.add_argument("--region-spec", action="append", default=[], help="可选区域契约 id:kind:x,y,w,h（可重复，用于区域级 visual-diff）")
    con_add.add_argument("--notes", default="")
    con_add.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    con_rm = con_sub.add_parser("remove", help="删除一条视觉资产绑定")
    con_rm.add_argument("--group", required=True)
    con_rm.add_argument("--id", dest="binding_id", required=True)
    con_rm.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    con_exp = con_sub.add_parser("export", help="导出 Group 的 visual-contract.json 供 ui-ux-walkthrough 消费")
    con_exp.add_argument("--group", required=True)
    con_exp.add_argument("--out", default=None)
    con_exp.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- catalog ----
    cat_p = sub.add_parser("catalog", help="本地结构化视觉世界与版式库（支持防收敛抽签）")
    cat_sub = cat_p.add_subparsers(dest="catalog_action")

    cat_list = cat_sub.add_parser("list", help="按 5 轴正交标签检索可用视觉世界与版式模式")
    cat_list.add_argument("--mode", choices=[m.value for m in SurfaceMode], default=None)
    cat_list.add_argument("--lineage", default=None)
    cat_list.add_argument("--emotion", default=None)
    cat_list.add_argument("--polarity", default=None)
    cat_list.add_argument("--topology", default=None)
    cat_list.add_argument("--lifecycle", choices=[l.value for l in WorldLifecycle], default=None)
    cat_list.add_argument("--q", default=None)
    cat_list.add_argument("--catalog-dir", default=None)
    cat_list.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_roll = cat_sub.add_parser("roll", help="按 SurfaceMode 与 5 轴正交分散执行防收敛抽签")
    cat_roll.add_argument("--mode", choices=[m.value for m in SurfaceMode], required=True)
    cat_roll.add_argument("--register", choices=[r.value for r in CreativeRegister], default=CreativeRegister.WIDE_SPECTRUM.value)
    cat_roll.add_argument("--emotion", dest="emotions", action="append", default=[])
    cat_roll.add_argument("--seed", default=None)
    cat_roll.add_argument("--challengers", type=int, default=1)
    cat_roll.add_argument("--source", choices=("hybrid", "local", "upstream"), default="hybrid", help="抽签来源：hybrid(上游+本地) | local | upstream")
    cat_roll.add_argument("--group", default="", help="可选：绑定 Group 的 ProductProfile 作为上游创意抽签语境")
    cat_roll.add_argument("--no-fetch-cards", action="store_true", help="不下载缓存上游参考卡图")
    cat_roll.add_argument("--catalog-dir", default=None)
    cat_roll.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_synth = cat_sub.add_parser("synthesize", help="跨轴杂交合成原创视觉世界（medium x topology x spark）")
    cat_synth.add_argument("--mode", choices=[m.value for m in SurfaceMode], required=True)
    cat_synth.add_argument("--count", type=int, default=5)
    cat_synth.add_argument("--register", choices=[r.value for r in CreativeRegister], default=CreativeRegister.WIDE_SPECTRUM.value)
    cat_synth.add_argument("--emotion", dest="emotions", action="append", default=[])
    cat_synth.add_argument("--seed", default=None)
    cat_synth.add_argument("--catalog-dir", default=None)
    cat_synth.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_tax = cat_sub.add_parser("taxonomy", help="查看或扩展 5 轴受控词表")
    cat_tax.add_argument("--add-axis", default="", help="要扩展的轴：lineage|medium|emotion|polarity|topology")
    cat_tax.add_argument("--term", default="", help="新增词条 slug")
    cat_tax.add_argument("--global", dest="save_global", action="store_true", help="写入用户全局词表 (~/.local/share/genimages/catalog/taxonomy.json)")
    cat_tax.add_argument("--catalog-dir", default=None)
    cat_tax.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_add = cat_sub.add_parser("add-world", help="向 Catalog 注册新视觉世界")
    cat_add.add_argument("--json", dest="payload", metavar="JSON|@FILE", required=True)
    cat_add.add_argument("--global", dest="save_global", action="store_true", help="写入用户全局美学图谱（跨项目复用）")
    cat_add.add_argument("--catalog-dir", default=None)
    cat_add.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_prom = cat_sub.add_parser("promote", help="将已有审定 Run/Artifact 沉淀为 Catalog 新视觉世界（支持跨项目全局沉淀与自动打标）")
    cat_prom.add_argument("--id", dest="world_id", required=True, help="新视觉世界 slug ID")
    cat_prom.add_argument("--name", required=True, help="视觉世界名称")
    cat_prom.add_argument("--tier", choices=("graphic", "interaction", "atmosphere"), default="atmosphere")
    cat_prom.add_argument("--mode", dest="modes", action="append", choices=[m.value for m in SurfaceMode], required=True)
    cat_prom.add_argument("--form", required=True, help="视觉形态与结构描述（拒绝平庸套词与直接仿风格）")
    cat_prom.add_argument("--group", default="", help="可选：从指定 Group 的 DesignSystemSpec 继承 5 维语法与 Token")
    cat_prom.add_argument("--run-id", default="", help="可选：关联参考 Run ID")
    cat_prom.add_argument("--artifact-id", default="", help="可选：关联参考 Artifact ID")
    cat_prom.add_argument("--reference-image", default="", help="可选：直接指定标本图路径")
    cat_prom.add_argument("--lineage", default="")
    cat_prom.add_argument("--family", dest="family_id", default="", help="可选：归属基础风格家族 ID（默认跟随 lineage）")
    cat_prom.add_argument("--scene-domain", dest="scene_domain", default="", help="可选：细分场景域（如 wedding-seating、gift-music）")
    cat_prom.add_argument("--medium", dest="mediums", action="append", default=[])
    cat_prom.add_argument("--emotion", dest="emotions", action="append", default=[])
    cat_prom.add_argument("--polarity", default="")
    cat_prom.add_argument("--topology", default="")
    cat_prom.add_argument("--lifecycle", choices=[l.value for l in WorldLifecycle], default=WorldLifecycle.VERIFIED.value)
    cat_prom.add_argument("--spark", default="")
    cat_prom.add_argument("--auto-tag", action="store_true", help="自动推断缺失的 5 轴正交标签")
    cat_prom.add_argument("--global", dest="save_global", action="store_true", help="写入用户全局美学图谱（跨所有项目复用）")
    cat_prom.add_argument("--tag", action="append", default=[])
    cat_prom.add_argument("--catalog-dir", default=None)
    cat_prom.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_fam = cat_sub.add_parser("families", help="查看基础风格家族树与各家族细分场景覆盖率")
    cat_fam.add_argument("--compact", action="store_true", help="仅输出紧凑摘要（省略子世界完整 tokens/grammar，节省 Agent 上下文）")
    cat_fam.add_argument("--catalog-dir", default=None)
    cat_fam.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_tags = cat_sub.add_parser("tags", help="查看全库命名空间标签分布与同义词归一表，或新增别名")
    cat_tags.add_argument("--namespace", default="")
    cat_tags.add_argument("--add-alias", default="", help="新增同义词映射，格式 from=to，如 element:chalk=element:chalkboard")
    cat_tags.add_argument("--governance", action="store_true", help="输出标签自治理报告（高频待晋升词条、孤立标签碎片数、近义/单复数合并建议）")
    cat_tags.add_argument("--min-count", dest="min_count", type=int, default=3, help="与 --governance 联用：晋升候选最低频次阈值（默认 3）")
    cat_tags.add_argument("--global", dest="save_global", action="store_true")
    cat_tags.add_argument("--catalog-dir", default=None)
    cat_tags.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_gaps = cat_sub.add_parser("gaps", help="分析风格家族标本缺口、家族×场景覆盖矩阵与推荐补齐动作")
    cat_gaps.add_argument("--catalog-dir", default=None)
    cat_gaps.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_ing = cat_sub.add_parser("ingest", help="确定性采集外部设计/摄影参考图入库（由外部 Agent 看图提炼语法，默认 allow_as_explore_ref=False）")
    cat_ing.add_argument("image", help="外部参考图本地路径")
    cat_ing.add_argument("--json", dest="payload", metavar="JSON|@FILE", required=True, help="必填 id/name/form，可选 modes/family_id/scene_domain(str)/grammar/facets/tokens/tags/spark（详见 genimages schema catalog-ingest）")
    cat_ing.add_argument("--global", dest="save_global", action="store_true", help="写入用户全局美学图谱（跨项目复用）")
    cat_ing.add_argument("--catalog-dir", default=None)
    cat_ing.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_exp = cat_sub.add_parser("export", help="导出全局或本地 Catalog 便携快照（tar.gz）")
    cat_exp.add_argument("--out", required=True, help="输出 .tar.gz 快照路径")
    cat_exp.add_argument("--local", action="store_true", help="导出当前工作区 _catalog（默认导出用户全局 Catalog）")
    cat_exp.add_argument("--catalog-dir", default=None)
    cat_exp.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_imp = cat_sub.add_parser("import", help="导入 Catalog 便携快照（默认按 ID 安全合并）")
    cat_imp.add_argument("archive", help="要导入的 .tar.gz 快照路径")
    cat_imp.add_argument("--local", action="store_true", help="导入到当前工作区 _catalog（默认导入到用户全局 Catalog）")
    cat_imp.add_argument("--replace", action="store_true", help="覆盖现有文件而非按 ID 合并")
    cat_imp.add_argument("--catalog-dir", default=None)
    cat_imp.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_add_rec = cat_sub.add_parser("add-recipe", help="将经过实机探针验证（probe_hard_defects==0）的 CodeRecipe 回流写入图谱")
    cat_add_rec.add_argument("--json", dest="payload", metavar="JSON|@FILE", required=True)
    cat_add_rec.add_argument("--global", dest="save_global", action="store_true", help="写入用户全局美学图谱")
    cat_add_rec.add_argument("--catalog-dir", default=None)
    cat_add_rec.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    cat_rec = cat_sub.add_parser("recipes", help="查询已回流的 CodeRecipe 列表（支持按风格家族或视觉世界过滤）")
    cat_rec.add_argument("--family", default="", help="按 StyleFamily ID 过滤")
    cat_rec.add_argument("--world", default="", help="按 ConceptWorld ID 过滤")
    cat_rec.add_argument("--catalog-dir", default=None)
    cat_rec.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- annotate ----
    ann_p = sub.add_parser("annotate", help="对生成产物执行事后视觉解读与命名空间打标（支持 pending 拉取待审队列、set 批量写回、--run/--all）")
    ann_p.add_argument("annotate_action", nargs="?", choices=("pending", "set"), default=None, help="可选动作：pending（拉取待看图队列）| set（批量写回 agent-reviewed 解读）")
    ann_p.add_argument("--run", dest="run_id", default="", help="指定 Run ID")
    ann_p.add_argument("--artifact", dest="artifact_id", default="", help="可选：指定单张 Artifact ID 写入深度解读")
    ann_p.add_argument("--all", dest="all_runs", action="store_true", help="批量回填工作区所有未打标 Run 并重建索引")
    ann_p.add_argument("--json", dest="payload", metavar="JSON|@FILE", default=None, help="与 annotate set 联用：单条对象或数组，字段 run_id*/artifact_id*/visual_summary/tags(全量替换)/add_tags(追加)/remove_tags/facets/reuse_hints/source/force（详见 genimages schema annotate-set）")
    ann_p.add_argument("--group", default="", help="与 annotate pending 联用：按分组过滤")
    ann_p.add_argument("--max-source", dest="max_source", default="auto-pixel", choices=("auto-pixel", "vision-llm", "agent-reviewed"), help="与 annotate pending 联用：筛选来源优先级 <= 该值的产物")
    ann_p.add_argument("--limit", type=int, default=30, help="与 annotate pending 联用：最多返回条数")
    ann_p.add_argument("--summary", default=None, help="事后视觉描述（与 --run --artifact 联用）")
    ann_p.add_argument("--add-tag", dest="add_tags", action="append", default=[], help="追加命名空间标签，如 element:wax-seal")
    ann_p.add_argument("--remove-tag", dest="remove_tags", action="append", default=[], help="移除标签")
    ann_p.add_argument("--reuse", dest="reuse_hints", action="append", default=[], help="复用建议：baseline|inspiration|element|plate|palette|layout")
    ann_p.add_argument("--source", default="agent-reviewed", choices=("auto-pixel", "vision-llm", "agent-reviewed", "human-edited"))
    ann_p.add_argument("--actor", default="", help="可选：记录写入者/模型标识")
    ann_p.add_argument("--force", action="store_true", help="强制重算或强制覆盖更高优先级解读")
    ann_p.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- search ----
    srch_p = sub.add_parser("search", help="跨所有 Run 毫秒级检索已打标产物（支持 element:wax-seal / scene:wedding 等命名空间标签与全文）")
    srch_p.add_argument("query", nargs="?", default="", help="自然语言或 namespace:value 组合检索词")
    srch_p.add_argument("--tag", dest="tags", action="append", default=[], help="按命名空间标签过滤（可重复）")
    srch_p.add_argument("--namespace", default="")
    srch_p.add_argument("--polarity", default="")
    srch_p.add_argument("--group", default="")
    srch_p.add_argument("--mode", default="")
    srch_p.add_argument("--limit", type=int, default=30)
    srch_p.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- comp ----
    comp_p = sub.add_parser("comp", help="设计稿坐标网格、区域裁剪切料、一键 Plate 与内部引擎状态")
    comp_sub = comp_p.add_subparsers(dest="comp_action")

    comp_grid = comp_sub.add_parser("grid", help="在参考设计稿上叠加 10x10 坐标网格并提取主色板")
    comp_grid.add_argument("--comp", required=True)
    comp_grid.add_argument("--out", required=True)
    comp_grid.add_argument("--divisions", type=int, default=10)

    comp_crop = comp_sub.add_parser("crop", help="按归一化 bbox (x,y,w,h) 裁剪参考区域供去字重绘 Plate")
    comp_crop.add_argument("--comp", required=True)
    comp_crop.add_argument("--bbox", required=True, help="归一化坐标 x,y,w,h，如 0.55,0.1,0.4,0.75")
    comp_crop.add_argument("--out", required=True)

    comp_plate = comp_sub.add_parser("plate", help="一键裁切区域、可选去字高清重绘，并自动以 asset 角色回写 Group 的 VisualContract")
    comp_plate.add_argument("--group", required=True)
    comp_plate.add_argument("--id", dest="binding_id", required=True, help="写入 VisualContract 的 binding_id")
    comp_plate.add_argument("--comp", required=True, help="参考设计稿图片路径")
    comp_plate.add_argument("--bbox", required=True, help="归一化坐标 x,y,w,h")
    comp_plate.add_argument("--out", required=True, help="输出 Plate 图片路径")
    comp_plate.add_argument("--label", default="")
    comp_plate.add_argument("--prompt", default="", help="可选：触发去字重绘的提示词（与 --redraw 联用）")
    comp_plate.add_argument("--redraw", action="store_true", help="调用生图模型基于裁切图去字高清重绘")
    comp_plate.add_argument("--transparent", action="store_true", help="重绘时要求透明/纯色易抠背景")
    comp_plate.add_argument("--dry-run", action="store_true", help="仅裁切并预览重绘计划，不调用远端 API")
    comp_plate.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    comp_sub.add_parser("status", help="查看内部封装视觉引擎状态（native / fallback）")

    # ---- review ----
    rev_p = sub.add_parser("review", help="人类评审打分、局部定点批注、一键复制给 Agent 反馈包与历史评审列表")
    rev_sub = rev_p.add_subparsers(dest="review_action")

    rev_set = rev_sub.add_parser("set", help="设置或更新 Run / Artifact 评审打分、决策、原因标签与局部批注")
    rev_set.add_argument("--run", dest="run_id", required=True, help="目标 Run ID")
    rev_set.add_argument("--artifact", dest="artifact_id", default="", help="可选：目标 Artifact ID（省略则评审整个 Run）")
    rev_set.add_argument("--score", type=int, default=None, help="综合评分（1..5）")
    rev_set.add_argument("--decision", choices=("adopt", "revise", "reject"), default=None, help="评审结论")
    rev_set.add_argument("--reason", dest="reasons", action="append", default=[], help="原因标签（可重复）")
    rev_set.add_argument("--summary", default=None, help="一句话总评或修改方向")
    rev_set.add_argument("--comment", default=None, help="追加一条整图或局部定点批注")
    rev_set.add_argument("--bbox", default=None, help="归一化画框坐标 x,y,w,h（与 --comment 联用）")
    rev_set.add_argument("--point", default=None, help="归一化落点坐标 x,y（与 --comment 联用）")
    rev_set.add_argument("--severity", choices=("issue", "suggestion", "praise"), default="issue", help="批注严重度")
    rev_set.add_argument("--world-id", dest="world_id", default="", help="可选：关联 ConceptWorld ID 反哺胜率统计")
    rev_set.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    rev_fb = rev_sub.add_parser("feedback", help="生成一键复制给 Agent 的结构化反馈包（Markdown 或 JSON）")
    rev_fb.add_argument("--run", dest="run_id", required=True, help="目标 Run ID")
    rev_fb.add_argument("--artifact", dest="artifact_id", default="", help="可选：目标 Artifact ID")
    rev_fb.add_argument("--format", choices=("markdown", "json"), default="markdown", help="输出格式（默认 markdown）")
    rev_fb.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    rev_list = rev_sub.add_parser("list", help="跨 Run 检索已评审产物列表")
    rev_list.add_argument("--group", default="", help="按分组过滤")
    rev_list.add_argument("--decision", choices=("adopt", "revise", "reject"), default="", help="按评审结论过滤")
    rev_list.add_argument("--min-score", dest="min_score", type=int, default=None, help="最低综合评分（1..5）")
    rev_list.add_argument("--limit", type=int, default=30, help="最多返回条数（默认 30）")
    rev_list.add_argument("-o", "--output-dir", "--dir", "--workspace", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- prd ----
    prd_p = sub.add_parser("prd", help="管理 Group 的结构化 ProductPRD 与 ux-scene-graph 双向校验")
    prd_sub = prd_p.add_subparsers(dest="prd_action")

    prd_set = prd_sub.add_parser("set", help="设置或更新指定 Group 的 ProductPRD")
    prd_set.add_argument("--group", required=True)
    prd_set.add_argument("--json", dest="payload", metavar="JSON|@FILE", required=True)
    prd_set.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prd_show = prd_sub.add_parser("show", help="查看指定 Group 的 ProductPRD（JSON 或 Markdown 投影）")
    prd_show.add_argument("--group", required=True)
    prd_show.add_argument("--format", choices=("json", "markdown"), default="json")
    prd_show.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prd_lint = prd_sub.add_parser("lint", help="校验 ProductPRD 结构不变量及与 ux-scene-graph.yaml 的双向映射")
    prd_lint.add_argument("--group", required=True)
    prd_lint.add_argument("--scene-graph", dest="scene_graph", default=None, help="可选：ux-scene-graph.yaml 路径")
    prd_lint.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- suite ----
    suite_p = sub.add_parser("suite", help="多屏套件编排（plan / run）与跨页色板/极性一致性体检（audit）")
    suite_sub = suite_p.add_subparsers(dest="suite_action")

    suite_plan = suite_sub.add_parser("plan", help="展开 ProductPRD 的 screen x platform x state 生成计划")
    suite_plan.add_argument("--group", required=True)
    suite_plan.add_argument("--platform", choices=("web", "mobile", "desktop", "ios", "android"), default=None)
    suite_plan.add_argument("--screens", default=None, help="逗号分隔的 screen_id 列表")
    suite_plan.add_argument("--only-missing", dest="only_missing", action="store_true")
    suite_plan.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    suite_run = suite_sub.add_parser("run", help="执行多屏 4K 套件生图并自动回写 VisualContract 与 PRD 绑定")
    suite_run.add_argument("--group", required=True)
    suite_run.add_argument("--platform", choices=("web", "mobile", "desktop", "ios", "android"), default=None)
    suite_run.add_argument("--screens", default=None, help="逗号分隔的 screen_id 列表")
    suite_run.add_argument("--only-missing", dest="only_missing", action="store_true")
    suite_run.add_argument("--dry-run", dest="dry_run", action="store_true")
    suite_run.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    suite_audit = suite_sub.add_parser("audit", help="对已绑定子页与锚点屏执行跨页色板与明暗极性一致性体检")
    suite_audit.add_argument("--group", required=True)
    suite_audit.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- hook ----
    hook_p = sub.add_parser("hook", help="为前端项目一键安装、查看或卸载编辑期/提交前 UI 探针 Hook")
    hook_sub = hook_p.add_subparsers(dest="hook_action")

    hook_inst = hook_sub.add_parser("install", help="在目标项目安装 UI 探针 Hook（git-pre-commit 或独立脚本）")
    hook_inst.add_argument("--target", required=True, help="目标前端项目目录")
    hook_inst.add_argument("--group", default="", help="可选：绑定 genimages Group 名用于 token-drift 检查")
    hook_inst.add_argument("--workspace", default="output", help="可选：genimages 工作区目录")
    hook_inst.add_argument("--kind", choices=("git-pre-commit", "script"), default="git-pre-commit")

    hook_stat = hook_sub.add_parser("status", help="检查目标项目 UI 探针 Hook 安装状态")
    hook_stat.add_argument("--target", required=True, help="目标前端项目目录")

    hook_uninst = hook_sub.add_parser("uninstall", help="卸载目标项目已安装的 UI 探针 Hook")
    hook_uninst.add_argument("--target", required=True, help="目标前端项目目录")

    # ---- product ----
    prod_p = sub.add_parser("product", help="V6 演进式产品设计图谱工作台（context / propose / verify / list / create / delete / show / lint / impact / screen / rule / journey / iteration / feedback / explore / feature / entity / set-concept / set-features / set-architecture / set-flow / thread / decision / proposal / status / set-brief / set-wireframe / add-revision / adopt）")
    prod_sub = prod_p.add_subparsers(dest="product_action")

    prod_list = prod_sub.add_parser("list", help="列出所有独立产品设计项目（ProductProject）")
    prod_list.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_create = prod_sub.add_parser("create", help="从 0 创建一个独立产品设计项目（零图冷启动）")
    prod_create.add_argument("--title", required=True, help="产品名称")
    prod_create.add_argument("--tagline", default="", help="一句话定位")
    prod_create.add_argument("--concept-md", dest="concept_md", default="", help="自由想法草稿（Markdown）")
    prod_create.add_argument("--id", dest="project_id", default="", help="可选自定义 slug")
    prod_create.add_argument("--visual-group", dest="visual_group", default="", help="可选关联视觉分组")
    prod_create.add_argument("--live-url", dest="live_base_url", default="", help="可选运行态预览基地址")
    prod_create.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_meta = prod_sub.add_parser("meta", help="更新产品元数据（title / tagline / visual_group / live_base_url）")
    prod_meta.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_meta.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_meta.add_argument("--title", default=None, help="产品名称")
    prod_meta.add_argument("--tagline", default=None, help="一句话定位")
    prod_meta.add_argument("--visual-group", dest="visual_group", default=None, help="关联视觉分组")
    prod_meta.add_argument("--live-url", dest="live_base_url", default=None, help="运行态预览基地址")
    prod_meta.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_meta.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_del = prod_sub.add_parser("delete", help="删除指定产品项目")
    prod_del.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_del.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_del.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_show = prod_sub.add_parser("show", help="查看指定产品项目的完整水合快照（支持 --view summary 低 token 摘要与 --sections 切片）")
    prod_show.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_show.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_show.add_argument("--view", choices=("full", "summary"), default="full", help="视图粒度：full（完整）| summary（低 token 摘要）")
    prod_show.add_argument("--iteration", default="", help="可选：按迭代 ID 过滤反馈/探索/功能")
    prod_show.add_argument("--sections", default="", help="可选：逗号分隔切片（concept,features,architecture,flow,system,verify,collab）")
    prod_show.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_scr = prod_sub.add_parser("screen", help="原子管理页面节点（--add / --update / --delete）")
    prod_scr.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_scr.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_scr.add_argument("--add", action="store_true")
    prod_scr.add_argument("--update", dest="update_id", default="")
    prod_scr.add_argument("--delete", dest="delete_id", default="")
    prod_scr.add_argument("--screen-id", dest="screen_id", default="")
    prod_scr.add_argument("--title", default="")
    prod_scr.add_argument("--route", default="")
    prod_scr.add_argument("--role", choices=("anchor", "companion", "modal", "edge-state", ""), default="")
    prod_scr.add_argument("--summary", default=None)
    prod_scr.add_argument("--user-goal", dest="user_goal", default=None)
    prod_scr.add_argument("--spec", default=None)
    prod_scr.add_argument("--prototype-html", dest="prototype_html", default=None, help="可交互活原型 HTML（支持直接字符串或 @filepath）")
    prod_scr.add_argument("--brief", dest="brief_id", default="", help="关联的 AssetBrief ID（产物写入后自动推进状态与血缘）")
    prod_scr.add_argument("--status", choices=("draft", "proposed", "approved", "archived", ""), default="")
    prod_scr.add_argument("--implements", action="append", default=[], help="实现的功能 ID（可重复）")
    prod_scr.add_argument("--touches", action="append", default=[], help="触达的实体 ID（可重复）")
    prod_scr.add_argument("--json", dest="payload", default=None)
    prod_scr.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_scr.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_comp = prod_sub.add_parser("component", help="原子管理活体组件规约与预览（--add / --update / --delete）")
    prod_comp.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_comp.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_comp.add_argument("--add", action="store_true")
    prod_comp.add_argument("--update", dest="update_id", default="")
    prod_comp.add_argument("--delete", dest="delete_id", default="")
    prod_comp.add_argument("--component-id", dest="component_id", default="")
    prod_comp.add_argument("--name", default="")
    prod_comp.add_argument("--purpose", default=None)
    prod_comp.add_argument("--props-ts", dest="props_ts", default=None)
    prod_comp.add_argument("--preview-html", dest="preview_html", default=None, help="可交互活体组件 HTML（支持直接字符串或 @filepath）")
    prod_comp.add_argument("--brief", dest="brief_id", default="", help="关联的 AssetBrief ID（产物写入后自动推进状态与血缘）")
    prod_comp.add_argument("--json", dest="payload", default=None)
    prod_comp.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_comp.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_rule = prod_sub.add_parser("rule", help="原子管理业务规则（--add / --update / --delete）")
    prod_rule.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_rule.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_rule.add_argument("--add", action="store_true")
    prod_rule.add_argument("--update", dest="update_id", default="")
    prod_rule.add_argument("--delete", dest="delete_id", default="")
    prod_rule.add_argument("--rule-id", dest="rule_id", default="")
    prod_rule.add_argument("--title", default="")
    prod_rule.add_argument("--scope", default="")
    prod_rule.add_argument("--severity", choices=("must", "should", ""), default="")
    prod_rule.add_argument("--rule-md", dest="rule_md", default=None)
    prod_rule.add_argument("--linked-ref", dest="linked_refs", action="append", default=[])
    prod_rule.add_argument("--json", dest="payload", default=None)
    prod_rule.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_rule.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_jrn = prod_sub.add_parser("journey", help="原子管理用户旅程（--add / --update / --delete）")
    prod_jrn.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_jrn.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_jrn.add_argument("--add", action="store_true")
    prod_jrn.add_argument("--update", dest="update_id", default="")
    prod_jrn.add_argument("--delete", dest="delete_id", default="")
    prod_jrn.add_argument("--journey-id", dest="journey_id", default="")
    prod_jrn.add_argument("--title", default="")
    prod_jrn.add_argument("--persona-id", dest="persona_id", default="")
    prod_jrn.add_argument("--goal", default=None)
    prod_jrn.add_argument("--narrative", default=None)
    prod_jrn.add_argument("--linked-feature", dest="linked_features", action="append", default=[])
    prod_jrn.add_argument("--json", dest="payload", default=None)
    prod_jrn.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_jrn.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_lint = prod_sub.add_parser("lint", help="执行跨层一致性与方法论校验（LINT-001..LINT-019）")
    prod_lint.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_lint.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_lint.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_impact = prod_sub.add_parser("impact", help="分析指定引用的上下游影响面（feature/entity/screen/feedback/topic）")
    prod_impact.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_impact.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_impact.add_argument("--ref", required=True, help="引用标识，如 feature:feat-01 / entity:song-gift / screen:home")
    prod_impact.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_ctx = prod_sub.add_parser("context", help="按焦点拉取最小高密度 Agent 上下文切片（<8 KB）")
    prod_ctx.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_ctx.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_ctx.add_argument("--focus", default="", help="焦点切片：留空总览 | brief | screen:<sid> | feature:<fid> | entity:<eid> | slice:<iter_or_journey_id>")
    prod_ctx.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_prop_cs = prod_sub.add_parser("propose", help="提交或直接落地跨层原子变更包（ChangeSet），自动执行 lint 预检")
    prod_prop_cs.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_prop_cs.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_prop_cs.add_argument("--file", default="", help="ChangeSet JSON 文件路径")
    prod_prop_cs.add_argument("--json", dest="payload", default=None, help="ChangeSet JSON 或 @FILE")
    prod_prop_cs.add_argument("--title", default="", help="可选覆盖变更包标题")
    prod_prop_cs.add_argument("--rationale", default=None, help="可选覆盖变更理由 Markdown")
    prod_prop_cs.add_argument("--author", default="", help="提交者名称（默认 Agent）")
    prod_prop_cs.add_argument("--author-kind", dest="author_kind", choices=("human", "agent", ""), default="")
    prod_prop_cs.add_argument("--apply", action="store_true", help="跳过审批直接原子落地（默认进入提案队列）")
    prod_prop_cs.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_prop_cs.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_ver = prod_sub.add_parser("verify", help="统一验证门禁：聚合结构 lint + 视觉基准状态 + 运行态探针")
    prod_ver.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_ver.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_ver.add_argument("--strict", action="store_true", help="存在阻塞项（passed=false）时返回退出码 2")
    prod_ver.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_export = prod_sub.add_parser("export", help="导出切片工程交付包（Slice Build Pack）到指定目录")
    prod_export.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_export.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_export.add_argument("--slice", dest="slice_id", default="", help="可选：指定 iteration_id 或 journey_id 切片")
    prod_export.add_argument("--out", required=True, help="导出目标目录路径")
    prod_export.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_briefs = prod_sub.add_parser("briefs", help="管理产品资产生产简报 AssetBrief（list / --add / --update / --delete）")
    prod_briefs.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_briefs.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_briefs.add_argument("--add", action="store_true", help="新增 AssetBrief")
    prod_briefs.add_argument("--update", dest="update_id", default="", help="更新指定 brief_id")
    prod_briefs.add_argument("--delete", dest="delete_id", default="", help="删除指定 brief_id")
    prod_briefs.add_argument("--brief-id", dest="brief_id", default="")
    prod_briefs.add_argument("--kind", choices=("exploration", "comp", "texture", "icons", "prototype", "component", ""), default="")
    prod_briefs.add_argument("--title", default="")
    prod_briefs.add_argument("--prompt", default=None)
    prod_briefs.add_argument("--screen", dest="screen_id", default="")
    prod_briefs.add_argument("--status", choices=("open", "in_progress", "ready", "adopted", "archived", ""), default="")
    prod_briefs.add_argument("--platform", default="")
    prod_briefs.add_argument("--json", dest="payload", default=None)
    prod_briefs.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_briefs.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_iter = prod_sub.add_parser("iteration", help="管理产品迭代容器（--add / --update / --activate / --delete）")
    prod_iter.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_iter.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_iter.add_argument("--add", action="store_true", help="新建迭代")
    prod_iter.add_argument("--update", dest="update_id", default="", help="更新指定 iteration_id")
    prod_iter.add_argument("--activate", dest="activate_id", default="", help="切换指定 iteration_id 为当前活跃迭代")
    prod_iter.add_argument("--delete", dest="delete_id", default="", help="删除指定 iteration_id")
    prod_iter.add_argument("--iter-id", dest="iter_id", default="", help="可选自定义 iteration_id")
    prod_iter.add_argument("--title", default="", help="迭代标题")
    prod_iter.add_argument("--status", choices=("planned", "active", "shipped", "archived", ""), default="")
    prod_iter.add_argument("--goal", default=None, help="迭代目标 Markdown")
    prod_iter.add_argument("--scope-notes", dest="scope_notes", default=None, help="范围说明 Markdown")
    prod_iter.add_argument("--set-active", dest="set_active", action="store_true", help="保存后设为当前活跃迭代")
    prod_iter.add_argument("--json", dest="payload", default=None, help="可选 Iteration JSON")
    prod_iter.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_iter.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_fb = prod_sub.add_parser("feedback", help="管理反馈闭环（--add / --status / --promote / --delete）")
    prod_fb.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_fb.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_fb.add_argument("--add", action="store_true", help="录入新反馈")
    prod_fb.add_argument("--status", dest="status_id", default="", help="更新指定 feedback_id 的状态（配合 --value）")
    prod_fb.add_argument("--value", dest="status_value", choices=("new", "triaged", "exploring", "planned", "resolved", "verified", "wontfix", ""), default="")
    prod_fb.add_argument("--promote", dest="promote_id", default="", help="将指定 feedback_id 转化为探索议题或功能规格")
    prod_fb.add_argument("--delete", dest="delete_id", default="", help="删除指定 feedback_id")
    prod_fb.add_argument("--feedback-id", dest="feedback_id", default="")
    prod_fb.add_argument("--title", default="")
    prod_fb.add_argument("--body", default=None)
    prod_fb.add_argument("--source", choices=("human-review", "user-interview", "ux-probe", "visual-diff", "analytics", "agent", ""), default="")
    prod_fb.add_argument("--severity", choices=("p0", "p1", "p2", "insight", ""), default="")
    prod_fb.add_argument("--target-ref", dest="target_ref", default="")
    prod_fb.add_argument("--target", choices=("topic", "feature"), default="topic", help="--promote 目标类型：topic | feature")
    prod_fb.add_argument("--scope", choices=("mvp", "v2", "later", "out"), default="mvp", help="--promote --target feature 时的范围")
    prod_fb.add_argument("--iteration", default="")
    prod_fb.add_argument("--json", dest="payload", default=None)
    prod_fb.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_fb.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_exp = prod_sub.add_parser("explore", help="管理多态方案探索议题与拍板（--add / --update / --decide / --delete）")
    prod_exp.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_exp.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_exp.add_argument("--add", action="store_true", help="创建或更新探索议题")
    prod_exp.add_argument("--update", dest="update_id", default="", help="更新指定 topic_id")
    prod_exp.add_argument("--decide", dest="decide_id", default="", help="拍板指定 topic_id（需配合 --option）")
    prod_exp.add_argument("--option", dest="option_id", default="", help="采纳的 option_id")
    prod_exp.add_argument("--delete", dest="delete_id", default="", help="删除指定 topic_id")
    prod_exp.add_argument("--topic-id", dest="topic_id", default="")
    prod_exp.add_argument("--title", default="")
    prod_exp.add_argument("--problem", default=None)
    prod_exp.add_argument("--rationale", default="")
    prod_exp.add_argument("--actor", default="Product Lead")
    prod_exp.add_argument("--actor-kind", dest="actor_kind", choices=("human", "agent"), default="human")
    prod_exp.add_argument("--promote-to-screen", dest="promote_to_screen", default="", help="拍板时将胜出方案视觉附件晋升至目标 screen_id")
    prod_exp.add_argument("--iteration", default="")
    prod_exp.add_argument("--json", dest="payload", default=None)
    prod_exp.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_exp.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_feat = prod_sub.add_parser("feature", help="管理功能规格矩阵（--add / --update / --delete）")
    prod_feat.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_feat.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_feat.add_argument("--add", action="store_true")
    prod_feat.add_argument("--update", dest="update_id", default="")
    prod_feat.add_argument("--delete", dest="delete_id", default="")
    prod_feat.add_argument("--feature-id", dest="feature_id", default="")
    prod_feat.add_argument("--title", default="")
    prod_feat.add_argument("--category", default="")
    prod_feat.add_argument("--scope", choices=("mvp", "v2", "later", "out", ""), default="")
    prod_feat.add_argument("--priority", choices=("p0", "p1", "p2", ""), default="")
    prod_feat.add_argument("--status", choices=("draft", "proposed", "approved", "archived", ""), default="")
    prod_feat.add_argument("--summary", default=None)
    prod_feat.add_argument("--description", default=None)
    prod_feat.add_argument("--iteration", default="")
    prod_feat.add_argument("--topic-id", dest="topic_id", default="")
    prod_feat.add_argument("--source-feedback-id", dest="source_feedback_ids", action="append", default=[])
    prod_feat.add_argument("--ac", action="append", default=[], help="验收标准条目（可重复）")
    prod_feat.add_argument("--json", dest="payload", default=None)
    prod_feat.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_feat.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_ent = prod_sub.add_parser("entity", help="管理领域实体与状态机（--add / --update / --delete）")
    prod_ent.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_ent.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_ent.add_argument("--add", action="store_true")
    prod_ent.add_argument("--update", dest="update_id", default="")
    prod_ent.add_argument("--delete", dest="delete_id", default="")
    prod_ent.add_argument("--entity-id", dest="entity_id", default="")
    prod_ent.add_argument("--name", default="")
    prod_ent.add_argument("--summary", default=None)
    prod_ent.add_argument("--notes", default=None)
    prod_ent.add_argument("--json", dest="payload", default=None)
    prod_ent.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_ent.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_set_feats = prod_sub.add_parser("set-features", help="整块更新产品 Stage 02 探索与功能空间（FeatureSpace）")
    prod_set_feats.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_set_feats.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_set_feats.add_argument("--json", dest="payload", required=True)
    prod_set_feats.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_set_feats.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_set_arch = prod_sub.add_parser("set-architecture", help="整块更新产品 Stage 03 领域架构（DomainArchitecture）")
    prod_set_arch.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_set_arch.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_set_arch.add_argument("--json", dest="payload", required=True)
    prod_set_arch.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_set_arch.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_concept = prod_sub.add_parser("set-concept", help="更新产品 Stage 1 概念、画像与情绪板（ConceptSpace）")
    prod_concept.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_concept.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_concept.add_argument("--json", dest="payload", required=True)
    prod_concept.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_concept.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_flow = prod_sub.add_parser("set-flow", help="更新产品 Stage 2 页面流转画布（nodes & edges）")
    prod_flow.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_flow.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_flow.add_argument("--json", dest="payload", required=True)
    prod_flow.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_flow.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_thr = prod_sub.add_parser("thread", help="管理产品人机协作讨论线程（--add / --reply / --resolve）")
    prod_thr.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_thr.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_thr.add_argument("--add", action="store_true", help="创建新讨论线程")
    prod_thr.add_argument("--reply", dest="reply_tid", default="", help="向指定 thread_id 追加回复")
    prod_thr.add_argument("--resolve", dest="resolve_tid", default="", help="切换指定 thread_id 状态为 resolved（或配合 --status open）")
    prod_thr.add_argument("--status", choices=("open", "resolved"), default="resolved")
    prod_thr.add_argument("--title", default="", help="讨论标题")
    prod_thr.add_argument("--target", dest="target_ref", default="concept", help="锚定目标，如 concept / screen:home#spec")
    prod_thr.add_argument("--kind", choices=("question", "issue", "note"), default="question")
    prod_thr.add_argument("--body", default="", help="消息 Markdown 正文")
    prod_thr.add_argument("--author", default="agent", help="发言人名称")
    prod_thr.add_argument("--author-kind", dest="author_kind", choices=("human", "agent"), default="agent")
    prod_thr.add_argument("--json", dest="payload", default=None, help="可选完整 CollabThread JSON")
    prod_thr.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_thr.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_dec = prod_sub.add_parser("decision", help="记录或查看产品设计决策（--add）")
    prod_dec.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_dec.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_dec.add_argument("--add", action="store_true", help="记录一条设计决策")
    prod_dec.add_argument("--title", default="", help="决策标题")
    prod_dec.add_argument("--status", choices=("proposed", "accepted", "superseded"), default="accepted")
    prod_dec.add_argument("--rationale", default="", help="决策理由（Markdown）")
    prod_dec.add_argument("--affected", action="append", default=[], help="受影响对象 ref（可重复）")
    prod_dec.add_argument("--author", default="agent", help="记录者名称")
    prod_dec.add_argument("--author-kind", dest="author_kind", choices=("human", "agent"), default="agent")
    prod_dec.add_argument("--json", dest="payload", default=None, help="可选完整 DesignDecision JSON")
    prod_dec.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_dec.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_prop = prod_sub.add_parser("proposal", help="提交、采纳或驳回 Agent 变更提案（--add / --apply / --reject）")
    prod_prop.add_argument("project_id", nargs="?", default="", help="产品 slug（亦可通过 --id 传入）")
    prod_prop.add_argument("--id", dest="project_id_opt", default="", help="产品 slug")
    prod_prop.add_argument("--add", action="store_true", help="提交一条新变更提案")
    prod_prop.add_argument("--apply", dest="apply_pid", default="", help="采纳并执行指定 proposal_id")
    prod_prop.add_argument("--reject", dest="reject_pid", default="", help="驳回指定 proposal_id")
    prod_prop.add_argument("--title", default="", help="提案标题")
    prod_prop.add_argument("--rationale", default="", help="提案理由（Markdown）")
    prod_prop.add_argument("--stage", dest="target_stage", choices=("concept", "features", "architecture", "flow", "system", "verify"), default="concept")
    prod_prop.add_argument("--patch-type", dest="patch_type", choices=("concept", "features", "architecture", "flow", "screen", "meta", "changeset"), default="concept")
    prod_prop.add_argument("--json", dest="payload", default=None, help="patch_payload JSON 或完整 AgentProposal JSON")
    prod_prop.add_argument("--author", default="agent", help="提案者名称")
    prod_prop.add_argument("--author-kind", dest="author_kind", choices=("human", "agent"), default="agent")
    prod_prop.add_argument("--expected-rev", dest="expected_rev", type=int, default=None)
    prod_prop.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_stat = prod_sub.add_parser("status", help="输出产品资源图谱快照、概念画像、线框、素材复用与 Agent 待办队列")
    prod_stat.add_argument("--group", required=True)
    prod_stat.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_brief = prod_sub.add_parser("set-brief", help="设置或更新产品的 Stage 1 概念、愿景与用户画像（ProductBrief）")
    prod_brief.add_argument("--group", required=True)
    prod_brief.add_argument("--json", dest="payload", required=True, help="ProductBrief JSON 或 @file.json")
    prod_brief.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_wf = prod_sub.add_parser("set-wireframe", help="为指定页面设置结构线框块（WireframeBlock[]）")
    prod_wf.add_argument("--group", required=True)
    prod_wf.add_argument("--screen", required=True, help="目标 screen_id")
    prod_wf.add_argument("--json", dest="payload", required=True, help="blocks 数组或 {blocks:[...]} JSON 或 @file.json")
    prod_wf.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- references ----
    ref_p = sub.add_parser("references", help="外部参考资料库（list / add / remove）：网站、图片与交互片段")
    ref_sub = ref_p.add_subparsers(dest="ref_action")

    ref_ls = ref_sub.add_parser("list", help="列出外部参考（支持按 --group / --kind 筛选）")
    ref_ls.add_argument("--group", default="")
    ref_ls.add_argument("--kind", choices=("image", "website", "snippet", ""), default="")
    ref_ls.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    ref_add = ref_sub.add_parser("add", help="添加或更新外部参考（支持 --json 或快捷字段参数）")
    ref_add.add_argument("--json", dest="payload", default=None, help="ExternalReference JSON 或 @file.json")
    ref_add.add_argument("--kind", choices=("image", "website", "snippet"), default="website")
    ref_add.add_argument("--title", default="")
    ref_add.add_argument("--url", default="")
    ref_add.add_argument("--image-url", dest="image_url", default="")
    ref_add.add_argument("--notes", default="")
    ref_add.add_argument("--tags", default="", help="逗号分隔标签")
    ref_add.add_argument("--groups", default="", help="逗号分隔关联产品 Group")
    ref_add.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    ref_rm = ref_sub.add_parser("remove", help="删除指定 ref_id 的外部参考")
    ref_rm.add_argument("ref_id", help="待删除的 ref_id")
    ref_rm.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_add = prod_sub.add_parser("add-revision", help="向指定页面槽位追加 DesignRevision（自动记录上游指纹快照）")
    prod_add.add_argument("--group", required=True)
    prod_add.add_argument("--screen", required=True, help="目标 screen_id")
    prod_add.add_argument("--platform", choices=("web", "mobile", "desktop", "ios", "android"), default="web")
    prod_add.add_argument("--state", choices=("default", "empty", "loading", "error", "active", "disabled"), default="default")
    prod_add.add_argument("--run-id", dest="run_id", default="")
    prod_add.add_argument("--artifact-id", dest="artifact_id", default="")
    prod_add.add_argument("--path", default="")
    prod_add.add_argument("--adopt", action="store_true", help="追加后立即采纳并同步 VisualContract")
    prod_add.add_argument("--notes", default="")
    prod_add.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    prod_adopt = prod_sub.add_parser("adopt", help="采纳指定槽位的某个 revision_id（旧版本自动转 superseded 并同步 VisualContract）")
    prod_adopt.add_argument("--group", required=True)
    prod_adopt.add_argument("--screen", required=True, help="目标 screen_id")
    prod_adopt.add_argument("--platform", choices=("web", "mobile", "desktop", "ios", "android"), default="web")
    prod_adopt.add_argument("--state", choices=("default", "empty", "loading", "error", "active", "disabled"), default="default")
    prod_adopt.add_argument("--revision", required=True, help="目标 revision_id")
    prod_adopt.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    # ---- asset ----
    ast_p = sub.add_parser("asset", help="原子视觉素材生产管线（texture / icons / states / check-seam）")
    ast_sub = ast_p.add_subparsers(dest="asset_action")

    ast_tex = ast_sub.add_parser("texture", help="生成锁定 Group DesignSystemSpec 的 4K 无缝材质纹理")
    ast_tex.add_argument("--group", required=True)
    ast_tex.add_argument("--material", required=True, help="材质描述，如 warm archival linen paper")
    ast_tex.add_argument("--seamless", dest="seamless", action="store_true", default=True, help="启用无缝平铺约束（默认开启）")
    ast_tex.add_argument("--no-seamless", dest="seamless", action="store_false", help="关闭无缝平铺约束")
    ast_tex.add_argument("--tile-size", dest="tile_size", type=int, default=1024, help="修缝平铺边长（128..4096，默认 1024）")
    ast_tex.add_argument("--blend-seam", dest="blend_seam", action="store_true", default=False, help="对成图执行半幅偏移余弦修缝并导出 WebP")
    ast_tex.add_argument("--asset-id", dest="asset_id", default="", help="可选：VisualContract 绑定 ID（默认按 material slug 化）")
    ast_tex.add_argument("--auto-bind", dest="auto_bind", action="store_true", default=False, help="生成完成后自动回写 VisualContract（role=asset）")
    ast_tex.add_argument("--dry-run", dest="dry_run", action="store_true", default=False)
    ast_tex.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    ast_ico = ast_sub.add_parser("icons", help="生成锁定 Group DesignSystemSpec 的 4K 透明底图标/徽章套件")
    ast_ico.add_argument("--group", required=True)
    ast_ico.add_argument("--items", default="", help="逗号分隔的图标清单，如 play,pause,wax-seal")
    ast_ico.add_argument("--count", type=int, default=8, help="未指定 --items 时的图标数量（默认 8）")
    ast_ico.add_argument("--style-note", dest="style_note", default="", help="可选：额外图标风格约束")
    ast_ico.add_argument("--svg", dest="svg", action="store_true", default=True, help="为切片图标生成同名 .svg 矢量化候选（默认开启）")
    ast_ico.add_argument("--no-svg", dest="svg", action="store_false", help="跳过 .svg 候选导出")
    ast_ico.add_argument("--asset-prefix", dest="asset_prefix", default="icon", help="VisualContract 绑定 ID 前缀（默认 icon）")
    ast_ico.add_argument("--auto-bind", dest="auto_bind", action="store_true", default=False)
    ast_ico.add_argument("--dry-run", dest="dry_run", action="store_true", default=False)
    ast_ico.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    ast_st = ast_sub.add_parser("states", help="生成锁定 Group DesignSystemSpec 与 ProductProfile 的状态插画套件")
    ast_st.add_argument("--group", required=True)
    ast_st.add_argument("--states", default="empty,error-404,loading,success", help="逗号分隔的状态 slug 列表")
    ast_st.add_argument("--transparent", dest="transparent", action="store_true", default=True, help="透明底切片模式（默认开启）")
    ast_st.add_argument("--opaque", dest="transparent", action="store_false", help="非透明独立画幅模式")
    ast_st.add_argument("--asset-prefix", dest="asset_prefix", default="state", help="VisualContract 绑定 ID 前缀（默认 state）")
    ast_st.add_argument("--auto-bind", dest="auto_bind", action="store_true", default=False)
    ast_st.add_argument("--dry-run", dest="dry_run", action="store_true", default=False)
    ast_st.add_argument("-o", "--output-dir", "--dir", dest="dir", default=DEFAULT_OUTPUT_DIR)

    ast_seam = ast_sub.add_parser("check-seam", help="离线检测材质边缘无缝连续性，可选执行修缝并导出平铺 WebP")
    ast_seam.add_argument("image_path", help="待检测图片路径")
    ast_seam.add_argument("--blend-out", dest="blend_out", default=None, help="可选：执行余弦修缝并导出到该路径（如 tile.webp）")
    ast_seam.add_argument("--tile-size", dest="tile_size", type=int, default=1024, help="修缝平铺边长（默认 1024）")

    return parser


def main(argv: list[str] | None = None) -> int:
    parser = _build_parser()
    raw_argv = list(sys.argv[1:] if argv is None else argv)
    args = parser.parse_args(raw_argv)

    try:
        if args.command == "doctor":
            return handle_doctor(args)

        cfg = load_config(args.config, base_url=args.base_url, api_key=args.api_key)

        if args.command == "config":
            return handle_config(args, cfg)
        if args.gallery and not args.command:
            spec = GallerySpec.from_dict(parse_json_arg(args.gallery, "--gallery"))
            serve_gallery(
                spec.dir,
                port=spec.port,
                host=spec.host,
                lan_ip=spec.lan_ip or cfg.gallery.lan_ip,
                config=cfg,
            )
            return 0
        if args.command == "schema":
            print(json.dumps(get_schema_document(args.mode), ensure_ascii=False, indent=2))
            return 0
        if args.command == "design":
            return handle_design(args, cfg)
        if args.command == "contract":
            return handle_contract(args)
        if args.command == "catalog":
            return handle_catalog(args)
        if args.command == "annotate":
            return handle_annotate(args)
        if args.command == "search":
            return handle_search(args)
        if args.command == "comp":
            return handle_comp(args, cfg)
        if args.command == "review":
            return handle_review(args)
        if args.command == "prd":
            return handle_prd(args)
        if args.command == "suite":
            return handle_suite(args, cfg)
        if args.command == "hook":
            return handle_hook(args)
        if args.command == "product":
            return handle_product(args)
        if args.command == "references":
            return handle_references(args)
        if args.command == "asset":
            return handle_asset(args, cfg)
        if args.command == "gallery":
            return handle_gallery(args, cfg)
        if args.command == "runs":
            return handle_runs(args)
        if args.command == "reprocess":
            return handle_reprocess(args, cfg)
        if args.command == "resume":
            return handle_resume(args, cfg)
        if args.command == "query":
            return handle_query(args, cfg)
        if args.command == "gen":
            return handle_gen(args, cfg, raw_argv)

        parser.print_help()
        return 0
    except BrokenPipeError:
        try:
            sys.stdout.close()
        except Exception:
            pass
        return 0
    except RevisionConflictError as exc:
        print(
            json.dumps(
                {
                    "error": str(exc),
                    "code": "revision_conflict",
                    "expected_rev": exc.expected_rev,
                    "current_rev": exc.current_rev,
                },
                ensure_ascii=False,
            )
        )
        return 1
    except (ValueError, FileNotFoundError, OSError, RuntimeError, TimeoutError) as exc:
        if getattr(args, "json_errors", False):
            print(
                json.dumps(
                    {"error": str(exc), "code": type(exc).__name__.lower()},
                    ensure_ascii=False,
                )
            )
        else:
            print(f"错误：{exc}", file=sys.stderr)
        return 1


__all__ = [
    "_build_explore_request",
    "_build_generation_request",
    "_build_parser",
    "_detect_prompt_language",
    "_format_run_output",
    "_nearest_aspect_ratio",
    "_parse_region_spec",
    "_strip_cjk_prefix",
    "main",
]


if __name__ == "__main__":
    raise SystemExit(main())
