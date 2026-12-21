# genimages 2.2 架构与极致体验设计文档

## 1. 核心目标与设计哲学

将 `genimages` 打造成**面向 Agent 与设计师的工业级视觉资产生产系统**：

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

## 2. 领域模型与模块分层

```text
src/genimages/
├── contracts/
│   ├── models.py        # 意图契约 (AppProtoSpec/SpiritsAssetsSpec/SpiritsGifSpec) + 资产/审阅/精选集模型
│   ├── policies.py      # 内部策略 (GridLayoutPlanner 自动分片, ChromaPolicy 自动选底, Proto/Matting/AnimationPolicy)
│   └── schemas.py       # 机器可读 JSON Schema (genimages schema)
├── modes/
│   ├── base.py          # GenerationMode 抽象契约 (Stage 规划 + 策略生成 + 后处理)
│   ├── standard.py      # 标准生图
│   ├── app_proto.py     # 视觉翻译 Prompt + Anchor Screen 风格锁定 + 4K Design System + Frame 切图
│   ├── spirits_assets.py# 超 20 格自动分片 + Anchor Sheet 风格锁定 + 自动选底抠图
│   └── spirits_gif.py   # 序列帧生成 + 坏帧剔除 + Ping-Pong + 透明 GIF/WebP 合成
├── processors/
│   ├── background.py    # 边缘洪水填充抠图 + 抗溢色羽化 + 连通域提取
│   ├── proto_slicer.py  # 两阶段（闭合边框优先 + 形态学回退）Frame 精准切图
│   ├── sprite_slicer.py # 网格/连通域自适应切图
│   └── gif_composer.py  # cell 联合包围盒紧裁 + 坏帧跳过 + Ping-Pong + GIF/WebP 编码
├── storage/
│   └── workspace.py     # Run 目录、groups.json、boards.json、单图审阅更新、整组/精选集 ZIP、WebP 缩略图缓存
├── pipeline.py          # 分阶段并发编排引擎 + resume 断点续跑 + --ref-run 解析
├── gallery/
│   ├── server.py        # 零重依赖多线程 HTTP + 分页/缩略图/Board/审阅/导出 REST API
│   └── static/          # Studio 2.0 单页前端 (分组/精选集/并排对比/切线叠加/坏帧剔除/快捷键)
└── cli.py               # gen / resume / gallery / reprocess / runs / query / schema
```

---

## 3. CLI 契约（面向 Agent 极致精简）

```bash
# 1. 生成（默认精简 stdout；支持 --ref-run 继承历史风格；支持 --verbose 看全量）
genimages gen [PROMPT] [--context TEXT] [--app-proto JSON|@FILE | --spirits-assets JSON|@FILE | --spirits-gif JSON|@FILE] \
  [--image REF ...] [--ref-run RUN_ID] [--group NAME] [--tag TAG ...] [--dry-run] [--verbose]

# 2. 失败/中断断点续跑（仅重跑未成功的子任务，完成后自动切图）
genimages resume <run_id> [--dir ./output]

# 3. 离线调参重切图 / 重合成 GIF（支持 --ping-pong / --align / --delay / --tolerance）
genimages reprocess <run_id> [--dir ./output] [--tolerance N] [--delay 40ms] [--align cell|center|bottom-center] [--ping-pong]

# 4. 查询历史与人机审阅结果
genimages runs [--dir ./output] [--group NAME] [--mode MODE] [--status pending|approved|rejected] [--boards]

# 5. 启动局域网画廊（无认证，默认自动探测本机局域网 IP）
genimages --gallery='{"port": 8765, "dir": "./output"}'
```

---

## 4. 关键内部策略设计

### 4.1 多阶段依赖与并发（Stage DAG）
- **App Proto (`one-image-per-screen=true`, N ≥ 2 screens)**：
  - `Stage 0`：`screen_anchor`（第 1 屏）生成，确立整套 App 视觉规范。
  - `Stage 1`：第 2..N 屏自动注入 `screen_anchor` 作为参考图，**并发执行**。
  - `Stage 2`（若 `design-system=true`）：汇总所有 screen 原图作为参考图，以 `4K` 生成设计系统全景图。
