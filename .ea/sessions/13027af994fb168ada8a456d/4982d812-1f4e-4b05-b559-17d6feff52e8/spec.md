# Specimen Reference Library & Curation Workbench — Design Spec (Round 2)

> **目标**：在 `.sketches/product-site-methodology/` 内构建“**瘦平台、强模型、原子工具、人类拍板**”的官网参考库持续增长与治理体系，包含：待探索收件箱（Inbox）、契约化标杆资产模型（`capture/` + `teardown.md` + `curation.json`）、Playwright 原子采集脚本、隔离解剖 Agent 手册、以及局域网轻量人类拍板审阅台。

---

## 一、核心用户画像与价值链路

### 1. 人类设计把关者（3 秒收集 + 10 秒拍板）
- **收集路径**：平时看到好网站，通过审阅台输入框或一行 CLI 投入 `inbox.jsonl`（URL + 关注点 + 一句话直觉）。
- **触发处理**：按需对 Agent 说“处理待探索列表里的网站”，无需维护定时任务或后台爬虫。
- **审阅拍板**：打开局域网审阅台（`http://192.168.10.10:<port>/`，无认证），直观查看 1440 / 390 分屏与长截图、语义大纲（H1–H3 / ARIA roles）与 Agent 解剖结论，10 秒内打标签、写备注、拍板决定是否进入抽签池（`in_pool` / `archive_only` / `anti_specimen` / `discarded`）。
- **核心价值锚点**：**人类的标签、备注与拍板决定是最高权威，重新采集或重写解剖永不覆盖人类治理数据。**

### 2. 协作 Agent（拉取任务 → 原子采集 → 隔离解剖 → 抽签复用）
- **处理待办**：调用 `specimen_store.py inbox list --status pending` 获取待探索清单。
- **原子采集**：调用 `capture_specimen.mjs`（或任意遵循相同落盘契约的浏览器工具）生成 `capture/`（1440/390 分屏与长截图、`rendered.html`、`semantics.json`、`manifest.json`）。
- **隔离解剖**：启动独立干净上下文的解剖子 Agent（仅读 `capture/` + 模板），产出 `teardown.md` 并初始化 `curation.json`（默认 `pool_decision: "archive_only"`，**未经人类拍板绝不自动进抽签池**）。
- **官网设计复用**：Stage 3（视觉与证据导演）调用 `specimen_store.py specimen roll --pool in_pool` 按标签与冷却衰减抽签参考标杆，并自动读取 `anti_specimen` 作为避坑红线。

---

## 二、4 实体领域模型与数据契约（SSOT）

所有状态以可读的 JSONL / JSON / Markdown 落盘在 `.sketches/product-site-methodology/patterns/specimens/`，零数据库依赖：

1. **`ExploreItem`（`patterns/specimens/inbox.jsonl`）**：
   - 字段：`id`, `url`, `slug`, `focus`（如 `hero, motion`）, `note`, `status`（`pending | captured | analyzed | curated | skipped`）, `created_at`, `updated_at`。
   - 同一 URL 重复提交时幂等返回或更新 focus/note，不产生脏重复。
2. **`CaptureBundle`（`patterns/specimens/<slug>/capture/`）**：
   - `manifest.json`：`schema_version=1`, `slug`, `url`, `final_url`, `title`, `captured_at`, `tool`, `viewports`, `files`（截图、HTML、语义文件相对路径及存在性）。
   - `screens/`：`1440-fold-1.png`, `1440-fold-2.png`, `1440-fold-3.png`, `1440-full.png`, `390-fold-1.png`, `390-fold-2.png`, `390-fold-3.png`, `390-full.png`（视页面高度，fold-2/3 在页面不足该高度时可省略并在 manifest 中标明）。
   - `rendered.html`：JS 渲染完成后的完整 `document.documentElement.outerHTML`。
   - `semantics.json`：结构化 Agent 可见信息——`headings`（H1–H3 层级与文本）、`landmarks`（header/nav/main/footer/role 分布）、`aria_snapshot`（精简可访问性树）、`primary_actions`（首屏可见按钮/链接）、`telemetry`（字体栈、H1/body 字号、背景/前景色、首屏词数、prefers-reduced-motion 规则存在性）。
3. **`TeardownDoc`（`patterns/specimens/<slug>/teardown.md`）**：
   - 严格遵循 `teardown-template.md`，包含：定性维度（`all-round | structure-only | visual-only`）、5 秒判断、静态态与 390 折叠核对、剥离皮囊基因表、Anti-Cargo-Cult 禁用边界。
