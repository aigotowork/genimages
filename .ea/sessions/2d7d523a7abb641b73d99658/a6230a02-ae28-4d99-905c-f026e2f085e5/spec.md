# V3.1 产品中心化与并列多工作台重构 — 设计规范（SSOT · Round 2）

> 会话：`a6230a02-ae28-4d99-905c-f026e2f085e5` · 轮次：Round 2（收口 Round 1 盲审 1 P0 + 11 P1 + 9 P2）  
> 顶层依据：`.pm/PLATFORM-NORTH-STAR.md` · `ADR-015`  
> 基线检查点：Git commit `245c3f4`

---

## 一、Round 2 根因收口目标

基于 Round 1 独立盲评（UX 视觉走查 + 技术架构 Diff 审计），本轮从**领域模型、契约安全、Agent 发现面、以及核心 UX 细节**彻底消除全部 21 项缺陷：

1. **安全与契约刚性（P0 #1, P1 #5, P1 #6）**：
   - `ExternalReference.validate()` 强制校验 `url` 为 `http`/`https`（`image_url` 允许 `http`/`https` 或本地 `/files/`、`/thumb/`），前端渲染 `<a href>` 前统一经 `safeHref()` 兜底，彻底杜绝存储型 XSS。
   - `WireframeBlock.from_dict()`、`ExternalReference.from_dict()`、`ProductBrief.from_dict()` 取消静默吞错/静默丢弃，交由 `validate()` 抛出 `ValueError`（HTTP 400）。
   - 将 `brief: ProductBrief | None = None` 提升为 `GroupDesignBundle` 一等字段（兼容读取旧 `prd.brief`），`save_brief()` 不再在无 PRD 时伪造空 `ProductPRD(screens=[])`。
2. **分层解耦与状态一致性（P1 #3, P1 #4, P2 #15, P2 #16）**：
   - 抽离 `src/genimages/suite/walkthrough.py` 作为独立领域服务，`workspace_graph.py` 与 `walkthrough_routes.py` 均单向依赖它；并从 probe JSON 中提取可操作的 `advisory_groups` / `top_advisories`（按规则聚合 + 样本列表）供界面直接分诊。
   - `build_product_workspace()` 默认初始化 `ReferenceStore(wstore.root_dir)`，确保 `POST .../revisions`、`POST .../adopt` 与 CLI `product status` 永不丢失 `references`。
   - `walkthrough.py` 对同名项目目录自动去重 `project_id`；`server.py:do_DELETE` 补齐通用 `Exception` → 500 JSON 兜底。
3. **Agent 完整可发现性与 CLI/Schema 对等（P1 #2, P2 #17）**：
   - `GET /api` 注册全部 V3 端点；`SCHEMA_CATALOG` 注册 `brief`、`wireframe`、`references` 三个机器可读 Schema。
   - 扩展 CLI：`genimages product set-brief`、`genimages product set-wireframe`、`genimages references list|add|remove`。
   - 清理 `contracts/__init__.py` `__all__` 遗漏、移除未使用 `SLUG_RE`、同步 TS `PrdScreenSpec`/`ProductPRD`/`GroupDesignBundle` 类型、清除 `Topbar.tsx`/`uiStore.ts` 遗留 `product-workspace` 死分支。
4. **盲评 UX 与交互精细打磨（P1 #7–#12, P2 #13–#14, #18–#21）**：
   - **线框结构保真（P1 #10）**：`derive_default_wireframe()` 若 `key_blocks` 已含导航块则不重复添加 `Top Navigation`，识别三栏布局（`left` + `center` + `right` → `span 3/6/3`）并让播放器波形/页脚对齐；同时为 Songkeep 4 屏落盘精确编排的 `wireframe_blocks`。
   - **移动端画板墙单列排布（P1 #11, P2 #19）**：`< sm` 窄屏下桌面端与移动端画板采用垂直单列全宽堆叠，消除 165px 挤压与下方大片死白；收敛移动端顶栏高度与标题换行对齐。
   - **体验验证与走查内联分诊（P1 #12, P2 #14）**：统一 `VerificationStage` 与 `WalkthroughWorkbenchView` 的 4 项 KPI 文案（`阻断缺陷 (P0/P1)`、`建议项 (P2)`、`布局偏移 (CLS)`、`边界压力`），非零硬缺陷显示危险红色，并在下方直接展示按规则聚合的可展开 P2 建议列表。
   - **表单与审稿台状态完备（P1 #7, #8, #9, P2 #13, #18, #20, #21）**：
     - `StoryFlowStage`：切组重置 `editing`；画像 `goals`/`pain_points` 用原始文本草稿编辑、保存时解析；补齐 `context` 与 `pain_points` 展示与编辑。
     - `ScreenStudioModal`：切屏/切槽自动回退不支持的 `stageMode`；`BLOCK_KINDS` 补全 `'list'`；线框编辑补「取消」按钮；无效 `transitions_to` 置灰防误关；对比标签贴合画板宽度。
     - `LibraryWorkbenchView`：去除 `'Gift-Music-4K'` 硬编码，补 `image_url` 输入与图片预览/域名徽标，删除动作加 `try/catch` + toast，修复组件配方计数显示。
     - `SystemAssetsStage`：素材卡片统一 `aspect-[4/3]` 框架与底部标题对齐。
     - `uiStore.setWorkbench()` 同步更新 URL `?workbench=` 并清除残留 `?view=canvas`。

