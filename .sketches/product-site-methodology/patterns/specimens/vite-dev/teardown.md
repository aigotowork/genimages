# 标杆解剖卡：Vite — 首屏双栏快启与细线网格技术官网

- **标本 ID**：`vite-dev`
- **来源 URL / 提交**：`https://vite.dev/`
- **采集日期**：2026-12-21
- **quality_profile**：`all-round`（信息架构/转化路径清晰度与视觉/网格工艺双优）
- **对应分类**：`hero-opening` | `conversion-trust`
- **服务心理阶段**：`Orient` | `Prove` | `Convert` | `Trust`
- **allow_as_explore_ref**：`false`（默认禁止在发散期直接喂原图）
- **双视口实拍切片**：
  - 桌面 `1440×900`：`capture/screens/1440-fold-1.png`（及次屏 `capture/screens/1440-fold-2.png`）
  - 手机 `390×844`：`capture/screens/390-fold-1.png`

---

## 1. 它解决了什么核心问题？（5 秒判断）
- **访客来到这一屏时的怀疑/需求**：前端开发者或技术决策者需要快速确认三件事——它到底是什么工具、是否支持自己现有的包管理器/技术栈、以及能否在几秒内跑起来而不是陷入冗长配置。
- **它如何在不靠长篇大论的情况下建立认知或信任**：
  1. 首屏文字极度克制（`first_fold_word_count: 40`）：6 词 H1（`The Build Tool for the Web`）直接定性品类，1 句副标题点明速度与定位，零废话。
  2. 把“行动”和“低摩擦试用”直接并置：左侧主次双按钮（`Get Started` + `View on GitHub`）正下方紧贴 5 个包管理器切换 Tab（`npm / Yarn / pnpm / Bun / Deno`）与一行可复制命令 `$ npm create vite@latest`，无需跳文档就能上手。
  3. 首屏底沿与第二屏即时补强证据：细线分隔的顶级团队 Logo 带（OpenAI / Shopify / Stripe / Linear / ClickUp / Wiz）建立社会认同，第二屏直接给出真实终端启动耗时（`VITE v7.1.5 ready in 159 ms`）与真实 HMR API 代码（`import.meta.hot.accept`），用工程证据兑现“快”的承诺。

## 2. 静态态与手机首屏核对
- **零操作静态帧**：
  - 不点任何控件时，桌面 `1440×900` 首屏已经完整交付：品类定位（H1 + 副标题）、两条主转化入口（文档/仓库）、默认选中的 `npm` 一行启动命令、右栏“`.CSS` / `.JS` / `.HTML` / `.JSON` 汇入构建核心”的机制图解，以及底沿的信任背书标题。
  - 零视觉/语义树（`semantics.json`）下，H1→H2 大纲完整覆盖 Orient → Experience → Foundation → Ecosystem → Community Proof（`80k+` Stars / `80m+` Weekly NPM）→ MIT Open Source → Footer CTA；已声明 `has_reduced_motion_css: true`。
- **390×844 折叠表现**：
  - 导航栏收敛为 `Logo + 搜索图标 + 汉堡菜单`，首屏改为居中单列堆叠：`BY VOID(0)` → H1 → 副标题 → 并排双按钮（`Get Started` / `View on GitHub`）→ 等距核心图解 → 底部露出 `Trusted by the world's...` 引导继续滚动。
  - **保留项**：核心承诺、双 CTA 与机制图解在 844px 折叠线内完整可见。
  - **结构取舍/短板**：桌面首屏最具转化力的内嵌 CLI 命令切换框（`$ npm create vite@latest`）在 390 首屏被移出首屏视野，手机端访客需额外操作或下滚才能看到一行命令。

## 3. 剥离皮囊：可迁移基因 vs 禁抄原品牌皮囊
| 维度 | 可迁移的结构/节奏基因（可学） | 原品牌皮囊（严禁照搬） |
|---|---|---|
| 空间与比例 | 1px 细线构建全站结构骨架（顶栏底线、首屏 50/50 中线、底沿背书带、第二屏双栏分割），完全摒弃厚重圆角大卡片与重阴影；桌面首屏左栏把“承诺 + CTA + 一行快启命令”收拢在同一垂直阅读带内 | 深炭黑底（`rgb(22, 23, 29)`）配高饱和紫电霓虹边框与发光底图；右栏等距 3D 芯片/闪电图形；`BY VOID(0)` 母品牌联名角标 |
| 信息层级 | 6 词以内直白品类 H1 + 1 句副标题 + 1 主 1 次按钮 + 内嵌多环境（包管理器）单行快启终端；第二屏以“核心主张 H2 → 左实测终端截图 / 右真实 API 代码”兑现承诺；尾部明确交代开源许可（MIT）与历史版本索引 | 仅因 Vite 行业统治力才成立的极简宣言腔（“The Build Tool for the Web”）；OpenAI/Stripe/Linear 级 Logo 墙与框架作者名人引语；将 `80k+`/`80m+` 数字直接标为 `H2` 的非严格标题语义 |
| 交互与微动效 | 默认预选最主流环境（`npm`）的 Radio Tab 切换单行命令并配独立复制按钮；顶部集成 `Search Ctrl K` 与版本下拉；严格尊重 `prefers-reduced-motion`；不靠滚动隐身动画遮挡首屏内容 | 按钮外圈的渐变紫光描边特效与终端背后的紫色斜纹光束背景图 |

## 4. Anti-Cargo-Cult（什么情况下照搬它会翻车？）
- **禁用条件 1（知名度错配导致 H1 空洞）**：Vite 已经是事实标准，所以 6 词定语 `The Build Tool for the Web` 不会引发理解门槛。如果新产品或细分工具照搬这种“宏大定冠词 + 极简 1 句介绍”，陌生访客 5 秒内会完全不知道它解决什么具体痛点、和现有方案差在哪。
- **禁用条件 2（抽象图解替代真实产物）**：Vite 的核心价值在底层构建管线（无固定 GUI），因此右栏放抽象等距节点图是合理妥协。如果你的产品本身有清晰 UI、可视化工作台或具体输出产物，照搬抽象概念图会浪费 50% 首屏黄金面积，应替换为真实界面或确定性产出标本。
- **禁用条件 3（窄屏丢掉核心快启入口）**：直接照搬其 390 响应式策略，会把最具转化力的“一行命令/复制入口”挤出手机首屏；对重 CLI 或 Copy-to-Agent 的工具，移动端应优先保证核心快启块或明确锚点直达。
- **禁用条件 4（标题层级语义漂移）**：其 `semantics.json` 中存在多个无 `aria-label` 的 `svg[role="img"]`，且把统计数字 `80k+`/`80m+` 设为 `H2`、板块标题 `Loved by the community` 反设为 `H3`，复刻时必须修正为严格语义层级。

## 5. 提炼出的模式/原语映射
- 关联 `patterns/catalog.json` ID：`asymmetric-proof-stage`, `capability-aware-clipboard`, `transparent-boundary-footer`
- 可抽离的微代码原语：`patterns/primitives/capability-clipboard.ts`（对应首屏多包管理器命令切换与安全复制反馈）
