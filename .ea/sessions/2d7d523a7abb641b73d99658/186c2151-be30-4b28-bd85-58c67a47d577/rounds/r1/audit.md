# Round 1 Blind Audit Report (M19)

## Summary
- **P0**: 1 (CLI `review feedback` invalid `gen --mode --ref` suggested command)
- **P1**: 5 (3 CLI/Contract + 2 Studio UI)
- **P2**: 6 (3 CLI + 3 Studio UI)

## P0 Findings
1. **[Backend Contract]** `build_agent_feedback_packet` (`decision=revise`) emits invalid `genimages gen --mode ... --ref ...` (`exit=2`; valid flags are `--image` / `--ref-run` + `-p`).

## P1 Findings
1. **[Backend Contract]** `decision=adopt` suggested `contract add --role baseline` omits required flags (`--scene`, `--region`, `--viewport`, `--variant`, `--decision-ref`, `--criteria`).
2. **[Backend Contract]** `_validate_bbox` allows `x + w > 1.0` or `y + h > 1.0` overflow boxes.
3. **[Backend CLI]** `review set --bbox/--point` without `--comment` silently succeeds as no-op (and `--bbox` + `--point` not mutually exclusive).
4. **[Frontend UX]** `GalleryViewer` right drawer (`410px`) overlays artwork (`298px` overlap at `1440px`) instead of reflowing stage.
5. **[Frontend UX]** `ArtifactReviewPanel` summary input requires manual `保存`; blurring or clicking `复制给 Agent` omits unsaved summary.

## P2 Findings (Bundled for Same-Round Cleanup)
1. `PinnedCommentCanvas` point pin `#1` is `21×21px` (<24px); upgrade to `28×28px`.
2. `ArtifactReviewPanel` reason chips show full English slug on `390px` mobile (wrapping 9 rows); hide slug below `sm`.
3. `RunDetailModal` `<details>` chevron (`▸`) stays static when expanded; add `group-open:rotate-90`.
4. `cli.py` `review list --decision` shows leading empty choice `{,adopt,revise,reject}`.
5. Run-level `build_feedback_packet` omits hint when artifact-level reviews exist.
