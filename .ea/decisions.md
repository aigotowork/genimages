# Architectural & Design Decisions

Round 4 TRIAGE：两组独立走查无 P0/P1，收敛发布。直接点击与示范按钮复现同一误触，热区只解释原因，不改变点击结果。区分隐藏、重叠、全部三种视图的说明。首次安装与数据检查指引单列为非阻断文档改进。见 [记录](rounds/r4/audit.md)。

| Issue | Door | Rationale | Decision | Rejected |
|---|---|---|---|---|
| **Visual Theme & Surface Language** | Two-way | User rejected dark-mode heavy-card layout as unfriendly and visually generic. Light sunlit paper + hairline Swiss grids + tactile optical micro-interactions create high-craft editorial clarity and align with UX Atlas v6 light aesthetic. | **Light Editorial Optical Atelier** (`#FAF9F6` warm paper canvas, `#0F172A` ink, hairline rules, zero bulky SaaS cards, seamless light-bg `genimages` 3D visuals). | Dark obsidian neon cards, 4-column metric boxes, 3-column feature card grids. |
| **Problem/Value Communication** | Two-way | Prose cards force reading; a draggable X-Ray Split Lens lets visitors physically experience why E2E green != good UX in 3 seconds. | Build an **interactive draggable Split-Lens comparator** + **clickable mini-UI Pinboard** for 3-level attribution. | Static 3-column text cards or static prism image with floating boxes. |
| **Visual Asset Blending** | Two-way | Dark rectangular images look pasted onto a light canvas. | Generate 2 bespoke `genimages` 2K visuals on seamless warm alabaster (`#FAF9F6`) studio backgrounds so they float organically on the page. | Reusing dark obsidian images on a light page. |
| **Release Gate** | Two-way | Publishing before visual review leaks rough layouts. | Run full multi-section Chrome CDP visual review locally (`vite preview`) and fix all visual blemishes BEFORE `wrangler deploy`. | Deploy-first, inspect-later. |
| Project boundary | Two-way | The Skill repository already owns the bilingual site, Vite entry and Wrangler route. | Build only in `../ui-ux-walkthrough/site/`; use its current TypeScript contracts. | A parallel site in the generator project would split ownership. |
| Visual handoff | Two-way | The same asset may inspire one surface and specify another. Studio approval alone has no scene or viewport semantics. | Project owns explicit region bindings. Keep genimages optional and preserve the walkthrough evidence model. | Treating an approved image as the UI baseline everywhere; adding a runtime dependency on Impeccable. |
| Verification | Two-way | Impeccable isolates critique and detection. Walkthrough already has phased evidence and task replay. | Record unaided impressions first, then run probes and compare only designated regions. Pilot native range input and browser captures. | Whole-page similarity scores, custom drag-only controls, or a second review database. |

## Round 1 triage — accepted for Round 2 DESIGN

Keep the light editorial direction. The audit shows failures in delivery, examples and responsive interaction rather than a reason to replace the visual identity. See [issue mapping](backlog.md).

- P0-1, P1-7: Generate readable HTML and discovery files at build time from shared content. Verify raw HTTP responses. A second manual fallback would drift.
- P0-2, P1-5, P1-6: Bind examples to runnable fixtures, validated frames and actual viewer routes. Test copied output and destination state, not just string presence.
- P1-1–4: Replace independent coordinates with responsive node groups and shared comparison geometry. Use a native range and reserve header space for anchors. Verify both languages at 390×844 and 1440×900 with element bounds, screenshots and keyboard navigation. Document width alone missed internal collisions.

## Round 2 · DESIGN

| Issue | Door | Rationale | Decision | Rejected |
|---|---|---|---|---|
| Static access (P0-1/P1-7) | Two-way | Agents need the same install text as visitors; only two locales, no request data. | Vite build-time HTML and discovery resources; Cloudflare static assets with true 404s. | Runtime SSR adds operations; duplicate noscript copy drifts. |
| Runnable examples (P0-2/P1-5/6) | Two-way | Copy is a promise. CLI, validator and AtlasStore own semantics. | Test actual examples against those consumers. Derive excerpts and routes from typed sources. | A second YAML schema or slug concatenation. |
| Comparison (P1-2/3) | Two-way | A reader needs legible conclusions at every slider value. | One specimen, sliding annotation mask, permanent captions and native HTML range per WAI slider keyboard conventions. | Two clipped text layers; pointer-only drag library. |
| Layout (P1-1/4) | Two-way | Labels grow with language and zoom. | CSS Grid grouped targets, container reflow, shared header offset. | Pixel nudges per language. |
| Art direction | Two-way | Retain the approved light optical identity and Swiss grid discipline. | Reuse two plates as assets; audit composition with real captures. | A new brand exploration or generated screenshot as evidence. |
| Font delivery | Two-way | External blocking CSS delayed document readiness by 10.4s in Chrome. | Bundle Fontsource faces with license texts and Unicode ranges for Chinese. | Raising test timeouts hides the visitor-facing dependency. |

## Round 2 · TRIAGE — accepted for Round 3 DESIGN

The [audit](rounds/r2/audit.md) found no P0 and one P1. Retain the optical layout. V1 is a new interaction-contract gap, separate from Round 1's invalid command content. The LAN HTTP preview lacked Clipboard API access; this does not establish a production HTTPS failure.

