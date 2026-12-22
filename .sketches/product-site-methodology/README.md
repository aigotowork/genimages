# 产品官网多 Agent 协同设计体系（Product Site Playbook）

> **核心前提**：视觉工艺与工程质量只能放大表达，不能替代表达。上游产品真相没立住，下游越精致，返工越惨重。

本目录是一套**自包含、按阶段切分、每阶段绑定独立 Agent 角色**的官网设计与交付指引。所有外部开源方法论均已拆解、筛选并改写内化到各阶段规范中，**不依赖全局共享库，不整包搬运外部 Skill**。

---

## 一、6 阶段 × 6 独立 Agent 流水线总览

```text
[Stage 1] 定位策略师 ──▶ [Stage 2] 叙事与文案主笔 ──▶ [Stage 3] 视觉与证据导演
   01-product-truth.md      02-copy-wireframe.md         03-visual-handoff.md
      (Gate 1)                 (Gate 2 & 3)                 (Gate 4)
                                                               │
                                                               ▼
[Stage 6] 发行复验官 ◀── [Stage 5] 双轨独立盲审官 ◀── [Stage 4] 前端工艺工程师
   公开提交 + 线上部署      5A 认知轨 ∩ 5B 体验轨        可预览站点 + 0 硬缺陷
      (Live Gate)              (Ship Gate)                  (Gate 5)
```

| 阶段 | 负责 Agent | 唯一核心职责 | 输入契约 | 输出契约 | 硬门禁 | 阶段指引 |
|---|---|---|---|---|---|---|
| **Stage 1** | **定位策略师**<br>`positioning-strategist` | 从产品事实与竞品中提炼不可伪造的定位、Before→After 与术语分级；**禁谈页面与视觉** | 代码库、真实产品能力、替代方案 | `01-product-truth.md` | **Gate 1**：5 秒直白定位、非稻草人、Only-We 差异、无 L2/L3 泄露 | [stages/01-positioning-strategist.md](stages/01-positioning-strategist.md) |
| **Stage 2** | **叙事与文案主笔**<br>`narrative-copywriter` | 按访客心理阻力编排说服链，写单屏契约卡与纯文本叙事稿，完成七遍审校与去 AI 味 | `01-product-truth.md` | `02-copy-wireframe.md` | **Gate 2 & 3**：每屏唯一主张、Claim>Contrast>Example、静态可读、无视觉过审 | [stages/02-narrative-copywriter.md](stages/02-narrative-copywriter.md) |
| **Stage 3** | **视觉与证据导演**<br>`visual-director` | 确立视觉世界与 Tokens，采集真实产品证据、生成无字氛围素材、建立交互本体 | `02-copy-wireframe.md` + 品牌约束 | `03-visual-handoff.md` + 素材/截图 + `.pm/ux-scene-graph.yaml` | **Gate 4**：视觉不吞噬主张、真实证据不造假、`ux.py lint` 0 错误 | [stages/03-visual-director.md](stages/03-visual-director.md) |
| **Stage 4** | **前端工艺工程师**<br>`frontend-craftsman` | 按叙事稿与视觉契约实现静态+渐进增强官网、双语/发现文件与自动化契约测试 | `02-copy-wireframe.md` + `03-visual-handoff.md` | 站点源码 + 预览地址 + 契约测试 | **Gate 5**：`ux.py probe` 0 硬缺陷、构建与双视口测试全绿 | [stages/04-frontend-craftsman.md](stages/04-frontend-craftsman.md) |
| **Stage 5** | **双轨独立盲审官**<br>`blind-auditor` (5A + 5B) | **信息隔离**下并行检验“能不能说服人（5A）”与“有没有交互/工程硬伤（5B）” | **仅给预览 URL 与公开文档**（禁读源码与 01–03） | `05-audit-report.md` + 双视口实拍证据 | **Ship Gate**：轨 5A 与轨 5B 同时 `P0=0, P1=0` | [stages/05-blind-auditor.md](stages/05-blind-auditor.md) |
| **Stage 6** | **发行与复验官**<br>`release-operator` | 隔离工作树、公开归档复验、同步仓库、正式部署与线上双语冒烟核验 | 通过 Ship Gate 的候选提交 | 公开提交 SHA + 部署版本 + 线上复验记录 | **Live Gate**：公开归档复现一致、线上核心路径与资源 100% 正常 | [stages/06-release-operator.md](stages/06-release-operator.md) |

