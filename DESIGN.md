# genimages 2.3.0（V14）统一产品设计与视觉资产平台架构文档

## 1. 核心目标与设计哲学

将 `genimages` 打造成**面向设计师与 AI Agent 的统一产品设计、视觉资产生产与体验验证平台**。系统以**产品设计本身**为圆心，将结构化生图、多风格 4K 探索、外部视觉参考、活体原型/组件沙盒与 5 引擎体验走查纳入统一的契约与工作台体系。

---

## 2. V14 多工作台架构与核心演进

### 2.1 并列多工作台壳体与统一资源供给契约
- **四工作台并列架构**：Studio 顶层基于 React Router 一等深链路由并列承载 **产品设计工作台**（Slice Studio Canvas：面包板 → 4K 视觉基准 → 可交互活原型 → 灵感切片 Pinboard）、**视觉与素材工作台**（画廊 / 无限画布 Lineage DAG / 5 轴 Style Atlas 美学图谱）、**参考与组件库**（上传 / 截屏 / 归一化裁切 / 多态活体组件沙盒）与 **体验走查工作台**（UX Atlas）。
- **跨工作台资源契约（`ResourceRef` & `Representation`）**：各专业供给侧保持自身资产的唯一事实源，仅通过引用与角色语义（`inspiration` / `asset` / `baseline` / `prototype` / `evidence`）向产品主域供给，避免将底层生图批次耦合进产品心智。

### 2.2 Git-Native `ProductProject` 单一事实源（SSOT）
- **目录型聚合根**：产品设计状态独立持久化于 `output/_products/<slug>/`（`meta.json`、`brief.md`、`screens/*.md`、`screens/*.prototype.html`、`components/*.preview.html`、`graph.json`、`stream.json`、`briefs.json`），彻底解耦于视觉分组 `Group`。
- **原子事务与并发控制**：所有写操作经统一 `ProductService` 与全周期文件锁执行，支持 `expected_rev` 乐观并发校验（冲突返回结构化 `409`）、`ChangeSet` 跨层原子提交（`genimages product propose`）与低 Token 垂直切片上下文（`genimages product context --focus slice:<id>`）。
- **读时零副作用实时投影**：视觉工作台通过 `overlay_product_onto_bundle()` 实时叠加产品主域事实，消除双真源漂移。

### 2.3 证据门禁验证闭环（Evidence-Gated `verify` Loop）
- **统一验证门禁**：`genimages product verify <id> [--strict]` 聚合跨层结构与方法论校验（`LINT-001..019`）、视觉基准槽位新鲜度与 5 引擎实机探针（`tools/ui-ux-walkthrough`：`--live --stress`），在 `--strict` 模式下存在阻塞项时返回非零退出码 `2`。
- **诚实证据原则**：仅采信完整双视口（`1440x900`、`390x844`）、5 引擎全部执行且 `mode=live` 的真实探针报告；任何降级（`live-fallback`）或未覆盖报告均被拒绝，UI 与 CLI 如实呈现证据状态。
- **环境自检**：`genimages doctor` 提供 Python/前端构建产物、配置文件、工作区权限与外部工具链的一键健康诊断。

### 2.4 OpenCode 原生 Agent 桥接与工程交付
- **服务端安全桥接（`src/genimages/agent_bridge/`）**：封装 `OpenCodeClient`、`TaskPromptCompiler`（注入 Product North Star 锚点、只读/写入边界与阶段 Rubric）、`OpenCodeEventRelay`（单连接订阅 OpenCode V2 事件流并扇出 `/api/agent/events` SSE）与 `AgentRunStore`。
- **4 专用 Agent 矩阵（`.opencode/agents/`）**：`product-shaper`（概念/功能/领域模型）、`visual-director`（4K 探索/视觉系统/契约）、`prototype-crafter`（活原型/多态活体组件）、`design-reviewer`（六维只读审计），与 `AssetBrief` 需求单及 `Slice Build Pack (.zip)`（`genimages product export`）形成端到端生产交付闭环。

---

## 3. 底层视觉生成与后处理能力基线

以下为视觉与素材工作台底层的结构化生图与后处理设计原则：

1. **极简意图契约（外部零噪音）**：调用方只描述视觉意图、数量与分组；网格行列规划、超大数量自动分片、浅色主体自动选底、画布防污染、背景抠图与帧对齐全部封装在底层领域策略中。
2. **高信噪比 Prompt 工程**：
   - **Schema → 视觉自然语言翻译**：彻底禁止将 `hero`、`quick_grid`、`screen_id` 等机器键名暴露进生图 Prompt，消除“粉红大象效应”导致的画面乱印代码标识。
   - **Anchor 风格锁定**：多屏 App 原型与多分片精灵图集自动将第 1 张产出设为风格锚点（Stage 0），后续任务（Stage 1）自动携带锚点参考图**并发生成**，保证整套资产风格高度统一且总耗时大幅缩短。
   - **Design System 4K 高清精简策略**：自动升档 `4K` 分辨率，控制单图信息密度，减少中文排版错字。
