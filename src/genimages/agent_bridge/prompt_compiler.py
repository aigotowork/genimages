"""TaskPromptCompiler for compiling focused ProductProject tasks into OpenCode prompts (T-92 · ADR-025 · V14.1).

Injects the full Product North Star Anchor (vision, personas, explicit anti-goals,
locked visual world/tokens, accepted decisions, active iteration, open feedback)
alongside the focused slice/screen snapshot and stage-specific execution rubric so
every specialized agent — especially `design-reviewer` — operates with deep context.
"""

from __future__ import annotations

import json
import os
import shlex
from typing import TYPE_CHECKING, Any

from .run_store import AgentRunRecord

if TYPE_CHECKING:
    from ..suite.product_service import ProductService

DEFAULT_GALLERY_BASE_URL = "http://192.168.10.10:8765"


def _resolve_gallery_base_url(gallery_base_url: str = "") -> str:
    base = str(gallery_base_url or os.environ.get("GENIMAGES_GALLERY_URL") or DEFAULT_GALLERY_BASE_URL).strip()
    return (base or DEFAULT_GALLERY_BASE_URL).rstrip("/")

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
    "shape-product": "梳理产品概念、目标用户、反目标红线、探索议题、功能规格与领域实体，收敛清晰的 MVP 边界。",
    "design-slice": "围绕当前 Vertical Slice（迭代或旅程）补全页面流转、Shape Up 面包板、边界态、实体关系与业务规则。",
    "explore-visuals": "基于当前产品锚点、反目标与灵感参考，开展防收敛 4K 视觉探索并沉淀高保真视觉稿与 DesignSystemSpec。",
    "generate-assets": "围绕已锁定视觉世界观与 AssetBrief，生成无缝纹理、透明底图标或状态插画并绑定至 VisualContract 与血缘。",
    "craft-prototype": "基于页面规约、面包板与视觉 tokens，构建可交互的 Living HTML Prototype（screens/<sid>.prototype.html）。",
    "craft-component": "基于 ComponentSpec 与视觉区域绑定，构建支持 postMessage 状态矩阵切换的活体组件（components/<cid>.preview.html）。",
    "review-audit": "对照产品目标、用户画像、反目标红线与已定决策，执行全链路一致性、原型工艺、视觉还原与运行态体验深度审计，输出证据化分级结论与精准回流路由。",
}

_STAGE_RUBRICS: dict[str, list[str]] = {
    "review-audit": [
        "**D1 目标与反目标对齐**：逐条对照下方 Personas / JTBD / Anti-Goals / Accepted Decisions，指出偏离或违背之处。",
        "**D2 流程与边界态完整性**：检查主路径断点、`empty`/`loading`/`error`/超长文案态与领域规则是否一致。",
        "**D3 视觉与反平庸工艺**：检查是否忠实于已锁定视觉世界观与 Tokens，严查通用 SaaS 堆砌、低对比、裁切或无设计感大卡片。",
        "**D4 原型与组件可执行性**：如当前焦点存在 `prototype.html` / `preview.html`，必须读取源码核验真实交互与 `set-state` 协议。",
        "**D5 运行态探针**：逐一执行下方探针，按实际 URL 报告覆盖、失败和未覆盖项。单屏探针不能证明跨屏流程通过。",
        "**D6 强制输出契约**：每条发现必须写明 `[P0/P1/P2] 目标ID | 客观证据 | 违背的目标/规则 | 根因层级(model/contract/flow/visual/prototype) | 建议回流 Agent(product-shaper/visual-director/prototype-crafter) 与具体改法`。",
    ],
    "shape-product": [
        "所有 MVP Feature 必须映射到至少一个 Screen，并定义清晰的 `anti_goals` 防止范围蔓延。",
        "每个 Screen 必须有明确 `user_goal`、Breadboard 交互要素与关键边界态；探索议题至少对比 2 个有实质差异的方案。",
    ],
    "design-slice": [
        "围绕当前切片收敛页面流转、实体命令、业务规则与组件契约，禁止修改已锁定的无关决策。",
    ],
    "explore-visuals": [
        "4K 默认出图，发散探索阶段使用 `--no-refs` 防收敛，成图后视觉打标并绑定 VisualContract。",
    ],
    "generate-assets": [
        "严格 `--inherit-design` 继承已锁定视觉世界观，产出后自动绑定 VisualContract 并回写 AssetBrief 血缘。",
    ],
    "craft-prototype": [
        "产出单文件离线可运行 `<iframe srcDoc>` 活原型，复用真实 Design Tokens 与真实业务文案，写入时携带 `--brief`（如有）自动推进简报状态。",
    ],
    "craft-component": [
        "产出支持 `window.addEventListener('message', ...)` 响应 `{ type: 'set-state', state }` 的多态组件预览，写入时携带 `--brief`（如有）。",
    ],
}