---

## 二、Round 2 模块划分（Disjoint Write Scopes）

| 模块 | 独占可写路径 | 核心交付 |
|---|---|---|
| **R2-B1 · 后端契约与领域服务** | `src/genimages/contracts/product_workbench.py`<br>`src/genimages/contracts/design_system.py`<br>`src/genimages/contracts/schemas.py`<br>`src/genimages/contracts/__init__.py`<br>`src/genimages/storage/design_store.py`<br>`src/genimages/suite/walkthrough.py`<br>`src/genimages/suite/workspace_graph.py` | URL XSS 协议校验、严格 `from_dict`、`GroupDesignBundle.brief` 一等化、三栏线框派生、`suite/walkthrough.py` 抽离 + P2 建议聚合、V3 JSON Schemas |
| **R2-B2 · 后端路由、CLI 与回归测试** | `src/genimages/gallery/routes/design_routes.py`<br>`src/genimages/gallery/routes/walkthrough_routes.py`<br>`src/genimages/gallery/server.py`<br>`src/genimages/cli_commands/product_cmds.py`<br>`src/genimages/cli_commands/reference_cmds.py`<br>`src/genimages/cli.py`<br>`tests/test_v3_product_workbench.py` | `GET /api` 端点注册、`do_DELETE` 500 兜底、`product set-brief/set-wireframe`、`references list/add/remove`、XSS/strict/brief/walkthrough 全量单测 |
| **R2-F1 · 前端基础层与壳体清理** | `web/src/shared/api/types.ts`<br>`web/src/shared/utils/safeHref.ts`<br>`web/src/shared/store/uiStore.ts`<br>`web/src/features/topbar/Topbar.tsx` | `safeHref` 防 XSS、URL 深链同步、TS 契约同步、死分支清理 |
| **R2-F2 · 产品设计工作台精细打磨** | `web/src/features/product-workspace/ArtboardWall.tsx`<br>`web/src/features/product-workspace/StoryFlowStage.tsx`<br>`web/src/features/product-workspace/ScreenStudioModal.tsx`<br>`web/src/features/product-workspace/SystemAssetsStage.tsx`<br>`web/src/features/product-workspace/VerificationStage.tsx`<br>`web/src/features/product-workspace/ProductWorkspaceView.tsx` | 移动端单列画板墙、画像草稿编辑、审稿台状态归位与取消、`SystemAssets` 统一画幅、内联 P2 分诊列表 |
| **R2-F3 · 参考组件台 & 体验走查台** | `web/src/features/library-workbench/LibraryWorkbenchView.tsx`<br>`web/src/features/walkthrough-workbench/WalkthroughWorkbenchView.tsx` | 去硬编码、补 `image_url` 输入与预览、删除异常处理、统一 KPI 与内联 P2 分诊 |

---

## 三、Round 2 验收标准

1. `.venv/bin/pytest -q` 全绿（新增 XSS 拒绝、严格校验、无 PRD 存 brief、CLI `product set-brief/set-wireframe`、`references add/list/remove`、`GET /api` 发现性回归测试）。
2. `web/` 下 `pnpm format && pnpm lint && pnpm typecheck && pnpm test && pnpm build` 全部 0 错。
3. `ux.py probe http://192.168.10.10:8765/ --live --stress --viewports 1440x900,390x844` 实现 `hard_defect_count: 0`。
4. 定向盲审复验（Targeted Re-Audit）：确认全部 Round 1 的 1 P0 + 11 P1 清零，实机截图核验线框三栏结构、移动端单列画板墙、内联 P2 分诊列表及安全链接。
