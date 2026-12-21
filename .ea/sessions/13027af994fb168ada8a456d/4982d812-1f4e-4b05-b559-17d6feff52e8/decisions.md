# Design Decisions (Round 1)

## ADR-R1-01：瘦平台、强模型、原子工具（零定时任务、零爬虫调度）
- **背景**：最初讨论过用 OpenCode automation 做每周定时巡检雷达，但会引入后台维护成本和低信噪比网页噪音。
- **决策**：取消所有定时巡检与自动调度。平台仅维护 `inbox.jsonl` 待办队列、4 实体数据契约、原子采集脚本和人类拍板审阅台；何时抓取、何时解剖、何时评审均由用户直接指令 Agent 完成。
- **取舍**：牺牲“无人值守自动抓取”，换取 100% 人工可控的源头信噪比和零后台运维负担。

## ADR-R1-02：人类治理层（`curation.json`）与机器产物（`capture/`、`teardown.md`）物理分离
- **背景**：网站会改版，Agent 解剖也可能升级重跑。若把人类标签和评语混写在 `teardown.md` 或 `manifest.json` 中，重跑极易覆盖人类决策。
- **决策**：将 `curation.json` 独立存放，并规定代码级不变量——任何采集、初始化或解剖脚本都禁止覆盖已存在的 `pool_decision`、`lifecycle`、`human_tags`、`human_notes`、`allow_as_explore_ref` 和 `usage`。且新建标本默认 `pool_decision = "archive_only"`，必须经人类显式拍板才可进入 `in_pool` 抽签池。

## ADR-R1-03：Playwright 采集器遵循契约而非垄断采集方式
- **背景**：普通公开官网用 Playwright 一键采集最高效，但部分需登录/强反爬站点可能需 Agent 用 `ego-browser` 或手动保存。
- **决策**：提供 `scripts/capture_specimen.mjs` 作为默认原子采集实现（复用本机 `/usr/bin/google-chrome` 与 `../ui-ux-walkthrough/site/node_modules/playwright-core`，零额外 npm 安装），但上游 `specimen_store.py` 和下游解剖 Agent/审阅台只依赖 `capture/` 目录契约，不耦合特定浏览器工具。

## ADR-R1-04：审阅台采用零构建 Python + 原生 HTML/CSS/JS（暖纸编辑室风格）
- **背景**：审阅台是内部高频 10 秒拍板工具，需要极快启动、局域网 `192.168.10.10` 无认证直达、且无前端构建链负担。
- **决策**：采用 `scripts/serve_workbench.py`（纯 Python 标准库 `ThreadingHTTPServer`）提供静态页与 JSON API，前端 `workbench/` 采用原生 ESM + 现代 CSS，沿用暖白纸张底 + 清晰信息层级 + 无大卡片压迫感的设计语言，支持桌面与移动端直接看图拍板。

---

## Round 1 TRIAGE · 根因聚类与 Round 2 决策（P0=1, P1=10, P2=8）

全部 1 项 P0 与 10 项 P1 均为明确阻断项（无不确定性，无需 Spike），归并为 4 个根因簇，进入 Round 2 DESIGN → BUILD 一次性根治，并顺带收口 8 项 P2：

1. **簇 A · 安全边界与静态资源隔离（P0-1 + P1-6 + P2-6）**
   - 根因：`/specimen-asset/` 未隔离外部未受信 HTML/SVG，且前端未校验外部 URL 协议与 CSS 颜色值。
   - 决策：`/specimen-asset/` 仅允许光栅图片内联返回并强制 `X-Content-Type-Options: nosniff`，其余文件返回 `403`（或下载附件 + `Content-Security-Policy: sandbox`）；前端强制 `^https?://` 与合法 CSS 颜色白名单；补齐 `%00` 拒绝、`do_HEAD` 与断连静默。
2. **簇 B · 存储并发、状态机单调性与契约统一（P1-1/2/3/4/5/7 + P2-4/7/8）**
   - 根因：缺少原子写+文件锁、状态迁移缺少单调守卫、前端保存表单误传 `pool_decision`、`capture_specimen.mjs` 与 `specimen_store.py` 各自实现 slugify、且 `validate_all` 缺少损坏 JSON 容错与模式引用校验。
   - 决策：统一 `atomic_write_text` + `fcntl.flock`；`update_inbox_status` 默认单调前进；前端表单与一键拍板解耦；JS/Python 共享严格一致的 `slugify` 与 URL 归一化规则；补齐 `$defs.manifest`、模式 ID 引用完整性、损坏 JSON 优雅降级及 HTTP 集成测试。
3. **簇 C · 审阅台移动端与队列口径（P1-8/9 + P2-1/2/5）**
   - 根因：移动端沿用桌面三栏垂直堆叠且触控目标过小；`待探索` 顶栏按 `pending` 统计而队列默认混入 `analyzed`。
   - 决策：`<960px` 引入顶部三态切换栏（列表 / 舞台 / 治理）+ `>=40px` 触控目标 + 横向可滚视图 Tab；队列默认仅展示 `pending`（与顶栏口径 100% 一致），有隐藏项才显示“显示全部”；补齐 `discarded` 筛选、脏状态提示、`h1` 两行省略与 Markdown 行内解析修复。
4. **簇 D · 协作 Agent CLI 与入口可发现性（P1-10 + P2-3）**
   - 根因：`README.md` 未列出 specimen 完整 5 步命令流且与 `validate_catalog.py --roll` 易混淆，CLI `--help` 缺默认值与自动注册说明。
   - 决策：在 `README.md` 补齐 specimen 5 步 CLI 速查表与隔离解剖 I/O 一句话契约；完善 `capture_specimen.mjs --help` 与 `specimen_store.py` 各子命令帮助文本。
