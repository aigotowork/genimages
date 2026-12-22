"""Deterministic consistency lint (LINT-001..LINT-019) and impact analysis engine (V5/V6/V7 · ADR-017/ADR-019)."""

from __future__ import annotations

import re
from typing import Any

from ..contracts.product_project import ProductProject

_HEX_COLOR_RE = re.compile(r"(?<![0-9A-Fa-f])#[0-9A-Fa-f]{6}(?![0-9A-Fa-f])")


def _issue(rule_id: str, severity: str, target_ref: str, message: str, hint: str) -> dict[str, str]:
    return {
        "rule_id": rule_id,
        "severity": severity,
        "target_ref": target_ref,
        "message": message,
        "hint": hint,
    }


def lint_product_project(
    project: ProductProject,
    design_tokens: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Run all 19 deterministic cross-layer consistency & methodology checks (LINT-001..LINT-019)."""
    issues: list[dict[str, str]] = []

    feature_ids = {f.feature_id for f in project.feature_space.features}
    entity_ids = {e.entity_id for e in project.architecture.entities}
    screen_ids = {n.screen_id for n in project.nodes}

    # LINT-001 (error): ExplorationTopic.status == "decided" => chosen_option_id must match an option
    for topic in project.feature_space.topics:
        if topic.status == "decided":
            option_ids = {o.option_id for o in topic.options}
            if not topic.chosen_option_id or topic.chosen_option_id not in option_ids:
                issues.append(
                    _issue(
                        "LINT-001",
                        "error",
                        f"topic:{topic.topic_id}",
                        f"探索议题「{topic.title}」已标记 decided，但 chosen_option_id ({topic.chosen_option_id or '空'}) 未命中任何候选方案",
                        "请通过 /explorations/<id>/decide 选择有效 option_id 或将状态切回 exploring",
                    )
                )

    # LINT-002 (error): EntityRelation.target_entity must point to an existing DomainEntity.entity_id
    # LINT-003 (error): EntityStateMachine initial / from_state / to_state must be declared in states
    for ent in project.architecture.entities:
        for rel in ent.relations:
            if rel.target_entity not in entity_ids:
                issues.append(
                    _issue(
                        "LINT-002",
                        "error",
                        f"entity:{ent.entity_id}",
                        f"领域实体「{ent.name}」的关系指向不存在的目标实体：{rel.target_entity}",
                        "请补充对应 DomainEntity 或修正 relation.target_entity",
                    )
                )
        sm = ent.state_machine
        if sm is not None:
            declared = set(sm.states)
            if sm.initial and sm.initial not in declared:
                issues.append(
                    _issue(
                        "LINT-003",
                        "error",
                        f"entity:{ent.entity_id}",
                        f"领域实体「{ent.name}」的状态机初始状态 {sm.initial!r} 未在 states 中声明",
                        "请将 initial 状态加入 state_machine.states",
                    )
                )
            for tr in sm.transitions:
                if tr.from_state not in declared or tr.to_state not in declared:
                    issues.append(
                        _issue(
                            "LINT-003",
                            "error",
                            f"entity:{ent.entity_id}",
                            f"领域实体「{ent.name}」的状态迁移 {tr.from_state} -> {tr.to_state} 引用了未声明状态",
                            "请确保 transitions 的 from_state 和 to_state 均在 state_machine.states 中",
                        )
                    )

    # LINT-004 (error): ScreenNode.implements_features & touches_entities must exist
    implemented_features: set[str] = set()
    touched_entities: set[str] = set()
    for node in project.nodes:
        for fid in node.implements_features:
            if fid not in feature_ids:
                issues.append(
                    _issue(
                        "LINT-004",
                        "error",
                        f"screen:{node.screen_id}",
                        f"页面「{node.title}」引用了不存在的功能 ID：{fid}",
                        "请移除悬空 feature_id 或在功能范围中补充对应 FeatureSpec",
                    )
                )
            else:
                implemented_features.add(fid)
        for eid in node.touches_entities:
            if eid not in entity_ids:
                issues.append(
                    _issue(
                        "LINT-004",
                        "error",
                        f"screen:{node.screen_id}",
                        f"页面「{node.title}」引用了不存在的领域实体 ID：{eid}",
                        "请移除悬空 entity_id 或在领域架构中补充对应 DomainEntity",
                    )
                )
            else:
                touched_entities.add(eid)

    # LINT-005 (warning): scope == "mvp" FeatureSpec must be implemented by >= 1 ScreenNode
    # LINT-009 (warning): scope == "mvp" FeatureSpec should have >= 1 acceptance_criteria
    for feat in project.feature_space.features:
        if feat.scope == "mvp":
            if feat.feature_id not in implemented_features:
                issues.append(
                    _issue(
                        "LINT-005",
                        "warning",
                        f"feature:{feat.feature_id}",
                        f"MVP 功能「{feat.title}」尚未映射到任何页面（implements_features）",
                        "请在对应页面节点的 implements_features 中勾选该功能",
                    )
                )
            if not feat.acceptance_criteria:
                issues.append(
                    _issue(
                        "LINT-009",
                        "warning",
                        f"feature:{feat.feature_id}",
                        f"MVP 功能「{feat.title}」缺少验收标准（acceptance_criteria）",
                        "请补充至少 1 条可验证的验收标准",
                    )
                )

    # LINT-006 (warning): Each DomainEntity should be touched by >= 1 ScreenNode
    for ent in project.architecture.entities:
        if ent.entity_id not in touched_entities:
            issues.append(
                _issue(
                    "LINT-006",
                    "warning",
                    f"entity:{ent.entity_id}",
                    f"领域实体「{ent.name}」未被任何页面使用（touches_entities）",
                    "请在相关页面的 touches_entities 中建立关联，或移除冗余实体",
                )
            )

    # LINT-007 (warning): Non-anchor ScreenNode should have >= 1 incoming FlowEdge
    incoming_targets = {e.to_screen for e in project.edges if e.to_screen}
    for node in project.nodes:
        if node.role != "anchor" and node.screen_id not in incoming_targets:
            issues.append(
                _issue(
                    "LINT-007",
                    "warning",
                    f"screen:{node.screen_id}",
                    f"非锚点页面「{node.title}」缺少入边，用户无法从流图到达",
                    "请从上游页面添加一条指向该页的 FlowEdge，或将其角色设为 anchor",
                )
            )

    # LINT-008 (warning): UserJourney.steps[].screen_id must exist
    for jrn in project.architecture.journeys:
        for idx, step in enumerate(jrn.steps):
            if step.screen_id not in screen_ids:
                issues.append(
                    _issue(
                        "LINT-008",
                        "warning",
                        f"journey:{jrn.journey_id}",
                        f"用户旅程「{jrn.title}」第 {idx + 1} 步引用了不存在的页面：{step.screen_id}",
                        "请修正步骤 screen_id 或在页面流中补充该页面",
                    )
                )

    # LINT-010 (warning): p0/p1 FeedbackItem still in status == "new"
    for fb in project.feedbacks:
        if fb.severity in ("p0", "p1") and fb.status == "new":
            issues.append(
                _issue(
                    "LINT-010",
                    "warning",
                    f"feedback:{fb.feedback_id}",
                    f"高优反馈「{fb.title}」（{fb.severity.upper()}）仍处于 new 状态，尚未分诊或转化",
                    "请将其分诊为 triaged，或一键转化为探索议题 / 迭代功能",
                )
            )

    # LINT-011 (warning): First-Idea Trap — exploring/decided topic with < 2 options
    for topic in project.feature_space.topics:
        if topic.status in ("exploring", "decided") and len(topic.options) < 2:
            issues.append(
                _issue(
                    "LINT-011",
                    "warning",
                    f"topic:{topic.topic_id}",
                    f"探索议题「{topic.title}」仅有 {len(topic.options)} 个候选方案，存在单方案探索陷阱（First-Idea Trap）",
                    "决策前请至少对比 2 个差异化候选方案并记录优缺点，避免过早锁定第一直觉",
                )
            )

    # LINT-012 (warning): Dead-End Screen — multi-screen anchor/companion with 0 outgoing edges
    if len(project.nodes) > 1:
        outgoing_sources = {e.from_screen for e in project.edges if e.from_screen}
        for node in project.nodes:
            if node.role in ("anchor", "companion") and node.screen_id not in outgoing_sources:
                issues.append(
                    _issue(
                        "LINT-012",
                        "warning",
                        f"screen:{node.screen_id}",
                        f"页面「{node.title}」缺少出边，用户在多页流中可能陷入死胡同（Dead-End Screen）",
                        "请为该页补充至少一条返回或下一步的 FlowEdge，或将其角色调整为 modal / edge-state",
                    )
                )

    # LINT-013 (warning): Unbounded Scope — MVP features exist while concept.anti_goals is empty
    mvp_feature_ids = {f.feature_id for f in project.feature_space.features if f.scope == "mvp"}
    has_anti_goals = any(str(g).strip() for g in project.concept.anti_goals)
    if mvp_feature_ids and not has_anti_goals:
        issues.append(
            _issue(
                "LINT-013",
                "warning",
                "concept",
                "已定义 MVP 功能但尚未声明反目标（anti_goals），存在范围蔓延风险",
                "请在产品概念的 anti_goals 中明确写清本阶段不做什么，守住 MVP 边界",
            )
        )

    # LINT-014 (warning): Purposeless Screen / Over-Budget Journey
    if len(project.nodes) > 1 or len(project.feature_space.features) > 0:
        for node in project.nodes:
            if node.role in ("anchor", "companion") and not node.user_goal.strip():
                issues.append(
                    _issue(
                        "LINT-014",
                        "warning",
                        f"screen:{node.screen_id}",
                        f"页面「{node.title}」缺少用户目标（user_goal），页面职责与存在理由不清晰",
                        "请用一句话明确用户在此页要达成的核心目标（user_goal）",
                    )
                )
    for jrn in project.architecture.journeys:
        step_count = len(jrn.steps)
        if step_count == 0:
            issues.append(
                _issue(
                    "LINT-014",
                    "warning",
                    f"journey:{jrn.journey_id}",
                    f"用户旅程「{jrn.title}」尚未定义任何步骤（0 步），无法验证路径闭环",
                    "请为该旅程补充 1~6 个关键页面步骤",
                )
            )
        elif step_count > 6:
            issues.append(
                _issue(
                    "LINT-014",
                    "warning",
                    f"journey:{jrn.journey_id}",
                    f"用户旅程「{jrn.title}」包含 {step_count} 步（超过 6 步预算），认知与操作负担偏重",
                    "请将核心旅程精简至 6 步以内，或拆分为主旅程与独立子旅程",
                )
            )

    # LINT-015 (warning): Data-Screen Happy-Path Trap — touches_entities with <= 1 state or only {"default"}
    for node in project.nodes:
        if node.touches_entities:
            norm_states = {str(s).strip().lower() for s in node.states if str(s).strip()}
            if len(norm_states) <= 1 or norm_states == {"default"}:
                issues.append(
                    _issue(
                        "LINT-015",
                        "warning",
                        f"screen:{node.screen_id}#spec",
                        f"数据页「{node.title}」触达领域实体但仅声明了理想态（{', '.join(sorted(norm_states)) or '空'}），缺少边界态设计",
                        "请在视觉与编码前补充 loading / empty / error 等关键边界态",
                    )
                )

    # LINT-016 (warning): Unspecified MVP Screen — implements MVP feature with both empty spec_md and empty wireframe
    for node in project.nodes:
        if (
            any(fid in mvp_feature_ids for fid in node.implements_features)
            and not node.spec_md.strip()
            and len(node.wireframe) == 0
        ):
            issues.append(
                _issue(
                    "LINT-016",
                    "warning",
                    f"screen:{node.screen_id}#spec",
                    f"MVP 页面「{node.title}」同时缺少页面规约（spec_md）与结构线框（wireframe）",
                    "请在进入视觉探索或编码前至少补齐 spec_md 或 wireframe 结构骨架",
                )
            )

    # LINT-017 (warning): Stub Spec / Missing Wireframe — MVP screen with stub spec_md (< 80 chars) or empty wireframe
    for node in project.nodes:
        if not any(fid in mvp_feature_ids for fid in node.implements_features):
            continue
        spec_clean = node.spec_md.strip()
        is_non_draft = node.status != "draft"
        is_single_line_stub = bool(spec_clean) and len(spec_clean) < 80 and "\n" not in spec_clean
        if (is_non_draft and (len(spec_clean) < 80 or len(node.wireframe) == 0)) or is_single_line_stub:
            reasons: list[str] = []
            if len(spec_clean) < 80:
                reasons.append(f"spec_md 过短（{len(spec_clean)} 字符）")
            if is_non_draft and len(node.wireframe) == 0:
                reasons.append("wireframe 为空")
            issues.append(
                _issue(
                    "LINT-017",
                    "warning",
                    f"screen:{node.screen_id}#spec",
                    f"MVP 页面「{node.title}」存在存根规约预警（{'、'.join(reasons)}），无法直接指导工程实现",
                    "请补齐结构化页面构建契约（布局、区域映射、状态矩阵、交互与验收清单，>= 80 字符）及真实 wireframe 块",
                )
            )

    # LINT-018 (warning): Decision Downstream Alignment — accepted DesignDecision unscoped or pointing to stale draft screens
    screens_by_id = {n.screen_id: n for n in project.nodes}
    project_converging = project.concept.status != "draft" or any(n.status != "draft" for n in project.nodes)
    for dec in project.decisions:
        if dec.status != "accepted":
            continue
        if not dec.affected_refs:
            issues.append(
                _issue(
                    "LINT-018",
                    "warning",
                    f"decision:{dec.decision_id}",
                    f"已采纳决策「{dec.title}」缺少 affected_refs，无法追踪下游页面或规则同步状态",
                    "请在决策的 affected_refs 中声明受影响的 screen:/feature:/rule:/topic: 引用",
                )
            )
            continue
        draft_targets: list[str] = []
        for raw_ref in dec.affected_refs:
            base_ref = str(raw_ref or "").split("#", 1)[0].strip()
            if base_ref.startswith("screen:"):
                sid = base_ref.split(":", 1)[1].strip()
                snode = screens_by_id.get(sid)
                if (
                    snode is not None
                    and snode.status == "draft"
                    and (project_converging or not snode.spec_md.strip())
                    and sid not in draft_targets
                ):
                    draft_targets.append(sid)
            elif base_ref.startswith("feature:"):
                fid = base_ref.split(":", 1)[1].strip()
                for snode in project.nodes:
                    if (
                        fid in snode.implements_features
                        and snode.status == "draft"
                        and (project_converging or not snode.spec_md.strip())
                        and snode.screen_id not in draft_targets
                    ):
                        draft_targets.append(snode.screen_id)
            elif base_ref.startswith("topic:"):
                tid = base_ref.split(":", 1)[1].strip()
                for feat in project.feature_space.features:
                    if feat.topic_id == tid:
                        for snode in project.nodes:
                            if (
                                feat.feature_id in snode.implements_features
                                and snode.status == "draft"
                                and (project_converging or not snode.spec_md.strip())
                                and snode.screen_id not in draft_targets
                            ):
                                draft_targets.append(snode.screen_id)
        if draft_targets:
            issues.append(
                _issue(
                    "LINT-018",
                    "warning",
                    f"decision:{dec.decision_id}",
                    f"已采纳决策「{dec.title}」关联的下游页面仍处于 draft 状态：{', '.join(draft_targets)}",
                    "请核对决策结论是否已同步至受影响页面规约，并将页面状态推进为 proposed 或 approved",
                )
            )

    # LINT-019 (warning): Design System Token Completeness & Hex Drift
    if isinstance(design_tokens, dict):
        font_sizes = design_tokens.get("font_sizes")
        spacing = design_tokens.get("spacing")
        missing_scales: list[str] = []
        if not isinstance(font_sizes, dict) or len(font_sizes) == 0:
            missing_scales.append("font_sizes")
        if not isinstance(spacing, dict) or len(spacing) == 0:
            missing_scales.append("spacing")
        if missing_scales:
            issues.append(
                _issue(
                    "LINT-019",
                    "warning",
                    "system",
                    f"设计系统缺少关键 Token 刻度：{', '.join(missing_scales)}",
                    "请在设计系统 tokens 中补齐 font_sizes 与 spacing 完整刻度，避免编码阶段自由发挥",
                )
            )
        locked_colors_raw = design_tokens.get("colors")
        if isinstance(locked_colors_raw, dict) and locked_colors_raw:
            locked_hex = {
                str(v).strip().upper()
                for v in locked_colors_raw.values()
                if isinstance(v, str) and _HEX_COLOR_RE.fullmatch(v.strip())
            }
            if locked_hex and project.concept.body_md:
                found_hex = list(dict.fromkeys(m.group(0).upper() for m in _HEX_COLOR_RE.finditer(project.concept.body_md)))
                drifted = [hx for hx in found_hex if hx not in locked_hex]
                if drifted:
                    issues.append(
                        _issue(
                            "LINT-019",
                            "warning",
                            "system",
                            f"brief.md 中存在与设计系统锁定色板漂移的色值：{', '.join(drifted)}",
                            "请将 brief.md 中的硬编码色值对齐至设计系统 colors Token",
                        )
                    )

    error_count = sum(1 for it in issues if it["severity"] == "error")
    warning_count = sum(1 for it in issues if it["severity"] == "warning")
    score = max(0, 100 - error_count * 15 - warning_count * 5)
    return {
        "valid": error_count == 0,
        "score": score,
        "error_count": error_count,
        "warning_count": warning_count,
        "issues": issues,
    }


def _dedupe_refs(items: list[dict[str, str]]) -> list[dict[str, str]]:
    seen: set[tuple[str, str]] = set()
    out: list[dict[str, str]] = []
    for it in items:
        key = (it["ref"], it["relation"])
        if key not in seen:
            seen.add(key)
            out.append(it)
    return out


def analyze_product_impact(project: ProductProject, ref: str) -> dict[str, Any]:
    """Analyze upstream and downstream causal impact for a ref (feature/entity/screen/feedback/topic)."""
    raw = str(ref or "").strip()
    if ":" in raw:
        kind, target_id = raw.split(":", 1)
        kind = kind.strip().lower()
        target_id = target_id.strip()
    else:
        kind, target_id = "unknown", raw

    features_by_id = {f.feature_id: f for f in project.feature_space.features}
    topics_by_id = {t.topic_id: t for t in project.feature_space.topics}
    entities_by_id = {e.entity_id: e for e in project.architecture.entities}
    screens_by_id = {n.screen_id: n for n in project.nodes}
    feedbacks_by_id = {fb.feedback_id: fb for fb in project.feedbacks}
    iterations_by_id = {it.iteration_id: it for it in project.iterations}
    decisions_by_id = {d.decision_id: d for d in project.decisions}

    upstream: list[dict[str, str]] = []
    downstream: list[dict[str, str]] = []
    exists = False
    summary = f"未找到引用目标：{raw}"

    if kind == "feature":
        feat = features_by_id.get(target_id)
        if feat is not None:
            exists = True
            if feat.topic_id and feat.topic_id in topics_by_id:
                t = topics_by_id[feat.topic_id]
                upstream.append({"ref": f"topic:{t.topic_id}", "label": t.title, "relation": "derived_from"})
            for fb_id in feat.source_feedback_ids:
                fb = feedbacks_by_id.get(fb_id)
                upstream.append(
                    {"ref": f"feedback:{fb_id}", "label": fb.title if fb else fb_id, "relation": "from_feedback"}
                )
            for fb in project.feedbacks:
                if f"feature:{target_id}" in fb.promoted_to:
                    upstream.append({"ref": f"feedback:{fb.feedback_id}", "label": fb.title, "relation": "from_feedback"})
            if feat.iteration_id and feat.iteration_id in iterations_by_id:
                it = iterations_by_id[feat.iteration_id]
                upstream.append({"ref": f"iteration:{it.iteration_id}", "label": it.title, "relation": "scoped_in"})

            impacted_screens = [n for n in project.nodes if target_id in n.implements_features]
            impacted_entity_ids: set[str] = set()
            for n in impacted_screens:
                downstream.append({"ref": f"screen:{n.screen_id}", "label": n.title, "relation": "implemented_by"})
                impacted_entity_ids.update(n.touches_entities)
            for eid in sorted(impacted_entity_ids):
                ent = entities_by_id.get(eid)
                downstream.append(
                    {"ref": f"entity:{eid}", "label": ent.name if ent else eid, "relation": "touched_via_screen"}
                )
            for jrn in project.architecture.journeys:
                if target_id in jrn.linked_feature_ids:
                    downstream.append(
                        {"ref": f"journey:{jrn.journey_id}", "label": jrn.title, "relation": "covered_by_journey"}
                    )
            for rule in project.architecture.rules:
                if rule.scope == f"feature:{target_id}" or f"feature:{target_id}" in rule.linked_refs:
                    downstream.append({"ref": f"rule:{rule.rule_id}", "label": rule.title, "relation": "constrained_by"})
            summary = (
                f"变更功能「{feat.title}」将影响 {len(impacted_screens)} 个页面与 {len(impacted_entity_ids)} 个领域实体"
            )

    elif kind == "entity":
        ent = entities_by_id.get(target_id)
        if ent is not None:
            exists = True
            for other in project.architecture.entities:
                if other.entity_id == target_id:
                    continue
                for rel in other.relations:
                    if rel.target_entity == target_id:
                        upstream.append(
                            {"ref": f"entity:{other.entity_id}", "label": other.name, "relation": "referenced_by"}
                        )
            for fb in project.feedbacks:
                if fb.target_ref == f"entity:{target_id}":
                    upstream.append({"ref": f"feedback:{fb.feedback_id}", "label": fb.title, "relation": "reported_on"})

            for rel in ent.relations:
                tgt = entities_by_id.get(rel.target_entity)
                downstream.append(
                    {
                        "ref": f"entity:{rel.target_entity}",
                        "label": tgt.name if tgt else rel.target_entity,
                        "relation": f"relates_to:{rel.kind}",
                    }
                )
            impacted_screens = [n for n in project.nodes if target_id in n.touches_entities]
            impacted_fids: set[str] = set()
            for n in impacted_screens:
                downstream.append({"ref": f"screen:{n.screen_id}", "label": n.title, "relation": "used_by_screen"})
                impacted_fids.update(n.implements_features)
            for fid in sorted(impacted_fids):
                f = features_by_id.get(fid)
                downstream.append(
                    {"ref": f"feature:{fid}", "label": f.title if f else fid, "relation": "impacts_feature"}
                )
            for rule in project.architecture.rules:
                if rule.scope == f"entity:{target_id}" or f"entity:{target_id}" in rule.linked_refs:
                    downstream.append({"ref": f"rule:{rule.rule_id}", "label": rule.title, "relation": "constrained_by"})
            summary = (
                f"变更领域实体「{ent.name}」将影响 {len(impacted_screens)} 个页面与 {len(impacted_fids)} 个功能"
            )

    elif kind == "screen":
        node = screens_by_id.get(target_id)
        if node is not None:
            exists = True
            for fid in node.implements_features:
                f = features_by_id.get(fid)
                upstream.append({"ref": f"feature:{fid}", "label": f.title if f else fid, "relation": "implements"})
            for edge in project.edges:
                if edge.to_screen == target_id:
                    src = screens_by_id.get(edge.from_screen)
                    upstream.append(
                        {
                            "ref": f"screen:{edge.from_screen}",
                            "label": src.title if src else edge.from_screen,
                            "relation": "incoming_edge",
                        }
                    )
            for fb in project.feedbacks:
                if fb.target_ref == f"screen:{target_id}" or fb.target_ref.startswith(f"screen:{target_id}#"):
                    upstream.append({"ref": f"feedback:{fb.feedback_id}", "label": fb.title, "relation": "reported_on"})

            for eid in node.touches_entities:
                e = entities_by_id.get(eid)
                downstream.append({"ref": f"entity:{eid}", "label": e.name if e else eid, "relation": "touches_entity"})
            for edge in project.edges:
                if edge.from_screen == target_id:
                    tgt = screens_by_id.get(edge.to_screen)
                    downstream.append(
                        {
                            "ref": f"screen:{edge.to_screen}",
                            "label": tgt.title if tgt else edge.to_screen,
                            "relation": "outgoing_edge",
                        }
                    )
            for jrn in project.architecture.journeys:
                if any(s.screen_id == target_id for s in jrn.steps):
                    downstream.append(
                        {"ref": f"journey:{jrn.journey_id}", "label": jrn.title, "relation": "part_of_journey"}
                    )
            for rule in project.architecture.rules:
                if rule.scope == f"screen:{target_id}" or f"screen:{target_id}" in rule.linked_refs:
                    downstream.append({"ref": f"rule:{rule.rule_id}", "label": rule.title, "relation": "constrained_by"})
            summary = (
                f"页面「{node.title}」承载 {len(node.implements_features)} 个功能、触达 {len(node.touches_entities)} 个实体"
            )

    elif kind == "feedback":
        fb = feedbacks_by_id.get(target_id)
        if fb is not None:
            exists = True
            rules_by_id = {r.rule_id: r for r in project.architecture.rules}
            journeys_by_id = {j.journey_id: j for j in project.architecture.journeys}

            def _resolve_ref_label(ref_str: str) -> str:
                r = str(ref_str or "").strip()
                if not r:
                    return ""
                if r == "concept":
                    return "产品概念"
                if r == "system":
                    return "设计系统"
                base_ref = r.split("#", 1)[0]
                if ":" not in base_ref:
                    return r
                rkind, rid = base_ref.split(":", 1)
                rkind = rkind.strip().lower()
                rid = rid.strip()
                if rkind == "screen" and rid in screens_by_id:
                    return screens_by_id[rid].title
                if rkind == "feature" and rid in features_by_id:
                    return features_by_id[rid].title
                if rkind == "entity" and rid in entities_by_id:
                    return entities_by_id[rid].name
                if rkind == "topic" and rid in topics_by_id:
                    return topics_by_id[rid].title
                if rkind == "rule" and rid in rules_by_id:
                    return rules_by_id[rid].title
                if rkind == "journey" and rid in journeys_by_id:
                    return journeys_by_id[rid].title
                if rkind == "iteration" and rid in iterations_by_id:
                    return iterations_by_id[rid].title
                return r

            if fb.target_ref:
                upstream.append(
                    {"ref": fb.target_ref, "label": _resolve_ref_label(fb.target_ref), "relation": "targets"}
                )
            if fb.iteration_id and fb.iteration_id in iterations_by_id:
                it = iterations_by_id[fb.iteration_id]
                upstream.append({"ref": f"iteration:{it.iteration_id}", "label": it.title, "relation": "observed_in"})
            for pref in fb.promoted_to:
                downstream.append({"ref": pref, "label": _resolve_ref_label(pref), "relation": "promoted_to"})
            for t in project.feature_space.topics:
                if target_id in t.source_feedback_ids:
                    downstream.append({"ref": f"topic:{t.topic_id}", "label": t.title, "relation": "promoted_to"})
            for f in project.feature_space.features:
                if target_id in f.source_feedback_ids:
                    downstream.append({"ref": f"feature:{f.feature_id}", "label": f.title, "relation": "promoted_to"})
                    for n in project.nodes:
                        if f.feature_id in n.implements_features:
                            downstream.append(
                                {"ref": f"screen:{n.screen_id}", "label": n.title, "relation": "affected_screen"}
                            )
            summary = f"反馈「{fb.title}」已关联 {len(_dedupe_refs(downstream))} 项下游产物"

    elif kind == "topic":
        topic = topics_by_id.get(target_id)
        if topic is not None:
            exists = True
            for fb_id in topic.source_feedback_ids:
                fb = feedbacks_by_id.get(fb_id)
                upstream.append(
                    {"ref": f"feedback:{fb_id}", "label": fb.title if fb else fb_id, "relation": "triggered_by"}
                )
            if topic.iteration_id and topic.iteration_id in iterations_by_id:
                it = iterations_by_id[topic.iteration_id]
                upstream.append({"ref": f"iteration:{it.iteration_id}", "label": it.title, "relation": "scoped_in"})
            if topic.decision_id:
                dec = decisions_by_id.get(topic.decision_id)
                downstream.append(
                    {
                        "ref": f"decision:{topic.decision_id}",
                        "label": dec.title if dec else topic.decision_id,
                        "relation": "decided_by",
                    }
                )
            spawned = [f for f in project.feature_space.features if f.topic_id == target_id]
            for f in spawned:
                downstream.append({"ref": f"feature:{f.feature_id}", "label": f.title, "relation": "spawned_feature"})
                for n in project.nodes:
                    if f.feature_id in n.implements_features:
                        downstream.append(
                            {"ref": f"screen:{n.screen_id}", "label": n.title, "relation": "implemented_by"}
                        )
            summary = f"探索议题「{topic.title}」关联 {len(spawned)} 个功能规格"

    upstream = _dedupe_refs(upstream)
    downstream = _dedupe_refs(downstream)
    return {
        "ref": raw,
        "kind": kind,
        "exists": exists,
        "upstream": upstream,
        "downstream": downstream,
        "summary": summary,
    }
