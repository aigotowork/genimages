# 产品品位与评判体系（Product Taste & Judgment System）

> **核心定位**：`ui-ux-walkthrough`、核心设计中枢（`genimages` 演进）与各场景设计剧本（如官网方法论）共享的**统一评判大脑**。
> 解决的核心痛点：传统的“零溢出、无报错、按钮能点通”只能保证产品 **0 → 60 分（不断裂）**，无法指导 Agent 做出或审出 **80 → 95 分（商业级卓越）** 的产品，也无法在对外解构标杆产品时抓住真正高含金量的设计基因。

---

## 一、三层动态评判模型

任何一次**产品设计校准**、**对内深度走查**或**外部标杆解构**，都不允许凭空打分或一刀切，而是由 `engine.py compile-brief` 动态拼装三层标尺：

```text
最终评判任务书 (Compiled Judgment Brief)
  ＝ 第一层：通用四层八维品位宪章 (charter.md — 不可违背的底线与三档标尺)
  × 第二层：页面级场景原型配置   (archetypes.json — 10 大可扩展原型，支持多原型混合加权)
  × 第三层：用户审美与期望契约   (expectations/ — 显式审美方向、动效档位与硬性禁忌)
  ＋ 活账本注入                  (ledgers/ — 随项目持续进化的反模式库 + 表达升维库)
```

### 为什么必须三层叠加？
1. **通用层保品位**：用可观测物理信号把“高级感、审美、愉悦度、商业完成度”变成可核验事实，并将 **平庸（60–79 分）** 显式定为需要暴露的缺陷。
2. **场景层保专业**：官网首屏看 5 秒认知与说服，工作台看高频操作信噪比，指标台看图形化健康度与趋势基线——同一个产品内不同页面按各自原型（甚至多原型组合）动态配权，并附带**“本来有更好表达方式却偷懒没做”的升维清单**。
3. **期望层保对齐**：把用户明确提出的审美与交互要求（如“浅色编辑感、有趣克制的微动效、零大卡片”）转化为必查条款，不再靠 Agent 猜。

---

## 二、目录结构

```text
judgment/
├── README.md                          # 本说明与 CLI 速查
├── charter.md                         # 四层八维品位宪章、三档标尺与 4 条硬判定逻辑
├── archetypes.json                    # 10 大可扩展场景原型（权重、核心循环、盲区、标杆锚点）
├── engine.py                          # 确定性编排、裁决门禁与自维护进化引擎（零外部依赖）
├── schemas/
│   ├── archetype-schema.json          # 场景原型契约
│   ├── expectation-schema.json        # 用户审美与期望契约
│   ├── ledger-schema.json             # 反模式与表达升维活账本契约
│   └── verdict-schema.json            # 评审/解构裁决报告与知识提案契约
├── expectations/
│   └── presets.json                   # 4 套高完成度审美与交互期望契约预设
└── ledgers/
    ├── anti-patterns.json             # 活账本 1：跨场景高频平庸与断裂反模式库
    ├── upgrade-patterns.json          # 活账本 2：平庸默认写法 → 商业级升维对照库
    └── proposals.jsonl                # 自维护进化队列（Agent 提议 → 人类 5 秒拍板）
```

---

## 三、自维护进化飞轮（越用越好）

```text
审查自家产品 / 解构外部顶级产品
        │
        ▼  发现新的反复踩坑点，或发现更高级的表达升维方式
  engine.py propose ──▶ 写入 ledgers/proposals.jsonl (status: proposed)
        │
        ▼  人类 5 秒审阅拍板（或通过审阅台）
  engine.py curate --approve <id>
        │
        ▼  原子合入 anti-patterns.json / upgrade-patterns.json 并自动绑定目标原型
  下一次 compile-brief 自动携带新规则 ──▶ 设计与审查质量持续复利
```

---

## 四、CLI 速查（人类与协作 Agent）

```bash
# 1. 全量契约体检（校验 8 维权重和=100、账本引用完整性、预设与提案合法性）
python3 judgment/engine.py validate

# 2. 动态编译评审/解构/设计任务书（支持多原型混合 + 用户期望契约）
python3 judgment/engine.py compile-brief \
  --archetype operational-workbench --archetype analytics-dashboard \
  --expectation editorial-light-craft \
  --mode audit

# 3. 确定性核验 Agent 产出的裁决报告（拦截无证据空洞形容词、分数漏算与禁忌漏检）
python3 judgment/engine.py check-verdict path/to/verdict.json

# 4. Agent 提交新的反模式或表达升维提案（自维护入口）
python3 judgment/engine.py propose \
  --kind upgrade-pattern \
  --id UP-CUSTOM-EXAMPLE \
  --title "用对比分布条替代纯数字列表" \
  --archetypes analytics-dashboard,operational-workbench \
  --mediocre "6 个并排纯数字 KPI 卡片" \
  --upgraded "带基线锚点与状态色带的紧凑汇总条" \
  --why "用户 1 秒判断健康度，无需心算比例" \
  --source "internal-audit"

# 5. 人类 5 秒拍板合入活账本
python3 judgment/engine.py curate --list
python3 judgment/engine.py curate --approve UP-CUSTOM-EXAMPLE

# 6. 查看知识库覆盖度与各原型知识密度
python3 judgment/engine.py stats
```