def _clip(text: str, limit: int) -> str:
    raw = str(text or "").strip()
    if len(raw) <= limit:
        return raw
    cut = raw[:limit]
    if "\n" in cut and cut.rfind("\n") > limit // 2:
        cut = cut[: cut.rfind("\n")]
    return cut.rstrip() + "…"


class TaskPromptCompiler:
    """Compiles a ProductProject North Star Anchor + focus context + optional AssetBrief + user note into a structured prompt."""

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
        read_only: bool | None = None,
        gallery_base_url: str = "",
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
        is_read_only = bool(read_only) if read_only is not None else AgentRunRecord.requests_read_only(user_note)
        resolved_gallery_url = _resolve_gallery_base_url(gallery_base_url)
        reviewing = norm_kind == "review-audit" or resolved_agent == "design-reviewer"
        commands = self._build_commands(
            project.id,
            visual_group,
            "review-audit" if reviewing else norm_kind,
            expected_rev,
            eff_focus,
            matched_brief,
            has_visual_group=bool(project.visual_group),
            read_only=is_read_only,
            gallery_base_url=resolved_gallery_url,
            probes=(
                self._review_probes(
                    project,
                    ctx["focus_data"],
                    is_read_only,
                    gallery_base_url=resolved_gallery_url,
                )
                if reviewing
                else []
            ),
        )

        lines: list[str] = [
            f"# Studio Task · {norm_kind} ({project.title})",
            "",
            f"- **Product**: `{project.id}` ({project.title})",
            f"- **Initial Rev**: `{expected_rev}`" + ("" if is_read_only else f"（首次写入携带 `--expected-rev {expected_rev}`，后续使用上次写入返回的 rev）"),
            f"- **Agent**: `{resolved_agent}`",
            f"- **Task Kind**: `{norm_kind}` — {_TASK_OBJECTIVES[norm_kind]}",
            f"- **Focus**: `{eff_focus or 'overview'}`",
        ]
        if is_read_only:
            lines.append("- **Mode**: `READ-ONLY`（只报告发现；严禁写入文件、反馈、简报或审计报告。以下任务与简报仅作评估依据。）")
        if project.visual_group:
            lines.append(f"- **Visual Group**: `{project.visual_group}`")
        if project.live_base_url:
            lines.append(f"- **Live URL**: `{project.live_base_url}`")

        if user_note.strip():
            lines.extend(["", "## User Directive", user_note.strip()])

        # ---- Product North Star Anchor (Why / Who / Red Lines / Locked Decisions / Visual World) ----
        anchor_lines = self._build_product_anchor(svc, project, ctx)
        if anchor_lines:
            lines.extend(["", "## Product North Star Anchor", *anchor_lines])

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
                label = "**Brief acceptance criteria (context only)**:" if reviewing or is_read_only else "**Brief Prompt**:"
                lines.extend(["", label, matched_brief.prompt])

        rubric = _STAGE_RUBRICS.get(norm_kind) or []
        if rubric:
            lines.extend(["", "## Stage Quality Rubric"])
            for item in rubric:
                lines.append(f"- {item}")

        lint_summary = ctx.get("lint_summary") or {}
        lines.extend(
            [
                "",
                "## Focused Context Snapshot",
                f"- Lint: score={lint_summary.get('score', 100)}, errors={lint_summary.get('error_count', 0)}, warnings={lint_summary.get('warning_count', 0)}",
                "```json",
                json.dumps(ctx.get("focus_data") or {}, ensure_ascii=False, indent=2)[:3200],
                "```",
            ]
        )

        blockers = ctx.get("blockers") or []
        if blockers:
            lines.append("")
            lines.append("## Active Blockers")
            for blk in blockers[:8]:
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
            f"{len(commands) + 2}. 必跑验证门禁：`.venv/bin/genimages product verify {project.id}`（报告实际 gate_status 和 blocker，区分已存证据与本次探针）"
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
    def _build_product_anchor(svc: "ProductService", project: Any, ctx: dict[str, Any]) -> list[str]:
        out: list[str] = []
        if project.tagline:
            out.append(f"- **Tagline**: {project.tagline}")
        concept = getattr(project, "concept", None)
        if concept is not None:
            if getattr(concept, "vision", ""):
                out.append(f"- **Vision**: {_clip(concept.vision, 260)}")
            if getattr(concept, "body_md", ""):
                out.append(f"- **Brief Excerpt**: {_clip(concept.body_md, 420)}")
            personas = getattr(concept, "personas", None) or []
            if personas:
                p_summaries = []
                for p in personas[:4]:
                    goals = ", ".join((getattr(p, "goals", None) or [])[:2])
                    pains = ", ".join((getattr(p, "pain_points", None) or [])[:2])
                    bits = [f"{p.name} ({p.role})" if getattr(p, "role", "") else p.name]
                    if goals:
                        bits.append(f"goals: {goals}")
                    if pains:
                        bits.append(f"pains: {pains}")
                    p_summaries.append(" — ".join(bits))
                out.append("- **Personas & JTBD**:")
                for ps in p_summaries:
                    out.append(f"  - {ps}")
            anti_goals = getattr(concept, "anti_goals", None) or []
            if anti_goals:
                out.append("- **Anti-Goals (红线，严禁违背)**:")
                for ag in anti_goals[:6]:
                    out.append(f"  - {ag}")

        active_iter = ctx.get("active_iteration")
        if isinstance(active_iter, dict) and active_iter.get("title"):
            goal = f" — {active_iter['goal_md']}" if active_iter.get("goal_md") else ""
            out.append(f"- **Active Iteration**: `{active_iter.get('iteration_id', '')}` {active_iter['title']}{goal}")

        # Visual World & Key Tokens
        if project.visual_group:
            try:
                bundle = svc.design_store.load_bundle(project.visual_group)
                ds = bundle.design_system
                if ds is not None:
                    world_bits = [
                        b
                        for b in (
                            ds.world_name or ds.world_id,
                            ds.grammar.palette_material,
                            ds.grammar.type_composition,
                        )
                        if b
                    ]
                    if world_bits:
                        out.append(f"- **Locked Visual World**: {' · '.join(world_bits[:3])}")
                    tk = ds.tokens.to_dict()
                    color_preview = {k: v for k, v in (tk.get("colors") or {}).items() if v}
                    font_preview = {k: v for k, v in (tk.get("fonts") or {}).items() if v}
                    if color_preview:
                        pairs = ", ".join(f"{k}={v}" for k, v in list(color_preview.items())[:6])
                        out.append(f"- **Key Tokens (Colors)**: {pairs}")
                    if font_preview:
                        fpairs = ", ".join(f"{k}={v}" for k, v in list(font_preview.items())[:4])
                        out.append(f"- **Key Tokens (Fonts)**: {fpairs}")
            except Exception:
                pass

        locked_decisions = ctx.get("locked_decisions") or []
        if locked_decisions:
            out.append("- **Locked Decisions (已拍板，不得静默推翻)**:")
            for dec in locked_decisions[:5]:
                rationale = _clip(str(dec.get("rationale_md") or ""), 120)
                out.append(f"  - `{dec.get('decision_id', '')}` {dec.get('title', '')}{f' — {rationale}' if rationale else ''}")

        open_feedbacks = [
            fb
            for fb in (getattr(project, "feedbacks", None) or [])
            if fb.status not in ("resolved", "verified", "wontfix")
        ]
        if open_feedbacks:
            out.append(f"- **Open Feedbacks ({len(open_feedbacks)})**:")
            for fb in open_feedbacks[:5]:
                out.append(f"  - [{fb.severity.upper()}] `{fb.feedback_id}` ({fb.target_ref or 'product'}): {fb.title}")

        return out

    @staticmethod
    def _review_probes(
        project: Any,
        data: dict[str, Any],
        read_only: bool,
        *,
        gallery_base_url: str = DEFAULT_GALLERY_BASE_URL,
    ) -> list[str]:
        """Use the resolved context, including journey order, rather than guessing the first screen."""
        rows = [data] if data.get("screen_id") else data.get("screens", data.get("linked_screens", []))
        commands = ["逐屏串行检查 JSON：须为 live、五引擎、双视口且 stress_summary.enabled；降级或缺项报告未完整覆盖，退出码 0 不代表通过。"]
        seen = set()
        base = project.live_base_url.rstrip("/")
        gallery_base = _resolve_gallery_base_url(gallery_base_url)
        for row in rows:
            sid = row["screen_id"]
            node = project.get_node(sid)
            output = ""
            if base and (node.live_path or node.route):
                path = (node.live_path or node.route).lstrip("/")
                url = f"{base}/{path}" if path else base
            elif node.prototype_html.strip():
                url = f"{gallery_base}/api/products/{project.id}/screens/{sid}/prototype.html"
                if not read_only:
                    output = " --out " + shlex.quote(f"output/_products/{project.id}/audits/{sid}-probe.json")
            else:
                commands.append(f"未覆盖 screen:{sid}：没有可探测的运行路由或原型，禁止用其他屏替代。")
                continue
            if url in seen:
                commands.append(f"screen:{sid} 共用已列 URL，需单独验证状态，不能计为独立覆盖。")
                continue
            seen.add(url)
            commands.append(
                f"screen:{sid} 双视口探针：`.venv/bin/python tools/ui-ux-walkthrough/scripts/ux.py probe "
                f"{shlex.quote(url)} --live --stress --viewports 1440x900,390x844{output} --json`"
            )
        return commands if rows else ["当前范围未关联页面，运行态未覆盖。"]

    @staticmethod
    def _build_commands(
        product_id: str,
        visual_group: str,
        task_kind: str,
        expected_rev: int,
        focus: str,
        brief: Any | None,
        *,
        probes: list[str],
        has_visual_group: bool = True,
        read_only: bool = False,
        gallery_base_url: str = DEFAULT_GALLERY_BASE_URL,
    ) -> list[str]:
        if read_only and task_kind != "review-audit":
            return [f"只读检查：`.venv/bin/genimages product lint {product_id}`"]
        brief_flag = f" --brief {brief.brief_id}" if brief is not None else ""
        if task_kind in ("shape-product", "design-slice"):
            return [
                f"以原子 ChangeSet 写入结构变更（可含 `set_meta` 更新 tagline）：`.venv/bin/genimages product propose {product_id} --expected-rev {expected_rev} --file <changeset.json> --apply`",
                f"检查跨层一致性：`.venv/bin/genimages product lint {product_id}`",
            ]
        if task_kind == "explore-visuals":
            cmds: list[str] = []
            if not has_visual_group:
                cmds.append(
                    f"先绑定产品视觉组：`.venv/bin/genimages product meta {product_id} --visual-group {visual_group} --expected-rev {expected_rev}`"
                )
            cmds.extend(
                [
                    f"执行防收敛 4K 视觉探索（指定主题方向请传 `--variants-json`）：`.venv/bin/genimages design explore --group {visual_group} --no-refs`",
                    f"锁定视觉世界观与 Tokens：`.venv/bin/genimages design set-system --group {visual_group} --json @system.json`",
                ]
            )
            if brief is not None:
                cmds.append(
                    f"回写简报血缘（使用最新 rev）：`.venv/bin/genimages product briefs {product_id} --update {brief.brief_id} --status ready --json '{{\"provenance\":{{\"gen_run_id\":\"...\",\"artifact_id\":\"...\"}}}}'`"
                )
            return cmds
        if task_kind == "generate-assets":
            if brief is not None and brief.kind == "icons":
                return [
                    f"生成透明底图标套件：`.venv/bin/genimages asset icons --group {visual_group} --auto-bind`",
                    f"回写简报状态与血缘：`.venv/bin/genimages product briefs {product_id} --update {brief.brief_id} --status ready`",
                ]
            cmds = [
                f"生成无缝材质或原子素材：`.venv/bin/genimages asset texture --group {visual_group} --material '<material>' --blend-seam --auto-bind`",
                f"检查视觉契约：`.venv/bin/genimages contract show --group {visual_group}`",
            ]
            if brief is not None:
                cmds.append(
                    f"回写简报状态与血缘：`.venv/bin/genimages product briefs {product_id} --update {brief.brief_id} --status ready`"
                )
            return cmds
        if task_kind == "craft-prototype":
            sid = "<screen_id>"
            if brief is not None and brief.screen_id:
                sid = brief.screen_id
            elif focus.startswith("screen:"):
                sid = focus.split(":", 1)[1].split("#", 1)[0]
            gallery_base = _resolve_gallery_base_url(gallery_base_url)
            return [
                f"写入页面活原型（自动推进简报状态；多屏写入时每次递增 rev）：`.venv/bin/genimages product screen {product_id} --update {sid} --prototype-html @prototype.html{brief_flag} --expected-rev {expected_rev}`",
                f"落盘后立即用 5 引擎双视口探针自检（目标 hard_defect_count=0）：`.venv/bin/python tools/ui-ux-walkthrough/scripts/ux.py probe {gallery_base}/api/products/{product_id}/screens/{sid}/prototype.html --live --stress --viewports 1440x900,390x844 --out output/_products/{product_id}/audits/{sid}-probe.json --json`",
            ]
        if task_kind == "craft-component":
            return [
                f"写入活体组件与预览（自动推进简报状态）：`.venv/bin/genimages product component {product_id} --add --json @component.json --preview-html @preview.html{brief_flag} --expected-rev {expected_rev}`",
            ]
        cmds = [
            f"执行全量图谱体检：`.venv/bin/genimages product lint {product_id}`",
        ]
        cmds.extend(probes)
        if not read_only:
            cmds.append(
                f"将 P0/P1 真实缺陷沉淀至反馈池：`.venv/bin/genimages product feedback {product_id} --add --title '<finding>' --severity p1 --target '{focus or 'product'}'`"
            )
        return cmds
