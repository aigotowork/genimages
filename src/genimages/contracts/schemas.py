"""Minimal intent-first JSON Schemas for Agent self-discovery."""

from __future__ import annotations

from typing import Any

from .models import VALID_IMAGE_SIZES, VALID_MODELS
from .review import DEFAULT_REASON_TAGS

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

DESIGN_CONTRACT_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "visual-contract",
    "type": "object",
    "description": "连接 genimages 与 ui-ux-walkthrough 的视觉引用契约，显式区分 inspiration / asset / baseline。",
    "properties": {
        "group": {"type": "string"},
        "bindings": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["binding_id", "role", "source"],
                "properties": {
                    "binding_id": {"type": "string"},
                    "role": {"type": "string", "enum": ["inspiration", "asset", "baseline"]},
                    "source": {"type": "object"},
                    "scope": {
                        "type": "object",
                        "properties": {
                            "scene": {"type": "string"},
                            "region": {"type": "string"},
                            "viewport": {"type": "string", "pattern": "^[1-9]\\d{2,4}x[1-9]\\d{2,4}$"},
                            "variant": {"type": "string"},
                        },
                    },
                    "decision_ref": {"type": "string"},
                    "criteria": {"type": "array", "items": {"type": "string"}},
                },
            },
        },
    },
}

CATALOG_INGEST_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "catalog-ingest",
    "type": "object",
    "description": "外部参考图确定性入库契约（genimages catalog ingest <image> --json @spec.json）。平台自动提取像素色板并强制 allow_as_explore_ref=false。",
    "required": ["id", "name", "form"],
    "properties": {
        "id": {"type": "string", "pattern": "^[a-z0-9][a-z0-9_-]{1,63}$", "description": "新视觉世界 lowercase slug"},
        "name": {"type": "string", "description": "视觉世界名称"},
        "form": {"type": "string", "description": "客观视觉形态与材质/构图描述（禁止平庸套词与直接仿风格）"},
        "modes": {"type": "array", "items": {"type": "string", "enum": ["persuade", "experience", "operate", "read"]}, "description": "适用页面模式数组（默认 [\"experience\"]）"},
        "family_id": {"type": "string", "description": "归属基础风格家族 ID（默认跟随 facets.lineage）"},
        "scene_domain": {"type": "string", "description": "单个细分场景域 slug（如 wedding-seating、gift-music；不可传数组）"},
        "grammar": {
            "type": "object",
            "properties": {
                "palette_material": {"type": "string"},
                "type_composition": {"type": "string"},
                "topology_navigation": {"type": "string"},
                "controls_state": {"type": "string"},
                "responsive_motion": {"type": "string"}
            }
        },
        "facets": {
            "type": "object",
            "properties": {
                "lineage": {"type": "string"},
                "medium": {"type": "array", "items": {"type": "string"}},
                "emotion": {"type": "array", "items": {"type": "string"}},
                "polarity": {"type": "string"},
                "topology": {"type": "string"}
            }
        },
        "tokens": {"type": "object", "description": "可选：colors/fonts/radii 等，缺省自动由像素色板补齐 colors"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "spark": {"type": "string", "description": "可选：创意火花或标志性交互"}
    }
}

ANNOTATE_SET_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "annotate-set",
    "description": "Agent 原生看图后批量写回解读契约（genimages annotate set --json @batch.json）。可传单条对象、对象数组，或 {items: [...]}。",
    "type": "array",
    "items": {
        "type": "object",
        "required": ["run_id", "artifact_id"],
        "properties": {
            "run_id": {"type": "string"},
            "artifact_id": {"type": "string"},
            "visual_summary": {"type": "string", "description": "客观成图视觉描述（非复述 prompt）"},
            "tags": {"type": "array", "items": {"type": "string"}, "description": "全量替换该产物全部命名空间标签（如 element:wax-seal）"},
            "add_tags": {"type": "array", "items": {"type": "string"}, "description": "在现有标签基础上增量追加（与 tags 互斥优先用于保留 auto-pixel 标签）"},
            "remove_tags": {"type": "array", "items": {"type": "string"}, "description": "从现有标签中移除指定标签"},
            "facets": {"type": "object", "description": "增量合并 5 轴正交属性（lineage/medium/emotion/polarity/topology）"},
            "reuse_hints": {"type": "array", "items": {"type": "string", "enum": ["baseline", "inspiration", "element", "plate", "palette", "layout"]}},
            "source": {"type": "string", "enum": ["auto-pixel", "vision-llm", "agent-reviewed", "human-edited"], "default": "agent-reviewed"},
            "model_or_actor": {"type": "string", "description": "可选：记录写入 Agent/模型标识"},
            "force": {"type": "boolean", "default": False, "description": "是否强制覆盖更高优先级（如 human-edited）解读；也可通过 CLI --force 全局开启"}
        }
    }
}

