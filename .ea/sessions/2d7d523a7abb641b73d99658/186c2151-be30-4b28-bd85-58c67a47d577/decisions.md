# M19 架构决策记录（Decisions）

## D-1：结构化 `ArtifactReview` / `RunReview` 与旧 `review_status` 双向同步
- **决策**：在 `ArtifactRecord` 和 `RunManifest` 新增可选 `review` 字段，持久化于 `manifest.json`（SSOT）。当设置 `review.decision` 时自动映射同步 `review_status`（`adopt -> approved`, `reject -> rejected`, `revise -> pending`），反之旧接口修改 `review_status` 也不破坏历史数据。
- **理由**：零迁移成本，所有既有筛选（`runs --status approved`、画廊顶部通过/驳回筛选）立即生效。

## D-2：定点批注同时支持点选（`point`）与框选（`bbox`），复制包同时输出归一化与像素坐标
- **决策**：`PinnedComment` 允许 `bbox`（拖拽区域）、`point`（单点落针）或两者皆空（整图评论）。Copy-for-Agent 反馈包对每条空间批注同时输出归一化坐标（`0..1`）和换算后的真实像素坐标（基于 `width x height`）。
- **理由**：人类在大图上点一下就能快速批注，遇到局部区块也能拖框；Agent 无论是读图定位还是传给 `comp crop --bbox`，都能零换算直接使用。

## D-3：胜率驱动抽签采用「贝叶斯平滑 + 强制野卡槽」防审美茧房
- **决策**：`catalog roll` 在 `grounded`/`wide-spectrum` 中用贝叶斯平滑胜率 `(wins + 1) / (wins + rejects + 2)` + 均分微调权重（限幅 `[-0.6, +0.6]`），但当 `challenger_count >= 1` 时，最后一个挑战者位固定为**野卡槽（`wildcard`，权重置 0，纯按 5 轴最大分散与低使用度抽取）**；`moonshot` 寄存器全程禁用胜率偏置。
- **理由**：既能快速避开用户连续驳回的平庸套路、放大高胜率美学基因，又从数学上保证永远有新鲜跨界方向进入视野，绝不退化成审美回音壁。