---

## 二、总控编排规则（Orchestrator Protocol）

当启动一个新官网或大改现有官网时，总控 Agent 严格按以下 **5 条纪律**驱动上述 6 个角色：

1. **硬上下文防火墙（Clean-Room Per Stage）**：每个阶段必须在**全新子 Agent / 干净会话**中启动，严禁继承上一阶段的思考过程、源码阅读记录或历史争论。上游只交接**脱水后的契约文件**，防止前序技术细节污染下游的表达、审美或独立判断。
2. **每阶段先立论，再执行（Step 0 方法论校准）**：每个 Agent 进入阶段后，在动手产出之前，必须先基于本角色第一性原理与眼前这个具体产品，输出 15–25 行的《本阶段执行方法论与评判标准》（本阶段核心判断视角、2–3 个关键取舍、2 个最易踩的行业陷阱、自检标准，且不得违背 `00-principles-and-antipatterns.md`）。先把注意力锚定到专家视角，再推进产出。
3. **过门禁才交棒**：每个阶段结束时，必须对照该阶段的 Gate 逐条打勾并附证据；未过门禁就地打回，严禁带着未定死的上游进入视觉或编码。
4. **Stage 5 强制盲审隔离**：`5A 认知与转化盲审官` 与 `5B 工程与体验盲审官` 必须作为独立子 Agent 并发派发，**严禁向其透露源码结构、设计动机或已知缺陷**。
5. **按根因层回退，禁止就地打补丁**：Stage 5 发现 P0/P1 时，按下列路由表精确回退到责任阶段重做，而不是在前端层改 CSS 或堆解释文字：

| 盲审发现的缺陷类型 | 真实根因层 | 回退目标阶段 |
|---|---|---|
| 5 秒说不清品类/对象；首屏格局偏小；与替代方案差异模糊 | 产品定位缺陷 | 回退 **Stage 1** → 重跑 Stage 2–5 |
| 看完演示只记住小案例忘了产品价值；术语太重；不点交互看不懂；CTA 无吸引力 | 叙事与文案缺陷 | 回退 **Stage 2** → 同步 Stage 4–5 |
| 视觉模板化/大卡片压迫；插画喧宾夺主；真实产品证据缺失或与底色割裂 | 视觉与证据缺陷 | 回退 **Stage 3** → 同步 Stage 4–5 |
| 溢出、遮挡、对比度、脚本报错、响应态或无障碍缺陷 | 工程实现缺陷 | 回退 **Stage 4** → 重跑 Stage 5 |

---

## 三、目录索引