REVIEW_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "review",
    "type": "object",
    "description": "结构化人类评审打分、局部定点批注（Spatial Pinned Comments）、一键复制给 Agent 反馈包与胜率反哺契约。",
    "properties": {
        "score": {"type": "integer", "minimum": 1, "maximum": 5, "description": "综合评分（1..5 星）。"},
        "dimensions": {
            "type": "object",
            "description": "可选子维度评分（1..5）：aesthetics / creativity / usability / fidelity。",
            "properties": {
                "aesthetics": {"type": "integer", "minimum": 1, "maximum": 5},
                "creativity": {"type": "integer", "minimum": 1, "maximum": 5},
                "usability": {"type": "integer", "minimum": 1, "maximum": 5},
                "fidelity": {"type": "integer", "minimum": 1, "maximum": 5},
            },
        },
        "decision": {
            "type": "string",
            "enum": ["adopt", "revise", "reject"],
            "description": "评审决策结论（自动同步旧 review_status：adopt->approved, reject->rejected, revise->pending）。",
        },
        "reason_tags": {
            "type": "array",
            "items": {"type": "string"},
            "examples": [list(DEFAULT_REASON_TAGS)],
            "description": "结构化原因标签（slug 归一化，如 layout-drift、low-contrast、great-composition）。",
        },
        "summary": {"type": "string", "description": "一句话总评或修改方向说明。"},
        "world_id": {"type": "string", "description": "关联 ConceptWorld ID，用于自动反哺 StyleCatalog 胜率与均分统计。"},
        "comments": {
            "type": "array",
            "description": "整图或局部定点批注列表（支持归一化 bbox [x,y,w,h] 或 point [x,y]）。",
            "items": {
                "type": "object",
                "required": ["text"],
                "properties": {
                    "id": {"type": "string"},
                    "text": {"type": "string"},
                    "bbox": {
                        "type": "array",
                        "minItems": 4,
                        "maxItems": 4,
                        "items": {"type": "number", "minimum": 0.0, "maximum": 1.0},
                    },
                    "point": {
                        "type": "array",
                        "minItems": 2,
                        "maxItems": 2,
                        "items": {"type": "number", "minimum": 0.0, "maximum": 1.0},
                    },
                    "severity": {"type": "string", "enum": ["issue", "suggestion", "praise"], "default": "issue"},
                    "resolved": {"type": "boolean", "default": False},
                    "author": {"type": "string", "default": "human"},
                    "created_at": {"type": "string"},
                },
            },
        },
    },
}

PRD_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "prd",
    "type": "object",
    "description": "Group 级结构化 ProductPRD 契约（与 ux-scene-graph.yaml 及多屏套件双向联动）。",
    "required": ["group", "screens"],
    "properties": {
        "group": {"type": "string"},
        "version": {"type": "string", "default": "1.0"},
        "summary": {"type": "string"},
        "ux_scene_graph_path": {"type": "string"},
        "journeys": {"type": "array", "items": {"type": "string"}},
        "entities": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name"],
                "properties": {
                    "name": {"type": "string"},
                    "fields": {"type": "array", "items": {"type": "string"}},
                    "invariants": {"type": "array", "items": {"type": "string"}},
                },
            },
        },
        "screens": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["screen_id", "title", "route"],
                "properties": {
                    "screen_id": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"},
                    "title": {"type": "string"},
                    "route": {"type": "string"},
                    "role": {"type": "string", "enum": ["anchor", "companion", "modal", "edge-state"]},
                    "ux_scene_id": {"type": "string"},
                    "platforms": {"type": "array", "items": {"type": "string", "enum": ["web", "mobile", "desktop", "ios", "android"]}},
                    "states": {"type": "array", "items": {"type": "string", "enum": ["default", "empty", "loading", "error", "active", "disabled"]}},
                    "summary": {"type": "string"},
                    "key_blocks": {"type": "array", "items": {"type": "string"}},
                    "required_assets": {"type": "array", "items": {"type": "string"}},
                    "transitions_to": {"type": "array", "items": {"type": "string"}, "description": "跳转目标 screen_id 列表"},
                    "binding_ids": {"type": "object", "additionalProperties": {"type": "string"}},
                    "revisions": {"type": "object", "description": "槽位版本链（由 product add-revision/adopt 维护，prd set 更新定义时自动保留）"},
                },
            },
        },
    },
}

SUITE_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "suite",
    "type": "object",
    "description": "多屏套件编排请求契约（suite plan / suite run / suite audit）。",
    "properties": {
        "platforms": {"type": "array", "items": {"type": "string", "enum": ["web", "mobile", "desktop", "ios", "android"]}},
        "screen_ids": {"type": "array", "items": {"type": "string"}},
        "only_missing": {"type": "boolean", "default": True},
        "dry_run": {"type": "boolean", "default": False},
    },
}

RECIPE_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "recipe",
    "type": "object",
    "description": "已验证前端代码配方回流契约（准入门禁：verification_evidence.probe_hard_defects 必须为 0）。",
    "required": ["id", "title", "family_id", "verification_evidence"],
    "properties": {
        "id": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"},
        "title": {"type": "string"},
        "family_id": {"type": "string"},
        "world_id": {"type": "string"},
        "framework": {"type": "string", "default": "react-vite"},
        "token_snippet": {"type": "string"},
        "layout_pattern": {"type": "string"},
        "motion_rules": {"type": "array", "items": {"type": "string"}},
        "verification_evidence": {
            "type": "object",
            "required": ["probe_hard_defects"],
            "properties": {
                "probe_hard_defects": {"type": "integer", "const": 0},
                "visual_diff_overall": {"type": "number"},
                "palette_match": {"type": "number"},
                "source_project": {"type": "string"},
            },
        },
    },
}

