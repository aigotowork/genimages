Audit Summary: P0=0, P1=1, P2=7

# Round 2 · 双视角盲审

候选站点 `http://192.168.10.10:8796/`。两位审查者独立从网页入口探索。访客 0/1/4，外部 Agent 0/0/3。本报告仅评价候选站点及其指向的公开发行版，不代表生产环境已更新。

## P0 · 无

## 访客 · 1 项 P1、4 项 P2

独立 Chrome，1440×900 和 390×844，中英文。28 张截图位于 `/tmp/opencode/blind2-visitor/`。

- P1-V1：HTTP 下依次复制 Quick Start 三个标签及归因 YAML，均提示需手动复制。`isSecureContext=false`，`navigator.clipboard=undefined`；降级路径选中 1244 字符。应按能力提前说明动作，并在安全上下文验证真实写入。证据 `dcopy.png`、`mcopy.png`、`dcopyzh.png`、`mcopyzh.png`、`df.png`、`mf.png`。此证据不代表 HTTPS 失败。
- P2-V2：中文分镜切换 100%，地址仍为 `lens=50`，刷新回退 50%；Atlas 标签亦残留旧参数。分享及刷新应恢复当前状态。`dx.png`、`mx.png`。
- P2-V3：手机从 (108,700) 纵向滚动，scrollY 865 至 1120，滑块 50 误变 25。应仅响应明确横拖或点击。`mlens.png` 为初态。
- P2-V4：依次切换 E2E、50/50、X-Ray，E2E 已显示 8px 和 `zero_overlap: false`，应在透视后揭示诊断。`e2e.png`、`mlens.png`、`mx.png`。
- P2-V5：手机切换第四个 Atlas 标签，模拟地址的 diff 拆为 d 和 iff。应按完整参数换行。`matlas.png`、`mzAtlas.png`。

## 外部 Agent · 3 项 P2

[复现命令和验证边界](agent-evidence.md)。公开 Git `ebcb2bf`，隔离环境 `/tmp/opencode/blind2-agent/`。CLI、最小示例、Skill 链接和 Atlas 启动成功。

- A1：运行 `brief --phase explore --scenes gallery_home` 得到 8080 地址，但 Quick Start 启动的是 8790。说明前者为示例目标，后者为 Atlas，指出 `--url` 用法。
- A2：从仓库根运行同一命令，默认输出 `.pm/experiments`，Atlas 打开 `examples/minimal`。示例应传 `--out-dir examples/minimal/.pm/experiments`；已验证后续命令继承目录。
- A3：校验 onboarding 示例返回 0 错误、0 警告，同时发现 3 个漂移、1 个体验落差。应给出预期结果，避免误判安装失败。
