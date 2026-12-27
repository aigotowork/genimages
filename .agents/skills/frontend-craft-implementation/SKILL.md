---
name: frontend-craft-implementation
description: High-craft UI implementation from design tokens, VisualContract, and Design Kits: visual authority, anti-slop guardrails, 7 interactive states, and pre-walkthrough ux-walkthrough probe.
---

# Frontend Craft Implementation — 高工艺前端实现与即时探针门禁

本 Skill 指导 Agent 将设计规范、视觉契约与产品屏级规格转化为高审美、高可用、零低质套路的前端实现，并在交棒 Clean-Room 走查前用 `ux-walkthrough probe` 完成即时机器体检。

## 一、编码前读取契约、Token 与视觉权限定级

动写任何样式或组件前，先读取当前产品的单一事实源，并扫描现有代码库的组件、样式变量与布局原语：

```bash
# 1. 实现 ProductProject 屏级视图前，读取垂直切片或屏级上下文（实体、流程、状态、线框与规格）
genimages product context <id> --focus screen:<sid>   # 或 --focus slice:<iter_or_journey_id>

# 2. 读取 ProductProfile、5 维视觉语法与结构化 Token（colors/fonts/font_sizes/radii/spacing）
genimages design show --group <g>

# 3. 一键导出工程 Token（CSS Variables / Tailwind v4 @theme / W3C DTCG JSON）
genimages design export-tokens --group <g> --format css|tailwind|w3c-json --out src/styles/tokens.css

# 4. 导出 VisualContract，获取已批准的无字 asset 素材路径与 baseline 验收范围
genimages contract export --group <g>

# 5. 编译 <3000 tokens 黄金切片施工图纸（打破大模型均值回归，按 surface_mode 严格品类隔离）
ux-walkthrough kit compile --surface-mode <operate|persuade|experience|read> --target <ProductName>
```

> **评委与选手分离**：本 Skill 负责消费 `ux-walkthrough kit compile` 产出的施工图纸（含精确物理参数、原语与 `DO NOT COPY` 禁抄红线）一次成型实现，**绝不**把实现上下文泄漏给下游 `ui-ux-walkthrough` Clean-Room 盲审。若目标为 `persuade`（官网/落地页），同步遵守去 AI 味黑名单与首屏三问检验（`tools/ui-ux-walkthrough/docs/research/COPY-AND-SIMPLIFICATION.md`）。

### 视觉权限定级（Visual Authority Classification）

在新建 CSS 或 UI 原语前，必须先对当前任务做 4 选 1 定级，禁止盲目覆盖既有设计体系或重复造轮子：

1. **`Preserve`（严格继承）**：在既有成熟界面内新增功能或局部模块，100% 复用现有组件库、Token 与布局骨架，零新增私有样式体系。
2. **`Expand`（增量扩展）**：沿用既有品牌与表面语法，仅补齐缺失的语义 Token、状态变体或新业务组件，不替换原有色板与字阶。
3. **`Replace`（获批重塑）**：已明确批准的视觉改版或局部重构，按新 `VisualContract` 与导出 Token 完整替换旧样式，同步清理废弃样式无残留。
4. **`Create`（从零建立）**：全新产品或独立工作台，直接以导出的 `DesignSystemSpec.tokens` 建立完整变量层与基础原语。

### 契约绑定与模式敬畏
- **Token 绑定**：CSS 变量 / Tailwind theme 严格映射到 `DesignSystemSpec.tokens`，禁止在业务组件中散落硬编码色值或随意偏离字阶与圆角。
- **模式敬畏**：若 `surface_mode` 为 `operate` / `read`，严守 `.pm/ux-scene-graph.yaml` 锁定的点击预算与键盘流；若为 `persuade` / `experience`，严格参照 `baseline` 的网格比例与 `asset` Plate 还原。
- **不越界对照**：`inspiration` 仅参考气质，不作像素对齐依据；`asset` 仅用于局部视觉素材装配。
- **编码前快检**：确认本次修改的视觉权限级别、当前 `color_strategy`、目标屏的必填数据态列表，以及是否存在可复用的既有 UI 原语。