- **项目内 PM 治理（哲学 / 路线 / 架构图 / 任务）**：[.pm/charter.md](.pm/charter.md) · [.pm/roadmap.md](.pm/roadmap.md) · [.pm/map.md](.pm/map.md) · [.pm/tasks.md](.pm/tasks.md)
- **原子多模态采集工具箱（块切片 / 动效 / 转化流）**：[scripts/extract_block.mjs](scripts/extract_block.mjs)（遵守 [packet-schema.json](patterns/packet-schema.json)） · [scripts/capture_motion.mjs](scripts/capture_motion.mjs) · [scripts/inspect_sitemap.mjs](scripts/inspect_sitemap.mjs)
- **产品品位与评判大脑（全形态通用）**：[judgment/README.md](judgment/README.md) · [judgment/charter.md](judgment/charter.md)（四层八维品位模型、三档标尺把“平庸”列为缺陷、10 大可扩展场景原型 `archetypes.json`、4 套用户期望契约 `expectations/presets.json`、双活账本 `ledgers/` 与自维护引擎 `judgment/engine.py`）
- **体系架构与契约**：[ARCHITECTURE.md](ARCHITECTURE.md)（工具即技能、技能即工具的三层嵌套架构） · [pipeline.json](pipeline.json)（机器可读 6 阶段 DAG 与回退清单）
- **全局基线**：[00-principles-and-antipatterns.md](00-principles-and-antipatterns.md)（6 条公理、7 大反模式、L0–L3 术语分级）
- **官网设计模式与参考库**：[patterns/README.md](patterns/README.md) · [patterns/REFERENCE-ARCHITECTURE.md](patterns/REFERENCE-ARCHITECTURE.md)（四库正交解耦、16 条结构化模式、微代码原语 `primitives/`、标杆解剖 `specimens/`；模式抽签：`patterns/validate_catalog.py --roll 3`）
- **可执行工具与审阅台**：[scripts/gate_check.py](scripts/gate_check.py)（流水线与文案门禁） · [scripts/specimen_store.py](scripts/specimen_store.py)（待探索收件箱、标杆资产、人类拍板与标杆抽签 SSOT） · [scripts/capture_specimen.mjs](scripts/capture_specimen.mjs)（1440/390 分屏/长截图 + `rendered.html` + `semantics.json` 原子采集） · [scripts/serve_workbench.py](scripts/serve_workbench.py)（局域网人类拍板审阅台）
- **阶段 Agent 手册**：[stages/01](stages/01-positioning-strategist.md) · [02](stages/02-narrative-copywriter.md) · [03](stages/03-visual-director.md) · [04](stages/04-frontend-craftsman.md) · [05](stages/05-blind-auditor.md) · [06](stages/06-release-operator.md) · 独立解剖师：[stages/specimen-teardown-agent.md](stages/specimen-teardown-agent.md)（仅读 `capture/` + 模板 → 写 `teardown.md` + `specimen init` + `inbox status analyzed`，永不覆盖人类拍板）
- **内化参考工具**：[references/no-ai-tells.md](references/no-ai-tells.md)（去 AI 味黑名单与七遍审校法） · [references/screen-simplification.md](references/screen-simplification.md)（首屏三问与画面减法计数）
- **来源与复盘**：[ATTRIBUTION.md](ATTRIBUTION.md)（开源与内部实战机制吸收记录） · [case-study-retrospective.md](case-study-retrospective.md)（`ui-ux-walkthrough` 官网返工复盘）

---

## 四、标杆参考库 5 步操作速查（人类与协作 Agent）

> 注意区分两类抽签：**结构模式抽签**用 `patterns/validate_catalog.py --roll 3`（采纳后调 `--use <id>`），**真实网站标杆抽签**用 `scripts/specimen_store.py specimen roll --pool in_pool --brief --json`（采纳后调 `specimen use <slug>`）。支持 `PLAYBOOK_DATA_DIR` 与 `PLAYWRIGHT_CORE_PATH` 环境变量实现跨仓库复用；使用其他采集工具（如 `ego-browser`）时遵守 [capture-bundle-schema.json](patterns/capture-bundle-schema.json)。

```bash
# 1. 拉取待探索列表（或投入新 URL；失败项带 capture_failed 与错误原因）
python3 scripts/specimen_store.py inbox list --status pending --json
python3 scripts/specimen_store.py inbox add "[https://example.com](https://example.com)" --note "首屏极佳、对比清晰"

# 2. 原子采集（自动从 inbox 继承自定义 slug 与收集初衷，产出紧凑 JPG + sections + semantics；失败自动记 capture_failed）
node scripts/capture_specimen.mjs "[https://example.com](https://example.com)"

# 3. 隔离解剖：按 stages/specimen-teardown-agent.md 派发干净子 Agent
#    读 curation.discovery_context + capture/ -> 写 teardown.md -> specimen init --teardown-captured-at -> inbox status analyzed

# 4. 人类 10 秒拍板与设计检索对比（局域网无认证审阅台，支持极速拍板、并排对比与一键复制给 Agent）
python3 scripts/serve_workbench.py --host 192.168.10.10 --port 8818

# 5. Stage 3 按心理阶段/模式消费紧凑摘要 + 采纳后记录冷却计数（Orchestrator 在 Stage 5 后反哺 catalog）
python3 scripts/specimen_store.py specimen roll --pool in_pool --stage Contrast --count 3 --brief --json
python3 scripts/specimen_store.py specimen list --pool anti_specimen --json
python3 scripts/specimen_store.py specimen use <slug>
python3 patterns/validate_catalog.py --use <pattern-id>
```