PRODUCT_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "product",
    "type": "object",
    "description": "产品设计资源图谱与槽位版本链契约（genimages product status / add-revision / adopt）。",
    "properties": {
        "group": {"type": "string"},
        "screen_id": {"type": "string"},
        "platform": {"type": "string", "enum": ["web", "mobile", "desktop", "ios", "android"], "default": "web"},
        "state": {"type": "string", "enum": ["default", "empty", "loading", "error", "active", "disabled"], "default": "default"},
        "revision_id": {"type": "string", "description": "槽位版本 ID（product adopt 必填）"},
        "run_id": {"type": "string"},
        "artifact_id": {"type": "string"},
        "path": {"type": "string"},
        "adopt": {"type": "boolean", "default": False},
        "notes": {"type": "string"},
    },
}

ASSET_KIT_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "asset",
    "type": "object",
    "description": "M22 原子视觉素材生产管线契约（genimages asset texture / icons / states / check-seam），强绑定 Group DesignSystemSpec 与确定性后处理。",
    "properties": {
        "kind": {
            "type": "string",
            "enum": ["texture", "icons", "states"],
            "description": "原子素材套件类型：texture（无缝材质）| icons（透明图标/徽章+SVG）| states（状态插画）。",
        },
        "group": {"type": "string", "description": "目标产品分组名（自动继承 DesignSystemSpec 与锚点参考图）。"},
        "material": {"type": "string", "description": "texture 模式必填：材质描述。"},
        "seamless": {"type": "boolean", "default": True, "description": "texture 模式：是否强制无缝平铺约束。"},
        "tile_size": {"type": "integer", "minimum": 128, "maximum": 4096, "default": 1024},
        "blend_seam": {"type": "boolean", "default": False, "description": "texture 模式：是否执行半幅偏移余弦修缝并输出 WebP。"},
        "asset_id": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$", "description": "可选：VisualContract 绑定 ID。"},
        "items": {"type": "array", "items": {"type": "string"}, "description": "icons 模式：图标名称列表。"},
        "count": {"type": "integer", "minimum": 1, "maximum": 64, "default": 8, "description": "icons 模式：图标数量。"},
        "export_svg": {"type": "boolean", "default": True, "description": "icons 模式：是否导出确定性 .svg 矢量化候选。"},
        "style_note": {"type": "string", "description": "icons 模式：补充风格约束。"},
        "states": {
            "type": "array",
            "items": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"},
            "default": ["empty", "error-404", "loading", "success"],
            "description": "states 模式：状态 slug 列表。",
        },
        "transparent_bg": {"type": "boolean", "default": True, "description": "states 模式：透明底切片（true）或独立画幅（false）。"},
        "asset_prefix": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$", "default": "icon"},
        "auto_bind": {"type": "boolean", "default": False, "description": "生成后自动以 role=asset 回写 Group VisualContract。"},
        "dry_run": {"type": "boolean", "default": False},
    },
}

BRIEF_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "ProductBrief",
    "type": "object",
    "description": "V3 Stage 1 产品概念与用户画像契约（PATCH /api/design/<group>/brief 或 genimages product set-brief）。",
    "properties": {
        "vision": {"type": "string"},
        "value_proposition": {"type": "string"},
        "experience_principles": {"type": "array", "items": {"type": "string"}},
        "anti_goals": {"type": "array", "items": {"type": "string"}},
        "personas": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name"],
                "properties": {
                    "persona_id": {"type": "string"},
                    "name": {"type": "string"},
                    "role": {"type": "string"},
                    "context": {"type": "string"},
                    "goals": {"type": "array", "items": {"type": "string"}},
                    "pain_points": {"type": "array", "items": {"type": "string"}},
                },
            },
        },
    },
}

WIREFRAME_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "WireframeBlocksPayload",
    "type": "object",
    "description": "V3 Stage 2 页面低保真结构线框契约（PATCH /api/design/<group>/screens/<screen_id>/wireframe 或 genimages product set-wireframe）。",
    "required": ["blocks"],
    "properties": {
        "blocks": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["label"],
                "properties": {
                    "id": {"type": "string"},
                    "label": {"type": "string"},
                    "kind": {
                        "type": "string",
                        "enum": ["nav", "hero", "media", "form", "list", "grid", "panel", "rail", "player", "cta", "footer"],
                    },
                    "span": {"type": "integer", "minimum": 3, "maximum": 12, "default": 12},
                    "note": {"type": "string"},
                },
            },
        }
    },
}

REFERENCES_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "ExternalReference",
    "type": "object",
    "description": "V3 外部参考资料库契约（POST /api/references 或 genimages references add），强制校验 http/https 安全协议。",
    "required": ["title"],
    "properties": {
        "ref_id": {"type": "string"},
        "kind": {"type": "string", "enum": ["image", "website", "snippet"], "default": "website"},
        "title": {"type": "string"},
        "url": {"type": "string", "format": "uri"},
        "image_url": {"type": "string"},
        "notes": {"type": "string"},
        "tags": {"type": "array", "items": {"type": "string"}},
        "product_groups": {"type": "array", "items": {"type": "string"}},
    },
}

