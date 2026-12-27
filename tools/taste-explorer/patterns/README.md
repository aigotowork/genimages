# 官网设计模式库（Site Pattern Catalog）

> **定位**：`genimages` 的 5 轴 Style Atlas 决定官网的**视觉世界（气质、色板、材质、字体）**；本模式库决定官网的**结构骨架、证据演示、动效语法与转化手法**。两者正交解耦，组合出既不跑偏、又不千篇一律的高工艺官网。

---

## 一、五个正交分类（Categories）

| 分类 ID | 中文名称 | 服务心理阶段 | 核心解决的问题 | 速读手册 |
|---|---|---|---|---|
| `hero-opening` | 首屏与开场 | Orient（识别） | 5 秒内建立品类认知、视觉钩子与清晰行动 | [01-hero-opening.md](01-hero-opening.md) |
| `proof-comparison` | 对比与证明 | Contrast / Prove / Outcome | 30 秒讲清“现状 vs 本方案”差异与可验证证据 | [02-proof-comparison.md](02-proof-comparison.md) |
| `interactive-demo` | 交互与成果演示 | Prove / Mechanism / Experience | 零安装让访客亲眼验证真实产品机制与成果 | [03-interactive-demo.md](03-interactive-demo.md) |
| `motion-atmosphere` | 动效与微交互 | 全站质感层 | 制造精致感与记忆点，同时绝不干扰阅读与点击 | [04-motion-atmosphere.md](04-motion-atmosphere.md) |
| `conversion-trust` | 转化与信任 | Convert / Trust | 压缩首次获得价值的距离，透明交代边界 | [05-conversion-trust.md](05-conversion-trust.md) |

---

## 二、机器可读真源与检索脚本

- **结构化真源**：[catalog.json](catalog.json)（严格遵守 [schema.json](schema.json)）
- **校验与检索工具**：[validate_catalog.py](validate_catalog.py)（纯 Python 标准库，零外部依赖）

```bash
# 1. 校验整个模式库的契约完备性与唯一性
python3 .sketches/product-site-methodology/patterns/validate_catalog.py --validate

# 2. 按心理阶段筛选候选模式（供 Stage 3 视觉与证据导演快速选型）
python3 .sketches/product-site-methodology/patterns/validate_catalog.py --stage Contrast

# 3. 按分类或关键词检索
python3 .sketches/product-site-methodology/patterns/validate_catalog.py --category interactive-demo
python3 .sketches/product-site-methodology/patterns/validate_catalog.py --keyword clipboard
```

---

## 三、Stage 3 选型装配协议（防止套路化与错配）

Stage 3（视觉与证据导演）拿到 Stage 2 的 `02-copy-wireframe.md` 后，按以下 4 条规则装配模式：

1. **按心理阶段查表，不凭直觉硬造**：先根据单屏契约的 `serves_stage` 从模式库筛出 2–3 个候选，逐条核对 `avoid_when`（命中禁用条件立即排除）。
2. **与视觉世界正交组合**：从 `genimages` 选定视觉世界（Style World）后，再把选中的结构模式套入该视觉世界的 Tokens 与材质语法——绝不把模式库中的参考案例色板照搬过来。
3. **强制核对 `static_fallback`**：每一屏选定模式后，必须把该模式的 `static_fallback` 写入 `03-visual-handoff.md`，保证默认静态态与无 JS 态下核心结论 100% 可读。
4. **单页动效克制配额**：一整个官网从 `motion-atmosphere` 中最多选用 2–3 种克制动效原语，避免动效堆砌抢夺内容焦点。

---

## 四、跨项目复利：四态治理与盲审反哺

每条模式的 `governance.lifecycle` 采用与 `genimages` 同源的四态治理：

- `candidate`：从调研或构思中提炼的新模式，尚未经过完整官网双轨盲审。
- `verified`：已在至少 1 个真实官网项目中通过 Stage 5 双轨盲审（5A 认知轨 ∩ 5B 体验轨均 P0/P1=0）。
- `canonical`：在 2 个以上不同产品官网中稳定复现高认知转化与零硬缺陷的基准模式。
- `deprecated`：经实战证明易导致理解门槛或高返工的淘汰模式（保留记录与淘汰原因，防止后人重踩）。

> **反哺纪律**：每完成一次 Stage 5 双轨盲审，若新模式验证通过，将其升级为 `verified` 并补充 `verified_in`；若某模式在盲审中暴露共性缺陷，必须立即把该踩坑补入 `avoid_when` 或 `anti_slop_guard`。