## 二、工艺纪律与 2026 反平庸护栏（Anti-Slop Guardrails）

### 排版、色彩与表面核心约束
- **同屏视觉层级 ≤ 3 级**（主标题/核心主体 → 次级元信息 → 辅助操作），首屏 3 秒内第一落点必须是核心内容；正文阅读宽严格控制在 `45–75ch`。
- **数据与对比度底线**：指标、计数、时间戳统一 `font-variant-numeric: tabular-nums`；严格遵循 `color_strategy`（`restrained` / `committed` / `full_palette`）与单主强调色克制；正文对比度 ≥ 4.5:1，大号文字与控件 ≥ 3:1。
- **单点克制与减法原则**：把视觉张力集中在 1 处核心焦点（避免处处加戏），完成后审视并拿掉一件多余装饰；优先用间距、字重与对齐建立层级，而非堆叠边框与卡片。

### 经典与 2026 第二代 AI 平庸套路红线（严禁出现）
- **经典低质装饰**：禁止嵌套卡片膨胀（大圆角大留白包两行字）、卡片统一挂无意义 `border-left` 彩条、每个标题强配图标方块盒、无理由的紫/青霓虹渐变、大段教导式说明废话、原始 JSON 倒进小滚动框，以及 `window.alert` / `window.confirm` 原生弹窗泄漏。
- **模板化眉标与元数据噪音**：禁止在每个区块标题上方强塞追踪拉宽的全大写英文眉标（ALL-CAPS eyebrows），禁止用 `A · B · C` 中点串堆砌无区分度的元数据条。
- **伪序号与泛滥箭头**：禁止给非顺序、非步骤卡片贴装饰性 `01 / 02 / 03` 编号；禁止在每个按钮或链接末尾无脑追加 `→` 箭头。
- **Emoji 冒充 UI 图标**：禁止将 Emoji（如 🚀、✨、🔥、⚙️）用作按钮、导航、标签、标题等界面 Chrome 图标，统一使用矢量图标体系。
- **等宽字体装腔**：禁止把 Monospace 字体当“科技感皮肤”套在普通正文、副标题或宣传语上；等宽字体仅用于代码、ID、快捷键、日志与结构化数据。
- **死链接与空交互占位**：禁止残留 `href="#"`、空壳 `onClick={() => {}}`、或写着 `TODO` / `Coming soon` 的无效按钮与菜单项。
- **反套路惯性警示**：不要仅仅用“奶油米白 + 衬线 + 陶土红”或“纯黑 + 荧光绿 + 零圆角细线网格”去机械替代紫青渐变；选择品类默认风格的固定反面依然是套路。

### 完整状态机、响应式与可测性钩子
- **全状态完备**：所有数据视图与交互控件覆盖 `default`、`hover`、`focus-visible`、`loading`（骨架屏匹配目标几何）、`empty`（有引导动作，绝不留白）、`error`（可恢复操作）、`success`。
- **防误触与防丢数**：异步操作带加载锁防连点；表单有未保存改动（dirty state）或输入框聚焦/IME 合成态时，按 `Esc` 不得静默丢弃用户输入。
- **双视口验证**：同时适配 `1440x900`（桌面）与 `390x844`（移动端），零横向溢出、零顶栏遮挡、移动端输入框字号 ≥ 16px（防 iOS 自动缩放）、热区 ≥ 24px（核心控件 36–44px）。
- **交互本体钩子**：为 `.pm/ux-scene-graph.yaml` 登记的关键区域与控件绑定稳定 `data-ux-id` 属性，便于探针与走查精确定位。

## 三、按需加载参考手册（JIT References）

编写样式、组件、微文案、动效或路由交互前，按当前任务按需读取对应深度规范：

