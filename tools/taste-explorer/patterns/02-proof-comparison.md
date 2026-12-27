# 模式分类 02：对比与证明（`proof-comparison`）

> **核心使命**：30 秒讲清“已有现有方案为什么还需要本产品”，并用可验证的真实前后证据证明它能把问题闭环。严守 `Claim > Contrast > Example`。

| 模式 ID | 适用场景（Best For） | 禁用条件（Avoid When） | 静态兜底 | 状态 |
|---|---|---|---|---|
| `status-quo-vs-discovery-matrix` | 同任务左右对照“传统方案结论 vs 本方案发现”，支持切换 2–3 类高频盲区 | 贬低对手造稻草人；只放单一案例导致案例吞掉主张 | 默认选中代表性场景，静态态完整呈现左右对照结论 | `verified` |
| `paired-before-after-specimen` | 用仓内可重放示例并排展示修复前（含热区标注）与修复后实拍双联 | 用 AI 生成图或假线框冒充真实截图；肉眼看不出前后差异 | 无需拖滑块，默认同屏露出 Before 与 After 两张实拍图 | `verified` |
| `collapsible-machine-evidence` | 主视口放人话诊断单，底层 YAML/JSON 与校验命令收进原生 `<details>` 抽屉 | 把核心产品主张也藏进抽屉；抽屉里放无法通过校验的伪代码 | 原生 HTML `<details>/<summary>`，禁用 JS 也可展开阅读 | `verified` |

### 关键反平庸红线
- **严禁把对比区做成单图误触教学玩具**（案例一旦不能替换，说明案例已吞掉主张）。
- **官网证据与仓库最小示例必须共用同一可重放真源**，拒绝“官网吹一套、仓内示例另一套”。
- **严禁把 Before/After 藏在必须拖动滑块才能看见另一半的遮罩里**。

完整字段见 [catalog.json](catalog.json)。
