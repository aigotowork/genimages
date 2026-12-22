# 产品品位与评判体系（Product Taste & Judgment System v2）

> **核心定位**：`ui-ux-walkthrough`、核心设计中枢（`genimages` 演进）与各场景设计剧本共享的**统一评判大脑**。
> 解决的核心痛点：传统的“零溢出、无报错、按钮能点通”只能保证产品 **0 → 60 分（不断裂）**，无法指导 Agent 做出或审出 **80 → 95 分（商业级卓越）** 的产品，也无法在对外解构标杆产品时抓住真正高含金量的设计基因。

---

## 一、三层动态评判模型

```text
最终评判任务书 (Compiled Judgment Brief)
  ＝ 第一层：通用四层八维品位宪章 (charter.md — 不可违背的底线与三档标尺)
  × 第二层：页面级场景原型配置   (archetypes.json — 10 大可扩展原型，支持多原型混合 + 跨原型升维速查)
  × 第三层：用户审美与期望契约   (expectations/ — 带稳定 clause_id 的必见信号与硬性禁忌)
  ＋ 活账本注入                  (ledgers/ — 随项目持续进化的反模式库 + 表达升维库)
```

- **`audit` 模式（对内审查）**：期望契约是硬门禁（命中 `hard_taboo` 即 `BLOCKED`，得分低于 `quality_bar` 或存在 `60–79` 平庸维即为 `NEEDS_UPGRADE`）。
- **`teardown` 模式（对外解构）**：期望契约仅作为**参照透镜**（不误杀外部标杆，统一输出 `BENCHMARK_ANALYZED`），强制要求填写 `teardown_synthesis`（85+ 核心维度、具体手法、主动牺牲与有意偏离）。
- **绝不手填 `weighted_score` 与 `status`**：均由 `engine.py check-verdict` 确定性计算。

---

## 二、CLI 速查（人类与协作 Agent）

```bash
# 1. 全量契约体检
python3 judgment/engine.py validate

# 2. 编译动态三层任务书 + 一键生成预填好 clause_id 的合法裁决骨架（推荐！）
python3 judgment/engine.py compile-brief \
  --archetype operational-workbench --archetype analytics-dashboard \
  --expectation editorial-light-craft \
  --mode audit --target my-app \
  --emit-skeleton /tmp/opencode/verdict-skeleton.json

# 3. 确定性严检裁决报告（覆盖 clause_id 全检、截图存在性、反空洞词、平庸必填、UP/AP 引用闭合）
python3 judgment/engine.py check-verdict /tmp/opencode/verdict.json --verify-files

# 4. 将通过校验的裁决报告中的 ledger_proposals 一键幂等导入进化队列
python3 judgment/engine.py ingest-proposals /tmp/opencode/verdict.json

# 5. 人类 5 秒拍板合入活账本（自动挂接到对应场景原型）
python3 judgment/engine.py curate --list
python3 judgment/engine.py curate --approve <AP-OR-UP-ID>

# 6. 纵向版本对比（评 → 改 → 复验）与人机审美分歧校准
python3 judgment/engine.py diff /tmp/opencode/v1.json /tmp/opencode/v2.json
python3 judgment/engine.py calibrate --target my-app --dimension D5 --direction overestimate --note "留白过散而非克制"

# 7. 查看各原型知识覆盖密度
python3 judgment/engine.py stats
```