COLLAB_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "CollabPrimitives",
    "type": "object",
    "description": "V5 一等人机协作原语契约（CollabThread / DesignDecision / AgentProposal / NextAction）。",
    "properties": {
        "threads": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "thread_id": {"type": "string"},
                    "target_ref": {
                        "type": "string",
                        "description": "锚定目标：concept | feature:<id> | topic:<id> | entity:<id> | rule:<id> | journey:<id> | feedback:<id> | screen:<id>#spec | screen:<id>#wireframe | edge:<id> | slot:<screen>:<plat>:<state> | system",
                    },
                    "kind": {"type": "string", "enum": ["question", "issue", "note"], "default": "question"},
                    "status": {"type": "string", "enum": ["open", "resolved"], "default": "open"},
                    "title": {"type": "string"},
                    "messages": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["body_md"],
                            "properties": {
                                "message_id": {"type": "string"},
                                "author": {
                                    "type": "object",
                                    "properties": {
                                        "kind": {"type": "string", "enum": ["human", "agent"]},
                                        "name": {"type": "string"},
                                    },
                                },
                                "body_md": {"type": "string"},
                                "created_at": {"type": "string"},
                            },
                        },
                    },
                    "created_at": {"type": "string"},
                    "updated_at": {"type": "string"},
                },
            },
        },
        "decisions": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "decision_id": {"type": "string"},
                    "title": {"type": "string"},
                    "status": {"type": "string", "enum": ["proposed", "accepted", "superseded"], "default": "accepted"},
                    "rationale_md": {"type": "string"},
                    "affected_refs": {"type": "array", "items": {"type": "string"}},
                    "created_by": {
                        "type": "object",
                        "properties": {
                            "kind": {"type": "string", "enum": ["human", "agent"]},
                            "name": {"type": "string"},
                        },
                    },
                    "created_at": {"type": "string"},
                },
            },
        },
        "proposals": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title", "patch_type", "patch_payload"],
                "properties": {
                    "proposal_id": {"type": "string"},
                    "title": {"type": "string"},
                    "rationale_md": {"type": "string"},
                    "author": {
                        "type": "object",
                        "properties": {
                            "kind": {"type": "string", "enum": ["human", "agent"]},
                            "name": {"type": "string"},
                        },
                    },
                    "target_stage": {"type": "string", "enum": ["concept", "features", "architecture", "flow", "system", "verify"]},
                    "patch_type": {"type": "string", "enum": ["concept", "features", "architecture", "flow", "screen", "meta"]},
                    "patch_payload": {"type": "object"},
                    "status": {"type": "string", "enum": ["pending", "applied", "rejected"], "default": "pending"},
                    "created_at": {"type": "string"},
                    "resolved_at": {"type": "string"},
                },
            },
        },
        "next_actions": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["id", "stage", "title"],
                "properties": {
                    "id": {"type": "string"},
                    "stage": {"type": "string", "enum": ["concept", "features", "architecture", "flow", "system", "verify", "collab"]},
                    "priority": {"type": "string", "enum": ["p0", "p1", "p2"]},
                    "title": {"type": "string"},
                    "reason": {"type": "string"},
                    "owner": {"type": "string", "enum": ["human", "agent"]},
                    "cli_command": {"type": "string"},
                    "prompt_hint": {"type": "string"},
                },
            },
        },
    },
}

DESIGN_SYSTEM_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "DesignSystemSpec",
    "type": "object",
    "description": "Group 级 5 维视觉世界语法与工程 Token 契约（genimages design set-system / export-tokens）。",
    "required": ["group"],
    "properties": {
        "group": {"type": "string"},
        "world_id": {"type": "string", "pattern": "^[a-z0-9]+(?:-[a-z0-9]+)*$"},
        "world_name": {"type": "string"},
        "color_strategy": {"type": "string", "enum": ["restrained", "committed", "full_palette"], "default": "restrained"},
        "grammar": {
            "type": "object",
            "properties": {
                "palette_material": {"type": "string"},
                "type_composition": {"type": "string"},
                "topology_navigation": {"type": "string"},
                "controls_state": {"type": "string"},
                "responsive_motion": {"type": "string"},
            },
        },
        "tokens": {
            "type": "object",
            "properties": {
                "colors": {"type": "object", "additionalProperties": {"type": "string"}},
                "fonts": {"type": "object", "additionalProperties": {"type": "string"}},
                "font_sizes": {"type": "object", "additionalProperties": {"type": "string"}},
                "radii": {"type": "object", "additionalProperties": {"type": "string"}},
                "spacing": {"type": "object", "additionalProperties": {"type": "string"}},
            },
        },
        "anchor_refs": {"type": "array", "items": {"type": "string"}},
        "notes": {"type": "string"},
    },
}