- **Spirits Assets (`count > 20`)**：
  - `GridLayoutPlanner.plan_sheets(count, max_per_sheet=20)` 自动拆分为多张图集。
  - `Stage 0`：生成第 1 张锚点图集（`sprite_sheet_anchor`）。
  - `Stage 1`：其余分片自动挂载第 1 张图集作为 `style-ref` 并**并发生成**，保证大批量图标画风完全一致且单格清晰度不降级。

### 4.2 自动背景选色（ChromaPolicy）
- 默认 `#FFFFFF`（对大多数彩色图标、原型最友好）。
- 当检测到精灵素材/动效的 Prompt 明确以白色/雪/云/珍珠/纯白发光体为主体时，底层自动切换为高对比纯净品红/薄荷绿幕底，配合去溢色算法确保白色高光与边缘完整保留。

### 4.3 画廊 2.0 性能与协作协议
- **缩略图缓存**：`<output_dir>/.cache/thumbs/<sha1>_<w>.webp`，首次访问自动生成并缓存；动图（`.gif`/`.webp`）直出以保留动态预览。
- **分页与轻量列表**：`GET /api/overview?page=1&limit=40` 仅返回卡片必需字段与封面摘要；点击详情按需请求 `GET /api/runs/<run_id>`。
- **精选集（Boards）**：持久化于 `<output_dir>/boards.json`，支持跨 Run 收集任意单张 Frame / Sprite / GIF，支持一键 `GET /api/boards/<id>/download.zip` 打包交付。
- **并排对比（Compare）**：勾选任意 2 个 Run 启动双栏对照视图，支持切换切图/设计系统/原图同屏比对。

---

## 5. 无限画布工作台（Infinite Canvas Studio 2.3）
- **双入口定位**：CLI 面向 Agent 确定性批处理；无限画布 UI 面向人类空间探索、视觉衍生与审美决策，共享 `WorkspaceStore` 与 `GenerationPipeline`。
- **血缘图谱（Lineage DAG）**：`RunManifest.parent_refs` 记录跨 Run 衍生关系，`CanvasGraphBuilder` 自动融合 Run 内 Stage 关系（风格探索 → 主屏锚点 → 其余屏 → 组件状态 / 设计系统）与跨 Run 风格参考关系。
- **空间布局持久化**：`canvas.json` 按 `scope`（全部 / 项目分组 / 模式）保存拖拽坐标与视口状态，未手动移动的节点按血缘 DAG 自动分层排布。
- **上下文悬浮创作栏**：点选/多选画布上任意 1~N 张节点作为参考图，底部浮现 Prompt 创作栏，一键切换 `app-proto`（沿风格扩页）/ `spirits-assets`（同画风扩素材）/ `spirits-gif`（循环动效）/ `standard`（自由变体）；通过 `POST /api/generate` 异步执行，画布即时展示脉冲占位节点与虚线连接，完成后自动展开成品并连线。

---

## 6. 配置契约、模式默认值与暗色主题（Settings & Warm Obsidian）

- **分层契约（SSOT）**：`单次请求显式参数 > config.toml [defaults.*] > 代码内置常量`。
  - **服务端配置（`~/.config/genimages/config.toml`）**：包含 `[provider]`（含 `default_image_size`）、`[gallery]`（含 `max_workers`）与 `[defaults.standard|app_proto|spirits_assets|spirits_gif]`；通过 `GET /api/config` 下发脱敏配置与权威枚举（模型、尺寸、美学预设、GIF 对齐、选底策略），`PATCH /api/config` 原子写回（`0o600`）并热更新 `ImageAPIClient` 与 `StudioTaskManager` 并发池，`POST /api/config/test` 提供连通性探测。
  - **客户端偏好（`localStorage` `genimages.prefs.v1`）**：持久化主题（`system`/`light`/`dark`）、默认视图与聚合、每页加载上限、透明/普通图默认检验底色、素材卡片密度、网格线、GIF 像素锐利渲染、画布自动匹配模式。
- **Warm Obsidian 暗色主题**：`web/index.html` 内联首屏防闪烁脚本驱动 `data-theme`，全站与画布连线/点阵/棋盘格全部走 CSS 变量。
- **设置中心（`SettingsModal`）**：侧边栏底部内置三态主题快切与设置入口（缺 `api_key` 时琥珀指示点提醒），支持 `⌘,` / `Ctrl+,` 呼出；本地偏好即时生效，服务端配置提供底部 `Dirty Bar` 统一保存与关闭拦截。
