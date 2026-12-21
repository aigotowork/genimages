# 模式分类 05：转化与信任（`conversion-trust`）

> **核心使命**：压缩从“产生兴趣”到“拿到第一次真实价值”的距离，让人类访客与外部 AI Agent 都能零阻力起步并清楚边界。

| 模式 ID | 适用场景（Best For） | 禁用条件（Avoid When） | 静态兜底 | 状态 |
|---|---|---|---|---|
| `copy-to-agent-quickstart` | 面向 AI 编程生态的工具：默认首推“复制即用发给 AI 助手”的 Prompt，次级放 Skill/示例/CLI | 目标受众不使用 AI Agent；Prompt 含糊导致 Agent 跑不通 | 无 JS 时按语义顺序展示完整指令，与 `/llms-full.txt` 同源 | `verified` |
| `capability-aware-clipboard` | 区分安全上下文写入确认 vs 普通 HTTP/拒权自动全选并监听 `selectionchange` 复位 | 使用废弃 `execCommand` 或未等 Promise 成功就假报已复制 | 增强前隐藏复制按钮，原生 `<pre><code>` 随时可手动选择 | `canonical` |
| `transparent-boundary-footer` | 细线许可边界 + 构建期同源生成 `robots.txt`、`sitemap.xml`、`llms.txt`、`llms-full.txt` | 隐藏商用限制；SPA 兜底把 404 伪装成 200；手写脱节的 `llms.txt` | 纯语义 HTML + 静态发现文件 + 真实 404 | `canonical` |

### 关键反平庸红线
- 每个快速开始 Tab 必须写明**预期成功判据**（跑完应该看到什么输出）。
- 区分**任务深链**（如 `?qs=example#quickstart`）与普通章节导航，防止跨 Tab 跳转落错位置。

完整字段见 [catalog.json](catalog.json)。
