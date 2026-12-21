# Round 1 架构与产品决策记录

## D1 · 顶层工作台数量：4 个真实并列工作台（零空壳占位）
- **候选方案**：
  - A：5 个顶层工作台（产品设计 / 视觉与素材 / 组件台 / 参考库 / 体验走查），其中组件台和参考库先做骨架占位。
  - B：4 个 100% 真数据驱动的并列工作台（**产品设计** / **视觉与素材** / **参考与组件** / **体验走查**），在契约层把 `external_ref` 与 `live_component` 独立建模，UI 上合并在「参考与组件」工作台内以双分区呈现，待组件沙盒成熟后再独立拆出。
- **决策**：采用 **B**。绝不在主导航放“敬请期待”空壳；同时领域契约（`RepresentationKind`、`ResourceRef`、`ExternalReference`、`CodeRecipe`）保持完全正交解耦。

## D2 · 默认落地工作台：进入 Studio 默认打开「产品设计工作台」
- **原因**：按 `.pm/PLATFORM-NORTH-STAR.md` 第一性原理，平台以产品设计为圆心。默认落入「产品设计工作台」（并自动聚焦已建蓝图的产品 `Gift-Music-4K` / Songkeep），用户切到「视觉与素材」即可无缝使用原有的画廊、无限画布与美学图谱。
- **URL 兼容**：保留 `?view=canvas`、`?run=...` 自动切入「视觉与素材」工作台并打开目标视图，避免破坏既有深链。

## D3 · 线框（Wireframe）表示法：结构化块模型 + 自动派生
- **决策**：在 `PrdScreenSpec` 上新增可选 `wireframe_blocks: list[WireframeBlock]`，未手工配置时根据 `key_blocks` 与 `role` 确定性自动派生结构化线框，并在前端以高审美建筑线框图（SVG/HTML 块级骨架）渲染。既支持“先画线框再出视觉稿”，也让已有产品即刻具备 `线框 ↔ 4K 视觉稿` 双态对照。

## D4 · 体验走查工作台融合方式：原生数据聚合 + UX Atlas 直达
- **决策**：保持 `ui-ux-walkthrough` 的 CLI 与独立服务（`8770`）零侵入，在 `genimages` 后端新增只读聚合路由 `GET /api/walkthrough/overview`，扫描本地及已关联产品目录（如 `products/songkeep`）下的 `.pm/experiments/*-probe.json`、`*-visual-diff.json` 和 `ux-scene-graph.yaml`，在 Studio「体验走查」工作台和「产品设计台 → 体验验证」中原生渲染核心指标，同时提供一键打开完整 UX Atlas 的入口。

## D5 · 替换 `SlotRevisionDrawer` 为沉浸式 `ScreenStudioModal`
- **决策**：废弃窄侧边抽屉（`SlotRevisionDrawer`），改为全视野沉浸式单屏审稿台（`ScreenStudioModal`）：70% 主舞台支持 `高保真 / v1-v2 滑块对比 / 线框 / 图上定点批注` 四态切换，30% 右侧上下文栏聚合本屏意图、本屏专属素材与版本链，真正实现“围绕当前屏做决策”。

## D6 · Round 2：`ProductBrief` 提升为 `GroupDesignBundle` 一等字段
- **背景**：Round 1 审计发现 `save_brief()` 在无 PRD 时自动创建空 `ProductPRD(screens=[])`，破坏了 `prd lint` 与新产品引导空态。
- **决策**：将 `brief: ProductBrief | None = None` 挂载到 `GroupDesignBundle` 顶层，与 `prd` 正交存储（兼容读取历史 `prd.brief`）。产品在尚未起草 PRD 屏矩阵前即可独立记录愿景、受众与画像。

## D7 · Round 2：抽离 `suite/walkthrough.py` 并在摘要中聚合 P2 建议
- **背景**：`workspace_graph.py` 反向导入 HTTP 路由层 `walkthrough_routes.py`，且前端验证/走查页仅有 4 张 KPI 卡片、看不到 P2 建议具体内容。
- **决策**：下沉为 `src/genimages/suite/walkthrough.py` 领域服务，自动按 `rule` 聚合 probe 的 `advisory` 列表并返回前 30 条样本，供产品工作台「体验验证」和顶层「体验走查」工作台内联分诊。