ITERATION_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "Iteration",
    "type": "object",
    "description": "V5 迭代容器契约（POST/PATCH /api/products/<id>/iterations 或 genimages product iteration）。",
    "required": ["title"],
    "properties": {
        "iteration_id": {"type": "string"},
        "title": {"type": "string"},
        "status": {"type": "string", "enum": ["planned", "active", "shipped", "archived"], "default": "active"},
        "goal_md": {"type": "string"},
        "scope_notes_md": {"type": "string"},
        "rev": {"type": "integer", "minimum": 1, "default": 1},
        "created_at": {"type": "string"},
        "updated_at": {"type": "string"},
    },
}

FEEDBACK_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "FeedbackItem",
    "type": "object",
    "description": "V5 反馈与证据闭环契约（/api/products/<id>/feedbacks 与 /promote）。",
    "required": ["title"],
    "properties": {
        "feedback_id": {"type": "string"},
        "title": {"type": "string"},
        "body_md": {"type": "string"},
        "source": {
            "type": "string",
            "enum": ["human-review", "user-interview", "ux-probe", "visual-diff", "analytics", "agent"],
            "default": "human-review",
        },
        "severity": {"type": "string", "enum": ["p0", "p1", "p2", "insight"], "default": "p1"},
        "status": {
            "type": "string",
            "enum": ["new", "triaged", "exploring", "planned", "resolved", "verified", "wontfix"],
            "default": "new",
        },
        "target_ref": {"type": "string"},
        "iteration_id": {"type": "string"},
        "evidence_refs": {"type": "array", "items": {"type": "object"}},
        "promoted_to": {"type": "array", "items": {"type": "string"}},
        "rev": {"type": "integer", "minimum": 1, "default": 1},
        "created_at": {"type": "string"},
        "updated_at": {"type": "string"},
    },
}

FEATURE_SPACE_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "FeatureSpace",
    "type": "object",
    "description": "V5 探索议题与功能范围矩阵契约（/api/products/<id>/explorations、/features）。",
    "properties": {
        "overview_md": {"type": "string"},
        "topics": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "topic_id": {"type": "string"},
                    "title": {"type": "string"},
                    "problem_md": {"type": "string"},
                    "status": {"type": "string", "enum": ["exploring", "decided", "parked"], "default": "exploring"},
                    "iteration_id": {"type": "string"},
                    "source_feedback_ids": {"type": "array", "items": {"type": "string"}},
                    "options": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["title"],
                            "properties": {
                                "option_id": {"type": "string"},
                                "title": {"type": "string"},
                                "summary": {"type": "string"},
                                "pros": {"type": "array", "items": {"type": "string"}},
                                "cons": {"type": "array", "items": {"type": "string"}},
                                "rationale_md": {"type": "string"},
                                "attachments": {"type": "array", "items": {"type": "object"}},
                            },
                        },
                    },
                    "chosen_option_id": {"type": "string"},
                    "decision_id": {"type": "string"},
                    "rev": {"type": "integer", "minimum": 1, "default": 1},
                    "updated_at": {"type": "string"},
                },
            },
        },
        "features": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "feature_id": {"type": "string"},
                    "title": {"type": "string"},
                    "category": {"type": "string", "default": "Core"},
                    "scope": {"type": "string", "enum": ["mvp", "v2", "later", "out"], "default": "mvp"},
                    "priority": {"type": "string", "enum": ["p0", "p1", "p2"], "default": "p1"},
                    "status": {"type": "string", "enum": ["draft", "proposed", "approved", "archived"], "default": "draft"},
                    "iteration_id": {"type": "string"},
                    "summary": {"type": "string"},
                    "description_md": {"type": "string"},
                    "persona_ids": {"type": "array", "items": {"type": "string"}},
                    "topic_id": {"type": "string"},
                    "source_feedback_ids": {"type": "array", "items": {"type": "string"}},
                    "acceptance_criteria": {"type": "array", "items": {"type": "string"}},
                    "rev": {"type": "integer", "minimum": 1, "default": 1},
                    "content_hash": {"type": "string"},
                },
            },
        },
    },
}

