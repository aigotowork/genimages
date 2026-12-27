---
name: product-design-system
description: Product design system of record (ProductProject) for discovery framing, Shape Up breadboards, living HTML prototypes, vertical slice context, atomic ChangeSets, and lint/verify gates.
---

# Product Design System — 产品设计事实源与演进式图谱

在进入视觉探索或前端编码之前，先确立以 **`ProductProject` 为唯一事实源（SSOT）** 的演进式产品设计图谱、可交互活原型与可验证交互骨架。

**平台边界**：本平台是确定性事实源 + 人类决策工作台 + 面向外部 Agent 的正交工具集，**绝不内建 Agent 调度器**。外部 Agent 通过 `context` / `propose` / `verify` 三大原语读写图谱，人类在工作台拍板与验收。

**Git-Native 目录存储（`output/_products/<id>/`）**：
- `meta.json`（元信息、根版本号 `rev`、`visual_group`、`live_base_url`、`concept`）
- `brief.md`（愿景与叙事 Markdown）
- `screens/<sid>.md`（单屏交互规约与微文案）与 `screens/<sid>.prototype.html`（可点击活原型）
- `components/<cid>.preview.html`（多态组件沙盒，响应 `postMessage({type:'set-state', state})`）
- `graph.json`（页面拓扑、组件、功能空间、领域架构与派生引用）与 `stream.json`（迭代、反馈、协作流）

**混合表达纪律**：Markdown 承载愿景、权衡、业务规则与单屏规约；Strict JSON 承载范围、跨层因果引用、实体状态机、Breadboard 拓扑与校验规则。

## 一、按需加载参考手册（JIT Routing）

写入图谱前，**仅按当前阶段读取对应 1 份参考**（严禁全量载入）：

| 当前阶段 / 任务 | 按需读取 | 核心门禁 |
|---|---|---|
| 0→1 冷启动、`brief.md`、`iteration` | `references/01-discovery-framing.md` | ≤3 澄清门禁、OST、JTBD + Job Stories、4-Risk、成功标准 + 反向指标 |
| `explore`、`feature`、`rule`、范围裁剪 | `references/02-scoping-tradeoffs.md` | ≥2–3 方案对比、胃口与排雷、狠砍范围 + `anti_goals`、二元 EARS 规则 |
| `entity`、`screen`、`edge`、`journey` | `references/03-ia-wireframe-and-flow.md` | OOUX、Breadboard 控件流转、1 意图 1 标签、30s 首屏与 4 态完备 |
| `feedback`、`promote`、`verify`、复盘 | `references/04-iteration-feedback-loop.md` | 证据-假设边界、行为优先、机会聚类、不事后降档的发布评分 |
| 构造 `ChangeSet`、REST 端点、排查 `LINT-*`、建本体骨架 | `references/cli-and-lint-reference.md` | 17 种原子 ops、完整 CLI/REST 表、`LINT-001..016` 与 `ux-scene-graph.yaml` 模板 |

## 二、四大工作流范式

1. **视觉采集与切片板（Pinboard & Crop）**：外部参考按 `visual / flow / component / copy` 归类，支持框选钉注（`PATCH /api/references/<id>`）与局部裁片直钉目标屏（`POST /api/references/<id>/crop`）。
2. **Shape Up 面包板 → 活原型**：严禁画无意义灰框占位；`ScreenNode.wireframe` 建模为 Place + Affordances + `→ Target Screen`；进入交互验证时通过 `screens/<sid>.prototype.html` 产出可点击双视口（`1440×900` / `390×844`）活原型。
3. **可视化发散与一键晋升**：`ExplorationOption.attachments` 挂接参考切片/4K 稿/活原型并排对比；拍板时传 `promote_to_screen_id` 同步锁定 `DesignDecision` 并晋升至目标页。
4. **垂直切片交接包（`slice:`）**：编码/设计 Agent 交付单条核心路径时首选 `--focus slice:<iter_or_journey_id>`，一次打包 Breadboard、钉注切片、视觉区域、组件契约与 EARS 硬规则。

