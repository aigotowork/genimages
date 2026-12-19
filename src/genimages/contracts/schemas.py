"""Minimal intent-first JSON Schemas for Agent self-discovery."""

from __future__ import annotations

from typing import Any

from .models import VALID_IMAGE_SIZES, VALID_MODELS

APP_PROTO_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "--app-proto",
    "type": "object",
    "additionalProperties": False,
    "description": "移动应用原型图生成与自动切图模式。多屏时自动以第 1 屏为风格锚点并发生成后续页面，设计系统自动升档 4K 生成。",
    "properties": {
        "one-image-per-screen": {
            "type": "boolean",
            "default": False,
            "description": "为每个 screen 单独生成一张图；开启时自动默认启用 with-block-states=true。",
        },
        "with-block-states": {
            "type": "boolean",
            "description": "为各 block 绘制多状态独立 frame。",
        },
        "design-system": {
            "type": "boolean",
            "default": False,
            "description": "以已生成的 screen 图为参考图，自动以 4K 追加生成一张高信噪比设计系统全景图。",
        },
        "aesthetic": {
            "type": "string",
            "enum": ["auto", "custom", "none", "organic-calm", "apple-craft", "editorial-swiss", "dark-studio", "bento-vibrant"],
            "default": "auto",
            "description": "可选视觉审美预设。默认 auto 仅在命中典型场景且无自定义风格词时启用预设，否则采用风格中立的通性高质量约束（不限制你的创意方向）；传 custom/none 可强制纯通性高质量模式。",
        },
        "style-explore": {
            "type": "boolean",
            "default": False,
            "description": "开启后在 Stage 0 先生成视觉风格探索板，再以此定调后续主屏。",
        },
        "style-ref": {
            "description": "指定主 UI 风格参考图（路径/数组）；提供后所有屏幕直接并发继承该视觉风格。",
            "oneOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}],
        },
        "anchor-screen": {
            "type": "string",
            "description": "指定 screens 中哪一屏作为主 UI 锚点（默认第 1 屏），后续屏幕全部以该主屏为参考。",
        },
        "style-variants": {
            "description": "多风格并行探索：传整数 2..5 自动选取多种审美方向，或传风格名/自定义风格描述数组（亦支持对象 {name, desc, aesthetic}）；自定义风格不会注入冲突色板，每种风格独立成套生成。",
            "oneOf": [{"type": "integer", "minimum": 2, "maximum": 5}, {"type": "array"}],
        },
        "frame-width": {
            "type": "integer",
            "default": 390,
            "description": "移动端屏幕逻辑宽度基准（px），高度随内容自然延展。",
        },
        "screens": {
            "description": "屏幕定义，支持对象 {screen_id: {desc, blocks}} 或数组 [{id, desc, blocks}]。",
            "oneOf": [{"type": "object"}, {"type": "array"}],
        },
    },
}

SPIRITS_ASSETS_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "--spirits-assets",
    "type": "object",
    "additionalProperties": False,
    "description": "素材图标/精灵图集生成与自动抠图切图模式。只需指定数量（或 items），行列排布、超 20 个自动分片风格锁定、浅色主体自动选底与透明抠图全由底层封装。",
    "properties": {
        "count": {"type": "integer", "minimum": 1, "maximum": 256, "default": 16, "description": "要生成的独立素材数量。"},
        "style-ref": {
            "description": "风格参考图路径或 URL（单个字符串或数组）。",
            "oneOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}],
        },
        "items": {"type": "array", "items": {"type": "string"}, "description": "可选，明确列出每个素材的具体描述（省略 count 时自动等于 items 长度）。"},
    },
}

SPIRITS_GIF_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "--spirits-gif",
    "type": "object",
    "additionalProperties": False,
    "description": "序列帧动效生成与透明 GIF/WebP 自动合成模式。行列排布、抠图与轨迹对齐全由底层自动封装。",
    "properties": {
        "frames": {"type": "integer", "minimum": 2, "maximum": 120, "default": 16, "description": "动画总帧数。"},
        "same-first-last": {"type": "boolean", "default": True, "description": "首尾帧无缝衔接循环。"},
        "delay": {"type": "string", "default": "50ms", "description": "单帧间隔，如 '20ms'、'0.05s' 或毫秒整数。"},
        "style-ref": {
            "description": "角色/风格参考图路径或 URL。",
            "oneOf": [{"type": "string"}, {"type": "array", "items": {"type": "string"}}],
        },
    },
}

GALLERY_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "--gallery",
    "type": "object",
    "description": "启动局域网交互式画廊 2.0（缩略图缓存、自定义分组、跨 Run 精选集、并排对比与人机审阅）。",
    "properties": {
        "port": {"type": "integer", "default": 8765},
        "dir": {"type": "string", "default": "output"},
    },
}

SCHEMA_CATALOG: dict[str, dict[str, Any]] = {
    "app-proto": APP_PROTO_SCHEMA,
    "spirits-assets": SPIRITS_ASSETS_SCHEMA,
    "spirits-gif": SPIRITS_GIF_SCHEMA,
    "gallery": GALLERY_SCHEMA,
}


def get_schema_document(mode: str | None = None) -> dict[str, Any]:
    if mode:
        key = mode.strip().lower().replace("_", "-")
        if key not in SCHEMA_CATALOG:
            raise ValueError(f"未知 schema：{mode}（可选：{', '.join(SCHEMA_CATALOG)}）")
        return SCHEMA_CATALOG[key]
    return {
        "tool": "genimages",
        "version": "2.2.0",
        "models": list(VALID_MODELS),
        "image_sizes": list(VALID_IMAGE_SIZES),
        "commands": {
            "gen": "生成图片、多阶段并发编排与自动后处理（默认精简 stdout，--verbose 看全量）",
            "resume": "对中断或部分失败的 run_id 断点续跑",
            "gallery": "启动局域网资源画廊 2.0（也可直接 genimages --gallery='{...}'）",
            "reprocess": "对已有 run 目录离线调参重切图/重合成（支持 --ping-pong）",
            "runs": "列出工作目录下的生成记录、分组、精选集与审阅状态",
            "query": "查询并下载已有异步 task_id",
            "schema": "输出本工具的机器可读 JSON Schema",
        },
        "modes": SCHEMA_CATALOG,
        "tips_for_agents": [
            "--context 仅提供场景背景，不能代替 --prompt；具体视觉约束必须写在 prompt 中。",
            "使用 --ref-run <run_id> 可直接继承已有运行的设计系统或主图作为风格参考。",
            "使用 genimages runs --status approved 可直接获取用户在画廊中审核通过的资产路径。",
            "任意 JSON 参数均支持 @file.json 文件引用；--dry-run 可零成本预览分阶段计划。",
        ],
    }
