---
name: visual-direction-studio
description: Anti-convergence 4K visual exploration, 5-dimension visual world grammar, explicit VisualContract binding (inspiration, asset, baseline), and comp measurement or plateless asset slicing.
---

# Visual Direction Studio — 防收敛探索、视觉世界与素材契约

本 Skill 负责在 `genimages` 平台内完成**防收敛发牌 → 4K 多方向探索 → 5 维视觉世界持久化 → 显式 `VisualContract` 绑定 → Comp 测量与无字切料**。所有资产按 `--group <g>` 隔离，并自动水合到绑定同一 `visual_group` 的 `ProductProject`。

> **编写探索提示词或生图前，必读 `references/art-direction-playbook.md`**（含三档寄存器、领域转译纪律、4 轴发散矩阵、跨界谱系与 5 项生图前自审门禁）。  
> **严格遵循 `product-design-system` 两阶段 PRD 门禁**：阶段 1（主屏锚点）可先于 PRD 探索；主屏锁定后进入阶段 2（关联子页与生产素材），**必须先完成 PRD 落地并通过 `ux-walkthrough lint`**，再以 `--inherit-design` / `--ref-run` 延展。

## 一、防收敛发牌、打标检索与评审回流

```bash
# 1. 跨 5 轴（谱系/媒介/情感/极性/骨架）发牌或跨轴杂交合成
genimages catalog roll --mode persuade|experience|operate|read --register grounded|wide-spectrum|moonshot [--emotion romantic] --group <g> --dir <workspace-dir>
genimages catalog synthesize --mode experience --register moonshot --count 5 --dir <workspace-dir>
genimages catalog families --compact --dir <workspace-dir> && genimages catalog gaps --dir <workspace-dir>
genimages catalog ingest <external-image.png> --json @world-spec.json --global --dir <workspace-dir>

# 2. Agent 原生视觉打标（Pull → Inspect → Push）与跨 Run 检索
genimages annotate pending --limit 20 --dir <workspace-dir>
genimages annotate set --json @reviewed-batch.json [--force] --dir <workspace-dir>
genimages search "element:wax-seal scene:wedding-seating" --dir <workspace-dir>

# 3. 读取人类 Studio 批注，并将视觉决策/提案回流 ProductProject
genimages review list --decision revise --group <g> --dir <workspace-dir>
genimages review feedback --run <run_id> [--artifact <artifact_id>] --format markdown --dir <workspace-dir>
genimages product decision <project_id> --add --title "<标题>" --rationale "<依据>" --refs "system,screen:home#spec" --dir <workspace-dir>
genimages product proposal <project_id> --add --title "<提案>" --stage flow --patch-type screen --rationale "<理由>" --json @patch.json --dir <workspace-dir>
```

## 二、4K 多方向探索与锚点延续

1. **多风格发散（阶段 1）**：始终默认 `--image-size 4K` 与 `--no-refs`，先在局域网 `genimages gallery` 由人类选片定调。
2. **锚点锁定 → 风格延续（阶段 2，须先过 PRD 与 `ux-walkthrough lint`）**：用 `--inherit-design` 继承已锁定的视觉世界语法与锚点参考图生成子页与无字素材。

```bash
genimages design explore --group <g> --no-refs --count 5 --image-size 4K --dir <workspace-dir>
genimages gen --group <g> --inherit-design --app-proto '<json-or-@file>' --dir <workspace-dir>
genimages gen --group <g> --inherit-design "<无字素材描述>" --dir <workspace-dir>
genimages gallery --dir <workspace-dir>
```

## 三、持久化 5 维视觉世界（`DesignSystemSpec`）

方向敲定后立即持久化，作为前端 Token 导出与漂移检测的唯一事实源：

```bash
genimages design set-system --group <g> --world-id <slug> --world-name "<名称>" \
  --color-strategy restrained|committed|full_palette --json '<json-or-@file>' --dir <workspace-dir>
```

必填内容：
- **5 维语法（`grammar`）**：`palette_material`、`type_composition`、`topology_navigation`、`controls_state`、`responsive_motion`。
- **结构化 Token（`tokens`）**：`colors`、`fonts`、`font_sizes`、`radii`、`spacing`；以及已选定的 `anchor_refs`。
- 供探针消费时按需投影：`genimages design project-md --group <g>`。

## 四、显式视觉契约（`VisualContract`）：`approved != baseline`

画廊中 `approved` 绝不自动等于像素还原基准，必须显式声明语义角色：

| `role` | 语义 | 参与 Visual Diff | 必填约束 |
|---|---|---|---|
| `inspiration` | 风格灵感与氛围参考 | 否 | `run_id + artifact_id` 或 `path` |
| `asset` | 无字生产素材（插画/图标/纹理/Plate） | 否 | `run_id + artifact_id` 或 `path` |
| `baseline` | 已批准的视觉还原基准 | **是（四元组严格匹配）** | 必含 `scope(scene,region,viewport,variant)`、`decision_ref` 与 ≥1 条 `criteria` |

```bash
genimages contract add --group <g> --id <binding-id> --role inspiration|asset --run-id <run> --artifact-id <art>
genimages contract add --group <g> --id <binding-id> --role baseline --run-id <run> --artifact-id <art> \
  --scene <scene_id> --region <region> --viewport 1440x900 --variant default --decision-ref ADR-004 \
  --criteria hero_crop --criteria palette_fidelity --region-spec hero_plate:plate:0.55,0.1,0.4,0.75
genimages contract export --group <g>
```

> 生成图与基准稿归属 `VisualContract`，**严禁**写入 `.pm/ux-scene-graph.yaml` 的 `Scene.preview_image`（仅存真实运行态截图）。

## 五、Comp 构图测量、无字 Plate 与原子素材

```bash
genimages comp grid --comp <comp.png> --out <grid.png>                                # 0–100% 网格与主色板
genimages comp crop --comp <comp.png> --bbox <x,y,w,h> --out <plate.png>              # 裁切目标区域
genimages comp plate --group <g> --id <bid> --comp <comp.png> --bbox <x,y,w,h> --out <plate.png> [--redraw --transparent]
genimages asset texture --group <g> --material "warm raw linen paper grain" --blend-seam --auto-bind --dir <workspace-dir>
genimages asset icons --group <g> --items "play,pause,wax-seal,share" --svg --auto-bind --dir <workspace-dir>
genimages asset states --group <g> --states empty,error-404,loading,success --auto-bind --dir <workspace-dir>
genimages asset check-seam <texture.png> --blend-out <tile.webp>
```

跑通的优秀风格可沉淀至全局美学图谱跨项目复利：`genimages catalog promote --id <slug> --name "<名称>" --mode <mode> --form "<形态>" --group <g> --run-id <run> --auto-tag --global`。
