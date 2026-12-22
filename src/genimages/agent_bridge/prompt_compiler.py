"""TaskPromptCompiler for compiling focused ProductProject tasks into OpenCode prompts (T-92 · ADR-025)."""

from __future__ import annotations

import json
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from ..suite.product_service import ProductService

TASK_KIND_TO_AGENT: dict[str, str] = {
    "shape-product": "product-shaper",
    "design-slice": "product-shaper",
    "explore-visuals": "visual-director",
    "generate-assets": "visual-director",
    "craft-prototype": "prototype-crafter",
    "craft-component": "prototype-crafter",
    "review-audit": "design-reviewer",
}

_TASK_OBJECTIVES: dict[str, str] = {
    "shape-product": "梳理产品概念、探索议题、功能规格与领域实体，收敛清晰的 MVP 边界。",
    "design-slice": "围绕当前 Vertical Slice（迭代或旅程）补全页面流转、线框结构、实体关系与业务规则。",
    "explore-visuals": "基于当前产品语境与视觉简报，开展多方向视觉探索并沉淀高保真视觉稿与 DesignSystemSpec。",
    "generate-assets": "围绕已锁定视觉世界观与 AssetBrief，生成无缝纹理、透明底图标或状态插画并绑定至 VisualContract。",
    "craft-prototype": "基于页面规约、线框和视觉 tokens，构建可交互的 Living HTML Prototype（screens/<sid>.prototype.html）。",
    "craft-component": "基于 ComponentSpec 与视觉区域绑定，构建带状态矩阵的可交互组件预览（components/<cid>.preview.html）。",
    "review-audit": "执行全链路一致性校验、视觉还原与运行态体验走查，记录发现并提出根因级改进提案。",
}


