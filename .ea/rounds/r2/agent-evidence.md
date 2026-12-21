# Round 2 · 外部 Agent 独立接入证据

入口 `http://192.168.10.10:8796/`，双语 HTTP 200。仅依赖公开资料及公开分发 `4.2.0`（`ebcb2bf`），隔离目录 `/tmp/opencode/blind2-agent/`。本视角 P0=0、P1=0、P2=3。

Git 克隆、PyYAML 6.0.5、可编辑安装、CLI 帮助、两处 Skill 链接均成功。lint 覆盖 3/3，brief explore 和 diagnose 均可生成，summarize 输出 Markdown，diff 自比较无变化，merge 仅预览 7 项变化，Atlas 8790 返回 HTTP 200。GitHub API 限流及 raw 连接重置未阻断克隆。

从仓库根目录复现：

```sh
python3 scripts/ux.py brief --ontology examples/minimal/.pm/ux-scene-graph.yaml --phase explore --scenes gallery_home
python3 scripts/ux.py atlas --project-dir examples/minimal --port 8790
ux-walkthrough validate examples/minimal/.pm/experiments/onboarding-frames.yaml --ontology examples/minimal/.pm/ux-scene-graph.yaml
```

1. P2-A1：brief 指向 8080，Atlas 在 8790。区分示例被测目标与轨迹查看器，解释 `--url`。
2. P2-A2：brief 建议写入根 `.pm/experiments`，Atlas 读取 `examples/minimal`。已验证 `--out-dir examples/minimal/.pm/experiments` 可传至后续命令。未验证新轨迹加载。
3. P2-A3：validate 退出码 0，0 错误、0 警告、3 帧、1 mismatch、3 drift。建议列出预期结果，区分校验失败与体验发现。

未覆盖宿主自动调用、浏览器内 Atlas 操作、真实站点采集、写入合并或跨系统兼容性。