3. **高效可控的 Agent 流水线**：
   - 分阶段并发执行（`ThreadPoolExecutor`）+ 逐任务持久化 + `genimages resume <run_id>` 失败断点续跑。
   - `--ref-run <run_id>` 一键复用历史运行的设计系统或锚点图。
   - 默认精简 stdout（节省 Agent 上下文 token），`--verbose` 输出完整任务详情。
4. **规模化局域网画廊 2.0（Gallery Studio）**：
   - 服务端 WebP 缩略图缓存（`/thumb/...`，局域网流量降低 ~95%）+ 分页加载 + 自动变更感知刷新。
   - **双层组织体系**：项目分组（Group，支持整组 ZIP 打包）+ **跨 Run 单图精选集（Board，自由挑选任意 Run 中的满意单图聚合交付）**。
   - **人机审阅闭环**：支持 Run 与单图级 `approved / rejected / pending` 审阅状态、一键复制本地绝对路径，Agent 可通过 `genimages runs --status approved` 直接消费用户选定资产。
   - **深度模式专属交互**：原型主屏/组件分栏与 V1/V2 并排对比、精灵原图网格切线叠加校验、GIF 坏帧剔除 + Ping-Pong 往返循环 + 像素画 Crisp 缩放。

---

## 4. 领域模型与模块分层

```text
src/genimages/
├── contracts/          # 领域契约 (ProductProject / DesignSystem / VisualContract / ChangeSet / AssetBrief / Schemas)
├── suite/              # 产品服务 (ProductService / product_lint / workspace_graph / walkthrough / planner)
├── agent_bridge/       # OpenCode V2 桥接 (OpenCodeClient / TaskPromptCompiler / OpenCodeEventRelay / AgentRunStore)
├── modes/              # 生图模式 (standard / app_proto / spirits_assets / spirits_gif)
├── processors/         # 图像处理 (background / proto_slicer / sprite_slicer / gif_composer / asset_kit_processor)
├── storage/            # 持久化存储 (product_store / design_store / reference_store / workspace / asset_index)
├── pipeline.py         # 分阶段并发编排引擎 + resume 断点续跑 + --ref-run 解析
├── gallery/
│   ├── server.py       # 多线程 HTTP + SPA History Fallback + REST/SSE 服务
│   ├── routes/         # 模块化路由 (product / agent / design / reference / catalog / gallery)
│   └── static/         # Studio 多工作台前端构建产物 (React + React Router)
├── cli_commands/       # 模块化 CLI 命令处理器
└── cli.py              # 统一 CLI 入口 (product / design / contract / catalog / references / gen / gallery / doctor 等)
```

---

## 5. CLI 契约（面向 Agent 极致精简）

```bash
# 1. 产品设计上下文、变更与严格验证门禁
genimages product context <product_id> --focus slice:<slice_id>
genimages product propose <product_id> --file <ops.json> [--apply] [--expected-rev <N>]
genimages product verify <product_id> --strict
genimages product export <product_id> --out ./build-pack
genimages doctor

# 2. 结构化生图与风格探索（支持 --ref-run / --inherit-design / --dry-run）
genimages design explore --group <group_name> --count 3
genimages gen [PROMPT] [--context TEXT] [--app-proto JSON|@FILE | --spirits-assets JSON|@FILE | --spirits-gif JSON|@FILE] \
  [--image REF ...] [--ref-run RUN_ID] [--group NAME] [--tag TAG ...] [--dry-run] [--verbose]

# 3. 断点续跑、离线重切图与历史查询
genimages resume <run_id> [--dir ./output]
genimages reprocess <run_id> [--dir ./output] [--tolerance N] [--delay 40ms] [--align cell|center|bottom-center] [--ping-pong]
genimages runs [--dir ./output] [--group NAME] [--mode MODE] [--status pending|approved|rejected] [--boards]

# 4. 启动局域网 Studio 工作台（无认证，支持 SPA 深链）
genimages gallery --host 192.168.10.10 --port 8765
```

---

## 6. 关键内部策略设计

### 6.1 多阶段依赖与并发（Stage DAG）
- **App Proto (`one-image-per-screen=true`, N ≥ 2 screens)**：
  - `Stage 0`：`screen_anchor`（第 1 屏）生成，确立整套 App 视觉规范。
  - `Stage 1`：第 2..N 屏自动注入 `screen_anchor` 作为参考图，**并发执行**。
  - `Stage 2`（若 `design-system=true`）：汇总所有 screen 原图作为参考图，以 `4K` 生成设计系统全景图。
