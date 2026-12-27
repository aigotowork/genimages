# Frontend Craft Standards — 排版微工艺、色彩表面、状态机与文案自检

本参考手册在编写页面布局、样式 Token、数据组件与界面文案时按需加载，补齐静态规则之外的高工艺细节。

## 一、排版微工艺（Typography Micro-Craft）

| 维度 | 执行标准 | 常见失误与避坑 |
|---|---|---|
| **阅读行宽（Measure）** | 长文与说明段落控制在 `45–75ch`（推荐 `max-width: 65ch`） | 宽屏下让正文横跨 1200px，导致眼球回扫错行 |
| **行高（Line-Height）** | 正文 `1.4–1.6`（衬线体略大于无衬线体）；大标题与展示字 `1.1–1.25` | 标题沿用正文 `1.5` 行高显得松散，或正文压到 `1.2` 窒息 |
| **字距反比律（Size-Inverse Tracking）** | 展示级大标题收紧（`-0.02em` ~ `-0.04em`）；正文保持 `0`；短小微型标签微松（`+0.05em` ~ `+0.10em`） | 对大标题加正字距，或对长段正文强行加宽字距 |
| **亲密性间距（Proximity）** | 标题**上方外边距必须明显大于下方外边距**（如 `margin-top: 2rem; margin-bottom: 0.5rem`） | 上下间距相等，导致标题与所属正文脱离、归属模糊 |
| **等宽数字（Tabular Nums）** | 指标、价格、计数、百分比、时间戳、表格数值统一 `font-variant-numeric: tabular-nums` | 倒计时或实时计数跳动导致整行水平抖动 |
| **强调克制** | 粗体与斜体二选一，**禁止同时加粗+斜体**；禁止在标题中把单个词随意染成强调色装点 | 多重强调叠加削弱真正的主次关系 |
| **移动端字号底线** | 移动端 `<input>`、`<textarea>`、`<select>` 计算字号 **≥ 16px**（正文建议 15–16px） | 小于 16px 会触发 iOS Safari 聚焦自动放大页面，破坏视口 |

```css
/* 排版微工艺基础基准 */
.prose-block { max-width: 65ch; line-height: 1.55; letter-spacing: 0; }
.display-heading { line-height: 1.15; letter-spacing: -0.025em; margin-top: 2rem; margin-bottom: 0.5rem; }
.micro-label { font-size: 0.75rem; letter-spacing: 0.06em; }
.metric-value { font-variant-numeric: tabular-nums; }
@media (max-width: 768px) {
  input, textarea, select { font-size: 16px; }
}
```

### Unicode 标点与 JSX 转义纪律
| 场景 | 正确写法 | 避坑与 JSX 转义提示 |
|---|---|---|
| **破折号（Em dash）** | `—`（`\u2014`） | 禁止用双连字符 `--` 代替破折号 |
| **范围连接（En dash）** | `–`（`\u2013`，如 `10–20`） | 数字、日期、时间区间用 en dash，不用减号 `-` |
| **省略号（Ellipsis）** | `…`（`\u2026`） | 禁止手打三个英文句点 `...` |
| **尺寸与倍率** | `×`（`\u00d7`，如 `1440×900`） | 禁止用字母 `x` 替代乘号 |
| **弯引号（Curly quotes）** | 展示文案用 `“”` / `‘’` | JSX 属性定界符必须保持直引号 `""`；JSX 文本节点遵循 `react/no-unescaped-entities`，必要时用 `{"…"}` 或转义码点，避免裸露未转义 `>`、`}` |

## 二、色彩、表面层次与浏览器微细节

### 色板策略与单轴锁死
- **遵循 `color_strategy`**：
  - `restrained`：大面积中性底色 + 1 个克制强调色，适合高频工具、工作台与阅读界面。
  - `committed`：明确的品牌主色基调 + 严格受控的同族明度阶梯。
  - `full_palette`：多色语义分区（如看板、数据分类），仍须共享统一的饱和度与明度纪律。
- **单主强调色相**：全界面只保留 **1 个非语义主强调色相**（成功/警告/危险等语义状态色独立管理，不计入主强调色）。
- **单中性灰族锁死**：全站统一使用**暖灰**或**冷灰**中的一种中性色系，禁止在同一页面混用偏蓝冷灰与偏黄暖灰。
- **单圆角标尺**：严格遵循 `DesignSystemSpec.tokens.radii` 的有限阶梯（如 `sm/md/lg/full`），嵌套容器遵循 `外圆角 = 内圆角 + 内边距` 的视觉同心关系。

