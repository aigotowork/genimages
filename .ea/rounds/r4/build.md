# Round 4 SHIP · aa6d2e8

GitHub main aa6d2e827a98b7f3b9af5c93f1e6f941fe18ea38，公开归档 76 文件逐一一致，Chrome 回放通过。Worker 97499556-83ef-4b1b-b3bb-9476809d3a35。设计 6/6、官网 12/12、Python 13/13、双语四宽度 8/8。正式站中英文实测中心与边缘、三种热区、Skill 跳转示例及复制。HTML、robots、sitemap 一致；直接导航读取 llms.txt 首次字节比较未通过，同源 fetch 重验两个 llms 文件、JS、CSS 均 200 且文本与 dist 一致。截图：`/tmp/opencode/tap-ship/`。临时编辑与验证脚本已清理。

## 点击演示复审

访客反馈分镜难理解。旧版 0/50/100 实拍 `/tmp/opencode/before.jpg`：后两帧结论相同，分界线实际扫过背景；无法验证按钮结果。改为可点击示例，中心打开详情，右侧 8px 误触缩小，原生滑杆仅揭示热区。校正“完全无法点击”的错误结论。`/tmp/opencode/tap-states.jpg`、`/tmp/opencode/taps-{320,768,1440}.jpg` 对照复核。首次并行重建中出现本地 500；构建结束后独立完整复跑 `/tmp/opencode/tap-final` 8/8 通过，包括实际坐标命中，双语实时与静态探针零硬缺陷。12 官网契约、6 设计契约、13 Python 测试、Atlas 回放、Wrangler dry-run 通过。

Candidate 9c04787, followed by d086005 for the sticky header. Isolated release worktree; unrelated local Viewer and CLI work retained. TypeScript, Vite, 12 site contracts, 6 design contracts, 13 Python tests and Wrangler dry run passed. EN/ZH Chrome journeys passed at 320, 390, 768 and 1440; granted, denied and unavailable clipboard on the primary sizes. Static and both live probes: zero hard defects. Rechecked both mobile menus after the header change.

GitHub main d086005bda85c6ffe1ac9ad639854dc551790bd0. Fresh GitHub clone and archive passed three offline installs, replay and missing/corrupt evidence controls. Worker 2e9ce090-c0d7-45be-9e5b-6b2a5e7adb5d. Chrome verified production HTML, JS, CSS, robots, sitemap and both llms files against dist, unknown asset 404, bilingual HTTPS launch and clipboard. Evidence: `/tmp/opencode/r4-review/`.