4. **`HumanCuration`（`patterns/specimens/<slug>/curation.json`）**：
   - 字段：`schema_version=1`, `slug`, `url`, `title`, `quality_profile`（`all-round | structure-only | visual-only | unassessed`）, `pool_decision`（`in_pool | archive_only | anti_specimen | discarded`）, `lifecycle`（`candidate | verified | canonical | deprecated`）, `allow_as_explore_ref`（默认 `false`）, `human_tags`（字符串数组）, `human_notes`（人类自由备注/评论）, `mapped_patterns`（关联 `catalog.json` ID）, `usage`（`{ use_count, last_used_at }`）, `curated_at`, `updated_at`。
   - **不可覆盖不变量**：`specimen init` / 重新采集 / 重新解剖若发现 `curation.json` 已存在，**绝不覆盖** `pool_decision`、`lifecycle`、`human_tags`、`human_notes`、`allow_as_explore_ref` 与 `usage`。

---

## 三、范围边界

- **包含（In Scope）**：
  - 数据契约（`inbox-schema.json`、`specimen-schema.json`）与零依赖 Python 状态管理 CLI（`scripts/specimen_store.py`）。
  - Playwright 原子采集脚本（`scripts/capture_specimen.mjs`），支持 1440/390 分屏与长截图、`rendered.html`、`semantics.json` 与 `manifest.json`。
  - 隔离上下文解剖 Agent 手册（`stages/specimen-teardown-agent.md`）。
  - 轻量局域网人类拍板审阅台（`scripts/serve_workbench.py` + `workbench/index.html` + `workbench/app.js` + `workbench/styles.css`，监听 `192.168.10.10`，无认证）。
  - 与现有 `gate_check.py`、`pipeline.json`、`Stage 3`、`patterns/REFERENCE-ARCHITECTURE.md` 集成。
  - 完整单元测试 + 真实 URL 端到端实测（采集 → 隔离解剖 → 审阅台可视化与拍板持久化）。
- **不包含（Out of Scope）**：
  - 任何定时任务、自动爬虫或 OpenCode automation 调度。
  - 全局 `~/.config/opencode/` 安装或改动主仓无关文件。
  - 重型前端框架或需要打包编译的审阅台。

---

## 四、正交模块写入边界表（Disjoint Module Table）

| 模块 | 独占可写路径（相对 `.sketches/product-site-methodology/`） | 依赖契约 | 可并发子 Agent |
|---|---|---|---|
| **M1 · 契约与状态引擎** | `patterns/inbox-schema.json`, `patterns/specimen-schema.json`, `scripts/specimen_store.py`, `tests/test_specimen_contracts.py` | 4 实体 JSON/JSONL 契约、不可覆盖不变量 | Worker A |
| **M2 · Playwright 原子采集器** | `scripts/capture_specimen.mjs` | `CaptureBundle` 目录与 `manifest.json`/`semantics.json` 契约 | Worker B |
| **M3 · 局域网审阅台** | `scripts/serve_workbench.py`, `workbench/index.html`, `workbench/styles.css`, `workbench/app.js` | `specimen_store.py` 读写 API + `CaptureBundle`/`HumanCuration` 契约 | Worker C |
| **M4 · 解剖手册与体系串联** | `stages/specimen-teardown-agent.md`, `scripts/gate_check.py`, `pipeline.json`, `README.md`, `stages/03-visual-director.md` | M1/M2/M3 CLI 与路径约定 | 主线程收口 |

---

## 五、验收标准（Acceptance Criteria）

1. **契约与不可覆盖测试**：`tests/test_specimen_contracts.py` 全绿，验证 Inbox CRUD、幂等去重、Specimen 校验、抽签只抽 `in_pool` + 冷却衰减，以及**重复初始化/重采绝不覆盖人类 `curation.json` 字段**。
2. **真实网页采集实测**：用 `capture_specimen.mjs` 对真实可访问站点（如 `https://ui-ux-walkthrough.aigotowork.work/` 及至少 1 个知名外部标杆站）实际执行采集，核验 1440/390 分屏与长截图、`rendered.html`、`semantics.json`、`manifest.json` 完整非空。
3. **隔离解剖闭环**：派发隔离上下文子 Agent 按 `stages/specimen-teardown-agent.md` 解剖实采标本，生成 `teardown.md` 与 `curation.json`（默认 `archive_only`）。
4. **局域网审阅台实测**：在 `192.168.10.10` 启动审阅台，用 Chrome 在 `1440×900` 与 `390×844` 实测：添加 Inbox URL、浏览标本分屏/长截图与语义大纲、切换 `in_pool`、增删标签与备注、刷新后持久化一致，并视觉审阅截图确认精致无溢出。
5. **总控体检通过**：`gate_check.py check-pipeline` 0 错误通过。