- **`references/craft-standards.md`**：排版微工艺（`45–75ch` 行宽、字距反比律、标题亲密性、`tabular-nums`、Unicode 标点与 JSX 转义陷阱、移动端 16px 下限）、色彩与表面层次（`restrained`/`committed`/`full_palette`、单强调色相、WCAG AA、深浅模式表面与细描边）、完整 7 态矩阵、UI 文案一致性（`1 意图 = 1 标签`）、减法过滤与探针前机械自检清单。
- **`references/motion-and-navigation.md`**：动效频率门禁（`100+/天` 极高频 `0ms` / 微交互 `<150ms` / 面板与抽屉 `200–300ms` 强 `ease-out`、`prefers-reduced-motion`、CLS `< 0.1` 占位）与导航呈现语义（`push` / `replace` / `modal` / `sheet`、焦点陷阱、脏表单 `Escape` 保护与返回拦截边界）。

## 四、修改后即时体检门禁（`ux-walkthrough probe`）

每次完成前端 UI 改动后，**立即**运行统一探针检查（传入 Group 与工作区以启用 Token 漂移检测）：

```bash
# 静态文件扫描（自动按 Group 读取设计规范检查 Token 漂移与机械完成度）
ux-walkthrough probe <file-or-dir> \
  --group <g> --workspace <genimages-dir>

# 在线 URL 双视口活页探针（无头 Chrome 注入 dom-invariants + 本地 axe-core + 反模式）
ux-walkthrough probe http://127.0.0.1:<port>/ \
  --live --viewports 1440x900,390x844 --group <g> --workspace <genimages-dir> \
  --out .pm/experiments/<run>-probe.json

# 一键安装轻量编辑期/提交前 UI 探针 Hook（仅改 UI 文件时触发）
genimages hook install --target <project-dir> --group <g> --workspace <genimages-dir> --kind git-pre-commit

# 或单文件即时扫描
python3 <genimages-dir>/scripts/ui-probe-hook.py <edited-file> --group <g> --workspace <genimages-dir>

# 探针 0 硬缺陷 + visual-diff 达标后，将已验证代码配方回流全局风格家族
genimages catalog add-recipe --json @recipe.json --global --dir <genimages-dir>
```

**分层处置标准**：
1. **`hard_defects`（硬缺陷 · P0/P1）**：无障碍阻断（对比度/焦点/语义）、元素遮挡或视口溢出、破图、脚本报错、原生 `alert/confirm` 泄漏、死链接/空壳控件、基准区域严重裁切 —— **必须 100% 清零**，否则不得交棒走查。
2. **`advisory`（审美建议 · P2/P3）**：嵌套卡片、单侧色条、标题配图标盒、2026 模板套路、Emoji 充当图标、重复意图标签、Token 轻微漂移 —— 结合当前 `surface_mode` 与场景语境审慎评估与打磨，绝不机械盲改，也不把风格建议伪装成阻断缺陷。

### 交付前五步闭环

1. **契约与定级**：先读屏级上下文、导出 Token 与 `VisualContract`，明确 `Preserve / Expand / Replace / Create`。
2. **按需读规范**：实现排版、色彩与文案前读 `references/craft-standards.md`；涉及动效、弹窗、抽屉与路由前读 `references/motion-and-navigation.md`。
3. **状态与钩子**：补齐 7 态分支、双视口布局、移动端 16px 输入下限与 `data-ux-id` 钩子。
4. **机械归零自检**：确认 0 死控件、0 缺失数据态、0 图标 Emoji、0 越界圆角/色值、0 重复意图标签。
5. **探针门禁过检**：运行 `ux-walkthrough probe` 将 `hard_defects` 100% 清零，并结合语境审视 `advisory` 项。

探针 `hard_defects == 0` 且双视口人工/截图自检无硬伤后，交由 `ui-ux-walkthrough` 执行独立的 Clean-Room 体验走查与基准复核。
