# Round 2 BUILD · 2026-12-20

Candidate: http://192.168.10.10:8796/ and /zh/ (Wrangler local). Both HTTP bodies matched dist. CSS index-DZkZNVHt, JS index-CYOpSYBC. Production unchanged.

- `npm run build`: tsc, 12/12 contracts, Vite. Both ontologies linted, three complete synthetic traces validated, four routes resolved by AtlasStore.
- `SITE_URL=http://192.168.10.10:8796 SITE_SHOTS=/tmp/opencode/site-r2 npm test`: Chrome EN/ZH at 320, 390, 768, 1440. Verified no-script pages, discovery file MIME, missing asset 404, clipboard, keyboard and pointer, anchors, selection and layout. Separate Chrome processes isolate shared clipboard state.
- Reviewed 36 captures in `/tmp/opencode/site-r2/{1440,390}.jpg`. No approved visual baseline; qualitative only. Live EN/ZH probes: zero hard defects, two advisories per locale (small text, dash density including CLI flags). Static scan: zero hard defects, 37 advisories. Reports in `/tmp/opencode/site-r2/{en,zh,static}.json`.
- Ran all three clipboard scripts from isolated repository copies including references, fresh venv and HOME with offline wheels. CLI validation passed, Skill links and brief verified, Atlas served HTTP on 8790. Logs in `/tmp/opencode/site-r2/{example,cli,skill}.log`.
- External font CSS delayed DOMContentLoaded by 10.4 seconds. Fontsource local fonts now ship with license texts. Reviewed short mobile presets, diagnostic overlay and navigation contrast after rebuild.

Independent blind audit remains the release gate. Repository metadata P2-8 is separate per DESIGN.
