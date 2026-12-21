# UI UX Walkthrough 官网 · Round 5 重构规范

目标：按产品负责人视角彻底重构 `../ui-ux-walkthrough/site/`，从“按内部模块罗列的技术说明书”转向“单一真实故事线贯穿的 7 段产品说服链路”，并同步发布至 GitHub 与 https://ui-ux-walkthrough.aigotowork.work/ 。

完整方法论与设计规范已同步沉淀至仓库内 `site/DESIGN.md`。

## 重构根因与设计原则

- 上一版虽然工程测试全绿，但把案例（8px 误触教学）当成了产品价值、前置灌输技术术语（I/P/T、三级归因、洁净室门禁）、各模块案例割裂、用假预览代替真实 Atlas，导致首次访客无法在 30 秒内看懂“为什么需要它”。
- 新版坚持五条铁律：**用户视角优先**、**零操作可读**、**单一真实故事线（Field Notes Workspace 修复前/后）贯穿全站**、**真实证据（真实 Chrome 截图 + 真实嵌入式静态 Atlas）**、**最短转化路径（默认给 AI 助手的复制即用指令）**。

## 七段产品说服链路

1. **Hero 首屏**：直白定位（让 AI 写完代码后，像真实用户一样把产品用一遍）+ 保留品牌 Slogan + 主次 CTA（交给你的 AI / 看真实对比）+ 4 条人话价值摘要。
2. **方案对比（`#compare`）**：同一产品、同一任务，左栏传统自动化测试 `✓ PASS` vs 右栏 UI UX Walkthrough 抓出真实体验断点；支持切换 3 类高频 AI 盲区（嵌套滚动无复制 / 按钮热区遮挡 / 提交无反馈），默认态即完整表达结论。
3. **证据与修复闭环（`#evidence`）**：面向决策者的诊断单（用户预期 vs 实际结果 → Before / After 真实截图与组件热区 → 根因定位 → 修复复验通过）；底层 StateFrame YAML 与 `ux.py validate` 校验命令折叠收纳，按需展开复制。
4. **为什么 AI 查不出自己的问题（`#cleanroom`）**：先展示 4 组“写代码的 AI vs 首次用户”心理对照引发共鸣，再呈现四阶段洁净室闭环（盲测体验 → 源码诊断 → 根因修复 → 反向复验）。
5. **真实 UX Atlas 在线体验（`#atlas`）**：构建时将 `examples/minimal`（含修复前后双轮真实轨迹与截图）导出为静态只读包 `site/dist/demo/`，在官网直接嵌入真实可交互 `viewer/`（支持地图、实景热区、轨迹回放、跨轮 Diff）并提供新标签全屏打开。
6. **10 秒交给你的 AI（`#quickstart`）**：4 个入口——默认「发给你的 AI 助手」（复制即用 Prompt）、接入 Agent Skill、本地运行最小样例、安装 CLI；下方配精简 CLI 速查。
7. **开源边界与页脚（`#license`）**：GitHub、中英文文档、PolyForm Noncommercial 1.0.0 许可说明。

## 数据与构建契约

- `examples/minimal/` 新增修复后演示页 `fixed.html`、修复后截图 `screens/f03-meta-panel-fixed.png` 及第二轮轨迹 `.pm/experiments/onboarding-fixed-frames.yaml`（通过 `ux.py validate` 与 `ux.py diff`）。
- `viewer/ui.js`、`viewer/store.js`、`viewer/atlas.js` 支持静态只读模式（`?data=./atlas-data.json`），零侵入保留原有本地服务模式。
- `site/vite.config.ts` 构建时自动导出 `dist/demo/`（`index.html`、`atlas-data.json`、`diffs.json`、静态 viewer 脚本样式与真实 `screens/*.png`），并输出双语静态页面与发现文件。

## 双轨验收门禁

- **工程门禁**：TypeScript、契约测试、Python 单测、真实 `minimal-replay.mjs`、4 视口（1440/768/390/320）× 中英端到端走查、3 种剪贴板环境、干净 Git 归档验证全部通过。
- **产品表达门禁**：独立双视角盲审验证 5 秒定位、30 秒差异、零操作可读、真实证据、最短转化，P0/P1 清零后再同步 GitHub 并部署 Cloudflare。
