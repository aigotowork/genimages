# M13 规格：风格家族树 × 产物事后视觉解读 × 无限命名空间 Tag × 可持续检索体系（SSOT）

## 1. 产品目标与价值锚点

让 `genimages` 从「生成后即沉睡的文件目录」升级为**越用越厚、可检索、可组合、可持续演进的视觉知识图谱平台**。

### 核心价值锚点

1. **A1 · 家族 → 场景层次清晰**：顶层维护系统性基础设计风格家族（`StyleFamily`：不变的母系材质、排印、色彩与反模式基因），其下挂载任意多个细分场景参考（`ConceptWorld` / `SceneVariant`），一眼看清每个家族覆盖了哪些业务场景、哪里稀疏。
2. **A2 · 意图与事实分离（Prompt ≠ 成图）**：每张生成的产物（`ArtifactRecord`）均具备独立的事后视觉解读（`ArtifactAnnotation`），严格区分「输入 Prompt（生成意图）」与「成图观察（`visual_summary`、客观像素主色板、受控 5 轴、无限扩展命名空间 Tag 与复用建议）」。
3. **A3 · 无限扩展且不失控的标签体系**：采用双轨标签——受控 5 轴 `StyleFacets` 保证最大分散抽签与精确过滤；开放命名空间 Tag（`style:*` / `element:*` / `structure:*` / `scene:*` / `material:*` / `mood:*` / `subject:*` 等，支持任意新命名空间）配合同义词归一（`tag_aliases.json`）支持无限扩张且不碎片化。
4. **A4 · 毫秒级全库检索与跨 Run 复用**：JSON（`manifest.json` + `~/.local/share/genimages/catalog/`）保持唯一事实源（SSOT），派生可随时重建的 SQLite FTS5 索引（`output/_index/assets.db`），支持按 `element:wax-seal`、`structure:book-spine-nav`、色温极性、自由词组合瞬间跨 55+ Run 捞出局部或整体参考图。
5. **A5 · 零额外负担的可持续进化闭环**：
   - `pipeline.run()` 生成落盘即同步执行零成本基础打标（像素色板/明暗极性/初始命名空间 Tag）；
   - 提供 `genimages annotate`（CLI）与 Studio 一键编辑/打标，支持 Agent 看图后回填深度视觉描述，且 `human-edited` / `agent-reviewed` 受到来源版本保护，不被自动层覆盖；
   - 历史 55 个 Run 全量回填索引与基础解读，打开 Studio 即可见实效。

## 2. 核心用户与协作 Agent 旅程

### 人类用户旅程（genimages Studio）
1. **浏览风格家族树**：进入「美学图谱」，默认按「风格家族（Family）」视角浏览母系设计风格卡片，点开任一家族查看母系基因、其下所有细分场景参考（`SceneVariant`）及关联的已打标 4K 产物；可切回平铺「全部场景参考」视角。
2. **审图看解读与改 Tag**：在画廊大图模式（`GalleryViewer`）或任务详情页（`RunDetailModal`）查看任意产物，清晰分区看到「成图视觉解读（描述 + 客观像素主色板 + 按命名空间分组的 Tag Chip + 复用建议）」与「输入 Prompt」；点击任意 Tag 芯片立即跨全库反查同类图；可直接增删 Tag 或编辑解读描述（自动标为 `human-edited`）。
3. **全库多维搜索**：在顶栏搜索框输入 `element:wax-seal`、`scene:wedding` 或自然语言词，直接命中有该 Tag/解读的 Run 与具体产物。

### 协作 Agent 旅程（CLI & Skill）
1. **检索参考图**：`genimages search "element:wax-seal scene:wedding" --dir output` 或 `genimages search --tag element:brass-dial --polarity dark-cool --dir output` 毫秒返回精准产物路径与解读摘要。
2. **审图回填深度解读**：`genimages annotate --run <id> --artifact <aid> --summary "..." --add-tag element:brass-dial --add-tag structure:book-spine-nav --reuse element --source agent-reviewed --dir output`。
3. **全量回填与重建索引**：`genimages annotate --all --dir output` 批量补全未打标产物并同步刷新 SQLite FTS5 索引。
4. **家族与场景管理**：`genimages catalog families --dir output` 查看家族树及场景覆盖统计；`genimages catalog tags --dir output` 查看命名空间 Tag 频率与同义词表。