## 三、三大意图级 Agent 原语（默认首选）

日常读写与验证优先使用 3 个高内聚原语（CLI 与 REST 对等），写操作一律携带 `expected_rev`，遇 `409 Conflict` 先重读合并再提交：

```bash
# 0. 列项目或 0→1 冷启动（自动预置初始锚点 screen:home）
genimages product list --dir <workspace-dir>
genimages product create --title "<名称>" --tagline "<定位>" [--id <slug>] [--visual-group <g>] [--live-url <url>] --dir <workspace-dir>

# 1. 聚焦读取（--focus: slice:<id> 交付首选 | 省略全局摘要 | brief | screen:<sid> | feature:<fid> | entity:<eid>）
genimages product context <project_id> [--focus slice:<id>] --dir <workspace-dir>

# 2. 事务性变更集（默认生成待审 proposal，获批或自包含增量传 --apply；完整 ops 见 references/cli-and-lint-reference.md）
genimages product propose <project_id> --file <ops.json> [--apply] [--expected-rev <N>] --dir <workspace-dir>

# 3. 统一验证门禁（跨层因果与方法论 Lint + 运行态探针/视觉 Diff）
genimages product lint <project_id> --dir <workspace-dir>
genimages product verify <project_id> --dir <workspace-dir>
```

## 四、按页面模式分流（Surface Mode）与两阶段 PRD 纪律

- `ProductProject` 为主契约；`visual_group` 为指向视觉工作台的可选外键，绑定后单向投影至 `DesignSystemSpec` 并自动检测 `stale`，严禁双真源裂脑。
- **功能模式 ≠ 情绪风格**：`surface_mode` 仅决定交互骨架与信息密度，不限制视觉温度。进入视觉探索前补齐 `ProductProfile`：`genimages design set-product --group <g> --title "..." --mode persuade|experience|operate|read --platform ... --audience "..." --core-job "..." --constraint "..." --non-goal "..." --dir <workspace-dir>`。

| `surface_mode` | 典型形态 | 默认路线 | 核心边界 |
|---|---|---|---|
| `persuade` | 官网、产品落地页、转化页 | **Comp-led** | 先定视觉世界与 `baseline`，测量切料后再高保真还原 |
| `experience` | 交互叙事、品牌展馆、强情感创作工具 | **Comp-led** | 优先情感气质、材质光影与标志性交互，拒套冷硬后台模板 |
| `operate` | 高频工作台、编辑器、Studio、后台 | **Code-led** | 交互骨架与点击预算优先；`genimages` 仅供给 `inspiration` 与局部 `asset` |
| `read` | 文档站、知识库、深度阅读 | **Code-led** | 排版可读性、导航与扫描效率优先 |

**两阶段 PRD 硬门禁**：
- **阶段 1（主界面锚点探索）**：可先于 PRD 或与 PRD 共创，用 4K `--no-refs` 多方向探索激发定义。
- **阶段 2（关联子页与生产素材）**：主屏锚点锁定后，**严禁在 PRD 落地前并发画关联子页**；须先通过 `genimages product lint`（0 error）、落地 `docs/PRD.md` / `.pm/ux-scene-graph.yaml` 并过 `ux-walkthrough lint`（exit 0），再执行多屏套件（命令见 `references/cli-and-lint-reference.md`）。

## 五、下一步路由

- **Comp-led（`persuade` / `experience`）** 或需定视觉世界、产无字素材 → `visual-direction-studio`。
- **Code-led（`operate` / `read`）** 且 `lint` 0 error / `slice:` 交接包就绪 → `frontend-craft-implementation`。
- 实现完成后 → `ui-ux-walkthrough` 执行 Clean-Room 盲测，问题回写 `genimages product feedback <id> --add`。
