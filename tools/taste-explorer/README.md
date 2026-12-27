# Reference Specimen Vault & Taste Explorer

> **单源声明（SSOT）**：所有品位评判引擎（`TasteEngine`）、黄金切片与 Design Kit 编译器（`KitCompiler`）、1:1 网页解剖采集器（`dissector/`）、原语库与核心命题论文均已正式收口至 **`tools/ui-ux-walkthrough` v7.0.0**。
> 本目录仅保留**不宜放入轻量开源包的重资产与独立研究归档**，零重复引擎代码。

## 目录职责

| 路径 | 职责 | 消费方 |
|---|---|---|
| `data/subjects/` | 外部标杆 1:1 长图、X-Ray 布局与隔离动效沙盒（Resend / Onlook / Walkthrough） | Taste Explorer、人工灵感对照 |
| `data/verdicts/` | 历史真实评审记录与截图（含 M2 官网升维前后对照） | Taste Explorer、纵向复盘 |
| `data/slices/crops/` | 黄金切片视觉缩略图（切片元数据真源位于 `tools/ui-ux-walkthrough/ui_ux_walkthrough/data/slices.json`） | Taste Explorer |
| `explorer/` + `scripts/{build_explorer_data,serve_explorer}.py` | Taste Atelier 切片与标本可视化浏览器（直连 `ui_ux_walkthrough` v7 `TasteEngine` / `KitCompiler`） | 人类设计师 / 产品负责人 |
| `stages/` + `patterns/01~05*.md` + `THESIS.md` | 官网建站 6 阶段剧本与研究过程归档（提纯版已同步至 `tools/ui-ux-walkthrough/docs/research/` 与 `frontend-craft-implementation` Skill） | 上游建站参考 |

## 启动 Taste Explorer（直连 v7 真源）

```bash
# 使用已安装 ui-ux-walkthrough v7 的 Python 环境启动（监听局域网）
python3 tools/taste-explorer/scripts/serve_explorer.py --host 192.168.10.10 --port 8819
```

采集新标杆或编译施工图纸请直接使用统一 CLI：

```bash
ux-walkthrough dissect https://example.com --out tools/taste-explorer/data/subjects/<slug>
ux-walkthrough kit compile --surface-mode operate --target <ProductName>
ux-walkthrough taste validate
```
