# 01 · Discovery & Framing（探索构想、问题空间与成功标准）

> **JIT 触发时机**：0→1 冷启动、`set-concept`、编写 `brief.md`、规划 `Iteration` 目标前阅读。先定问题与假设，再谈功能与界面。

---

## 一、风险分级与 ≤3 澄清门禁（Stakes Calibration & Clarify-First）

动笔写入 `ConceptSpace` 或 `brief.md` 之前，先判定本次项目的风险级别，匹配对应的严谨度：

| 级别 | 典型场景 | 文档与验证深度 |
|---|---|---|
| `prototype` | 概念验证、快速演示、实验性工具 | 轻量 `brief.md` + 核心假设清单 + 1 条主旅程；允许标注 `[ASSUMPTION]` 快进 |
| `internal` | 团队内部工具、运营工作台、效率插件 | 完整 JTBD + 领域实体/状态机 + 4 风险评估 + 明确 `Passable` 验收线 |
| `launch` | 面向外部用户的正式发布或 0→1 新产品 | 全套 OST + 6 风险（含伦理与 GTM）+ 3 档成功标准 + 反向指标 + 严守 `anti_goals` |

**≤3 澄清门禁（Clarify-First Gate）**：
- 检查 3 项核心信息是否齐全：**① 要解决的核心痛点/任务**、**② 目标用户所处情境**、**③ 可衡量的成功指标**。
- 若缺失且处于交互式对话，**停下并最多提出 3 个高杠杆澄清问题**；绝不用模型臆测覆盖人类的真实意图。
- 若必须异步推进，对所有未证实推断显式标注 `[ASSUMPTION]`，并调用 `genimages product thread <id> --add --target concept --kind question` 留痕待拍板。

---

## 二、问题空间纪律：机会解决方案树（OST）

严格隔离**问题空间（未满足的痛点与渴望）**与**方案空间（具体功能与界面）**，按 4 层展开：

1. **Outcome（1 个可衡量结果）**：本轮迭代要推动的单一核心行为变化（写入 `Iteration.goal_md`）。
2. **Opportunities（3–7 个用户原声机会）**：必须用用户视角的痛点/摩擦表达，**严禁把机会写成功能名**。
   - 错：「需要一个筛选侧边栏」
   - 对：「每天要从 80 条记录里人工翻出超时项，经常漏掉加急单」
   - 按机会分排序：`Opportunity Score = Importance × (1 − Satisfaction)`（高重要度 × 低满意度优先）。
3. **Solutions（每个高优机会 ≥2–3 个差异化方案）**：强迫横向对比，避免陷入第一直觉陷阱（写入 `ExplorationTopic`）。
4. **Cheap Test（最小行为验证）**：在投入高保真视觉或全量编码前，用最小成本验证最高风险假设。

---

## 三、6 段 JTBD 价值主张主干与 Job Stories

按**任务情境（Job）**而非人口统计学标签细分用户。将以下 6 段主干直接写入 `brief.md` 并同步至 `ConceptSpace` 字段：

```markdown
## 价值主张主干（JTBD Spine）
- **Who**（情境角色 → `concept.audience`）：在什么具体情境下、正在完成什么任务的人
- **Why**（核心驱动 → `concept.vision`）：为什么这件事现在必须被解决，不解决的代价是什么
- **What before**（现状摩擦）：用户当前如何凑合完成，卡点在哪里
- **How**（解决机制 → `concept.value_proposition`）：本产品通过什么核心机制消除卡点
- **What after**（可观测结果 → `Iteration.goal_md`）：使用后用户状态/效率发生什么可衡量变化
- **Alternatives**（现有替代品与边界 → `concept.anti_goals`）：相比竞品/手工方案，我们明确不做什么
```

**结构对齐规则**：`FeatureSpec` 必须直接交付 **How**，`Iteration.goal_md` 必须直接度量 **What after**；脱节的功能一律砍掉。

**Job Story 写法（写入 `FeatureSpec.summary`）**：
- 统一使用情境驱动格式，替代空泛的角色故事：
  > `When [触发情境], I want to [核心动机], so I can [可观测结果].`

---

## 四、4-Risk 假设分级与证伪思维（Assumption Mapping）

把未验证的判断从“事实”中剥离出来，按 4 类核心风险扫描（`launch` 级别追加 **Ethics 伦理** 与 **GTM 获客**）：

- **Value（价值风险）**：用户真的在乎并愿意为此切换习惯吗？
- **Usability（可用性风险）**：用户在没有说明书的情况下能独立完成吗？
- **Viability（商业/合规风险）**：是否符合成本、权限、法务与业务边界？
- **Feasibility（可行性风险）**：现有数据、延迟、端侧能力能否在预算内支撑？

**优先级矩阵**：计算 `Risk = (1 − Confidence) × Effort`，按 `Impact × Risk` 分流：
- **高影响 × 高风险** → `Experiment`（先证伪再写代码，挂到 `CollabThread(kind="question")`）
- **高影响 × 低风险** → `Build`（直接进入 MVP）
- **低影响 × 高风险** → `Reject`（写入 `anti_goals`）
- **低影响 × 低风险** → `Defer`（归入 `later`）

**证伪纪律（Falsify, Don't Validate）**：设计实验时目标是“尽快推翻最危险的假设”，而不是收集礼貌性好评。

---

## 五、3 档成功标准与反向指标（`Iteration.goal_md`）

每个活跃 `Iteration` 的 `goal_md` 必须包含**前置锁定的 3 档评分带**与**成对反向指标（Counter-Metric）**，防止刷主指标损害体验：

```markdown
## 迭代目标与评分带
- **核心结果（What after）**：<可观测用户行为指标>
- **Passable（发布底线）**：<低于此值禁止默认宣称成功>
- **Good（预期目标）**：<达成即视为本轮健康收敛>
- **Excellent（超预期）**：<验证强产品牵引力>
- **Counter-Metric（反向护栏）**：<如：误操作回退率 < 2%、任务耗时不增加、人工客服工单不上升>
```

---

## 六、阶段退出自检（Pass / Fail）

- [ ] 已明确 `prototype / internal / launch` 风险级别，关键未知项均标注 `[ASSUMPTION]` 而非伪装成事实。
- [ ] `brief.md` 完整覆盖 6 段 JTBD 主干，且 `ConceptSpace.anti_goals` 非空（满足 `LINT-013`）。
- [ ] 每个机会以用户痛点表述，未把解决方案混写成机会。
- [ ] 高影响高风险假设已列出最小证伪方式，并登记为待跟进问题。
- [ ] `Iteration.goal_md` 已在编码前锁定 `Passable / Good / Excellent` 三档线与反向指标。