class TaskPromptCompiler:
    """Compiles a ProductProject focus context + optional AssetBrief + user note into a structured prompt."""

    @staticmethod
    def default_agent_for(task_kind: str) -> str:
        kind = str(task_kind or "shape-product").strip().lower()
        if kind not in TASK_KIND_TO_AGENT:
            raise ValueError(
                f"不支持的 task_kind: {task_kind}（可选：{', '.join(sorted(TASK_KIND_TO_AGENT))}）"
            )
        return TASK_KIND_TO_AGENT[kind]

    def compile(
        self,
        svc: "ProductService",
        product_id: str,
        *,
        task_kind: str,
        focus: str = "",
        brief_id: str = "",
        user_note: str = "",
        agent: str = "",
    ) -> dict[str, Any]:
        norm_kind = str(task_kind or "shape-product").strip().lower()
        resolved_agent = str(agent or "").strip() or self.default_agent_for(norm_kind)
        if norm_kind not in TASK_KIND_TO_AGENT:
            raise ValueError(
                f"不支持的 task_kind: {task_kind}（可选：{', '.join(sorted(TASK_KIND_TO_AGENT))}）"
            )

        project = svc.get_project(product_id)
        eff_focus = str(focus or "").strip()
        matched_brief = project.get_brief(brief_id) if str(brief_id or "").strip() else None
        if str(brief_id or "").strip() and matched_brief is None:
            raise FileNotFoundError(f"产品 {project.id} 中未找到简报：{brief_id}")

        if not eff_focus and matched_brief is not None and matched_brief.screen_id:
            eff_focus = f"screen:{matched_brief.screen_id}"

        ctx = svc.get_focused_context(project.id, focus=eff_focus)
        expected_rev = int(ctx.get("rev") or project.rev)
        visual_group = project.visual_group or project.id

        focus_flag = f" --focus {eff_focus}" if eff_focus else ""
        commands = self._build_commands(project.id, visual_group, norm_kind, expected_rev, eff_focus, matched_brief)

        lines: list[str] = [
            f"# Studio Task · {norm_kind} ({project.title})",
            "",
            f"- **Product**: `{project.id}` ({project.title})",
            f"- **Expected Rev**: `{expected_rev}` (所有写操作必须携带 `--expected-rev {expected_rev}`)",
            f"- **Agent**: `{resolved_agent}`",
            f"- **Task Kind**: `{norm_kind}` — {_TASK_OBJECTIVES[norm_kind]}",
            f"- **Focus**: `{eff_focus or 'overview'}`",
        ]
        if project.visual_group:
            lines.append(f"- **Visual Group**: `{project.visual_group}`")
        if project.live_base_url:
            lines.append(f"- **Live URL**: `{project.live_base_url}`")

        if user_note.strip():
            lines.extend(["", "## User Directive", user_note.strip()])

        if matched_brief is not None:
            lines.extend(
                [
                    "",
                    f"## Target AssetBrief (`{matched_brief.brief_id}`)",
                    f"- **Title**: {matched_brief.title}",
                    f"- **Kind**: `{matched_brief.kind}` | **Status**: `{matched_brief.status}` | **Platform**: `{matched_brief.target_platform}`",
                ]
            )
            if matched_brief.screen_id:
                lines.append(f"- **Screen**: `screen:{matched_brief.screen_id}`")
            if matched_brief.topic_id:
                lines.append(f"- **Topic**: `topic:{matched_brief.topic_id}`")
            if matched_brief.source_refs:
                lines.append(f"- **Source Refs**: {', '.join(matched_brief.source_refs)}")
            if matched_brief.prompt:
                lines.extend(["", "**Brief Prompt**:", matched_brief.prompt])

        lint_summary = ctx.get("lint_summary") or {}
        lines.extend(
            [
                "",
                "## Focused Context Snapshot",
                f"- Lint: score={lint_summary.get('score', 100)}, errors={lint_summary.get('error_count', 0)}, warnings={lint_summary.get('warning_count', 0)}",
                "```json",
                json.dumps(ctx.get("focus_data") or {}, ensure_ascii=False, indent=2)[:2800],
                "```",
            ]
        )

        blockers = ctx.get("blockers") or []
        if blockers:
            lines.append("")
            lines.append("## Active Blockers")
            for blk in blockers[:6]:
                lines.append(f"- [{blk.get('code', '')}] `{blk.get('target_ref', '')}`: {blk.get('message', '')}")

        lines.extend(
            [
                "",
                "## Required CLI Workflow",
                f"1. 刷新焦点上下文：`.venv/bin/genimages product context {project.id}{focus_flag}`",
            ]
        )
        for idx, cmd in enumerate(commands, start=2):
            lines.append(f"{idx}. {cmd}")
        lines.append(
            f"{len(commands) + 2}. 必跑验证门禁：`.venv/bin/genimages product verify {project.id}`（确认 `passed: true` 且无新增 blocker）"
        )

        title_suffix = matched_brief.title if matched_brief is not None else (eff_focus or project.title)
        session_title = f"[{norm_kind}] {title_suffix}"[:96]

        return {
            "agent": resolved_agent,
            "task_kind": norm_kind,
            "focus": eff_focus or "overview",
            "brief_id": matched_brief.brief_id if matched_brief is not None else "",
            "expected_rev": expected_rev,
            "title": session_title,
            "prompt": "\n".join(lines) + "\n",
        }

    @staticmethod
    def _build_commands(
        product_id: str,
        visual_group: str,
        task_kind: str,
        expected_rev: int,
        focus: str,
        brief: Any | None,
    ) -> list[str]:
        if task_kind in ("shape-product", "design-slice"):
            return [
                f"以原子 ChangeSet 写入结构变更：`.venv/bin/genimages product propose {product_id} --expected-rev {expected_rev} --file <changeset.json> --apply`",
                f"检查跨层一致性：`.venv/bin/genimages product lint {product_id}`",
            ]
        if task_kind == "explore-visuals":
            return [
                f"执行防收敛视觉探索：`.venv/bin/genimages design explore --group {visual_group}`",
                f"锁定视觉世界观与 Tokens：`.venv/bin/genimages design set-system --group {visual_group} --json @system.json`",
            ]
        if task_kind == "generate-assets":
            if brief is not None and brief.kind == "icons":
                return [
                    f"生成透明底图标套件：`.venv/bin/genimages asset icons --group {visual_group} --auto-bind`",
                    f"回写简报状态：`.venv/bin/genimages product briefs {product_id} --update {brief.brief_id} --status ready --expected-rev {expected_rev}`",
                ]
            return [
                f"生成无缝材质或原子素材：`.venv/bin/genimages asset texture --group {visual_group} --material '<material>' --blend-seam --auto-bind`",
                f"检查视觉契约：`.venv/bin/genimages contract show --group {visual_group}`",
            ]
        if task_kind == "craft-prototype":
            sid = "<screen_id>"
            if brief is not None and brief.screen_id:
                sid = brief.screen_id
            elif focus.startswith("screen:"):
                sid = focus.split(":", 1)[1].split("#", 1)[0]
            return [
                f"写入页面活原型：`.venv/bin/genimages product screen {product_id} --update {sid} --prototype-html @prototype.html --expected-rev {expected_rev}`",
            ]
        if task_kind == "craft-component":
            return [
                f"写入活体组件与预览：`.venv/bin/genimages product component {product_id} --add --json @component.json --expected-rev {expected_rev}`",
            ]
        return [
            f"执行全量图谱体检：`.venv/bin/genimages product lint {product_id}`",
            f"提交改进提案：`.venv/bin/genimages product propose {product_id} --expected-rev {expected_rev} --file <fix.json>`",
        ]
