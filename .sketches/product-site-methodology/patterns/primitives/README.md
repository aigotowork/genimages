# 动效与交互原语库（Motion & Interaction Primitives）

> **用途**：沉淀经过真实浏览器与双轨盲审验证的**最小可运行微代码原语**（30–80 行，零外部框架依赖）。Stage 4（前端工艺工程师）直接参考或适配其物理曲线、状态机与无障碍降级，不再每次临场盲写导致热区漂移或剪贴板假成功。

---

## 现有已验证原语

| 原语文件 | 对应模式 ID | 解决的工程与手感难题 | 强制保障 |
|---|---|---|---|
| [anchored-magnetic.ts](anchored-magnetic.ts) | `anchored-magnetic-feedback` | 细指针主 CTA 磁吸手感，同时彻底杜绝外层点击热区漂移 | 仅 `@media (pointer: fine)`、`prefers-reduced-motion` 自动停用、仅位移内层 `.magnetic-inner` |
| [capability-clipboard.ts](capability-clipboard.ts) | `capability-aware-clipboard` | 区分 HTTPS 剪贴板写入确认 vs 普通 HTTP/拒权自动全选并监听 `selectionchange` 复位 | 异步确认后才播报、禁用已废弃 `execCommand`、选区失效自动复位 |

---

## 新增原语准入标准

1. 单文件 ≤ 100 行，无第三方运行时依赖（纯原生 Web API / TypeScript / CSS）。
2. 必须内建 `prefers-reduced-motion: reduce` 或无 JS 渐进增强降级。
3. 必须在至少 1 个真实官网的 `1440×900` 与 `390×844` Chrome 实测中通过。
