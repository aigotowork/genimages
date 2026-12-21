# Round 3 · 外部接入盲审

公开仓库 `ebcb2bfd89c9`，Python 3.12.3，独立 HOME。原始报告和证据在 `/tmp/opencode/blind3-agent/`。P0=0，P1=1，P2=3。

官网双语入口、HTTP 选中全文、三组命令、CLI 安装、Skill 链接、brief、lint、validate、summarize、diff、merge 预览、Atlas 启动通过。校验 0 错误、0 警告，3 帧、3 漂移、1 mismatch。

- P1-A1：按最小样例启动 Atlas，在体验轨迹选「仅看阻滞」，打开 #3 Metadata Panel，定位热区。`status.log` 记录 `/api/image?path=screens%2Ff03-meta-panel.png` HTTP 404，图像 naturalWidth 为 0。组件已选中却无基准截图，无法核对唯一落差。应能查看该帧并对照热区。见 `checks.log`、`atlas-ui.log`、`f03.log`、`status.log`。
- P2-A2：第一帧开启「仅看阻滞」后列表只剩第三帧，详情仍为第一帧。应同步选中可见帧或明确过滤范围。见 `friction.log`。
- P2-A3：预建悬空 Claude Skill 链接后执行安装，命令成功且静默保留失效链接。应保留用户内容并提示冲突。见 `conflict.log`、`log2`。
- P2-A4：以 `--host 192.168.10.10` 启动，提示仍为回环地址；应输出实际监听地址。见 `lan.log`、`loopback.log`。

raw GitHub 重置经公开克隆解决。未覆盖真实采集、宿主加载、诊断、跨版本回归、持久化合并、HTTPS 剪贴板、移动端与其它 Python 版本。