Share one capability-aware action across commands and YAML. Offer “Select for manual copy” when writing is unavailable. Otherwise attempt `navigator.clipboard.writeText` on user activation and announce success only after resolution. On rejection, select the complete payload and explain manual copying. Test absent, allowed and denied access against the intended payload. Neither changing only the preview protocol nor treating selection as a successful write meets the contract.

Reopen design for this action and the [seven polish items](backlog.md). Keep release gated on independent re-audit.

## Round 3 · DESIGN

| Issue | Door | Rationale | Decision | Rejected |
|---|---|---|---|---|
| V1 | Two-way | Visitors need complete text; API presence does not guarantee permission. | Clipboard API on user activation, Selection API for manual transfer, separate outcomes and per-payload feedback. | Deprecated execCommand, permission assumptions, reporting selection as a write. |
| V2–V3 | Two-way | A scroll must not become a shared setting. | Commit intentional input only, keep native keyboard semantics, serialize via URLSearchParams and history.replaceState. | History entry per move or a second persisted store. |
| V4–V5 | Two-way | Distinguish what the test saw from what the visitor discovered. | Reveal evidence in reserved space; use HTML wbr between URL parts. | Clipping labels or shrinking type. |
| A1–A3 | Two-way | First run must explain the result and name the correct project. | Single source for CLI instructions, visible expected counts, actual CLI verification. | A second agent-only tutorial. |

Reuse product-design-system, frontend-craft-implementation and the project walkthrough tooling. Native browser APIs and existing Chrome tests cover these gaps.

## Round 3 · TRIAGE — accepted for Round 4 DESIGN

[Audit](rounds/r3/audit.md): no P0, two P1, six P2. Retain the current visual direction. Neither blocker repeats the clipboard capability defect. Both have bounded acceptance tests; no architecture spike required.

- V1 (product flow): distinguish task links from plain section links. The Atlas launch action owns its target tab and anchor. Resolve both before rendering, serializing and copying. Test every starting tab; do not reset unrelated navigation.
- A1 (distribution contract): make the minimal example own its trace, matching captures and hotspot references. Verify the public revision separately from the candidate. Test a clean distribution via Atlas image requests, decoding and hotspot inspection; reject missing evidence. Neither a placeholder nor successful YAML validation proves the visual journey.

Track [all six refinements](backlog.md) separately. Recheck the full launch-to-evidence journey before release.

## Round 4 · DESIGN

| Issue | Door | Rationale | Decision | Rejected |
|---|---|---|---|---|
| V1 launch intent | Two-way | A task link must also work in a new tab. | Typed destination, URL API, native anchor and existing selection logic. | Global tab reset or click-only override. |
| A1 evidence ownership | Two-way | A clean clone must support visual verification. | Reproducible demo, Playwright captures, shared frame/scene references, browser decode and hotspot checks on Git archive. | Synthetic illustrations, placeholder fallbacks or testing only local files. |
| A2 replay | Two-way | One selected frame must explain the filtered list. | Project visible indices from existing problem classification; nullable selection. | Independent list and detail filters. |
| V2–V4 feedback | Two-way | A visual claim must match the current geometry and selection. | Collision midpoint, Selection API and opaque menu surface. | Nonzero-value trigger, timeout-only reset or extra blur. |
| A3–A4 setup | Two-way | Existing user links and actual bind address are authoritative. | POSIX link checks, actionable conflict output and server address reporting. | Overwriting links or assuming loopback. |

Use existing product-design-system, frontend-craft-implementation and ui-ux-walkthrough skills. No new dependency needed. Keep concurrent Atlas work out of the release via a clean candidate checkout.

---

## ADR-006：官网重构——从技术说明书转向 7 段产品说服链路与真实静态 Atlas 嵌入

- **背景**：Round 4 工程验收全部通过，但用户复盘指出官网将局部案例（按钮 8px 误触教学）当成了主角，未能讲清“为什么有了自动化测试还需要 UI UX Walkthrough”，且各模块案例割裂、前置灌输技术术语、用假预览替代真实 Atlas。
- **根因层级**：产品表达模型与信息架构缺陷，而非局部交互细节问题。
- **决策**：
  1. 彻底重构官网为 7 段产品说服链路（Hero 定位 → 方案对比 → 证据与 Before/After 修复闭环 → 为什么 AI 查不出自己的问题 → 真实静态 UX Atlas 在线体验 → 发给 AI 助手的快捷接入 → 开源许可），持久化至 `site/DESIGN.md`。
  2. 在 `examples/minimal/` 补齐真实修复后页面 `fixed.html`、真实 Chrome 截图与第二轮轨迹 `onboarding-fixed-frames.yaml`，让官网的 Before/After 证据与 Atlas 跨轮 Diff 共享同一份可验证真源。
  3. 为 `viewer/` 增加轻量静态只读数据源支持（`?data=./atlas-data.json` + 预计算 `diffs`），构建时自动打包至 `site/dist/demo/`，让访客无需本地安装即可直接体验真实 Atlas。
  4. Quick Start 默认首推“发给你的 AI 助手”复制即用指令，同时保留 Agent Skill、最小样例与 CLI 入口。
