# 模式分类 04：动效与微交互（`motion-atmosphere`）

> **核心使命**：建立精致手感与品牌记忆点，同时把可读性、对比度、热区稳定与 `prefers-reduced-motion` 置于绝对优先位置。**单页最多选用 2–3 种原语。**

| 模式 ID | 适用场景（Best For） | 禁用条件（Avoid When） | 静态兜底 | 状态 |
|---|---|---|---|---|
| `fine-pointer-optical-atmosphere` | 细指针设备下响应鼠标的克制光学环境光或轻视差 | 在触屏/`reduced-motion` 下强行运行；光斑导致文字对比度 <4.5:1 | 退化为柔和静态径向底色，零主线程开销 | `canonical` |
| `anchored-magnetic-feedback` | 主 CTA 的细腻磁吸手感，仅位移内层 `<span>`、外层热区绝对静止 | 直接平移 `<button>`/`<a>` 导致边界抖动；全页小按钮滥用 | 保持标准 `:hover` / `:focus-visible` 高对比态 | `canonical` |
| `view-transition-state-morph` | 160–220ms 控件反馈、显式顶栏净空滚动、实底不透字导航与防误触纵滚 | 正文默认 `opacity: 0` 等滚动才显现；半透明吸顶栏透字 | 无 JS/减少动态下正文默认 `opacity: 1` 立即可读 | `canonical` |

### 关键反平庸红线
- 严禁漂浮粒子、高饱和霓虹光球、假打字动画与永动浮空卡片。
- 严禁点击热区随 hover/磁吸动画发生位移。
- 严禁横向滑动演示块劫持手机端垂直滚动。

完整字段见 [catalog.json](catalog.json)。