DOMAIN_ARCHITECTURE_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "DomainArchitecture",
    "type": "object",
    "description": "V5 领域实体、状态机、业务规则与用户旅程契约（/api/products/<id>/entities 与 /architecture）。",
    "properties": {
        "overview_md": {"type": "string"},
        "entities": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["name"],
                "properties": {
                    "entity_id": {"type": "string"},
                    "name": {"type": "string"},
                    "summary": {"type": "string"},
                    "notes_md": {"type": "string"},
                    "attributes": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["name"],
                            "properties": {
                                "name": {"type": "string"},
                                "type": {"type": "string", "default": "string"},
                                "required": {"type": "boolean", "default": True},
                                "note": {"type": "string"},
                            },
                        },
                    },
                    "invariants": {"type": "array", "items": {"type": "string"}},
                    "relations": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["target_entity"],
                            "properties": {
                                "target_entity": {"type": "string"},
                                "kind": {"type": "string", "enum": ["1:1", "1:N", "N:M", "owns", "references"]},
                                "label": {"type": "string"},
                            },
                        },
                    },
                    "state_machine": {
                        "type": ["object", "null"],
                        "properties": {
                            "initial": {"type": "string"},
                            "states": {"type": "array", "items": {"type": "string"}},
                            "transitions": {
                                "type": "array",
                                "items": {
                                    "type": "object",
                                    "required": ["from_state", "to_state", "trigger"],
                                    "properties": {
                                        "from_state": {"type": "string"},
                                        "to_state": {"type": "string"},
                                        "trigger": {"type": "string"},
                                        "guard": {"type": "string"},
                                    },
                                },
                            },
                        },
                    },
                    "commands": {
                        "type": "array",
                        "description": "实体暴露的核心操作/接口命令契约",
                        "items": {
                            "type": "object",
                            "required": ["name"],
                            "properties": {
                                "name": {"type": "string"},
                                "method": {
                                    "type": "string",
                                    "enum": ["GET", "POST", "PUT", "PATCH", "DELETE"],
                                    "default": "POST",
                                },
                                "endpoint": {"type": "string"},
                                "summary": {"type": "string"},
                            },
                        },
                    },
                    "rev": {"type": "integer", "minimum": 1, "default": 1},
                },
            },
        },
        "rules": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "rule_id": {"type": "string"},
                    "title": {"type": "string"},
                    "scope": {"type": "string", "default": "global"},
                    "severity": {"type": "string", "enum": ["must", "should"], "default": "must"},
                    "rule_md": {"type": "string"},
                    "linked_refs": {"type": "array", "items": {"type": "string"}},
                },
            },
        },
        "journeys": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["title"],
                "properties": {
                    "journey_id": {"type": "string"},
                    "title": {"type": "string"},
                    "persona_id": {"type": "string"},
                    "goal": {"type": "string"},
                    "narrative_md": {"type": "string"},
                    "linked_feature_ids": {"type": "array", "items": {"type": "string"}},
                    "steps": {
                        "type": "array",
                        "items": {
                            "type": "object",
                            "required": ["screen_id", "action"],
                            "properties": {
                                "screen_id": {"type": "string"},
                                "action": {"type": "string"},
                                "outcome": {"type": "string"},
                                "edge_case": {"type": "string"},
                            },
                        },
                    },
                },
            },
        },
    },
}

PRODUCT_PROJECT_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "ProductProject",
    "type": "object",
    "description": "V5 演进式产品设计图谱聚合根契约（/api/products/* 与 genimages product *）。",
    "required": ["title"],
    "properties": {
        "schema_version": {"type": "string", "default": "5.0"},
        "id": {"type": "string"},
        "title": {"type": "string"},
        "tagline": {"type": "string"},
        "visual_group": {"type": "string"},
        "live_base_url": {"type": "string", "format": "uri"},
        "ux_scene_graph_path": {"type": "string"},
        "rev": {"type": "integer", "minimum": 1, "default": 1},
        "active_iteration_id": {"type": "string"},
        "iterations": {"type": "array", "items": ITERATION_SCHEMA},
        "feedbacks": {"type": "array", "items": FEEDBACK_SCHEMA},
        "feature_space": FEATURE_SPACE_SCHEMA,
        "architecture": DOMAIN_ARCHITECTURE_SCHEMA,
        "concept": {
            "type": "object",
            "properties": {
                "body_md": {"type": "string", "description": "自由想法与产品概念 Markdown 叙事文档"},
                "vision": {"type": "string"},
                "value_proposition": {"type": "string"},
                "audience": {"type": "string"},
                "experience_principles": {"type": "array", "items": {"type": "string"}},
                "anti_goals": {"type": "array", "items": {"type": "string"}},
                "personas": BRIEF_SCHEMA["properties"]["personas"],
                "moodboard": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "required": ["title"],
                        "properties": {
                            "item_id": {"type": "string"},
                            "provider": {"type": "string", "enum": ["references", "genimages", "catalog", "components", "external"]},
                            "resource_id": {"type": "string"},
                            "title": {"type": "string"},
                            "url": {"type": "string", "format": "uri"},
                            "image_url": {"type": "string"},
                            "note": {"type": "string"},
                            "tags": {"type": "array", "items": {"type": "string"}},
                        },
                    },
                },
                "status": {"type": "string", "enum": ["draft", "proposed", "approved", "archived"], "default": "draft"},
                "rev": {"type": "integer", "minimum": 1, "default": 1},
                "content_hash": {"type": "string"},
                "updated_at": {"type": "string"},
            },
        },
        "flow": {
            "type": "object",
            "properties": {
                "nodes": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "required": ["screen_id", "title"],
                        "properties": {
                            "screen_id": {"type": "string"},
                            "title": {"type": "string"},
                            "route": {"type": "string", "default": "/"},
                            "role": {"type": "string", "enum": ["anchor", "companion", "modal", "edge-state"], "default": "companion"},
                            "x": {"type": "number"},
                            "y": {"type": "number"},
                            "summary": {"type": "string"},
                            "user_goal": {"type": "string"},
                            "spec_md": {"type": "string", "description": "单屏交互与内容 Markdown 规约"},
                            "prototype_html": {"type": "string", "description": "独立可交互 HTML 活原型（持久化至 screens/<sid>.prototype.html）"},
                            "status": {"type": "string", "enum": ["draft", "proposed", "approved", "archived"], "default": "draft"},
                            "rev": {"type": "integer", "minimum": 1, "default": 1},
                            "content_hash": {"type": "string"},
                            "ux_scene_id": {"type": "string"},
                            "platforms": {"type": "array", "items": {"type": "string"}},
                            "states": {"type": "array", "items": {"type": "string"}},
                            "key_blocks": {"type": "array", "items": {"type": "string"}},
                            "wireframe": WIREFRAME_SCHEMA["properties"]["blocks"],
                            "live_path": {"type": "string"},
                            "implements_features": {"type": "array", "items": {"type": "string"}},
                            "touches_entities": {"type": "array", "items": {"type": "string"}},
                            "bound_assets": {"type": "array", "items": {"type": "object"}},
                            "bound_components": {"type": "array", "items": {"type": "object"}},
                        },
                    },
                },
                "edges": {
                    "type": "array",
                    "items": {
                        "type": "object",
                        "required": ["from_screen", "to_screen"],
                        "properties": {
                            "edge_id": {"type": "string"},
                            "from_screen": {"type": "string"},
                            "to_screen": {"type": "string"},
                            "trigger": {"type": "string"},
                            "kind": {"type": "string", "enum": ["primary", "branch", "modal", "error"], "default": "primary"},
                        },
                    },
                },
            },
        },
        "components": {
            "type": "array",
            "items": {
                "type": "object",
                "required": ["component_id", "name"],
                "properties": {
                    "component_id": {"type": "string"},
                    "name": {"type": "string"},
                    "purpose": {"type": "string"},
                    "props_ts": {"type": "string"},
                    "states": {"type": "array", "items": {"type": "string"}},
                    "a11y_rules": {"type": "array", "items": {"type": "string"}},
                    "visual_crop_url": {"type": "string"},
                    "region_bindings": {"type": "array", "items": {"type": "string"}},
                    "code_snippet": {"type": "string"},
                    "preview_html": {
                        "type": "string",
                        "description": "独立可交互 HTML 活体组件预览（持久化至 components/<cid>.preview.html）",
                    },
                    "recipe_id": {"type": "string"},
                    "used_by_screens": {"type": "array", "items": {"type": "string"}},
                },
            },
        },
        "collab": {
            "type": "object",
            "properties": {
                "threads": COLLAB_SCHEMA["properties"]["threads"],
                "decisions": COLLAB_SCHEMA["properties"]["decisions"],
                "proposals": COLLAB_SCHEMA["properties"]["proposals"],
            },
        },
    },
}

