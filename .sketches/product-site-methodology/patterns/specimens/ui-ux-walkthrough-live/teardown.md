# 标杆解剖卡：ui-ux-walkthrough — 全站说服链路（首屏 / 对照 / 证据 / 实景 / 转化）

- **标本 ID**：`ui-ux-walkthrough-live`
- **来源 URL / 提交**：`https://ui-ux-walkthrough.aigotowork.work/`
- **采集日期**：2026-12-21
- **quality_profile**：`all-round`（零视觉信息架构完整立住，同时具备克制的编辑级排版、双视口折叠纪律与真实可交互证据）
- **对应分类**：`hero-opening` | `proof-comparison` | `interactive-demo` | `conversion-trust`
- **服务心理阶段**：`Orient` → `Contrast` → `Prove` → `Outcome` → `Mechanism` → `Experience` → `Convert` → `Trust`
- **allow_as_explore_ref**：`false`（默认禁止在发散期直接喂原图）
- **双视口实拍切片**：
  - 桌面 `1440×900`：`capture/screens/1440-fold-1.png`（第 1 屏）、`capture/screens/1440-fold-2.png`（第 2 屏对照区）
  - 手机 `390×844`：`capture/screens/390-fold-1.png`（首屏折叠）

---

## 1. 它解决了什么核心问题？（5 秒判断）
- **访客来到这一屏时的怀疑/需求**：开发者已经用 AI 写代码、也跑了 Playwright/单测，天然怀疑“测试全绿不就够了吗？这个新工具是不是又一个只会给空泛 UX 建议的 AI 包装？上手会不会很麻烦？”。
- **它如何在不靠长篇大论的情况下建立认知或信任**：
  1. **5 秒品类与场景锚定**：眉标直接点名受众生态（`FOR AI CODING AGENTS · CLAUDE CODE · OPENCODE · CURSOR`），H1 用一句完整场景话（*After AI ships the code, let it use the product like a real user.*）把“自动化测试之后、真实用户使用视角”的空位钉死。
  2. **双出口行动分流**：主按钮直通最低阻力入口（`Hand this to your AI →` 跳 `#quickstart`），次按钮精准承接怀疑者（`See what tests miss` 跳 `#compare`）。
  3. **首屏底沿 4 栏细线结果带**：用 `01 · REAL USE`、`02 · HARD PROOF`、`03 · ROOT CAUSE`、`04 · CLOSED LOOP` 把整站 6 个章节的说服逻辑压缩成 4 条人话承诺，随后第 2 屏立刻用同一任务的左右等权对照（`✓ ALL TESTS PASSED` vs `✗ UX FRICTION CAUGHT`）打穿“单测已足够”的预设。

## 2. 静态态与手机首屏核对
- **零操作静态帧**：
  - 桌面 `1440×900` 首屏无需点击任何控件，完整露出品牌与版本、5 项单行导航、语言切换、眉标、H1、斜体三段式主张、2 句价值说明、主次双 CTA、右侧光学折射主图以及底沿 4 栏细线结果带；首屏字数 116 词，节奏克制、无堆叠大卡片。
  - 第 2 屏静态默认选中第 1 个场景（`Inspect & Copy CLI`），直接并置展示同一 `USER TASK` 下的传统 E2E 4 条全绿输出与 Walkthrough 发现的 4 条真实摩擦、根因组件及客观收口语，零操作即可 30 秒看懂结构性差异。
  - 后文（据 `semantics.json`）在静态态同时呈现 Before/After 实拍双联、原生可展开机器证据抽屉、4 组心理对照 + 4 阶段轨道、真实只读 `/demo/` 嵌入以及默认展开的 `Send to your AI` Prompt，且支持 `prefers-reduced-motion`。
- **390×844 折叠表现**：
  - 顶栏收敛为“Logo + 名称 / 语言胶囊 / 汉堡菜单按钮”单行布局，无溢出无挤压。
  - 首屏单列重排：眉标自然折成 2 行，H1 + 蓝斜体副标题 + 3 行正文 + 并排主次双 CTA（`Hand this to your AI →` 与 `See what tests miss`）+ 下方主图全部落在 `390×844` 首屏内，核心承诺与主行动入口均在折叠线以上高位清晰可见。
  - 注：手机端底沿 4 栏细线摘要顺延至第 2 屏，首屏聚焦“定位 + 行动 + 视觉锚点”，节奏合理。

