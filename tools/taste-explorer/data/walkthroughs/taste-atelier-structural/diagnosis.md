# Taste Atelier — Clean-Room Structural & Goal Audit Report

- **Audit Methodology**: `ui-ux-walkthrough` v5.0 (First-Person Clean-Room Task Exploration + I/P/T StateFrames + 4-Lens Root-Cause Layering) × `Goal-to-Structure Methodology` (S1–S5 Structural Axioms)
- **Target URL**: `http://192.168.10.10:8819/` ｜ **Live Data**: 3 Verdicts, 2 Reference Slices, 2 Motion/Flow Studies, 49 Brain/Ledger Entries ｜ **Viewports**: `1440×900`, `390×844`
- **StateFrame SSOT**: `.sketches/product-site-methodology/data/walkthroughs/taste-atelier-structural/structural-frames.yaml` (`F-01`–`F-11`, 17 screenshots)
- **Core Verdict**: **Taste Atelier currently functions as a read-only database browser mirroring 4 backend storage directories, not a closed-loop Product Taste & Benchmark Workbench.** Its deepest failures are **L1 Domain Model** and **L2 Information Architecture** defects: core entities (`Benchmark Site`, `Upgrade Pattern`, `Audit Verdict`) are fragmented across unlinked tabs, the `Review → Inspect Pattern → Calibrate → Verify` loop is broken at every transition, Agent handoff has zero export affordances, and mobile triage buries top mediocrity findings **4.42 screens down (`y = 3730px`)**.

---

## 1. Context-to-Goal Alignment & Friction Scorecard

### Core Jobs Evaluated
1. **Job 1 (Review → Calibrate → Verify)**: Diagnose `genimages Studio`'s weakest dimension, click its linked Upgrade Pattern (`UP-MEDIA-FIRST-GALLERY-TILE`) to inspect what "better" looks like, and record a score calibration.
2. **Job 2 (Holistic Benchmark Study → Agent Handoff)**: Study `resend.com` end-to-end (block slices + motion choreography + single-page conversion flow) and grab a structured bundle to hand off to an implementation Agent.
3. **Job 3 (Mobile Quick Triage)**: On `390×844`, immediately spot the lowest-scoring product and read its top 2 mediocrity findings without fighting chrome.

### Friction Scorecard

| User Job | Cross-Tab Switches | Clicks / Scrolls to Goal | Reversible (`Back`)? | Axioms Violated | Verdict |
|---|---:|---:|---|---|---|
| **Job 1**: Weakest dim → Inspect `UP-*` → Calibrate | 2 manual detours (ideal ≤ 1) | Dead click on `UP-*` → 4-step manual search in Tab 4 → zero visual example | **No** (`url` frozen at `/`; Back exits to `about:blank`) | **S1, S2, S4** | **FAIL** |
| **Job 2**: Study `resend.com` holistically + Agent handoff | 2 isolated tabs (`切片` vs `动效与转化流`) | Zero cross-links + **0 copy/export buttons** in `<main>` | **No** | **S1, S2, S3, S4** | **FAIL** |
| **Job 3**: Mobile lowest product → top 2 mediocrity findings | 0 | 54.6% first screen chrome+list (`461px`); **4.42 screens** scroll (`y = 3730px`) | **No** | **S3, S5** | **FAIL** |

---

## 2. Root-Cause Diagnosis (Strictly Layered: L1 → L2 → L3 → L4)

> Per `Goal-to-Structure Methodology`, **L1/L2 architectural defects must be resolved before L3/L4 visual polish.** Fixing bar heights or badge padding on top of a database-mirrored IA is patching a misaligned skeleton.

### L1 · Goal & Domain Model (`L1_goal_model`) — P0 Systemic Defects

