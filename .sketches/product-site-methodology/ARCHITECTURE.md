# 体系架构：工具即技能，技能即工具（Tool-Skill Duality）

> **核心架构观**：在 Agent 工程体系中，**工具（Tool）与技能（Skill）不是两套割裂的东西，而是同一能力的一体两面与嵌套组合**。
> - 只写自然语言规则的 Skill，容易漂移、难以稳定执行；
> - 只写确定性脚本的 Tool，缺少领域判断力与审美取舍。
> - **高工艺官网体系 = 确定性工具（保下限、查数据、卡门禁） × 专家判断技能（做定位、写叙事、选审美、做盲审）的逐层嵌套。**

---

## 一、三层嵌套结构

```text
Layer 0 · 总控编排层（Orchestrator Skill / DAG Manifest）
  └─ pipeline.json + README.md
     负责：按阶段派发隔离 Agent、校验契约交接、按根因层执行回退
          │
          ▼
Layer 1 · 阶段专家层（6 个独立 Stage Agent Skills）
  ├─ Stage 1: positioning-strategist   (定位判断)
  ├─ Stage 2: narrative-copywriter     (说服架构与文案)
  ├─ Stage 3: visual-director          (视觉世界 × 结构模式装配)
  ├─ Stage 4: frontend-craftsman       (高工艺实现)
  ├─ Stage 5: blind-auditor (5A ∩ 5B)  (双轨隔离盲审)
  └─ Stage 6: release-operator         (隔离归档与线上复验)
          │
          ▼
Layer 2 · 原子工具与知识库层（Nested Tools & Catalogs）
  ├─ 本体系内置工具：
  │   ├─ judgment/engine.py            (三层动态评判大脑：8 维品位 × 10 原型 × 用户期望 × 自维护活账本)
  │   ├─ patterns/validate_catalog.py  (官网结构/演示/动效/转化模式库检索与校验)
  │   └─ scripts/gate_check.py         (AI 味扫描、弱 CTA 检查、契约与流水线体检)
  └─ 内部嵌套的自有平台工具/技能：
      ├─ genimages                     (5 轴正交风格图谱 + 视觉素材生产 + VisualContract)
      └─ ui-ux-walkthrough             (交互本体 ux.py lint + 实时探针 probe + 洁净室走查)
```

---

## 二、每个阶段都是“技能 + 工具”的对偶体

| 阶段 | 技能面（Agent 负责判断与创造） | 工具面（脚本/库负责检索与确定性门禁） | 交接契约（单一真源） |
|---|---|---|---|
| **Stage 1** | 提炼替代方案盲区、Only-We 差异、Before→After、L0–L3 术语分级 | 读取代码库事实 + `gate_check.py` 检查定位稿是否泄露 L2/L3 或含空洞套话 | `01-product-truth.md` |
| **Stage 2** | 编排心理阻力链、写单屏契约卡与纯文本叙事稿、七遍审校 | `gate_check.py check-copy` 自动扫描 AI 味句式、弱 CTA、`[NEED]` 缺口与字数 | `02-copy-wireframe.md` |
| **Stage 3** | 选定品牌气质、规划真实证据与氛围素材边界 | `genimages catalog roll`（视觉世界）× `patterns/validate_catalog.py`（结构模式）+ `ux.py lint` | `03-visual-handoff.md` + `.pm/ux-scene-graph.yaml` |
| **Stage 4** | 实现静态+渐进增强、微交互与响应态 | `tsc` + 契约测试 + `vite build` + 静态/双视口实时 `ux.py probe` | 站点源码 + 预览 URL |
| **Stage 5** | 信息隔离的 5A（认知说服）与 5B（真实用户/Agent 体验）双轨盲审 | 真实浏览器双视口实拍 + 隔离安装实测 + 盲审结论反哺 `patterns/catalog.json` | `05-audit-report.md` |
| **Stage 6** | 发行隔离与风险把关 | `git archive` 干净归档复验 + Wrangler 部署 + 线上双语冒烟 | 公开 SHA + 部署版本 |

---

## 三、隔离上下文 + 先立论再执行 + 四库联动

这套体系通过两条正交机制把作品推向高上限：

1. **硬上下文防火墙 + Step 0 方法论校准**：每个阶段在全新子 Agent 中启动，只接收脱水后的上一阶段契约文件，严禁继承前序源码/草稿杂音；动手前先输出 15–25 行针对眼前产品的《本阶段执行方法论与评判标准》，激活专家视角后再执行。
2. **四库正交参考体系**（详见 [patterns/REFERENCE-ARCHITECTURE.md](patterns/REFERENCE-ARCHITECTURE.md)）：
   - **视觉世界库**（`genimages` 5 轴正交 Style Atlas）：沉淀美学谱系、物理媒介、色板与 Tokens；
   - **页面与板块模式库**（`patterns/catalog.json`）：沉淀首屏、对比、证据、成果嵌入与转化骨架；
   - **动效与交互原语库**（`patterns/primitives/`）：沉淀热区稳定磁吸、能力感知剪贴板等零依赖微代码原语；
   - **真实标杆解剖库**（`patterns/specimens/`）：沉淀外部顶级官网与内部高分作品的 1440/390 切片解剖与反面教训。

> 任何新项目启动时，不再从空白画布碰运气，而是：**隔离上下文 → Step 0 校准方法论 → Stage 1–2 锁死产品真相与纯文本说服链 → Stage 3 从四库正交检索（`--roll` 冷却防收敛）装配 → Stage 4 复用原语高保真实现 → Stage 5 双轨盲审并反哺参考库。**

---

## 四、未来升级为独立内部 Skill / 工具包的平滑路径

本目录当前孵化在 `genimages/.sketches/product-site-methodology/`，不污染全局共享库；目录结构已按未来可封装形态设计：

- **契约真源**：`pipeline.json` + `patterns/schema.json` + `patterns/catalog.json`
- **可执行工具**：`patterns/validate_catalog.py` + `scripts/gate_check.py`
- **角色提示词**：`stages/01..06` + `00-principles-and-antipatterns.md` + `references/*`

后续只需把本目录整体迁移至目标内部位置（并补一个薄包装 `SKILL.md` 指向 `README.md` 与 `pipeline.json`），即可零重构升级为项目内标准 Skill + CLI 工具集。