- **Spirits Assets (`count > 20`)**：
  - `GridLayoutPlanner.plan_sheets(count, max_per_sheet=20)` 自动拆分为多张图集。
  - `Stage 0`：生成第 1 张锚点图集（`sprite_sheet_anchor`）。
  - `Stage 1`：其余分片自动挂载第 1 张图集作为 `style-ref` 并**并发生成**，保证大批量图标画风完全一致且单格清晰度不降级。

### 6.2 自动背景选色（ChromaPolicy）
- 默认 `#FFFFFF`（对大多数彩色图标、原型最友好）。
- 当检测到精灵素材/动效的 Prompt 明确以白色/雪/云/珍珠/纯白发光体为主体时，底层自动切换为高对比纯净品红/薄荷绿幕底，配合去溢色算法确保白色高光与边缘完整保留。

### 6.3 画廊性能与协作协议
- **缩略图缓存**：`<output_dir>/.cache/thumbs/<sha1>_<w>.webp`，首次访问自动生成并缓存；动图（`.gif`/`.webp`）直出以保留动态预览。
- **分页与轻量列表**：`GET /api/overview?page=1&limit=40` 仅返回卡片必需字段与封面摘要；点击详情按需请求 `GET /api/runs/<run_id>`。
- **精选集（Boards）**：持久化于 `<output_dir>/boards.json`，支持跨 Run 收集任意单张 Frame / Sprite / GIF，支持一键 `GET /api/boards/<id>/download.zip` 打包交付。
- **并排对比（Compare）**：勾选任意 2 个 Run 启动双栏对照视图，支持切换切图/设计系统/原图同屏比对。

---

## 7. 无限画布工作台（Infinite Canvas Studio）
- **双入口定位**：CLI 面向 Agent 确定性批处理；无限画布 UI 面向人类空间探索、视觉衍生与审美决策，共享 `WorkspaceStore` 与 `GenerationPipeline`。
- **血缘图谱（Lineage DAG）**：`RunManifest.parent_refs` 记录跨 Run 衍生关系，`CanvasGraphBuilder` 自动融合 Run 内 Stage 关系（风格探索 → 主屏锚点 → 其余屏 → 组件状态 / 设计系统）与跨 Run 风格参考关系。
- **空间布局持久化**：`canvas.json` 按 `scope`（全部 / 项目分组 / 模式）保存拖拽坐标与视口状态，未手动移动的节点按血缘 DAG 自动分层排布。
- **上下文悬浮创作栏**：点选/多选画布上任意 1~N 张节点作为参考图，底部浮现 Prompt 创作栏，一键切换 `app-proto`（沿风格扩页）/ `spirits-assets`（同画风扩素材）/ `spirits-gif`（循环动效）/ `standard`（自由变体）；通过 `POST /api/generate` 异步执行，画布即时展示脉冲占位节点与虚线连接，完成后自动展开成品并连线。

---

## 8. 配置契约、模式默认值与暗色主题（Settings & Warm Obsidian）

- **分层契约（SSOT）**：`单次请求显式参数 > config.toml [defaults.*] > 代码内置常量`。
  - **服务端配置（`~/.config/genimages/config.toml`）**：包含 `[provider]`（含 `default_image_size`）、`[gallery]`（含 `max_workers`）与 `[defaults.standard|app_proto|spirits_assets|spirits_gif]`；通过 `GET /api/config` 下发脱敏配置与权威枚举（模型、尺寸、美学预设、GIF 对齐、选底策略），`PATCH /api/config` 原子写回（`0o600`）并热更新 `ImageAPIClient` 与 `StudioTaskManager` 并发池，`POST /api/config/test` 提供连通性探测。
  - **客户端偏好（`localStorage` `genimages.prefs.v1`）**：持久化主题（`system`/`light`/`dark`）、默认视图与聚合、每页加载上限、透明/普通图默认检验底色、素材卡片密度、网格线、GIF 像素锐利渲染、画布自动匹配模式。
- **Warm Obsidian 暗色主题**：`web/index.html` 内联首屏防闪烁脚本驱动 `data-theme`，全站与画布连线/点阵/棋盘格全部走 CSS 变量。
- **设置中心（`SettingsModal`）**：侧边栏底部内置三态主题快切与设置入口（缺 `api_key` 时琥珀指示点提醒），支持 `⌘,` / `Ctrl+,` 呼出；本地偏好即时生效，服务端配置提供底部 `Dirty Bar` 统一保存与关闭拦截。
