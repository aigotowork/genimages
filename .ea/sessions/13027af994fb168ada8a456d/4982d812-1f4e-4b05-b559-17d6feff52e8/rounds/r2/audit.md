# Round 2 · 定向增量复验报告（BLIND_AUDIT）

- **统计结论**：**P0 = 0，P1 = 0，P2 = 2**（Round 1 全部 1 项 P0、10 项 P1 与 8 项 P2 均已验证清零）
- **复验范围**：仅针对 Round 1 报告的 P0/P1 修复与相关 diff 进行双轨独立定向复验。

---

## 一、技术与安全复验轨（PASS · 0 P0 / 0 P1 / 2 P2）

- 自动化验证：`python3 -m unittest discover -s .sketches/product-site-methodology/tests -v` **7/7 PASS**；`specimen_store.py validate` **PASS**。

| 编号 | 原问题 | 状态 | 验证证据 |
|---|---|---|---|
| **P0-1** | `/specimen-asset/` 同源存储型 XSS | **PASS** | `serve_workbench.py` 强制光栅图片白名单（`.png/.jpg/.jpeg/.webp`），`.html`/`.svg` 返回 `403`，所有响应附 `X-Content-Type-Options: nosniff`。 |
| **P1-1** | 并发读写缺少原子写入与文件锁 | **PASS** | `specimen_store.py` 全部读写变更使用 `fcntl.flock` + `tempfile.mkstemp` + `os.fsync` + `os.replace`。 |
| **P1-2** | 重采/解剖倒退 `inbox.jsonl` 状态 | **PASS** | `update_inbox_status` 默认单调前进，禁止机器步骤回退 `curated`/`skipped`（除非 `force=True`）。 |
| **P1-3** | 保存备注误触发 `curated_at` | **PASS** | `app.js` `handleSaveCuration` 不再发送 `pool_decision`；单测与 HTTP 集成测试证实仅保存备注时 `curated_at` 保持 `null`。 |
| **P1-4** | JS/Python `slugify` 与 URL 归一化偏差 | **PASS** | `capture_specimen.mjs` 与 `specimen_store.py` 对齐 60 字符截断后再去尾 `-` 及非默认端口处理，跨语言对齐测试通过。 |
| **P1-5** | 损坏 JSON 导致 `/api/state` 与 `validate` 崩溃 | **PASS** | `_safe_load_json` 优雅容错并结构化上报；`serve_workbench.py` 顶层异常返回 JSON `500`。 |
| **P1-6** | `app.js` DOM XSS / CSS 注入点 | **PASS** | `stageUrl.href` 校验 `^https?://`；`colorCell` 严格校验 `SAFE_CSS_COLOR_RE`。 |
| **P1-7** | Schema 与 `validate_all` 契约漂移 | **PASS** | `curation_path()` 校验 `SLUG_RE`；`specimen-schema.json` 补齐 `$defs.manifest`；`validate_all()` 校验必填字段、`catalog.json` 模式引用完整性与重复 inbox slug。 |

### 遗留 P2 边界观察（非阻断）
1. **显式默认端口归一化**：若用户输入显式 `:80`/`:443`，JS `new URL()` 会自动剥离而 Python `urlparse().netloc` 保留。
2. **`manifest.json` 扩展校验**：`validate_all()` 已校验 `schema_version` 与声明文件存在性，可进一步补齐 `$defs.manifest` 其余必填键及 `use_count` 排除 `bool`。

---

## 二、盲评体验与协作 Agent 轨（PASS · 0 P0 / 0 P1 / 0 P2）

仅凭 `http://192.168.10.10:8818/`、`README.md` 与 CLI `--help` 独立复验：

| 编号 | 原问题 | 状态 | 实测证据 |
|---|---|---|---|
| **P1-8** | 移动端 `390×844` 三栏堆叠与触控目标过小 | **PASS** | 顶部三态切换栏单行呈现（`130×41px`）；点选标本自动切至 `审阅舞台`（标题 `y=146`、首屏截图 `y=480` 立即可见）；`.view-tabs` 单行横向滚动无孤行；三栏全部可见按钮高度 `40px–78px`，`0px` 横向溢出，`0` 控制台报错。 |
| **P1-9** | 顶栏与队列 `待探索` 口径矛盾及切换失效 | **PASS** | 默认顶栏 `待探索 1`、队列徽章 `1`、列表展示 `1` 条 `pending`；点击 `显示全部 (3)` 展开为 `3` 条并切换 `1 / 3` 与 `仅看待探索`，收起恢复正常。 |
| **P2-1/2/5** | 脏状态提示、`已丢弃` 筛选、占位符与标题省略 | **PASS** | 编辑备注即时展示 `未保存` 徽章，保存后清除且不误改 inbox 状态；`已丢弃` Tab 存在；`关注点 (hero…)` 无截断；舞台标题双行省略清晰。 |
| **P1-10 & P2-3** | `README.md` 与 CLI `--help` 可发现性 | **PASS** | `README.md` 明确区分模式抽签与标杆抽签并给出隔离解剖 I/O 契约；`capture_specimen.mjs --help` 与 `specimen_store.py --help` 默认值与参数格式完整无歧义。 |