CHANGESET_SCHEMA: dict[str, Any] = {
    "$schema": "https://json-schema.org/draft/2020-12/schema",
    "title": "genimages Product ChangeSet (V6 Intent Primitive)",
    "type": "object",
    "required": ["ops"],
    "properties": {
        "title": {"type": "string", "description": "变更包标题（未填时自动派生）"},
        "rationale_md": {"type": "string", "description": "变更理由 Markdown"},
        "apply": {"type": "boolean", "default": False, "description": "是否直接原子落地（默认进入提案队列）"},
        "expected_rev": {"type": "integer", "minimum": 1, "description": "乐观并发期望版本号"},
        "ops": {
            "type": "array",
            "minItems": 1,
            "items": {
                "type": "object",
                "required": ["op"],
                "properties": {
                    "op": {
                        "type": "string",
                        "enum": [
                            "set_meta",
                            "set_brief",
                            "upsert_iteration",
                            "upsert_feedback",
                            "upsert_exploration",
                            "upsert_feature",
                            "upsert_entity",
                            "upsert_rule",
                            "upsert_journey",
                            "upsert_thread",
                            "upsert_screen",
                            "upsert_edge",
                            "upsert_component",
                            "delete_screen",
                            "delete_feature",
                            "delete_entity",
                            "delete_component",
                            "link_screen",
                        ],
                    },
                    "data": {"type": "object", "description": "该原子操作的字段载荷（也可直接平铺于同级）"},
                },
            },
        },
    },
}

SCHEMA_CATALOG: dict[str, dict[str, Any]] = {
    "app-proto": APP_PROTO_SCHEMA,
    "spirits-assets": SPIRITS_ASSETS_SCHEMA,
    "spirits-gif": SPIRITS_GIF_SCHEMA,
    "gallery": GALLERY_SCHEMA,
    "visual-contract": DESIGN_CONTRACT_SCHEMA,
    "design-system": DESIGN_SYSTEM_SCHEMA,
    "catalog-ingest": CATALOG_INGEST_SCHEMA,
    "annotate-set": ANNOTATE_SET_SCHEMA,
    "review": REVIEW_SCHEMA,
    "prd": PRD_SCHEMA,
    "suite": SUITE_SCHEMA,
    "recipe": RECIPE_SCHEMA,
    "product": PRODUCT_SCHEMA,
    "product-project": PRODUCT_PROJECT_SCHEMA,
    "changeset": CHANGESET_SCHEMA,
    "iteration": ITERATION_SCHEMA,
    "feedback": FEEDBACK_SCHEMA,
    "feature-space": FEATURE_SPACE_SCHEMA,
    "domain-architecture": DOMAIN_ARCHITECTURE_SCHEMA,
    "collab": COLLAB_SCHEMA,
    "asset": ASSET_KIT_SCHEMA,
    "brief": BRIEF_SCHEMA,
    "wireframe": WIREFRAME_SCHEMA,
    "references": REFERENCES_SCHEMA,
}


