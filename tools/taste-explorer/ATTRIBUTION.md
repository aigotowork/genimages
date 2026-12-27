# 开源机制吸收记录与许可归属（Attribution）

本目录（`product-site-methodology`）为本地自包含方法论体系，**未在全局共享库安装任何第三方 Skill**。以下开源仓库的源码经实际核查后，部分高价值方法论机制经改写与双语适配融入本体系，特此记录来源、修订版本、吸收边界与原始许可声明。

---

## 一、已吸收/参考的开源来源

| 仓库与路径 | 核查 Revision | License | 吸收的具体机制 | 改写与本地边界 |
|---|---|---|---|---|
| `coreyhaines31/marketingskills`<br>`skills/product-marketing/SKILL.md`<br>`skills/copywriting/SKILL.md`<br>`skills/copy-editing/SKILL.md`<br>`skills/copywriting/references/ai-tells.md`<br>`skills/cro/SKILL.md`<br>`skills/cro/references/screen-simplification.md` | `90606af73c0848bc7d86e011a2e305c83961e0b3` | MIT | 共享产品上下文与 Learnings 沉淀、有代价的品牌原则、输入三情景诊断（A/B/C）、Decompose-and-Lock、三问门禁（画面感/可证伪/Swap Test）、缺证据标 `[NEED]`、No AI Tells 黑名单、七遍审校法、眉标两处限制、390px 首屏三要素、首屏三问与画面减法计数 | 去除付费广告/CRM/SaaS 账单相关章节；与本体系 6 阶段 Agent 契约、L0–L3 术语分级及 `ui-ux-walkthrough` 盲审机制融合 |
| `wondelai/skills`<br>`obviously-awesome/SKILL.md`<br>`plugins/marketing-cro/skills/storybrand-messaging/SKILL.md` | `a060189f9381540537d899f44761ed08e5e7fa53` | MIT | April Dunford 五步定位法（Competitive Alternatives → `Only We` → `So What?` → Best-Fit → Market Category 教育税）；SB7 的主/次 CTA 分层与三层痛点视角 | 剔除偏 B2C/咨询推销口吻的模板句，仅保留结构化定位推导框架 |
| `mengto/skills`<br>`agent-skills/web-design/product-proof-saas/SKILL.md` | `b94a46da91b50358f961db38ad27c37ac10beb69` | MIT | “真实界面即证据”、禁止假打字/假仪表盘、无 JS 可读与确定性样本纪律 | 未采纳其硬编码浅蓝视觉系统，由本地 `visual-direction-studio` 负责视觉方向 |
| 内部实战沉淀：`ui-ux-walkthrough` (`release/r4`, `d0d94e1`) & `genimages` (`ADR-005` / `builtin_catalog.py`) | 本地仓库 | 自有 | 静态只读真实应用嵌入（`live-static-app-embed`）、双轮共享真源 Before/After、Copy-to-Agent 首推转化、能力感知剪贴板、5 轴正交解耦与四态模式治理 | 抽象为跨项目通用模式，剥离单项目硬编码文案与路径，沉淀至 `patterns/` |

## 二、核查后明确不采纳的来源

- `autonnel/autonnel-skills`（`landing-page-conversion-audit`, `11d0fc793562`, Apache-2.0）：面向付费广告与电商结账漏斗且含商业导流，仅借鉴报告通用纪律（禁编造提升百分比、Fix Now ≤7 条、单列 Could Not Check）。
- `miqdadbadjuber/anti-slop`（`antislop-copywriting`, `b55523b62672`, MIT）：强依赖同仓核心编号且与 `marketingskills` 规则重叠。
- `arthurzakirov/proofstack`（`github-repo-launch-page`, `e35facd3c496`, 无许可证）：无开源许可且面向 README。

---

## 三、上游 MIT 许可声明

### coreyhaines31/marketingskills

```text
MIT License
Copyright (c) 2025 Corey Haines
Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, subject to the MIT license conditions.
```

### wondelai/skills

```text
MIT License
Copyright (c) 2025 Wondel.ai sp. z o.o.
Permission is hereby granted, free of charge, to any person obtaining a copy of this software
and associated documentation files (the "Software"), to deal in the Software without restriction,
including without limitation the rights to use, copy, modify, merge, publish, distribute,
sublicense, and/or sell copies of the Software, subject to the MIT license conditions.
```