#### F-L1-01 [P0 | L1 | DomainModel] Navigation & Entities Mirror Backend Storage Folders Instead of User Objects (`S1`, `S4`)
- **Evidence**: `F-01`, `F-06`, `F-08` (`01_landing_1440.png`, `tab_01_多模态参考切片_2.png`, `tab_02_动效与转化流_2.png`)
- **What Happened**: The 4 top-level tabs (`走查裁决 3`, `多模态参考切片 2`, `动效与转化流 2`, `评判大脑与账本 49`) map 1:1 to backend file/collection folders (`verdicts`, `slices`, `motion+flows`, `methodology+calibrations`). As a result:
  - **`resend.com` is torn in half**: its SDK stage block slice (`resend-sdk-stage`) lives in Tab 2, while its scroll motion contact sheet (`resend-scroll`) and 13-section conversion narrative (`Resend · Email for developers`, where Section #3 *is* `Integrate`) live in Tab 3 — with **zero cross-links**.
  - **Static knowledge is conflated with operational governance**: Tab 4 (`评判大脑与账本 49`) lumps 4 static taxonomy tables (`场景原型 10`, `期望契约 4`, `反模式 18`, `升维模式 21`) together with live human feedback (`人类校准 0`), making the badge `49` semantically meaningless.
- **Root Cause**: Missing first-class **`ReferenceSite` (Benchmark Profile)** aggregate in the domain model, and no separation between **Active Workspace** (Audits + Human Calibrations) and **Methodology Reference** (Rubric/Patterns).

#### F-L1-02 [P0 | L1 | DomainModel] `UpgradePattern` Is a Text-Only Stub Disconnected from Visual Specimens (`S4`)
- **Evidence**: `F-03 → F-04` (`03_job1_up_pattern_visible.png`, `13_job1_brain_up_search.png`)
- **What Happened**: In Job 1, clicking `UP-MEDIA-FIRST-GALLERY-TILE` inside `genimages Studio`'s mediocrity card does nothing (`<span>`, `url_changed=false`, `dom_changed=false`). Even after manually detouring to Tab 4 → `升维模式 (21)` → searching `UP-MEDIA-FIRST-GALLERY-TILE`, the user gets **only the exact same 2 sentences** already shown inline in Tab 1 — zero before/after screenshots, zero linked benchmark slices, zero code/token examples.
- **Root Cause**: `UpgradePattern` is modeled as a prose string triplet rather than a **visual design pattern object** with `example_slice_ids[]`, `before_after_media`, and bidirectional `cited_by_verdicts[]` links. Without visual specimens, a user trying to "inspect what better looks like" hits an empty wall.

#### F-L1-03 [P0 | L1 | DomainModel] Broken "Review → Calibrate → Verify" Loop (`S2`)
- **Evidence**: `F-05` (`12_job1_calibration_modal.png`)
- **What Happened**: While clicking `校准` on D3 nicely opens an inline form pre-filled with `D3 (72分)` right above D3's evidence, the calibration model stops halfway:
  - User cannot enter a **target/expected score** (only a binary Overestimate/Underestimate dropdown + free-text note).
  - Submitted calibrations are not displayed inline on the verdict (they live in Tab 4 → `人类校准`), and there is no **Re-verify / Run History / Before-After Diff** concept to close the "Verify" leg of the loop.
- **Root Cause**: `Verdict` is modeled as a single static snapshot instead of an **AuditedProduct** with a `runs[]` timeline, inline `calibrations[]`, and actionable remediation status.

#### F-L1-04 [P0 | L1 | DomainModel] Zero Agent-Handoff / Export Contract in the UI (`S2`)
- **Evidence**: `F-07`, `F-08` (`14_job2_resend_slice_bottom.png`, `tab_02_动效与转化流_2.png`)
- **What Happened**: In Tab 2 (`resend-sdk-stage`), L5 explicitly tells the reader to *"保留 `skeleton.html` 中的网格/分栏拓扑"* and *"将 `tokens.json` 中的表面色映射到 DesignSystemSpec"* — yet `<main>` has **zero** Copy/Download/Export buttons (only `Desktop` and `Mobile`). Tab 3 (`动效与转化流`) has **zero** interactive controls in `<main>` at all.
- **Root Cause**: The Explorer was conceived as a passive gallery viewer rather than a **Human-to-Agent Handoff Workbench**. Users studying a benchmark cannot extract a unified `Agent Handoff Pack` (Intent + DO NOT COPY + Skeleton + Tokens + Motion + Flow).

---

### L2 · Information Architecture & Task Flow (`L2_ia_flow`) — P0/P1 Structural Defects

#### F-L2-01 [P0 | L2 | IA] Verdict Detail Section Order Is Inverted for Triage (`S3`, `S5`)
- **Evidence**: `F-01`, `F-03`, `F-10`, `F-11` (`01_landing_1440.png`, `03_job1_up_pattern_visible.png`, `16_job3_mobile_lowest_selected.png`, `17_job3_mobile_mediocrity_findings.png`)
- **What Happened**: Inside a verdict, sections are ordered: (1) 8-dim score list → (2) **8 raw screenshots** → (3) **8 passing green-check contract rules** → (4) **Mediocrity Findings & Upgrade Patterns (at the very bottom!)**. On desktop, findings sit ~2 screens down; on mobile (`390×844`), `平庸项诊断与升维关联` starts at **`y = 3730px` (4.42 screens down)**.
- **Root Cause**: Layout prioritizes archival completeness (all screenshots + all passing checks) over **decision-first progressive disclosure (S3)**.

#### F-L2-02 [P0 | L2 | IA] Mobile (`390×844`) Mechanically Stacks Desktop Chrome & Sidebar (`S5`)
- **Evidence**: `F-09`, `F-10` (`07_job3_mobile_landing.png`, `16_job3_mobile_lowest_selected.png`)
- **What Happened**: On `390×844`, the wrapped 4-row `<header>` (`204px`, including the internal `ServerDataSource` pill) + stacked `<aside>` (`257px`) consume **`461px` (54.6% of viewport height)** before `<main>` begins. Tapping the lowest-scoring card (`Taste Atelier 74.55`) updates `<main>` off-screen without collapsing the list or scrolling to the detail (`scrollYAfterClick = 0`).
- **Root Cause**: Responsive breakpoint only changes flex-direction from row to column instead of adapting to mobile's distinct **Quick Triage** job.

#### F-L2-03 [P1 | L2 | IA] Zero URL Routing, Deep-Linking, or Browser Back Reversibility (`H3`)
- **Evidence**: `F-04`, `F-06`, `F-08` (`nav_state: url_on_tab2/3/4 = "/"`, `url_after_back = "about:blank"`)
- **What Happened**: All tab switches and entity selections are ephemeral in-memory JS state. Refreshing loses context, browser Back leaves the app entirely, and neither humans nor Agents can share a deep link to a specific verdict, site study, or upgrade pattern.
- **Root Cause**: Missing URL state synchronization (e.g., `#/audits/genimages-studio`, `#/benchmarks/resend-com`, `#/patterns/UP-MEDIA-FIRST-GALLERY-TILE`).

#### F-L2-04 [P1 | L2 | IA] Evidence Citations Inside D1–D8 Are Unlinked Plain Text (`S2`, `S4`)
- **Evidence**: `F-02` (`11_job1_d3_expanded.png`)
- **What Happened**: Expanding D3 cites `desktop-view2.jpg`, `desktop-main.jpg`, and `mobile-main.jpg`, but none are clickable chips to open the corresponding screenshot side-by-side, nor does D3 surface its linked mediocrity items (`UP-MEDIA-FIRST-GALLERY-TILE`, `AP-CHROME-CROWDING`) inline.
- **Root Cause**: Evidence text is rendered as an unparsed string blob rather than structured links to gallery assets and finding IDs.

---

### L3 · Component & Interaction Pattern (`L3_component_pattern`) — P1/P2 Defects

#### F-L3-01 [P1 | L3 | Interaction] Duplicate 5-Frame Motion Strip & Dead 13-Dot Timeline in Tab 3 (`S3`, `L1`)
- **Evidence**: `F-08` (`tab_02_动效与转化流_2.png`)
- **What Happened**: Tab 3 renders the exact same 5 motion keyframes twice stacked vertically (a dark contact-sheet strip immediately followed by 5 white cards of the same 5 frames), wasting ~550px. Directly below, the 13 blue timeline dots for `单页滚动说服流` look interactive but have zero click handlers.
- **Target Fix**: Remove the duplicate contact-sheet strip (keep one interactive scrubbable filmstrip with click-to-lightbox), and wire the 13 timeline dots to smooth-scroll and highlight their corresponding narrative section (with linked block slices clickable on sections like `#3 Integrate`).

#### F-L3-02 [P1 | L3 | Interaction] 8-Dim Score Bars Do Not Visually Encode Dimension Scores (`L2`, `H1`)
- **Evidence**: `F-01`, `F-02` (`01_landing_1440.png`, `11_job1_d3_expanded.png`)
- **What Happened**: All 8 dimension bars (`D1=82` through `D8=85`, including `D3=72`) show the exact same 3-zone background track and a single vertical tick at the 85 target mark — there is no visible score fill or score marker at 72 vs 85, so the chart communicates zero visual difference.
- **Target Fix**: Render an unmistakable score pin/bar at each dimension's actual score (`0–100%`), color-coded by band (`<60` red, `60–79` amber, `≥80` green), with the 85 threshold as a subtle dashed reference line.

#### F-L3-03 [P2 | L3 | Interaction] Desktop Left Rail Wastes 600px Void & Tab 4 Archetype Weight Bars Are Read-Only
- **Evidence**: `F-01`, `tab_03_评判大脑与账本_49.png`
- **What Happened**: With 3 verdicts (or 2 slices), the left rail leaves ~600px of blank vertical space. In Tab 4, the colorful 8-dim weight bars on each archetype card cannot be clicked to filter anti-patterns/upgrade-patterns by dimension.

---

### L4 · Surface & Visual Polish (`L4_surface_style`) — P1/P2 Defects

#### F-L4-01 [P1 | L4 | Style] Orange Dimension Badge Overlaps Bold Finding Title on Desktop (`1440×900`)
- **Evidence**: `F-03` (`03_job1_up_pattern_visible.png`)
- **What Happened**: On all 5 rows of `平庸项诊断与升维关联 (5)`, the `D3 注意力经济性与信息密度` / `D4 核心操作的愉悦度` / `D5 ...` badge collides horizontally with the first 2–3 characters of the bold title (`Visual Studio 画廊...`, `产品设计工作台...`).
- **Target Fix**: Give the badge `flex-shrink: 0` with explicit gap or stack the badge above the title (as mobile already does cleanly in `17_job3_mobile_mediocrity_findings.png`).

#### F-L4-02 [P2 | L4 | Style] Noise Cuts (Developer Leaks & Low-Value Chrome)

| Location | Element | Noise Type | Cut Action | Gain |
|---|---|---|---|---|
| Top Header (Desktop + Mobile) | `● ServerDataSource` pill | `filler_copy` / internal leak | Remove from top bar (move into subtle footer or tooltip on `刷新数据`) | Eliminates developer jargon & saves 1 full row (~44px) on mobile header |
| Tab 3 (`动效与转化流`) | Dark contact sheet duplicated above 5 identical frame cards | `bloated_card` / redundancy | Keep single interactive 5-frame filmstrip | Recovers ~260px vertical space above the fold |
| Tab 1 (`走查裁决`) | 8 passing green-check contract rules expanded by default above failures | `bloated_card` | Collapse passing checks into a 1-line summary (`✓ 8/8 期望契约通过 · 展开查看`) | Brings mediocrity findings into immediate view |

---

## 3. Concrete Structural Redesign Proposal (Task-First IA & Flows)

To satisfy all 5 Structural Axioms (**S1–S5**) and close the Human + Agent value loop, restructure Taste Atelier from **4 database-folder tabs** into **3 Task-First Workspaces** backed by **URL routing** and **bidirectional entity links**:

### A. New Top-Level Navigation (3 Task-First Spaces, Zero Folder Mirroring)
1. **Audits（产品裁决与闭环）** — `#/audits/:productId`
   - **Entity**: `AuditedProduct` (with run history selector `v1 → v2` + optional side-by-side diff).
   - **Decision-First Detail Order (S2 + S3)**:
     1. **Verdict Hero Strip**: Score (`78.56 / 85`), weakest dim callout (`最大短板：D3 72`), primary CTAs: `导出 Agent 整改 Brief` + `记录分歧校准`.
     2. **Top Mediocrity Blockers (Promoted to #1 below Hero!)**: Each finding shows its dimension, clickable cited screenshot thumbnail, and **clickable `UP-*` chip** that opens a **right-side Slide-Over Pattern Drawer** (showing Mediocre vs Upgraded + linked visual Reference Slices) *without leaving the audit* (`reversible: true`).
     3. **8-Dim Interactive Scale**: Real score pins + 85 dashed line; clicking a dim filters/highlights its mediocrity findings and cited screenshots inline.
     4. **Inline Calibration & Verification Strip**: Shows active human calibrations on this product + numeric target score input + status (`已注入下次评审`).
     5. **Collapsed-by-Default Evidence & Passing Checks**: `✓ 8/8 期望契约通过 (展开)` + compact horizontal filmstrip of `实拍证据画廊 (8)` (click to lightbox).
2. **Benchmarks（标杆网站研究库）** — `#/benchmarks/:siteId`
   - **Entity**: `ReferenceSite` (e.g., `resend.com`) — **unifies Tab 2 + Tab 3 into a single cohesive hub (S1 + S4)**.
   - **Sticky Header Action**: **`复制 Agent 交付包 (Markdown / JSON)`** (one-click bundle of L1 Intent + DO NOT COPY + L3 HTML Skeleton + L4 Tokens + Motion + Flow), plus per-section `Copy HTML` / `Copy Tokens JSON` buttons.
   - **Unified Site Sub-Views** (0 cross-tab jumps):
     - `Overview & Conversion Flow` (interactive 13-dot rail; clicking Section #3 `Integrate` opens its linked `resend-sdk-stage` slice inline).
     - `Block Slices` (`resend-sdk-stage` with Desktop/Mobile toggle + copyable Skeleton/Tokens).
     - `Motion Choreography` (single non-redundant interactive keyframe strip).
3. **Playbook（评判标准与模式库）** — `#/playbook/:kind/:id`
   - **Pure Methodology Reference**: `场景原型`, `期望契约`, `反模式 (AP)`, `升维模式 (UP)` (remove `人类校准` from here or expose as a dedicated governance filter under `Audits`).
   - Every `UP-*` card binds `linked_slices[]` (visual proof of "what better looks like") and `cited_in_audits[]` (one-click jump back to products needing this pattern).

### B. Adaptive Mobile Architecture (`390×844` — Fixing S5)
- **Single-Row Sticky Header (`≤ 56px`)**: Brand mark + 3 compact tabs (`裁决 / 标杆 / 标准`), drop `ServerDataSource` pill.
- **Master-Detail Triage Pattern**:
  - Landing on `裁决` shows a compact **Sorted-by-Lowest-Score Triage List** (3 cards with score + weakest dim pill + top blocker preview).
  - Tapping a card transitions to a **Dedicated Detail View** with a sticky `← 返回列表` bar (`main` starts at `y = 56px`, NOT `461px`).
  - Inside Detail, **Score Hero + Top Mediocrity Findings** render immediately in the first viewport (`y < 450px`), while screenshots and passing contract checks sit in collapsible accordions below.

---

## 4. Stage 4 Reverse Sanity Check

1. **Does promoting Mediocrity Findings above the Screenshot Gallery & Contract Checks hurt visual-first reviewers?**
   - *Mitigation*: Keep a compact 1-row horizontal thumbnail strip of cited screenshots directly inside or right next to the findings (click to lightbox), so reviewers get both the diagnosis and visual proof in 1 glance without scrolling 1600px of stacked screenshots.
2. **Is unifying Tab 2 (`切片`) + Tab 3 (`动效与转化流`) into `Benchmarks` safe when a slice is standalone (e.g., `walkthrough-compare` has no full-site flow)?**
   - *Yes*: `ReferenceSite` simply renders whichever artifacts exist (`Slices`, `Motion`, `Conversion Flow`) as conditional sub-tabs/sections, while keeping a flat `All Slices` filter toggle for cross-site pattern browsing.
3. **Unassessed Blind Spots**:
   - Did not submit a live write to `写入校准账本` to avoid mutating production data on `192.168.10.10:8819` (clean-room read-only discipline); dirty-state `Esc` guard and post-submit feedback toast remain to be verified after L1/L2 redesign.
