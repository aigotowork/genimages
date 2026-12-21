# Round 1 Blind Audit Report (UX + Technical)

- **Total Findings**: **1 P0 · 11 P1 · 9 P2**
- **Live Telemetry (9 views @ 1440×900 & 390×844)**: 0 console errors, 0 page errors, 0 HTTP ≥400, 0 broken images, 0px horizontal overflow.

---

## P0 — Critical / Security

1. **Stored XSS via unvalidated `ExternalReference.url` in `<a href>`**
   - **Files**: `src/genimages/contracts/product_workbench.py`, `web/src/features/library-workbench/LibraryWorkbenchView.tsx`, `web/src/features/product-workspace/SystemAssetsStage.tsx`
   - **Problem**: `ExternalReference.validate()` allows `javascript:` / `data:` URIs which are rendered directly into `<a href>`.
   - **Fix**: Enforce `http`/`https` scheme validation in `ExternalReference.validate()` (allow `/files/` or `/thumb/` only for `image_url`) + frontend `safeHref()` guard.

---

## P1 — High-Impact Architecture, State, Agent Parity & UX Craft

### Technical & Agent Discoverability (8)
2. **V3 capabilities invisible to Agents (`GET /api`, CLI, `SCHEMA_CATALOG`, `product_cmds.py`)**
   - Missing V3 routes in `GET /api`; missing CLI subcommands (`product set-brief`, `product set-wireframe`, `references list|add|remove`); missing JSON Schemas in `SCHEMA_CATALOG`; `product_cmds.py` omits `reference_store` when calling `build_product_workspace`.
3. **`revisions`/`adopt` endpoints wipe `workspace.references` in frontend cache**
   - `design_routes.py` (`POST .../revisions`, `POST .../adopt`) calls `build_product_workspace` without `reference_store`; frontend writes returned workspace directly into TanStack Query cache.
4. **Domain layer (`suite/workspace_graph.py`) imports from HTTP layer (`gallery/routes/walkthrough_routes.py`)**
   - Dependency inversion violation. Extract walkthrough aggregation into `src/genimages/suite/walkthrough.py`.
5. **Silent validation bypass in `from_dict()` (`product_workbench.py`)**
   - `WireframeBlock.from_dict`, `ExternalReference.from_dict`, and `ProductBrief.from_dict` coerce invalid enums/spans or silently drop blank personas before `validate()`.
6. **`save_brief()` on group without PRD creates invalid screenless PRD**
   - `design_store.py:save_brief()` creates `ProductPRD(screens=[])`, breaking `prd lint` and hiding onboarding. Store `brief` directly on `GroupDesignBundle` (independent of `prd`, backward-compatible read from `prd.brief`).
7. **Broken Persona editing & stale edit state on group switch (`StoryFlowStage.tsx`)**
   - `editing` not reset on `workspace.group` change; `goals` splits/filters on every keystroke blocking typing `;`; `context` and `pain_points` missing edit inputs and `pain_points` never rendered.
8. **Interactive state bugs in `ScreenStudioModal.tsx`**
   - Switching screen/slot leaves unsupported `stageMode` active; `BLOCK_KINDS` omits `'list'`; wireframe editor has no Cancel button; clicking non-existent `transitions_to` closes modal.
9. **Demo hardcoding & incomplete form/error wiring in `LibraryWorkbenchView.tsx`**
   - Hardcodes `'Gift-Music-4K'`; missing `image_url` input & image preview; unhandled `deleteRef.mutateAsync` rejection; `组件配方 (0)` shows 0 before tab click.

### Blind UX & Visual Craft (3)
10. **Wireframe blueprint duplicates navigation and misrepresents 3-column layout**
    - `derive_default_wireframe()` unconditionally prepends `Top Navigation` even when `key_blocks` already includes a nav block, and its span heuristics produce misaligned 2-column rows instead of faithful layout structure.
11. **Mobile artboard wall (`390×844`) squishes desktop & mobile artboards side-by-side**
    - Equal-width/wrapped pairing makes 16:9 desktop preview unreadable (~165px) with dead vertical whitespace below it. Stack artboards cleanly in single column on narrow viewports.
12. **Verification & Walkthrough views feel like sparse KPI stubs without actionable findings**
    - `VerificationStage` and `WalkthroughWorkbenchView` show 4 KPI cards over ~55% blank space, omit inline breakdown of the P2 advisory findings, and use inconsistent KPI labels between the two views.

---

## P2 — Polish & Hygiene (9)

13. URL deep-link desync on `setWorkbench()` (stale `?view=canvas`).
14. Non-zero `hard_defect_count` still renders in emerald green.
15. `walkthrough_routes.py` hardcodes `atlas_url` port `8770` & `project_id` basename collisions.
16. `server.py:do_DELETE` missing generic `Exception` 500 handler.
17. Dead `product-workspace` branches in `Topbar.tsx`/`uiStore.ts`, unused `SLUG_RE`, missing `__all__` exports, TS/Python contract drift (`PrdScreenSpec`, `ProductPRD`).
18. Inconsistent thumbnail aspect-ratio framing in `生产素材库` (`SystemAssetsStage.tsx`).
19. Mobile top chrome stacking & inconsistent section header wrapping (`沉浸审稿`).
20. Portrait comparison labels sit too wide in `ScreenStudioModal`, and `本屏关联素材` truncates mid-word.
21. Reference cards in `LibraryWorkbenchView` lack visual preview (`image_url` thumbnail / domain badge).