def get_schema_document(mode: str | None = None) -> dict[str, Any]:
    if mode:
        key = mode.strip().lower().replace("_", "-")
        if key not in SCHEMA_CATALOG:
            raise ValueError(f"未知 schema：{mode}（可选：{', '.join(SCHEMA_CATALOG)}）")
        return SCHEMA_CATALOG[key]
    return {
        "tool": "genimages",
        "version": "2.4.0",
        "models": list(VALID_MODELS),
        "image_sizes": list(VALID_IMAGE_SIZES),
        "commands": {
            "gen": "生成图片、多阶段并发编排与自动后处理（默认精简 stdout，--verbose 看全量）",
            "resume": "对中断或部分失败的 run_id 断点续跑",
            "gallery": "启动局域网资源画廊 2.0（也可直接 genimages --gallery='{...}'）",
            "reprocess": "对已有 run 目录离线调参重切图/重合成（支持 --ping-pong）",
            "runs": "列出工作目录下的生成记录、分组、精选集与审阅状态",
            "query": "查询并下载已有异步 task_id",
            "config": "查看、初始化或更新全局配置（API Key、默认模型、画廊端口与局域网 IP）",
            "schema": "输出本工具的机器可读 JSON Schema",
            "design": "管理多 Group 的 ProductProfile、DesignSystemSpec、DESIGN.md 投影与三格式工程 Token 导出（design export-tokens）",
            "contract": "管理并导出 Group 的 VisualContract（区分 inspiration / asset / baseline）",
            "catalog": "四层风格图谱、基础风格家族树（catalog families）、缺口矩阵（catalog gaps）、外部参考采集（catalog ingest）、防收敛抽签（catalog roll）、跨轴杂交（catalog synthesize）、标签统计（catalog tags）与已验证代码配方回流（catalog add-recipe / recipes）",
            "comp": "参考设计稿坐标网格叠加（comp grid）、区域切料（comp crop）、一键重绘 Plate（comp plate）与内部引擎状态",
            "annotate": "Pull-Inspect-Push 视觉解读协议：annotate pending（拉取待审队列）、annotate set --json @batch.json（批量写回 agent-reviewed 解读）及 --run/--all",
            "search": "跨所有 Run 毫秒级检索已打标产物（支持 element:wax-seal / scene:wedding 等命名空间标签与全文组合）",
            "review": "人类评审打分、局部定点批注、一键复制给 Agent 反馈包（review set / review feedback / review list）与胜率反哺",
            "prd": "管理 Group 结构化 ProductPRD（prd set / prd show / prd lint）并与 ux-scene-graph.yaml 双向校验",
            "suite": "多屏 4K 套件编排（suite plan / suite run）与跨页色板/极性一致性体检（suite audit）",
            "product": "V6 演进式产品设计图谱工作台（主原语：product context / propose / verify；全量：list / create / show / lint / impact / iteration / feedback / explore / feature / entity / rule / journey / screen / thread / decision / proposal / delete）",
            "references": "外部参考资料库（references list / add / remove）：管理可复用的外部参考网站、灵感图片与交互片段",
            "hook": "为目标前端项目一键安装、查看或卸载 UI 探针编辑期/提交前 Hook（hook install / status / uninstall）",
            "asset": "原子视觉素材生产管线（asset texture / icons / states / check-seam）：强绑定 Group DesignSystemSpec，支持无缝修缝、SVG 矢量化候选与自动回写 VisualContract",
        },
        "modes": SCHEMA_CATALOG,
        "tips_for_agents": [
            "--context 仅提供场景背景，不能代替 --prompt；具体视觉约束必须写在 prompt 中。",
            "使用 --ref-run <run_id> 可直接继承已有运行的设计系统或主图作为风格参考。",
            "使用 genimages runs --status approved 可直接获取用户在画廊中审核通过的资产路径。",
            "使用 genimages catalog gaps 查看空缺 4K 标本的风格家族、家族×场景稀疏矩阵与推荐动作。",
            "使用 genimages catalog ingest <image> --json @spec.json --global 将你审图提炼的外部灵感确定性入库（allow_as_explore_ref=False）。",
            "使用 genimages catalog roll --mode <persuade|experience|operate|read> --register wide-spectrum|moonshot 获取非收敛视觉方向。",
            "使用 genimages search 'element:wax-seal scene:wedding-seating' 毫秒级跨 Run 检索已打标参考图。",
            "使用 genimages annotate pending 拉取待审阅产物，用自身视觉看图后通过 genimages annotate set --json @batch.json 批量写回 agent-reviewed 解读。",
            "使用 genimages review list --decision revise 或 genimages review feedback --run <id> --artifact <aid> 直接拉取含坐标与绝对路径的人类反馈包。",
            "使用 genimages contract export --group <g> --out visual-contract.json 将显式基准契约交给 ui-ux-walkthrough。",
            "任意 JSON 参数均支持 @file.json 文件引用；--dry-run 可零成本预览分阶段计划。",
        ],
    }
