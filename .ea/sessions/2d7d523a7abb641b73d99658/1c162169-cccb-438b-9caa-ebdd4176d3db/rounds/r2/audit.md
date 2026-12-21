# Round 2 Blind Audit Report (M13)

## Summary
- **P0**: 0
- **P1**: 1
- **P2**: 4
- All Round 1 P0/P1 blockers resolved: `catalog tags` exits 0, zero-result search returns empty scoped facets, `HEAD` returns 200 across all endpoints, Style Atlas serves 25–68 KB WebP `640x360` thumbnails, cross-tag search previews & focuses the matched artifact, 16:9 desktop runs default off phone bezel, and Topbar in Style Atlas is clean.

## P1 — High-Impact Flaw
1. **Residual false-positive pollution in `auto-pixel` semantic tags (`scene:*`, `element:*`, `style:*`)**
   - **Root causes**:
     1. `_strip_prompt_boilerplate()` concatenated `[PRIMARY VISUAL BRIEF]` with `Specific Style Variant Direction`, leaking shared product-brief words (e.g. `floral`/`botanical` in tattoo brief) into every unrelated variant (e.g. oscilloscope, WebGL, nixie).
     2. `scene:*` extraction ran over the full style-variant prose instead of prioritizing `group + title + primary brief`, causing incidental words like `wedding celebration` (in Gift-Music) or `acoustic focus tiers` (in Classroom) to assign cross-domain scenes.
     3. `lineage_rules` ordered `wabi-sabi-print` (matching generic color word `indigo`) ahead of `celestial-automaton`, misclassifying `v5-celestial-starchart-musicbox` (deep observatory indigo) as `wabi-sabi-print`; generic `slate` triggered `element:chalkboard` on dark-slate HUDs like `KinetikaLab`.

## P2 — Polish
1. `genimages schema` omits `config` subcommand (13 vs 14 in `--help`).
2. Style Atlas (Families): `botanical-herbarium` renders `wax-seal` twice without namespace distinction (`material` vs `element`).
3. Style Atlas (Worlds): sharing one horizontal row between display name and full `world_id` truncates Chinese names to 1 character.
4. Detail modal opened from cross-tag search: matched frame card lacks highlight ring and annotation section starts below the fold.
