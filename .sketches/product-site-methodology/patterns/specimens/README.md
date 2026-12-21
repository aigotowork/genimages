# 标杆解剖库（Deconstructed Specimens）

> **用途**：沉淀业界顶级官网与内部高分官网的**局部切片解剖**，为 Stage 3（视觉与证据导演）提供可对齐的审美与结构锚点，同时杜绝盲目照抄品牌皮囊（Cargo-Cult）。

---

## 录入协议（URL Teardown Pipeline）

当你发现一个值得学习的外部官网（或某个极佳的首屏/对比/动效板块）时，按以下 4 步录入：

1. **双视口实拍切片**：使用 Playwright 在 `1440×900` 与 `390×844` 截取目标板块的默认静态帧 + 关键交互帧，存入 `specimens/assets/<slug>/`。
2. **剥离皮囊，提取基因**：由独立解剖 Agent 填写 [teardown-template.md](teardown-template.md)，强制区分「属于原品牌的皮囊（禁抄）」与「可跨品牌迁移的骨架/节奏基因（可学）」。
3. **标注 `allow_as_explore_ref`**：默认为 `false`（发散探索期只读抽象基因与尺寸节奏，不直接把原图喂给下游防止骨架绑架）。
4. **回链模式库**：若提炼出可复用模式，在 `patterns/catalog.json` 中新增 `candidate` 条目并将本解剖卡写入 `specimens` 字段。

---

## 命名与存放规范

- 解剖卡：`specimens/<slug>.md`（如 `linear-hero-depth.md`、`stripe-code-proof.md`、`ui-ux-walkthrough-r5-static-atlas.md`）
- 切片图：`specimens/assets/<slug>/<1440|390>-<state>.png`
- 反面标本：`specimens/anti-<slug>.md`（记录盲审中确认会伤害理解的典型反例，供全流程避坑）
