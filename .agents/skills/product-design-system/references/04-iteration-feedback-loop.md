# 04 · Iteration & Feedback Loop（证据纪律、反馈分诊与发布定级）

> **JIT 触发时机**：录入或分诊 `FeedbackItem`、执行 `promote_feedback`、运行 `verify` 门禁，以及每轮迭代复盘与发布定级时阅读。

---

## 一、证据与假设边界（Evidence-to-Hypothesis Discipline）

反馈闭环的核心是让下一轮设计建立在**真实证据**而非臆测之上：

1. **无证据即假设**：凡是未经 `evidence_refs`（运行时探针报告、视觉 Diff、用户实操录屏/访谈纪要、真实埋点）支撑的痛点或旅程推断，必须显式标注 `[HYPOTHESIS]`，严禁当作已证实缺陷直接改需求。
2. **观察到的行为 > 口头偏好**：当真实行为数据（任务完成率、误点率、放弃步、耗时）与用户口头评价或主观好感发生冲突时，**以观察到的行为为准**。
   - 例：用户口头说“想要更多高级筛选”，但实操中 80% 的人连默认列表里的核心按钮都没找到 → 根因在信息层级与可见性，而非缺少筛选器。
3. **记录现象而非直接写方案**：`FeedbackItem.body_md` 描述“在什么情境/哪一屏、发生了什么可观测现象、造成了什么后果”，把解决方案留给后续探索或规格阶段。

高信号 `FeedbackItem` 录入模板（`genimages product feedback <id> --add`）：
```markdown
- **观察情境**：<角色/入口/页面 route，如 /vault 首次空态>
- **可观测现象**：<具体卡点、误点或报错；若无实测证据则首行标注 [HYPOTHESIS]>
- **量化/行为影响**：<完成率下降、额外耗时或阻断的具体核心 Job>
- **证据引用（`evidence_refs`）**：<探针报告路径 / 截图 / 访谈记录>
```

---

## 二、严重度校准（Severity Calibration）

为 `FeedbackItem.severity` 定级时，使用 **`频次（Frequency）× 影响（Impact）× 持续性（Persistence）`** 综合判定，**绝不以评审者的个人情绪或单次吐槽音量定级**：

| `severity` | 判定标准 | 处理 SLA |
|---|---|---|
| `p0` | 阻断核心 MVP 旅程、导致数据丢失/状态损坏、违反 `BusinessRule(must)`、不可恢复死胡同 | 必须立即分诊并阻断发布，修复后复测验证 |
| `p1` | 高频路径上的显著摩擦、迫使用户绕路完成核心任务、数据屏缺失关键异常/空态 | 当前迭代优先解决或显式排期（不可静默搁置） |
| `p2` | 局部视觉打磨、低频边缘场景排版瑕疵、非阻断性微文案优化 | 归入下一轮迭代或顺手修补 |
| `insight` | 值得观察的用户行为模式、潜在新机会信号，但尚未构成当前版本的明确缺陷 | 沉淀观察，等待多条同类信号聚合后再决策 |

- 所有 `severity in ("p0", "p1")` 且 `status == "new"` 的条目会触发 `LINT-010`，迭代收口前必须全部完成分诊（`triaged` / `exploring` / `planned` / `wontfix`）。

---

## 三、先聚类机会，再转化反馈（Opportunity Grouping Before Promote）

**严禁把单个用户的响亮功能诉求直接 `promote_feedback --target feature --scope mvp`**。执行 `promote` 前遵循 3 步闭环：

1. **机会聚类（Group by Opportunity）**：浏览同模块或同 `target_ref` 下的多条 `FeedbackItem`，追问“它们共同指向哪个底层未满足机会或设计根因？”避免按表层症状打补丁。
2. **先查波及面（Impact First）**：转化前运行影响面查询，明确受牵连的实体、业务规则与页面：
   ```bash
   genimages product impact <project_id> --ref feedback:<fb_id> --dir <workspace-dir>
   ```
3. **路由决策（Topic vs. Feature）**：
   - **解法存在多种权衡或涉及交互范式变动** → 先升格为探索议题（`--target topic`），按 `02-scoping-tradeoffs.md` 展开 ≥2–3 个选项对比。
   - **边界清晰、无方案歧义的确定性缺陷或小幅补齐** → 直接升格为功能规格（`--target feature`），并绑定所属 `iteration_id` 与验收标准。
   - **不符合核心 Job 或触碰 `anti_goals`** → 标记 `status = "wontfix"` 并写清拒绝理由，不让噪声污染 MVP。

---

## 四、按前置评分带定级发布（Release Grading）

每轮 `Iteration` 结束前，先跑 `genimages product verify <project_id>`，再对照迭代开始前锁定在 `Iteration.goal_md` 中的 **3 档标准与反向指标** 逐项打分：

- **Excellent / Good**：达成或超出目标且反向护栏全绿 → 标记迭代 `shipped`，提炼可复用经验。
- **Passable**：达到发布底线且反向护栏未击穿 → 可发布，将未达 `Good` 的差距沉淀为下一轮 `FeedbackItem(severity="insight"|"p2")`。
- **低于 Passable（Below Floor）**：
  - **铁律：严禁在看到数据后事后调低 `Passable` 底线。**
  - 默认拦截发布并修复根因；若因外部窗口确需带病发布，必须通过 `genimages product decision <id> --add` 记录一条**显式风险承接决策（Accepted-Risk `DesignDecision`）**，写明未达标项、承接理由与止损/回补触发条件。

发布定级与风险承接模板（写入 `Iteration.goal_md` 复盘段或 `DesignDecision.rationale_md`）：
```markdown
## 迭代定级结论（Iteration Release Grade）
- **核心指标实测**：<实测值> vs 预设底线 <Passable> / 目标 <Good> / 卓越 <Excellent> → **评级**：<Excellent|Good|Passable|Below Floor>
- **反向护栏核验**：<Counter-Metric 实测值与是否通过>
- **结构与运行门禁**：`genimages product verify`（`LINT-001..016` 0 error，探针/视觉 Diff 状态）
- **风险承接（仅 Below Floor 放行时必填）**：
  - 未达标项与业务影响：<具体缺口>
  - 放行理由与时间盒：<为何不能阻断>
  - 回补/止损触发条件：<达到何种阈值必须立即回滚或下轮 P0 修复>
```

**迭代收口命令序列**：
```bash
genimages product verify <project_id> --dir <workspace-dir>
genimages product iteration <project_id> --update <iter_id> --status shipped --dir <workspace-dir>
```

---

## 五、阶段退出自检（Pass / Fail）

- [ ] 所有未附 `evidence_refs` 的问题推断均已标注 `[HYPOTHESIS]`，未将口头偏好凌驾于实测行为之上。
- [ ] `LINT-010` 清零：不存在未分诊的 `p0` / `p1` 新反馈。
- [ ] 每条 `promote_feedback` 均经过根因聚类与 `impact` 核查，未盲目把单条功能许愿塞进 `mvp`。
- [ ] 已对照前置 `Passable / Good / Excellent` 评分带与反向指标完成发布定级，无事后降档行为。
- [ ] 若低于 `Passable` 仍放行，已持久化对应的风险承接 `DesignDecision`。
