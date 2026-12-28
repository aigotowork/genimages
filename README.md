# genimages 2.3.0

面向设计师与 AI Agent 的统一产品设计、视觉资产生产与体验验证平台（V14）。

将 **Git-Native 产品设计系统**、**4K 视觉与原子素材工作台**、**外部参考资料库**、**5 引擎体验走查探针** 与 **OpenCode 原生 Agent 协作** 统一收口于同一个局域网 Studio 壳体与确定性 CLI 契约之中。

## 核心能力

- **产品设计工作台（Product Design Workbench）**：独立 Git-Native `ProductProject` 单一事实源（`output/_products/<slug>/`），涵盖概念简报、用户画像、功能范围、领域实体与状态机、交互式 Flows、Shape Up 面包板、垂直切片（Slices）、可离线交互的 Living HTML Prototypes（`screens/*.prototype.html`）、多态 Live Component Sandboxes（`components/*.preview.html`）、`AssetBrief` 资产需求单以及 `Slice Build Pack (.zip)` 工程交付包导出。
- **视觉与素材工作台（Visual & Asset Studio）**：支持防收敛多方向 4K 风格探索（`design explore` / `catalog roll`）、5 轴美学图谱（Style Atlas）、无限画布血缘图谱（Lineage DAG）、App 原型主屏锚点锁定、精灵图集自动分片抠图、序列帧 GIF/WebP 合成，以及原子素材管线（无缝纹理 / 透明图标 + SVG 候选 / 状态插画）。
- **参考资料库（Reference Library）**：支持剪贴板粘贴与拖拽上传本地参考图、无头 Chrome 网页截屏（`capture`）、归一化框选裁切（`crop`）与区域钉注，并支持跨工作台一键钉入目标产品切片 Pinboard。
- **5 引擎体验走查探针（UX Walkthrough Probes）**：集成 `tools/ui-ux-walkthrough`（`ux.py probe --live --stress`），在双视口下自动执行 DOM 不变量、`axe-core` 无障碍、反平庸规范、边界压力测试（超长文案 / 空态 / 大列表 / CLS / `prefers-reduced-motion`）与区域级 Visual Diff，拒绝降级或未覆盖的假绿报告。
- **OpenCode 原生 Agent 集成**：内置 4 个项目级专用 Agent（`product-shaper`、`visual-director`、`prototype-crafter`、`design-reviewer`），通过服务端桥接与 SSE 事件流实时派发和观测会话，并基于 `context` / `propose` / `verify` 意图级原语与 `LINT-001..019` 跨层门禁形成人机闭环。

## 快速上手

### 1. 安装与前端构建

```bash
# 安装 Python 后端与开发依赖
uv venv && uv pip install -e ".[dev]"

# 安装并构建 Studio Web 前端
pnpm --dir web install && pnpm --dir web build
```

### 2. 配置与环境健康检查

默认配置文件路径为 `~/.config/genimages/config.toml`（支持通过 `GENIMAGES_CONFIG` 或 `--config` 覆盖，也可使用 `GENIMAGES_BASE_URL` / `GENIMAGES_API_KEY` 环境变量）：

```bash
# 生成配置模板并检查当前配置（api_key 自动脱敏）
genimages config init
genimages config show

# 运行环境与运行时健康检查
genimages doctor
```

### 3. 启动局域网 Studio 工作台

```bash
genimages gallery --host 192.168.10.10 --port 8765
# 局域网访问：[http://192.168.10.10:8765](http://192.168.10.10:8765)
```

> 局域网服务默认不设认证，支持深链路由刷新直达各工作台（`/products/...`、`/visual/...`、`/library/...`、`/walkthrough/...`）。

### 4. 核心工作流命令

```bash
# 1) 创建产品并拉取垂直切片上下文（<8 KB 高密度 Agent 视图）
genimages product create --title "MyProduct" --tagline "一句话价值主张"
genimages product context <product_id> --focus slice:<slice_id>

# 2) 执行跨层一致性校验与严格验证门禁（不通过返回退出码 2）
genimages product lint <product_id>
genimages product verify <product_id> --strict

# 3) 导出切片工程交付包（Slice Build Pack）
genimages product export <product_id> --out ./build-pack

# 4) 多方向 4K 视觉探索与结构化生图
genimages design explore --group <group_name> --count 3
genimages gen "产品视觉描述" --group <group_name> --dry-run

# 5) 导入美学图谱预览卡快照（可选，从 GitHub Release 下载 ~3.5 MB 压缩 WebP 预览包）
genimages catalog import ./genimages-catalog-starter-v2.3.0.tar.gz

# 6) 机器可读 JSON Schema 自发现
genimages schema
```

### 5. 运行测试与前端校验

```bash
# Python 后端测试
.venv/bin/pytest -q

# 前端单测、静态检查与生产构建
pnpm --dir web test
pnpm --dir web lint
pnpm --dir web typecheck
pnpm --dir web build
```

## 文档索引

- 架构与领域设计：[`DESIGN.md`](DESIGN.md)
- 产品设计系统 CLI 与 Lint 细则：[`.agents/skills/product-design-system/references/cli-and-lint-reference.md`](.agents/skills/product-design-system/references/cli-and-lint-reference.md)
- OpenCode 专用 Agent 定义：[`.opencode/agents/`](.opencode/agents/)

## 许可协议

本项目采用 [PolyForm Noncommercial License 1.0.0](LICENSE)（非商用许可协议）。