### 对比度、深浅模式与空间法则
- **WCAG AA 硬底线**：常规正文对比度 **≥ 4.5:1**；大号文字（≥ 18px 粗体或 ≥ 24px 常规）及图标、输入框边框、焦点环等 UI 控件对比度 **≥ 3:1**。
- **深浅模式表面层次校准**：
  - 深色模式禁止纯 `#FFFFFF` 直接压在纯 `#000000` 上（易产生光晕疲劳）；使用带轻微色相倾向的深灰层级（底板 → 卡片 → 浮层逐级微提亮），配 `1px` 低透明细描边（如 `rgba(255,255,255,0.08–0.12)`）替代厚重黑阴影。
  - 浅色模式以微差底色、`1px` 细描边与柔和低扩散阴影区分层级，避免重灰大阴影。
- **先间距，后容器**：优先用字号差、字重差、对齐轴线和留白建立分组；只有在信息边界确实模糊时才加边框或背景卡片。容器内部排列优先使用父级 Flex/Grid `gap`，而非在子元素上零散堆叠 `margin`。
- **浏览器微细节**：统一定义 `:focus-visible` 焦点环、`::selection` 选中态、`caret-color`、`text-underline-offset` 与细滚动条样式；确保下拉菜单、Tooltip、Popover 不会被祖先元素的 `overflow: hidden` 裁切；保留 `forced-colors` 高对比度模式下的边框可见性。

```css
/* 表面层级与浏览器微细节基准（具体色值绑定导出的 DesignSystemSpec Token） */
[data-theme="dark"] {
  --surface-base: var(--color-bg-base);
  --surface-raised: var(--color-bg-raised);
  --surface-overlay: var(--color-bg-overlay);
  --border-hairline: color-mix(in srgb, var(--color-text-primary) 10%, transparent);
}
:focus-visible { outline: 2px solid var(--color-accent); outline-offset: 2px; }
::selection { background: color-mix(in srgb, var(--color-accent) 24%, transparent); }
a { text-underline-offset: 0.18em; text-decoration-thickness: 1px; }
@media (forced-colors: active) {
  button, [role="dialog"], input, select { border: 1px solid CanvasText; }
}
```

## 三、完整数据与交互状态矩阵

任何接入异步数据或可交互的视图，禁止只写“有数据时的默认态”，必须完整覆盖以下 7 态：

| 状态 | 工程与体验要求 |
|---|---|
| **`default`** | 信息层级清晰，主操作唯一且一眼可辨 |
| **`hover`** | 仅在 `@media (hover: hover)` 生效，轻量表面/边框变化，不引发布局跳动 |
| **`focus-visible`** | 键盘 Tab 可达，高对比度轮廓环不被容器裁切 |
| **`loading`** | 骨架屏严格匹配真实内容的高度与列宽几何（防止 CLS 跳动）；按钮异步提交时带加载锁防连点 |
| **`empty`** | **绝不留白板**；用一句清晰说明解释当前为何为空，并提供 1 个直接可执行的创建/重置主操作 |
| **`error`** | 明确指出“什么失败了 + 如何恢复”（如重试按钮、修正输入项）；禁止空泛道歉或裸露堆栈/状态码 |
| **`success`** | 轻量即时反馈（内联状态变更或简短 Toast），不中断用户连续操作流 |

## 四、UI 文案一致性、减法过滤与探针前自检

### 文案纪律（`1 意图 = 1 标签`）
- **用户视角命名**：用用户理解的领域词而非底层实现词（用“通知设置”而非“Webhook 配置”）。
- **主动语态具体动词**：按钮写清动作结果（“保存更改”、“删除草稿”而非笼统的“提交”、“确认”）。
- **端到端动词一致**：同一意图在整套界面内只允许 1 个标准标签，且触发按钮与结果反馈闭环呼应（例如按钮写 `发布`，Toast 反馈写 `已发布`；禁止同页混用 `开始使用` / `立即体验` / `马上开启`）。

### 四问减法过滤（交付前删掉一件多余装饰）
1. 这个边框或卡片底色，换成留白与对齐是否更清晰？
2. 这句副标题或眉标，是否在重复标题已经说明的信息？
3. 这个图标或角标，是否只是为了填补空白而不承担辨识功能？
4. 这处高亮或动效，是否在和页面唯一的主焦点抢注意力？

### 探针前机械完成度自检（Pre-Probe Self-Check）
在运行 `ux.py probe` 之前，快速核对以下 5 项归零指标：
1. **`0` 死控件**：无 `href="#"`、无空壳 `onClick={() => {}}`、无可见的 `TODO` / `Coming soon` 占位按钮。
2. **`0` 缺失数据态**：所有发起请求或读取集合的视图均已实现 `loading`、`empty`、`error` 分支。
3. **`0` 图标 Emoji**：`<button>`、`<a>`、`<nav>`、`<label>`、`<h1>–<h3>` 内不使用 Emoji 充当 UI 图标。
4. **`0` 越界样式**：无脱离 Token 标尺的野生圆角与散落硬编码色值，非语义主强调色相 ≤ 1。
5. **`0` 重复意图标签**：同类主操作在导航、卡片、弹窗与提示中命名完全一致。