## 3. 范围边界

- **本轮做**：领域模型与契约、内置 12+ 系统性风格家族、自动像素色板与初始命名空间 Tag 提取引擎、SQLite FTS5 派生资产检索索引、全套 CLI & REST API、`pipeline.py` 生成即打标钩子、Studio 前端「家族树 + 产物解读/Tag 面板 + Tag 反查检索」、历史 55 个 Run 全量回填、Skill 同步与全量回归/实机活页探针验证。
- **本轮不做**：不引入外部云端向量数据库（保持纯本地零外部依赖 SQLite FTS5）；不在自动打标路径强制调用收费多模态大模型 API（保留无外网零成本自动像素/语义提取 + Agent/人类深度回填的双层架构）。

## 4. 模块拆解与无重叠写范围（Disjoint Modules）

| 模块 | 负责人 | 独占写路径 | 契约依赖 |
|---|---|---|---|
| **M13-Contract**（领域模型与契约） | 主控 Agent | `src/genimages/contracts/annotation.py`, `src/genimages/contracts/models.py`, `src/genimages/contracts/design_system.py`, `src/genimages/contracts/__init__.py`, `tests/test_m13_contracts.py` | 无（源头契约） |
| **M13-Family & Annotator & Index**（家族目录、打标引擎、SQLite FTS5 索引与 Pipeline 集成） | 主控 Agent | `src/genimages/catalog/families.py`, `src/genimages/catalog/store.py`, `src/genimages/catalog/__init__.py`, `src/genimages/annotation/**`, `src/genimages/storage/asset_index.py`, `src/genimages/storage/workspace.py`, `src/genimages/pipeline.py`, `src/genimages/cli.py`, `src/genimages/gallery/server.py`, `tests/test_m13_system.py` | `M13-Contract` |
| **M13-Studio-UI**（美学图谱家族树 + 产物解读与 Tag 面板 + 全库标签搜索） | 前端子 Agent | `web/src/**`（构建输出至 `src/genimages/gallery/static/`） | REST API 契约（见下） |
| **M13-Docs & Skills & Backfill**（Skill 更新、历史 55 Run 全量回填、实机探针与验收报告） | 主控 Agent | `/home/long/.config/opencode/skills/visual-direction-studio/SKILL.md`, `.pm/**` | 全部模块 |

## 5. REST API 契约（供 M13-Studio-UI 与 Agent 消费）

- `GET /api/catalog/families` → `{ families: Array<StyleFamily & { worlds: ConceptWorld[], world_count: number, scene_coverage: string[], hero_specimen_url?: string }> }`（`hero_specimen_url` 与 `reference_image_url` 默认带 `?w=640` WebP 缩略图参数）
- `GET /api/catalog/specimen?path=<rel>&w=<max_width>` → 返回缩放缓存后的 WebP 缩略图（不传 `w` 返回原图）
- `GET /api/overview?q=...` → 命中跨标签搜索时，Run 卡片额外返回 `matched_artifact_id?: string` 并将命中帧置于 `previews[0]`
- `GET /api/assets/search?q=&tag=&namespace=&polarity=&group=&limit=60` → `{ items: IndexedAssetHit[], total: number, facets: { namespaces: Record<string, number>, top_tags: Array<{ tag: string, count: number }> } }`
- `GET /api/assets/tags?namespace=&limit=100` → `{ namespaces: Record<string, Array<{ tag: string, count: number }>>, aliases: Record<string, string> }`
- `PATCH /api/runs/<run_id>/artifacts/<artifact_id>/annotation` → 请求体 `{ visual_summary?, tags?, add_tags?, remove_tags?, reuse_hints?, facets?, source? }`，返回更新后的 `artifact`（含 `annotation`）并同步更新 SQLite 索引。
- `POST /api/runs/<run_id>/annotate` → 对指定 Run 执行自动像素/语义打标（不覆盖已有 `human-edited` / `agent-reviewed` 字段，除非传 `force: true`）。