---

## 六、Round 2 契约与根因修复规范（解决 R1 全部 1 P0 / 10 P1 / 8 P2）

### 簇 A · 安全边界与静态资源隔离（P0-1, P1-6, P2-6）
- **`/specimen-asset/<slug>/<relpath>` 严格光栅图片白名单**：仅允许 `.png` / `.jpg` / `.jpeg` / `.webp` 内联返回并强制加 `X-Content-Type-Options: nosniff`；`.html` / `.svg` 等任何非光栅文件一律返回 `403`（绝不在审阅台同源直出外部未受信 DOM）。
- **`workbench/app.js` DOM/CSS 消毒**：`stageUrl.href` 严格校验 `^https?://`（否则回退 `#`）；`colorCell` 严格校验合法 CSS 颜色字面量（`#hex` / `rgb()` / `rgba()` / `hsl()` / `hsla()`）防样式注入；`renderInlineMd` 先抽取行内代码与链接再做粗体替换。
- **`serve_workbench.py` HTTP 健壮性**：`resolve_confined_path` 拒绝 `\x00`；补齐 `do_HEAD`；静默 `BrokenPipeError`/`ConnectionResetError`；顶层异常统一返回结构化 JSON `500`；端口绑定 `OSError` 输出清晰 `--host` 提示。

### 簇 B · 存储并发、状态机单调性与契约统一（P1-1/2/3/4/5/7, P2-4/7/8）
- **原子写入与资源锁**：`specimen_store.py` 统一使用 `atomic_write_text`（同目录临时文件 + `fsync` + `os.replace`）+ `fcntl.flock`（`.inbox.lock`、`<slug>/.curation.lock`）。
- **Inbox 状态单调前进**：`update_inbox_status` 默认遵守 `pending < captured < analyzed < curated` 单调推进，机器步骤不回退 `curated`/`skipped`（显式 `force=True` / `--force` 才允许人工覆盖）。
- **保存表单与拍板解耦**：前端 `handleSaveCuration` 不再发送 `pool_decision`（一键拍板栏独立持久化）；`update_curation` 仅在显式变更 `pool_decision` 时才写入 `curated_at` 并推进 inbox 至 `curated`。
- **JS/Python 统一 `slugify` 与 URL 归一化**：小写域名、保留 `netloc`（含端口）、去尾部斜杠、先截断 60 字符再剔除尾部 `-`、空值回退 `specimen`。
- **Schema、路径与容错校验**：`curation_path()` 强制校验 `SLUG_RE`；`specimen-schema.json` 补齐 `$defs.manifest`；`load_inbox` / `load_specimen_summary` / `validate_all` 优雅捕获 `JSONDecodeError`；`validate_all` 校验全部必填字段、`https?://`、`catalog.json` 模式 ID 引用完整性与重复 inbox slug。
- **采集器与流水线加固**：`capture_specimen.mjs` 支持 Chrome→Chromium 回退、CLI 缺参检查、超长页 `fullPage` 容错、`--title` 传 `desktop.title || ''`、临时目录原子切换；`pipeline.json` Stage 3 补齐 `scripts/specimen_store.py` 与 `patterns/specimens/`。

### 簇 C · 审阅台移动端与队列口径（P1-8/9, P2-1/2/5）
- **移动端三态切换（`<960px`）**：顶部新增紧凑三态切换栏（`列表` / `审阅舞台` / `人工治理`），彻底消除 2800px 纵滚；移动端可见按钮/标签 `min-height: 40px`；6 个视图 Tab 支持横向平滑滚动不换行孤立。
- **待探索队列口径统一**：默认仅展示 `pending` 项（与顶栏 `待探索` 计数 100% 一致）；仅存在非 `pending` 项时才显示 `显示全部 (N)` 切换按钮。
- **治理打磨**：标本筛选栏补齐 `已丢弃` 入口；右侧表单增设 `未保存` 脏状态提示；缩短 `关注点` placeholder；舞台 `<h1>` 限 2 行省略并保留 `title` 悬停；缺失 `curation.json` 时自动友好提示或按需初始化。

### 簇 D · 协作 Agent CLI 与入口可发现性（P1-10, P2-3）
- **`README.md`**：新增 5 步 Specimen CLI 速查表（明确区分 `patterns/validate_catalog.py --roll` 与 `scripts/specimen_store.py specimen roll`）及 1 行隔离解剖师 I/O 契约。
- **CLI `--help`**：补齐 `capture_specimen.mjs` 默认 `--out-root` 及自动注册说明，补齐 `specimen_store.py` 各子命令默认值、`target`（id/slug/url）说明及 `roll` 与 `use` 的关系。