## 3. 剥离皮囊：可迁移基因 vs 禁抄原品牌皮囊
| 维度 | 可迁移的结构/节奏基因（可学） | 原品牌皮囊（严禁照搬） |
|---|---|---|
| 空间与比例 | 1440 首屏采用“左文右图非对称分栏 + 底沿 1px 细线 4 栏结果带”；第 2 屏采用“顶部 3 场景胶囊 Tab + 共享任务条 + 左右等权对照双栏 + 底部平衡总结句”；全站单行轻量顶栏 + 明确章节编号（`01 /`–`06 /`） | 暖纸米白底色 `rgb(250, 247, 242)`、特定深墨蓝文字与亮钴蓝斜体配色、3D 光学玻璃棱镜折射插画题材、`v4.2.0` 徽章样式 |
| 信息层级 | H1 用“时机 + 动作 + 角色”一句话立定位；全站 H2 严格按 `Orient → Contrast → Prove/Outcome → Mechanism → Experience → Convert → Trust` 递进；对比区先客观承认现有方案做对了什么，再指结构盲区；Quick Start 以“发给 AI 的一键指令”为默认首 Tab，CLI 速查退居次位 | `Plus Jakarta Sans` + 衬线斜体混排字体组合、`Clean-Room / StateFrame / Field Notes / UX Atlas` 专有术语与品牌文案腔调、PolyForm Noncommercial 1.0.0 具体许可条款 |
| 交互与微动效 | 所有控件维持 `44px` 级高度与清晰焦点/状态语义（`tablist`/`tabpanel`/`role=status`）；多视角交互区均提供静态默认选中态与“全屏新标签打开”逃生舱；底层机器格式（YAML/CLI）收纳在原生 `<details>` 抽屉并配能力感知复制按钮 | 细指针光学氛围光、特定玻璃折射隐喻动效及原站具体 URL 查询参数同步方案 |

## 4. Anti-Cargo-Cult（什么情况下照搬它会翻车？）
- **禁用条件 1（首屏右侧盲目放抽象 3D 装饰图）**：本标本首屏右侧是隐喻性的 3D 玻璃棱镜图而非真实产品截图，它能成立是因为底沿 4 栏摘要 + 第 2 屏具体对照 + 第 4 屏真实嵌入立刻补足了实证。若其他产品没有强实证后续，或产品卖点强依赖界面/图像结果本身，照搬抽象概念图会让访客 5 秒内看不懂产物长什么样。
- **禁用条件 2（硬套 6 章节长页结构与 6901px 桌面篇幅）**：本标本桌面总高 `6901px`（手机 `11068px`），是因为它需要同时完成“打破单测误区 → 证明修复闭环 → 解释洁净室方法论 → 嵌入交互图谱 → 给出 Agent/CLI 双轨上手”的复杂认知教育。如果目标是消费级轻量工具或单一直观功能产品，照搬 6 章节长页会造成严重信息冗长与转化流失。
- **禁用条件 3（目标用户不使用 AI 编程助手却把 Copy-to-Agent 当首推入口）**：本标本将 `Send to your AI` 设为默认转化 Tab 高度契合 Claude Code / OpenCode / Cursor 用户；若面向传统企业运维、非技术业务人员或纯 SaaS 登录转化场景，照搬 Prompt 复制框会直接阻断转化。
- **禁用条件 4（对比区做成稻草人贬低对手）**：本标本第 2 屏之所以可信，在于左侧真实列出了 Playwright 4 条断言全绿并明确写清“keep tests for known regressions”。若照搬双栏形式却把现有方案写得一无是处，会立刻引发资深工程师反感。

## 5. 提炼出的模式/原语映射
- 关联 `patterns/catalog.json` ID：
  - `asymmetric-proof-stage`
  - `editorial-manifesto-ledger`
  - `status-quo-vs-discovery-matrix`
  - `paired-before-after-specimen`
  - `collapsible-machine-evidence`
  - `synchronized-mental-model-contrast`
  - `live-static-app-embed`
  - `copy-to-agent-quickstart`
  - `capability-aware-clipboard`
  - `transparent-boundary-footer`
- 可抽离的微代码原语：`patterns/primitives/anchored-magnetic.ts`、`patterns/primitives/capability-clipboard.ts`
