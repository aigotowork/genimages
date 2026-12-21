# M14 规格书：Agent-First 确定性协作底座与 Studio 可视化工作台升级

## 1. 核心理念与架构边界（ADR-007）

- **平台（`genimages` + `ui-ux-walkthrough`）= 确定性计算引擎 + 单一事实源（SSOT）+ 人类决策工作台**。严禁在平台内部内置 `vision-llm` 推理运行时或维护内部 Agent 对象。
- **外部 Agent = 智能操作者**：利用自身原生多模态看图、产品理解与美学推理能力，通过 **Pull（发现待办）→ Inspect/Think（原生看图推理）→ Push（校验写回）** 协议与平台协作。
- **Skill = 方法论与操作纪律**：指导外部 Agent 何时拉取队列、如何看图写回 `agent-reviewed` 解读、如何按覆盖缺口探索、如何采集外部设计灵感入库。

## 2. 核心旅程与价值锚点

| 角色 | 核心旅程 | 验收锚点 |
|---|---|---|
| **协作 Agent · 视觉打标** | `genimages annotate pending` 拉取仍停留在 `auto-pixel` 的产物清单与图片路径 → 原生看图理解 → `genimages annotate set --json @batch.json` 批量写回 `agent-reviewed` 解读 | 100% 无状态确定性接口；自动命名空间归一 + 同义词折叠；`human-edited` 不可被低优先级覆盖；同步刷新 SQLite FTS5 索引 |
| **协作 Agent · 缺口驱动探索** | `genimages catalog gaps` 发现空缺 4K 标本的风格家族与稀疏「家族 × 场景」格 → 按推荐动作发起 4K 探索并晋升 | 精准输出 `families_without_specimen`、`matrix`（家族 × 场景）与 `recommended_actions` |
| **协作 Agent · 外部灵感采集** | 外部 Agent 看图提炼 5 维语法与 5 轴标签 → `genimages catalog ingest <image> --json @spec.json --global` 确定性入库 | 自动复制/生成缩略图至 `cards/`、提取客观像素色板、校验 5 轴词表与查重、默认锁定 `allow_as_explore_ref=False` |
| **人类用户 · 图谱缺口审视** | 打开 Studio「美学图谱 → 覆盖矩阵 (Coverage)」一眼识别空缺标本的家族、稀疏场景交叉格与待审阅产物数 | 0 噪音高密度矩阵，支持按家族/场景筛选与快速定位 |
| **人类用户 · 可视化区域契约画框** | 在 `VisualRoleModal` 绑定 `baseline` 时，直接在预览图上拖拽画出归一化 `[x, y, w, h]` 区域框并选 `kind` | 画框与文本框双向同步，支持增删改与键盘无障碍回退，彻底告别手工估算坐标 |

## 3. 契约定义（Contracts）

### 3.1 `annotate pending` / `GET /api/assets/pending`
- 参数：`--group`、`--max-source auto-pixel|vision-llm`（默认 `auto-pixel`）、`--limit`（默认 30）、`--dir`
- 返回：`{ total_pending, returned, max_source, known_namespaces, items: [{ run_id, artifact_id, group, mode, label, title, width, height, path, abs_path, current_source, visual_summary, tags, palette }] }`

### 3.2 `annotate set` / `POST /api/assets/annotations/batch`
- 输入（单条或批量列表）：`[{ run_id, artifact_id, visual_summary?, tags?, add_tags?, remove_tags?, facets?, reuse_hints?, source? (default agent-reviewed), model_or_actor?, force? }]`
- 行为：按 `run_id` 分组加载 `manifest.json`，逐条校验 `AnnotationProvenance` 优先级，保护 `human-edited`（除非 `force=true`），原子写回 `manifest.json` 并调用 `AssetIndex.upsert_run()`。
- 返回：`{ updated, skipped_protected, errors: [...] }`

### 3.3 `catalog gaps` / `GET /api/catalog/gaps`
- 返回：`{ summary: { total_families, families_with_specimen, families_without_specimen_count, total_worlds, pending_review_artifacts }, scenes: [...], families_without_specimen: [{ id, name, lineage, world_count }], matrix: [{ family_id, family_name, lineage, has_specimen, hero_specimen_url, world_count, cells: { [scene]: { count, world_ids } } }], recommended_actions: [...] }`

### 3.4 `catalog ingest` / `POST /api/catalog/ingest`
- 输入：`image_path` + 结构化 spec（`id`, `name`, `form`, `modes`, `family_id`, `scene_domain`, `grammar`, `facets`, `tokens`, `tags`, `spark`, `scope=global|local`）
- 行为：校验图片存在 → 生成/复制 WebP/PNG 标本至 `cards/<id><ext>` → `extract_observed_palette()` 提取像素色板（缺省填充 `tokens.colors`）→ 校验 `ConceptWorld`（防平庸/防抄袭）→ 强制 `specimens.allow_as_explore_ref = False` → 写入 `worlds.json` 并返回 `{ world, saved_to, similar_worlds, observed_palette }`。

## 4. 模块划分与写权限边界（Disjoint Modules）

| 模块 | 独占可写路径 | 依赖契约 |
|---|---|---|
| **M14-Backend（核心引擎 + CLI + REST API + 测试）** | `src/genimages/annotation/annotator.py`, `src/genimages/catalog/families.py`, `src/genimages/catalog/store.py`, `src/genimages/cli.py`, `src/genimages/gallery/server.py`, `tests/test_m14_agent_primitives.py` | `contracts/annotation.py`, `contracts/design_system.py`, `storage/asset_index.py` |
| **M14-Frontend（Studio 覆盖矩阵 + 区域画框）** | `web/src/shared/api/types.ts`, `web/src/shared/api/queries.ts`, `web/src/features/style-atlas/CoverageMatrixView.tsx`, `web/src/features/style-atlas/StyleAtlasView.tsx`, `web/src/features/design-system/RegionBoxEditor.tsx`, `web/src/features/design-system/VisualRoleModal.tsx`, `web/src/features/design-system/model.test.ts` | REST `/api/catalog/gaps`, `/api/assets/pending`, `VisualRegion` |
| **M14-Docs & Skill** | `/home/long/.config/opencode/skills/visual-direction-studio/SKILL.md`, `.pm/decisions/ADR-007-agent-first-deterministic-platform.md`, `.pm/tasks.md`, `.pm/roadmap.md`, `.pm/journal.md` | CLI 契约与 `genimages schema` |
