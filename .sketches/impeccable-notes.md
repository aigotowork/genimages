# Impeccable 源码阅读笔记

版本：`ba1ff6f68a9f5ac8b0ef3275214765a0ec41a83f`。以下是源码机制分析，未跑模型效果对照实验。优先读 `skill/reference/`，各宿主隐藏目录有分发副本。

## 图像在什么时候起作用？

| 环节 | 图像来源与用途 | 入口 |
|---|---|---|
| 既有 UI 审查 | 实际页面、项目截图或回归基准，判断当前产品的问题。没有要求先找一张优秀网站对照。 | [critique](impeccable/skill/reference/critique.md)、[audit](impeccable/skill/reference/audit.md) |
| 新视觉方向 | 在线目录提供候选视觉体系，包括版式、材料、控件与响应规则。已有设计体系时优先沿用。 | [方向选择](impeccable/skill/reference/new-work-world.md)、[既有体系](impeccable/skill/reference/new-work.md) |
| 出设计稿 | 可用设计体系参考图或现有截图锁定风格；生成三个不同构图，保留提示词和选择。适用于选择先出图的展示页。 | [visualize](impeccable/skill/reference/visualize.md) |
| 还原与复验 | 将选中稿分区，测量字形与位置，按裁剪图重制无字素材，生成 CSS 变量，先比首屏再检查响应式。 | [构建阶段](impeccable/skill/reference/new-work-comp.md)、[Rust 检查](impeccable/crates/comp/src/hero.rs) |

README 的[前](impeccable/docs/images/readme-without.webp) / [后](impeccable/docs/images/readme-with.webp)是展示案例，不能据此计算平均提升。

## 最值得迁移的机制

1. **先做独立判断，再合并机器证据。** 设计审查读产品背景、认知负担、用户画像和十条可用性启发式；检测通道检查代码和渲染页面。隔离能减少规则提示对第一印象的干扰。与 walkthrough 的 Clean-Room 不同，Impeccable 设计审查允许读源码。见 [critique](impeccable/skill/reference/critique.md) 和 [rubric](impeccable/skill/reference/critique-rubric.md)。
2. **规则提供替代动作。** [注册表](impeccable/crates/foundation/src/registry.rs)把规则 ID、类别、严重度、设计指南关联起来。例如圆角盒单侧色条可改为整体边框、底色或前置图标。具体采用哪种仍取决于信息层级。
3. **分清证据范围。** [README](impeccable/README.md) 区分源码模式扫描和渲染检查。对比度、实际字号需要渲染证据。评分只计适用项；复测必须显示分母变化。
4. **视觉偏差可定位。** `hero.rs` 中 `text_region_check`、`invented_ink`、`plate_clip_check` 分别定位文字区域差异、多出的视觉内容、素材裁切。仅在有认可基准且视口一致时用它评价还原度，不能拿像素一致代替可用性。

## 建议实验

固定模型、页面、任务和双视口，对比普通审查、加入独立检测、再加入批准稿分区测量三组。盲评有效发现数、误报、修复后复现率、耗时。对高频工具加测连续操作成本；对官网单独记录首屏产品识别和安装入口发现率。
