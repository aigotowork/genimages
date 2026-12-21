# Round 1 · 双轨独立盲审与技术架构评审报告

- **统计结论**：**P0 = 1，P1 = 10，P2 = 8**（需进入 Round 2 根因修复后再复验）
- **审查视角**：
  - 轨 A（信息隔离盲评体验官）：实测 `http://192.168.10.10:8818/`（1440×900 桌面 & 390×844 手机）及 `README.md` + CLI `--help`
  - 轨 B（技术与契约架构评审官）：全量审查 `specimen_store.py`、`capture_specimen.mjs`、`serve_workbench.py`、`workbench/*`、Schema、`pipeline.json` 与测试

---

## P0（阻断级安全/数据完整性 · 1 项）

1. **[Tech · Security] `/specimen-asset/<slug>/capture/rendered.html` 同源存储型 XSS** (`scripts/serve_workbench.py:157-172, 210-227`)
   - 原因：`/specimen-asset/` 按扩展名直出外部未受信 HTML/SVG，与审阅台同源，打开即可调用 `/api/*`。
   - 根因修复：白名单仅内联返回光栅图片（`.png/.jpg/.jpeg/.webp`）并加 `X-Content-Type-Options: nosniff`；其余文件禁止内联执行（返回 403 或 `Content-Security-Policy: sandbox` + `Content-Disposition: attachment`）。

---

## P1（高优先级体验/并发/契约 · 10 项）

1. **[Tech · Concurrency] 并发读写无原子写入与文件锁** (`scripts/specimen_store.py`, `scripts/serve_workbench.py`)
   - 修复：统一封装 `atomic_write_text`（同目录临时文件 + `fsync` + `os.replace`）与 `fcntl.flock` 资源锁（`.inbox.lock` / `<slug>/.curation.lock`）。
2. **[Tech · State Machine] 重采/重跑解剖倒退 `inbox.jsonl` 状态** (`capture_specimen.mjs`, `specimen_store.py`, `specimen-teardown-agent.md`)
   - 修复：`update_inbox_status` 默认执行单调前进（`pending < captured < analyzed < curated`），机器步骤不回退 `curated`/`skipped`（显式 `--force` 才允许人工覆盖）。
3. **[Tech · State Contract] 保存备注/标签误把未拍板标本标记为 `curated`** (`workbench/app.js`, `specimen_store.py`)
   - 修复：前端 `handleSaveCuration` 不再回传 `pool_decision`；后端仅在 `pool_decision` 显式变更或传入 `mark_curated` 时才更新 `curated_at` 并推进 inbox 至 `curated`。
4. **[Tech · Contract Drift] `capture_specimen.mjs` 与 `specimen_store.py` 的 `slugify` 及 URL 归一化不一致**
   - 修复：两者统一遵循“先截断 60 字符再删尾连字符、保留端口或统一规则、空值回退 `specimen`、统一去除尾部斜杠与小写域名”。
5. **[Tech · Resilience] 单个损坏 JSON 导致 `/api/state` 和 `validate_all` 崩溃**
   - 修复：`validate_all` 与 `load_specimen_summary` 捕获 `JSONDecodeError` 并结构化汇报；`serve_workbench.py` 统一异常拦截返回 JSON `500`。
6. **[Tech · Security] `workbench/app.js` 存在未校验协议的 `href` 与 `style` 注入点** (`app.js:315, 441`)
   - 修复：`stageUrl.href` 严格校验 `^https?://`；`colorCell` 严格校验合法 CSS 颜色字面量（`#hex` / `rgb(...)` / `rgba(...)` / `hsl(...)`）防属性注入。
7. **[Tech · Schema & Validation] Schema 与 `validate_all` 契约漂移**
   - 修复：`curation_path()` 强制校验 `SLUG_RE`；`specimen-schema.json` 补齐 `$defs.manifest`；`validate_all()` 校验所有必填字段、`catalog.json` 模式 ID 引用完整性与 inbox 重复 slug。
8. **[UX · Mobile 390×844] 三栏垂直堆叠导致手机端无法实用，且 27/31 按钮高度 < 36px**
   - 修复：`<960px` 引入顶部紧凑视图切换栏（`列表` / `审阅舞台` / `人工治理` 三栏切换，避免 2800px 纵滚），所有可点击按钮/标签高度提升至 `>= 40px`，6 个视图 Tab 支持横向平滑滚动不孤行。
9. **[UX · Data Clarity] 顶栏 `待探索 1` 与 `02 · 待探索队列 3` 口径矛盾，且 `显示全部 (3)` 点击无变化**
   - 修复：统一口径——默认队列仅显示真正待处理的 `pending` 项（与顶栏 `待探索` 数字 100% 一致）；已进入 `03 · 标本库` 的 `analyzed/curated` 仅在切到“显示全部”时展示；无隐藏项时隐藏或禁用切换按钮。
10. **[Agent · Discoverability] `README.md` 与 CLI `--help` 缺少 specimen 完整命令流与默认值说明**
    - 修复：`README.md` 增加 5 步 specimen CLI 速查表并明确区分“模式抽签 `patterns/validate_catalog.py --roll`”与“标杆抽签 `scripts/specimen_store.py specimen roll`”；补全 `capture_specimen.mjs --help` 和 `specimen_store.py` 子命令的默认值、参数含义与自动注册说明。

---

## P2（体验与工程打磨 · 8 项，本轮一并收口）

1. **[UX]** 右侧表单编辑未保存时增加清晰 `未保存` 脏状态指示，切标本前轻提示。
2. **[UX]** 缩短 `关注点` placeholder 防止截断；舞台 `<h1>` 限 2 行省略并保留 `title` 悬停完整标题。
3. **[Agent-UX]** `README.md` 补 1 行隔离解剖师输入/输出契约速查。
4. **[Tech]** `capture_specimen.mjs` 支持 Chromium 回退、CLI 缺参检查、超长页 `fullPage` 容错、`--title` 传空不写 slug、原子目录切换。
5. **[Tech]** 审阅台筛选栏补齐 `已丢弃 (discarded)` 恢复入口；修复 `renderInlineMd` 链接与行内代码解析顺序；缺失 `curation.json` 时自动友好提示。
6. **[Tech]** `serve_workbench.py` 拒绝 `%00` 空字节、补 `do_HEAD`、静默 `BrokenPipeError`、端口绑定失败友好提示。
7. **[Tech]** `pipeline.json` Stage 3 补齐 `scripts/specimen_store.py` 与 `patterns/specimens/` 接入声明。
8. **[Tech]** `tests/test_specimen_contracts.py` 扩展为完整单元 + HTTP 集成 + 安全/容错/slugify 对齐测试套件。
