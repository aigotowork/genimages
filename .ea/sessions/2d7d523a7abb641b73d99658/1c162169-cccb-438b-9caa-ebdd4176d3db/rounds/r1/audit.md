# Round 1 Blind Audit Report (M13)

## Summary
- **P0**: 1
- **P1**: 4
- **P2**: 6
- Live Studio UI had 0 JS console errors, 0 uncaught exceptions, 0 HTTP 4xx/5xx during navigation, and 0 hard defects on 4-engine live probe.

## P0 — Blocker
1. **`genimages catalog tags` crashes with `AttributeError: 'Namespace' object has no attribute 'catalog_dir'`**
   - Root cause: `cat_tags` parser omitted `--catalog-dir`, while the shared `catalog` handler reads `args.catalog_dir` unconditionally.

## P1 — High-Impact Flaws
1. **Substring keyword matching without word boundaries causes severe `auto-pixel` tag pollution**
   - Root cause: `annotator.py` and `infer_style_facets()` use `k in blob` substring matching on English words (`desk` matches `desktop`, `slate` matches `translate`, `stone` matches `milestone`/`tone`, etc.), tagging 95/109 assets as `scene:classroom-seating` and 62/109 as `element:chalkboard`.
2. **Style Atlas serves raw ~10 MB 4K PNGs as thumbnails**
   - Root cause: `/api/catalog/specimen` returns raw file bytes without width-constrained WebP thumbnailing (`?w=640`), causing slow/unfinished image loads in `美学图谱`.
3. **Cross-tag search displays Run cover frame #1 instead of the matched artifact**
   - Root cause: `/api/overview?q=` filters runs by `matching_run_ids` without surfacing the matched `artifact_id` / preview image to `RunCard` and `RunDetailModal`.
4. **Agent self-discovery (`genimages schema` & root `--help`) omits `annotate` and `search`**
   - Root cause: `src/genimages/contracts/schemas.py` and root CLI description were not updated when `annotate` and `search` were added.

## P2 — Polish
1. `AppProtoStudio` defaults `手机框预览` to checked even on 16:9 desktop web runs.
2. Topbar search input & grid/canvas toggles remain visible/stale when inside `美学图谱`.
3. Minor badge overlap / low contrast on Style Atlas placeholder & light-theme world cards.
4. `catalog families` dumps full nested tokens/grammars without `--compact` summary option; zero-result `search` returns global `top_tags` without scoping distinction.
5. HTTP server rejects `HEAD` requests (`501`).
6. Duplicate run titles on home grid lack distinguishing short run-id suffix.
