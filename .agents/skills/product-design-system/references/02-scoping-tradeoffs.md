# 02 · Scoping & Trade-offs（方案探索、范围裁剪与业务不变量）

> **JIT 触发时机**：创建/更新 `ExplorationTopic`、`FeatureSpec`、`BusinessRule`，或提交涉及范围变动的 `ChangeSet` 前阅读。

---

## 一、多方案探索门禁（Multi-Option Exploration Gate）

严禁把第一个想到的方案直接落盘为最终规格。每条处于 `exploring` 或 `decided` 状态的 `ExplorationTopic` 必须包含 **≥2–3 个真正互斥的 `ExplorationOption`**（`LINT-011`）：

- **互斥而非微调**：选项之间应在核心机制、交互范式或数据归属上有实质差异，而不是“按钮放左 vs 按钮放右”。
- **每个 `ExplorationOption` 必须写清 4 要素**（写入 `pros` / `cons` / `rationale_md`）：
  1. **Optimizing For**：该方案最优先优化什么（如首屏速度、批量效率、零学习成本）。
  2. **Sacrificing**：明确牺牲了什么。
  3. **Risk of Inaction**：如果不做任何改动，6–12 个月后会发生什么后果。
  4. **Win Condition for Rejected Option**：在 `explore --decide` 的 `rationale_md` 中写明**“如果条件 X 成立，则应改选被否决的方案 B”**，为后续演进保留清晰切换阈值。

最小高信号 `ExplorationTopic` 决策记录模板（写入 `rationale_md`）：
```markdown
### 方案对比与反转条件
- **Option A（入选）**：Optimizing for <核心维度>；Sacrificing <代价>。
- **Option B（否决）**：Optimizing for <核心维度>；**反转条件**：当 <可观测阈值> 成立时切回方案 B。
- **不作为风险（6–12 月）**：<持续恶化的具体业务或体验后果>。
```

---

## 二、胃口设定与兔子洞排雷（Appetite & Rabbit-Hole De-Risking）

在进入高保真视觉或编码之前，先定**胃口（Appetite）**——即愿意为该问题投入的最大复杂度与周期预算，并据此反向塑造方案边界：

1. **先见终局（See the End from the Beginning）**：先用粗粒度实体与页面流跑通端到端闭环，再细化单屏细节。
2. **提前扫除兔子洞**：识别最容易引发返工的隐蔽风险，并在 `DomainArchitecture` 中优先建模：
   - 实体所有权与级联删除边界（`DomainEntity.relations`）
   - 不可逆状态流转与非法状态拦截（`EntityStateMachine`）
   - 外部依赖延迟、权限边界、大数据集分页/搜索策略
3. **不微操视觉实现**：规格层锁定用户意图、数据结构与状态边界，把视觉表现留给视觉与实现阶段发挥。

---

## 三、狠心砍范围（Ruthless Scope Cutting）

### 1. Three Key Features 原则
- MVP 靠 **≤3 个做到极致的核心能力**赢下用户，而不是靠 15 个平庸功能堆砌。
- 采用**洋葱分层（Onion-Peeling）**：默认表层只暴露 80% 高频动作，进阶能力收敛到次级入口，绝不污染首屏。

### 2. “And” 垂直切分测试
- 审查每条 `FeatureSpec.title` 与 `summary`：只要出现用 **“和 / 与 / and”** 连接两个可独立交付的用户价值，**立即拆分为两条独立的 `FeatureSpec`**，每条独立定 `scope` 与 `acceptance_criteria`。

### 3. 四档范围分区与晋升触发器
- `mvp`（本轮必做）：必须映射到 ≥1 个 `ScreenNode`（`LINT-005`）且有 ≥1 条可观测 `acceptance_criteria`（`LINT-009`）。
- `v2` / `later`（暂缓）：**必须注明晋升触发条件**（如「当单用户记录数 > 200 条时启动全文搜索」），拒绝模糊的“以后再说”。
- `out`（明确不做）：同步摘要写入 `ConceptSpace.anti_goals`（满足 `LINT-013`），阻断范围蔓延。

### 4. 存量产品改造四象限（Existing Products）
当项目不是 0→1 而是改造既有产品时，在 `brief.md` 或 `ChangeSet.rationale_md` 显式列出：
- **Stays（保持不变）** / **Changes（行为变更）** / **Added（新增能力）** / **Must Not Change（绝对禁止破坏的兼容契约与高频肌肉记忆）**。

---

## 四、二元 EARS 不变量 vs 连续指标（`BusinessRule`）

`BusinessRule`（`severity: must | should`）只写**非黑即白、可机械判定的系统不变量**，严禁把连续型业务指标（如“次日留存 ≥ 35%”）写成业务规则。

统一采用 **EARS 句式** 编写 `rule_md`：
- **通用不变量**：`The <实体/系统> shall <始终成立的条件>.`
- **事件触发**：`WHEN <触发动作>, the <系统> shall <确定性结果>.`
- **异常防护**：`IF <非预期条件>, THEN the <系统> shall <兜底保护行为>.`

示例：`IF 待删除集合包含已发布条目, THEN 系统必须拦截直接删除并要求用户二次确认或先归档。`

**区分自查表**：

| 写法 | 归属字段 | 判定方式 |
|---|---|---|
| 「未保存草稿离开页面前必须弹窗确认」 | `BusinessRule` (`must`) | 二元 Pass / Fail，可用探针或单测验证 |
| 「核心任务 30 秒内完成率 ≥ 80%」 | `Iteration.goal_md` | 连续分布指标，按三档线评估 |

---

## 五、规格评审协议（Spec Review Protocol）

审阅自己或他人起草的 `FeatureSpec` / `ChangeSet` 时，严格按两步输出：
1. **先查缺口（Gaps First）**：未覆盖的异常分支、断裂的实体关系、缺少验收标准的 MVP 功能、未排雷的兔子洞。
2. **再做裁剪（Cuts Second）**：删掉对核心 Job 无贡献的功能、合并冗余步骤、把非必要项降级到 `later`。
3. **质感回校（Qualitative Feel Reconciliation）**：结构化拆解完成后，回读 `brief.md` 的愿景与情感基调，确认冷硬的规则列表没有把产品原有的灵魂、温度或标志性体验洗掉。

---

## 六、阶段退出自检（Pass / Fail）

- [ ] 所有 `exploring` / `decided` 议题均具备 ≥2 个互斥方案，且已写明被拒方案的反转条件（`LINT-011`）。
- [ ] MVP 聚焦在 ≤3 项核心能力，无用“and”硬塞在一起的臃肿 `FeatureSpec`。
- [ ] `ConceptSpace.anti_goals` 非空（`LINT-013`），`later` 功能均有明确晋升触发条件。
- [ ] 所有 `BusinessRule` 均为二元可测的 EARS 不变量，未混入连续型指标。
- [ ] 已执行 `genimages product impact` 确认改动波及面，且 `genimages product lint` 0 error。
