# M13 架构决策记录（Decisions）

## D1 · 层次化风格家族（`StyleFamily` → `ConceptWorld`）而非扁平标签
- **备选方案**：(A) 继续在 `ConceptWorld` 上靠 `facets.lineage` 隐式聚合；(B) 显式建模 `StyleFamily` 实体（含母系美学宣言、核心材质/排印/色彩原则、反模式边界、代表标本），每个 `ConceptWorld` 显式关联 `family_id` 与 `scene_domain`。
- **决策**：采用 **(B)**。家族本身有独立的母系规范与反模式边界，不能退化为一个字符串；同时保持向后兼容，未显式指定 `family_id` 的旧世界自动按 `facets.lineage` 归入对应家族。

## D2 · 产物解读（`ArtifactAnnotation`）挂在 `ArtifactRecord` 内并坚持 SSOT + 派生索引
- **备选方案**：(A) 单独存 SQLite 作为主库；(B) `manifest.json` 内的 `ArtifactRecord.annotation` 作为唯一事实源（SSOT），`output/_index/assets.db`（SQLite FTS5）作为可随时删除重建的派生检索索引。
- **决策**：采用 **(B)**。Run 目录保持自包含、可拷贝、可读可 diff；SQLite FTS5 负责毫秒级多 Tag/全文/色板联合检索与高频 Tag 统计，并在每次 `save_manifest` / `annotate` / `PATCH annotation` 时增量同步。

## D3 · 开放标签采用「命名空间前缀 + 同义词归一表」实现无限扩张不失控
- **备选方案**：(A) 纯自由字符串数组；(B) 强枚举词表；(C) 受控 5 轴 `StyleFacets` + 无限扩展命名空间 Tag（`namespace:slug`）+ `tag_aliases.json` 归一。
- **决策**：采用 **(C)**。既不限制新元素/新场景词的生长，又能在 UI 按命名空间（风格/元素/结构/场景/材质/氛围）清晰分组渲染，并通过别名表消除 `chalk` / `chalkboard` 这类同义词碎片。

## D4 · 两层打标管线 + 来源保护（Provenance Protection）
- **决策**：`pipeline.run()` 结束时自动运行轻量零成本的 `auto-pixel` 层（Pillow 中位切分提取客观主色板、亮度/色温极性 + 从 prompt/group/variant 元数据提取初始命名空间 Tag 与观察摘要）；随后 Agent 看图评审或人类在 Studio 编辑时写入 `agent-reviewed` / `human-edited`。自动重扫默认跳过高优先级来源字段，绝不覆盖人工或 Agent 深度解读。

## D5 · Round 2 根因修正（解决 Round 1 盲评 1 P0 + 4 P1 + 6 P2）
1. **词边界正则匹配 + 剥离提示词通用样板句（P1-1 根因）**：`annotator.py` 与 `infer_style_facets()` 对 ASCII 关键词统一使用 `(?<![a-z0-9])keyword(?![a-z0-9])` 词边界匹配（中文仍按精确子串），并在提取前剥离 `Domain Translation Discipline`、`UI Copy Language`、`MOONSHOT` 等系统注入样板句，彻底杜绝 `desk` 命中 `desktop`、`slate` 命中 `translate`、`stone` 命中 `milestone` 导致的标签污染。
2. **标本缩略图 WebP 缓存（P1-2 根因）**：`/api/catalog/specimen?path=...&w=640` 通过 Pillow 生成/缓存轻量 WebP 缩略图（~25 KB，取代 10 MB 4K 原图），`GET /api/catalog/families` 与 `/api/catalog/worlds` 默认附带 `&w=640`。
3. **跨标签搜索命中帧透出（P1-3 根因）**：`AssetIndex.matching_artifacts_by_run(q)` 返回 `dict[run_id, list[artifact_id]]`；`/api/overview?q=` 将每个命中 Run 的 `matched_artifact_id` 写入卡片摘要并将该命中帧置顶为第一张 `previews`，点击卡片/详情自动定位到该命中帧。
4. **Agent 自发现契约同步（P1-4 & P0 根因）**：`cat_tags` 补齐 `--catalog-dir`；`schemas.py` 与根 CLI description 完整收录 `annotate` 与 `search`；`catalog families` 增加 `--compact` 精简输出供 Agent 低成本消费；`server.py` 支持 `do_HEAD`。
5. **UI 细节收口（P2）**：`AppProtoStudio` 根据画面宽高比（`width > height`）或 `platform` 自动决定是否默认开启手机框；`Topbar` 在 `style-atlas` 视图隐藏无关搜索框与网格/画布切换；修复 `StyleAtlasView` 角标重叠与浅色对比度。

## D6 · Round 3 根因修正（彻底隔离 `auto-pixel` 语境通道 + 4 项 P2 精修）
1. **双通道语境隔离（P1 根因）**：
   - `scene_scope_text` 仅取 `manifest.group + manifest.title + manifest.tags + [PRIMARY VISUAL BRIEF]`，`scene:*` 仅在此通道提取，彻底杜绝风格变体描写中的偶发词（如 `wedding celebration`、`acoustic focus`）串入跨领域场景。
   - `style_scope_text` 仅取 `artifact.label + Specific Style Variant Direction`（无变体段时回退去样板后的 `prompt`），`style:*` / `element:*` / `material:*` / `structure:*` / `mood:*` 仅在此通道提取，彻底杜绝共享产品简报（如纹身简报中的 `floral`）污染示波器/WebGL 等无关变体。
2. **高特异性谱系与元素词表收紧（P1 根因）**：
   - `infer_style_facets()` 将 `celestial-automaton` 置于 `wabi-sabi-print` 之前，并移除 `wabi-sabi-print` 的泛色词 `indigo`（改用 `indigo ink`/`indigo book`/`washi`/`wabi`/`woodblock`/`bookbinding`）。
   - `_ELEMENT_KEYWORDS` 中 `chalkboard` 移除泛色词 `slate`（仅匹配 `chalkboard`/`chalk`/`blackboard`/`黑板`/`粉笔`）；`pressed-flower` 移除泛词 `floral`/`botanical`（仅匹配 `pressed flower`/`pressed-flower`/`herbarium`/`压花`/`植物标本`）。
3. **4 项 P2 收口**：`schemas.py` 补全 `config` 命令；`StyleAtlasView` 家族卡片去重 `material`/`element` 标签并优化角标位置，世界卡片将名称与 `world.id` 分行展示避免单字截断；`RunDetailModal` 与 `AppProtoStudio` 对跨标签搜索命中帧加高亮边框与「命中」徽标并自动展开解读面板。
