#!/usr/bin/env node
/**
 * Atomic Motion & Choreography Sampler v3 (Interactive Visual Sandbox + Computed Diff Extraction).
 * Captures scroll choreography or hover/active micro-interactions in a SINGLE Playwright run into:
 *   - frame-0..N.jpg      (individual keyframe captures)
 *   - contact-sheet.jpg   (stitched horizontal strip with progress labels)
 *   - motion.css          (extracted @keyframes, matched motion/sticky CSS rules, prefers-reduced-motion)
 *   - sandbox.html        (self-contained interactive motion sandbox for <iframe sandbox="allow-scripts">)
 *   - motion-spec.json    (spec with animations_detected, style_diffs, css_file, sandbox_file)
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const HELP_TEXT = `Usage: node scripts/capture_motion.mjs <url> [options]
       node scripts/capture_motion.mjs --from-spec <spec.json> [--out <dir>]

Options:
  --mode <scroll|hover>  Capture scroll choreography or hover micro-interaction (default: scroll)
  --selector <css>       Optional CSS selector for target block/control
  --text <anchor>        Optional text anchor to resolve nearest semantic section
  --steps <n>            Number of scroll keyframes (default: 5, min 3, max 8)
  --out <dir>            Output directory (default: /tmp/opencode/motion/<slug>)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
  --from-spec <file>     Rebuild sandbox.html from an existing motion-spec.json (+ sibling motion.css)
  -h, --help             Show this help message
`;

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_CORE_PATH) {
    const p = path.resolve(process.env.PLAYWRIGHT_CORE_PATH);
    return createRequire(p.endsWith('.json') ? p : import.meta.url)(p.endsWith('.json') ? 'playwright-core' : p);
  }
  const candidates = [
    path.join(ROOT, 'package.json'),
    path.resolve(ROOT, '../../../ui-ux-walkthrough/site/package.json'),
  ];
  for (const pkg of candidates) {
    if (existsSync(pkg)) {
      try { return createRequire(pkg)('playwright-core'); } catch {}
    }
  }
  return createRequire(import.meta.url)('playwright-core');
}

function parseArgs(argv) {
  const out = { url: '', mode: 'scroll', selector: '', text: '', steps: 5, outDir: '', timeout: 30000, fromSpec: '' };
  const needVal = (f, i) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      console.error(`Missing value for ${f}\n\n${HELP_TEXT}`);
      process.exit(2);
    }
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log(HELP_TEXT); process.exit(0); }
    else if (a === '--mode') out.mode = needVal('--mode', i++);
    else if (a === '--selector') out.selector = needVal('--selector', i++);
    else if (a === '--text') out.text = needVal('--text', i++);
    else if (a === '--steps') out.steps = Math.max(3, Math.min(8, Number(needVal('--steps', i++))));
    else if (a === '--out') out.outDir = needVal('--out', i++);
    else if (a === '--timeout') out.timeout = Number(needVal('--timeout', i++));
    else if (a === '--from-spec') out.fromSpec = needVal('--from-spec', i++);
    else if (!a.startsWith('-') && !out.url) out.url = a;
    else { console.error(`Unknown arg: ${a}`); process.exit(2); }
  }
  if (!out.fromSpec && !out.url) { console.error(`URL or --from-spec is required.\n\n${HELP_TEXT}`); process.exit(2); }
  if (out.url && !/^https?:\/\//i.test(out.url)) out.url = 'https://' + out.url;
  return out;
}

async function launchBrowser(chromium) {
  try { return await chromium.launch({ channel: 'chrome', headless: true }); }
  catch { return await chromium.launch({ headless: true }); }
}

async function stitchContactSheet(browser, frameRecords, outPath) {
  const cards = [];
  for (const fr of frameRecords) {
    const b64 = (await readFile(fr.path)).toString('base64');
    cards.push(`<figure><img src="data:image/jpeg;base64,${b64}"/><figcaption>${fr.label}</figcaption></figure>`);
  }
  const cols = frameRecords.length;
  const tileW = 360;
  const width = cols * (tileW + 16) + 24;
  const html = `<!doctype html><html><body style="margin:0;padding:12px;background:#141416;color:#eee;font:13px/1.4 ui-monospace,monospace;">
    <div style="display:flex;gap:16px;align-items:flex-start;">${cards.join('')}</div>
    <style>figure{margin:0;width:${tileW}px;background:#1f1f24;border:1px solid #333;border-radius:8px;overflow:hidden}
    img{display:block;width:100%;height:auto}figcaption{padding:8px 10px;color:#d6d6dc}</style></body></html>`;
  const ctx = await browser.newContext({ viewport: { width, height: 340 }, deviceScaleFactor: 1 });
  const p = await ctx.newPage();
  await p.setContent(html, { waitUntil: 'load' });
  const box = await p.locator('body').boundingBox();
  await p.setViewportSize({ width, height: Math.max(260, Math.ceil((box?.height || 300) + 16)) });
  await p.screenshot({ path: outPath, type: 'jpeg', quality: 86, fullPage: true });
  await ctx.close();
}

function escapeHtml(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function safeJsonForScript(data) {
  return JSON.stringify(data).replace(/</g, '\\u003c').replace(/-->/g, '--\\u003e');
}

function buildMotionCss({ sourceUrl, mode, cssData }) {
  const lines = [
    `/* Extracted motion & sticky choreography from ${sourceUrl} (mode: ${mode}) */`,
    `/* Keyframes: ${cssData.keyframes.length} | Motion/Sticky Rules: ${cssData.motionRules.length} | Reduced-Motion Blocks: ${cssData.reducedMotionRules.length} */`,
    '',
  ];

  if (cssData.keyframes.length > 0) {
    lines.push('/* === @keyframes === */');
    for (const kf of cssData.keyframes) {
      lines.push(kf);
      lines.push('');
    }
  }

  if (cssData.motionRules.length > 0) {
    lines.push('/* === Matched Motion, Transform & Sticky Rules === */');
    for (const rule of cssData.motionRules) {
      lines.push(rule);
      lines.push('');
    }
  }

  lines.push('/* === prefers-reduced-motion === */');
  if (cssData.reducedMotionRules.length > 0) {
    for (const rm of cssData.reducedMotionRules) {
      lines.push(rm);
      lines.push('');
    }
  } else {
    lines.push('@media (prefers-reduced-motion: reduce) {');
    lines.push('  *, *::before, *::after {');
    lines.push('    animation-duration: 0.01ms !important;');
    lines.push('    animation-iteration-count: 1 !important;');
    lines.push('    transition-duration: 0.01ms !important;');
    lines.push('    scroll-behavior: auto !important;');
    lines.push('  }');
    lines.push('}');
    lines.push('');
  }

  return lines.join('\n');
}

function extractKeyframeBlocksFromCss(cssText) {
  const blocks = [];
  if (!cssText) return blocks;
  const re = /@keyframes\s+([a-zA-Z0-9_-]+)\s*\{/g;
  let m;
  while ((m = re.exec(cssText)) !== null) {
    const name = m[1];
    let idx = m.index + m[0].length;
    let depth = 1;
    while (idx < cssText.length && depth > 0) {
      const ch = cssText[idx++];
      if (ch === '{') depth++;
      else if (ch === '}') depth--;
    }
    if (depth === 0) {
      blocks.push({ name, css: cssText.slice(m.index, idx) });
    }
  }
  return blocks;
}

function parseTranslateY(transformStr) {
  if (!transformStr || transformStr === 'none') return 0;
  const m2d = /matrix\(([^)]+)\)/.exec(transformStr);
  if (m2d) {
    const parts = m2d[1].split(',').map((n) => parseFloat(n.trim()));
    if (parts.length === 6 && Number.isFinite(parts[5])) return parts[5];
  }
  const ty = /translateY\((-?[\d.]+)px\)/.exec(transformStr);
  if (ty) return parseFloat(ty[1]);
  return 0;
}

function pickMotionTokens(animations, cssText) {
  const transitions = (animations || []).filter((a) => a.kind === 'CSSTransition' && typeof a.duration === 'number' && a.duration > 0);
  const firstTrans = transitions[0] || (animations || []).find((a) => typeof a.duration === 'number' && a.duration > 0 && a.duration <= 1500);
  let durationMs = firstTrans ? Math.min(Math.max(firstTrans.duration, 120), 900) : 200;
  let easing = (firstTrans && firstTrans.easing && firstTrans.easing !== 'linear' && !String(firstTrans.easing).startsWith('linear('))
    ? firstTrans.easing
    : 'cubic-bezier(0.4, 0, 0.2, 1)';

  if (!firstTrans && cssText) {
    const durMatch = /transition-duration:\s*([\d.]+)(m?s)/i.exec(cssText);
    if (durMatch) {
      const raw = parseFloat(durMatch[1]);
      durationMs = Math.round(durMatch[2].toLowerCase() === 's' ? raw * 1000 : raw);
      durationMs = Math.min(Math.max(durationMs, 120), 900);
    }
    const easeMatch = /(cubic-bezier\([^)]+\))/i.exec(cssText);
    if (easeMatch) easing = easeMatch[1];
  }
  return { durationMs, easing };
}

function buildTimelineFromDiffs(styleDiffs, keyframesMeta) {
  const maxScrollY = Math.max(
    2400,
    ...(keyframesMeta || []).map((k) => Number(k.scrollY || 0)),
    ...(styleDiffs || []).map((d) => Number(d.to_scrollY || 0)),
  );
  const headerDiffs = (styleDiffs || []).filter((d) =>
    d.tag === 'header' || /header|nav|sticky/i.test(String(d.target || ''))
  );
  const chosenDiffs = headerDiffs.length > 0 ? headerDiffs : (styleDiffs || []);

  if (chosenDiffs.length === 0) {
    return {
      hasCapturedDiffs: false,
      target: 'header.sticky',
      maxScrollY,
      points: [
        { pct: 0, scrollY: 0, translateY: 0, opacity: 1, elevate: 0 },
        { pct: 25, scrollY: Math.round(maxScrollY * 0.25), translateY: 0, opacity: 0.96, elevate: 1 },
        { pct: 100, scrollY: maxScrollY, translateY: 0, opacity: 0.96, elevate: 1 },
      ],
    };
  }

  const byScroll = new Map();
  const targetName = chosenDiffs[0].target || 'header.sticky';
  for (const d of chosenDiffs) {
    const fromY = Number(d.from_scrollY || 0);
    const toY = Number(d.to_scrollY || 0);
    const prevState = byScroll.get(fromY) || { scrollY: fromY, translateY: 0, opacity: 1, elevate: fromY > 0 ? 1 : 0 };
    const nextState = byScroll.get(toY) || { scrollY: toY, translateY: prevState.translateY, opacity: prevState.opacity, elevate: toY > 0 ? 1 : 0 };
    if (d.changes?.transform) {
      prevState.translateY = parseTranslateY(d.changes.transform.from);
      nextState.translateY = parseTranslateY(d.changes.transform.to);
    }
    if (d.changes?.opacity) {
      const fo = parseFloat(d.changes.opacity.from);
      const to = parseFloat(d.changes.opacity.to);
      if (Number.isFinite(fo)) prevState.opacity = fo;
      if (Number.isFinite(to)) nextState.opacity = to;
    }
    byScroll.set(fromY, prevState);
    byScroll.set(toY, nextState);
  }

  const sorted = Array.from(byScroll.values()).sort((a, b) => a.scrollY - b.scrollY);
  if (sorted[0].scrollY > 0) {
    sorted.unshift({ scrollY: 0, translateY: sorted[0].translateY, opacity: sorted[0].opacity, elevate: 0 });
  }
  const last = sorted[sorted.length - 1];
  if (last.scrollY < maxScrollY) {
    sorted.push({ scrollY: maxScrollY, translateY: last.translateY, opacity: last.opacity, elevate: 1 });
  }

  return {
    hasCapturedDiffs: true,
    target: targetName,
    maxScrollY,
    points: sorted.map((p) => ({
      pct: Math.round((p.scrollY / maxScrollY) * 100),
      scrollY: p.scrollY,
      translateY: Number(p.translateY.toFixed(2)),
      opacity: Number(p.opacity.toFixed(3)),
      elevate: p.elevate,
    })),
  };
}

export function buildMotionSandbox({ sourceUrl, mode, animations = [], styleDiffs = [], cssData = {}, keyframesMeta = [], cssText = '' }) {
  const { durationMs, easing } = pickMotionTokens(animations, cssText);
  const timeline = buildTimelineFromDiffs(styleDiffs, keyframesMeta);

  // Collect usable @keyframes from cssData.keyframes or cssText
  const rawKfBlocks = (cssData.keyframes && cssData.keyframes.length > 0)
    ? cssData.keyframes.map((css) => {
        const m = /@keyframes\s+([a-zA-Z0-9_-]+)/.exec(css);
        return m ? { name: m[1], css } : null;
      }).filter(Boolean)
    : extractKeyframeBlocksFromCss(cssText);

  const animLookup = new Map();
  for (const a of animations || []) {
    if (a.animationName && !animLookup.has(a.animationName)) animLookup.set(a.animationName, a);
  }

  // Filter out pure scroll-shadow / huge 180s marquee keyframes that don't fit a chip cleanly, prioritize expressive ones
  const skipNames = new Set(['scroll-shadow-line', 'scroll-shadow-line-y', 'scroll-x', 'fade-out']);
  const selectedKfs = [];
  const seenKf = new Set();
  for (const blk of rawKfBlocks) {
    if (seenKf.has(blk.name) || skipNames.has(blk.name)) continue;
    seenKf.add(blk.name);
    const meta = animLookup.get(blk.name);
    const dur = (meta && typeof meta.duration === 'number' && meta.duration >= 120 && meta.duration <= 8000)
      ? meta.duration
      : (/pulse|plop|blink|shimmer|shine|disco|spin|globe/i.test(blk.name) ? 1600 : 750);
    const infinite = meta ? meta.iterations === 'infinite' : /pulse|plop|blink|shimmer|shine|disco|spin|ping|globe/i.test(blk.name);
    selectedKfs.push({ name: blk.name, css: blk.css, durationMs: dur, infinite });
    if (selectedKfs.length >= 8) break;
  }

  const embeddedKeyframesCss = selectedKfs.map((k) => k.css).join('\n\n');
  const chipsData = selectedKfs.map((k) => ({ name: k.name, durationMs: k.durationMs, infinite: k.infinite }));
  const hostLabel = (() => {
    try { return new URL(sourceUrl).hostname.replace(/^www\./, ''); }
    catch { return sourceUrl || 'motion-subject'; }
  })();

  const payload = {
    sourceUrl,
    hostLabel,
    mode,
    durationMs,
    easing,
    timeline,
    chips: chipsData,
    reducedMotionRulesCount: (cssData.reducedMotionRules || []).length,
  };

  return `<!doctype html>
<html lang="en" data-reduced-motion="false">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Motion Sandbox · ${escapeHtml(hostLabel)}</title>
  <style>
    :root {
      --speed: 1;
      --motion-duration: ${durationMs}ms;
      --motion-easing: ${easing};
      --bg: #0f1116;
      --surface: #171a21;
      --surface-2: #1f242e;
      --border: rgba(255, 255, 255, 0.1);
      --border-strong: rgba(255, 255, 255, 0.22);
      --ink: #f3f5f8;
      --muted: #98a2b3;
      --accent: #60a5fa;
      --accent-soft: rgba(96, 165, 250, 0.16);
      --emerald: #34d399;
    }

    * { box-sizing: border-box; }

    html, body {
      margin: 0;
      padding: 0;
      background: var(--bg);
      color: var(--ink);
      font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif;
      font-size: 13px;
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
    }

    /* Studio Controls Bar */
    .studio-bar {
      position: sticky;
      top: 0;
      z-index: 30;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 10px 14px;
      padding: 10px 16px;
      background: rgba(15, 17, 22, 0.92);
      backdrop-filter: blur(10px);
      border-bottom: 1px solid var(--border);
    }

    .ctrl-group {
      display: inline-flex;
      align-items: center;
      gap: 6px;
    }

    .btn {
      appearance: none;
      border: 1px solid var(--border);
      background: var(--surface-2);
      color: var(--ink);
      border-radius: 7px;
      padding: 5px 11px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
    }
    .btn:hover { background: #282e3b; border-color: var(--border-strong); }
    .btn:active { transform: scale(0.97); }
    .btn.is-primary {
      background: var(--accent);
      border-color: var(--accent);
      color: #0b101b;
      font-weight: 600;
    }
    .btn.is-primary:hover { filter: brightness(1.08); }
    .btn.is-active {
      background: var(--accent-soft);
      border-color: var(--accent);
      color: #bfdbfe;
    }
    .btn.is-warn {
      background: rgba(251, 191, 36, 0.16);
      border-color: rgba(251, 191, 36, 0.55);
      color: #fde68a;
    }

    .seg {
      display: inline-flex;
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 8px;
      padding: 2px;
      gap: 2px;
    }
    .seg .btn {
      border: none;
      background: transparent;
      padding: 4px 8px;
      border-radius: 6px;
      color: var(--muted);
    }
    .seg .btn.is-active {
      background: var(--surface-2);
      color: var(--ink);
    }

    .scrub-wrap {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex: 1 1 200px;
      min-width: 170px;
    }
    .scrub-label {
      font-size: 11px;
      color: var(--muted);
      text-transform: uppercase;
      letter-spacing: 0.05em;
      white-space: nowrap;
    }
    input[type="range"] {
      flex: 1;
      accent-color: var(--accent);
      cursor: pointer;
      height: 4px;
    }
    .mono-readout {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: #cbd5e1;
      min-width: 92px;
      text-align: right;
    }

    /* Stage Grid */
    .stage {
      display: grid;
      grid-template-columns: repeat(12, minmax(0, 1fr));
      gap: 14px;
      padding: 16px;
      max-width: 1120px;
      margin: 0 auto;
    }

    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 12px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .panel-scroll { grid-column: span 7; }
    .panel-micro { grid-column: span 5; }
    .panel-chips { grid-column: span 12; }

    @media (max-width: 760px) {
      .panel-scroll, .panel-micro, .panel-chips { grid-column: span 12; }
    }

    .panel-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .panel-title {
      font-size: 12px;
      font-weight: 600;
      letter-spacing: 0.02em;
      color: var(--ink);
    }
    .pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
      white-space: nowrap;
    }

    /* Mini Viewport for Sticky Header Choreography */
    .mini-viewport {
      position: relative;
      height: 204px;
      border-radius: 9px;
      border: 1px solid var(--border);
      background: radial-gradient(circle at 50% -20%, rgba(96, 165, 250, 0.14), transparent 60%), #0b0d12;
      overflow: hidden;
    }
    .mini-sticky {
      position: absolute;
      top: 0;
      left: 0;
      right: 0;
      height: 44px;
      padding: 0 14px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      background: rgba(15, 17, 22, 0.78);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid rgba(255, 255, 255, 0.08);
      will-change: transform, opacity;
      transition: transform calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  opacity calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  box-shadow calc(var(--motion-duration) / var(--speed)) var(--motion-easing);
    }
    .mini-sticky.is-elevated {
      background: rgba(15, 17, 22, 0.94);
      box-shadow: 0 8px 24px rgba(0, 0, 0, 0.4);
      border-bottom-color: rgba(255, 255, 255, 0.16);
    }
    .mini-brand {
      display: flex;
      align-items: center;
      gap: 7px;
      font-weight: 600;
      font-size: 12px;
    }
    .mini-dot {
      width: 9px;
      height: 9px;
      border-radius: 50%;
      background: var(--accent);
    }
    .mini-nav {
      display: flex;
      align-items: center;
      gap: 10px;
    }
    .mini-nav span {
      width: 34px;
      height: 6px;
      border-radius: 999px;
      background: rgba(255, 255, 255, 0.2);
    }
    .mini-nav .mini-cta {
      width: 48px;
      height: 20px;
      border-radius: 6px;
      background: rgba(255, 255, 255, 0.9);
    }
    .mini-canvas {
      position: absolute;
      inset: 44px 0 0 0;
      padding: 16px;
      display: flex;
      flex-direction: column;
      gap: 12px;
      will-change: transform;
      transition: transform 90ms linear;
    }
    .mini-card {
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.08);
      background: rgba(255, 255, 255, 0.03);
      padding: 12px;
      display: flex;
      flex-direction: column;
      gap: 7px;
      opacity: 0.45;
      transform: translateY(8px);
      transition: opacity calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  transform calc(var(--motion-duration) / var(--speed)) var(--motion-easing);
    }
    .mini-card.is-visible {
      opacity: 1;
      transform: translateY(0);
    }
    .skel-line { height: 7px; border-radius: 4px; background: rgba(255, 255, 255, 0.14); }
    .skel-line.short { width: 42%; background: rgba(255, 255, 255, 0.24); }
    .skel-line.mid { width: 76%; }

    .hud-strip {
      display: flex;
      flex-wrap: wrap;
      gap: 8px;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--muted);
    }
    .hud-strip strong { color: var(--ink); font-weight: 500; }

    /* Micro-Interaction Stage */
    .micro-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
      flex: 1;
    }
    .micro-card {
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      padding: 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      gap: 10px;
      cursor: pointer;
      user-select: none;
      transition: transform calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  border-color calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  background-color calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  box-shadow calc(var(--motion-duration) / var(--speed)) var(--motion-easing);
    }
    .micro-card:hover {
      transform: translateY(-3px);
      border-color: var(--accent);
      background: #252b38;
      box-shadow: 0 10px 22px rgba(0, 0, 0, 0.32);
    }
    .micro-card:active {
      transform: translateY(0) scale(0.97);
    }
    .micro-label { font-size: 12px; font-weight: 600; color: var(--ink); }
    .micro-hint { font-size: 11px; color: var(--muted); }

    .reveal-box {
      grid-column: span 2;
      border-radius: 9px;
      border: 1px dashed var(--border-strong);
      background: rgba(255, 255, 255, 0.02);
      padding: 12px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
    }
    .reveal-target {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 12px;
      border-radius: 7px;
      background: var(--accent-soft);
      border: 1px solid rgba(96, 165, 250, 0.35);
      color: #dbeafe;
      font-weight: 500;
      transition: transform calc(var(--motion-duration) / var(--speed)) var(--motion-easing),
                  opacity calc(var(--motion-duration) / var(--speed)) var(--motion-easing);
    }
    .reveal-target.is-hidden {
      opacity: 0;
      transform: translateY(10px) scale(0.96);
    }

    /* Live @keyframes Chips */
    .chips-grid {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
      gap: 10px;
    }
    .kf-chip {
      border-radius: 9px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      padding: 10px 12px;
      display: flex;
      align-items: center;
      gap: 10px;
      cursor: pointer;
      transition: border-color 140ms ease;
    }
    .kf-chip:hover { border-color: var(--border-strong); }
    .kf-swatch-wrap {
      width: 28px;
      height: 28px;
      border-radius: 7px;
      background: #111319;
      border: 1px solid rgba(255, 255, 255, 0.08);
      display: grid;
      place-items: center;
      overflow: hidden;
      flex-shrink: 0;
    }
    .kf-swatch {
      width: 12px;
      height: 12px;
      border-radius: 4px;
      background: linear-gradient(135deg, #60a5fa, #34d399);
    }
    .kf-meta {
      min-width: 0;
      display: flex;
      flex-direction: column;
    }
    .kf-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .kf-dur {
      font-size: 10px;
      color: var(--muted);
    }
    .empty-chips {
      font-size: 12px;
      color: var(--muted);
      padding: 6px 2px;
    }

    /* Reduced Motion Simulation */
    html[data-reduced-motion="true"] *,
    html[data-reduced-motion="true"] *::before,
    html[data-reduced-motion="true"] *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      animation-play-state: paused !important;
      transition-duration: 0.01ms !important;
    }
    html[data-reduced-motion="true"] .micro-card:hover,
    html[data-reduced-motion="true"] .micro-card:active {
      transform: none !important;
    }

    /* Extracted @keyframes */
${embeddedKeyframesCss}
  </style>
</head>
<body>
  <div class="studio-bar" role="toolbar" aria-label="Motion Sandbox Controls">
    <button type="button" class="btn is-primary" id="btn-replay">Replay</button>
    <div class="seg" role="group" aria-label="Playback Speed">
      <button type="button" class="btn" data-speed="0.5">0.5x</button>
      <button type="button" class="btn is-active" data-speed="1">1x</button>
      <button type="button" class="btn" data-speed="2">2x</button>
    </div>
    <label class="scrub-wrap">
      <span class="scrub-label">Scroll Scrub</span>
      <input type="range" id="scrub-slider" min="0" max="100" value="0" step="1" />
      <span class="mono-readout" id="scrub-readout">0% · y=0px</span>
    </label>
    <button type="button" class="btn" id="btn-reduced" aria-pressed="false">Reduced Motion: Off</button>
  </div>

  <main class="stage">
    <section class="panel panel-scroll">
      <div class="panel-head">
        <span class="panel-title">Sticky Header &amp; Scroll Choreography</span>
        <span class="pill" id="diff-badge"></span>
      </div>
      <div class="mini-viewport">
        <div class="mini-sticky" id="mini-sticky">
          <div class="mini-brand"><span class="mini-dot"></span><span>${escapeHtml(hostLabel)}</span></div>
          <div class="mini-nav"><span></span><span></span><span class="mini-cta"></span></div>
        </div>
        <div class="mini-canvas" id="mini-canvas">
          <div class="mini-card is-visible" data-reveal-at="0">
            <div class="skel-line short"></div>
            <div class="skel-line mid"></div>
          </div>
          <div class="mini-card" data-reveal-at="22">
            <div class="skel-line short"></div>
            <div class="skel-line mid"></div>
          </div>
          <div class="mini-card" data-reveal-at="55">
            <div class="skel-line short"></div>
            <div class="skel-line mid"></div>
          </div>
        </div>
      </div>
      <div class="hud-strip">
        <span>target: <strong id="hud-target"></strong></span>
        <span>translateY: <strong id="hud-ty">0px</strong></span>
        <span>opacity: <strong id="hud-op">1.00</strong></span>
      </div>
    </section>

    <section class="panel panel-micro">
      <div class="panel-head">
        <span class="panel-title">Micro-Interaction Curve</span>
        <span class="pill">${durationMs}ms</span>
      </div>
      <div class="micro-grid">
        <div class="micro-card" tabindex="0">
          <span class="micro-label">Hover Lift</span>
          <span class="micro-hint">Move pointer over card</span>
        </div>
        <div class="micro-card" tabindex="0">
          <span class="micro-label">Press Tactile</span>
          <span class="micro-hint">Click &amp; hold to feel detent</span>
        </div>
        <div class="reveal-box">
          <span class="reveal-target" id="reveal-target">State Reveal</span>
          <button type="button" class="btn" id="btn-reveal">Trigger</button>
        </div>
      </div>
      <div class="hud-strip">
        <span>easing: <strong>${escapeHtml(easing)}</strong></span>
      </div>
    </section>

    <section class="panel panel-chips">
      <div class="panel-head">
        <span class="panel-title">Live Extracted @keyframes</span>
        <span class="pill" id="kf-count-pill"></span>
      </div>
      <div class="chips-grid" id="chips-grid"></div>
    </section>
  </main>

  <script>
    (function () {
      const SPEC = ${safeJsonForScript(payload)};
      const root = document.documentElement;
      const slider = document.getElementById('scrub-slider');
      const readout = document.getElementById('scrub-readout');
      const sticky = document.getElementById('mini-sticky');
      const canvas = document.getElementById('mini-canvas');
      const cards = Array.from(document.querySelectorAll('.mini-card'));
      const hudTarget = document.getElementById('hud-target');
      const hudTy = document.getElementById('hud-ty');
      const hudOp = document.getElementById('hud-op');
      const diffBadge = document.getElementById('diff-badge');
      const btnReplay = document.getElementById('btn-replay');
      const btnReduced = document.getElementById('btn-reduced');
      const btnReveal = document.getElementById('btn-reveal');
      const revealTarget = document.getElementById('reveal-target');
      const speedBtns = Array.from(document.querySelectorAll('[data-speed]'));
      const chipsGrid = document.getElementById('chips-grid');
      const kfCountPill = document.getElementById('kf-count-pill');

      let speed = 1;
      let reduced = false;
      let replayRaf = null;

      hudTarget.textContent = SPEC.timeline.target;
      diffBadge.textContent = SPEC.timeline.hasCapturedDiffs ? 'Captured style_diffs' : 'Scroll Reveal Sim';

      function interpolateTimeline(pct) {
        const pts = SPEC.timeline.points;
        if (!pts.length) return { scrollY: 0, translateY: 0, opacity: 1, elevate: 0 };
        if (pct <= pts[0].pct) return pts[0];
        if (pct >= pts[pts.length - 1].pct) return pts[pts.length - 1];
        for (let i = 1; i < pts.length; i++) {
          const a = pts[i - 1];
          const b = pts[i];
          if (pct >= a.pct && pct <= b.pct) {
            const span = Math.max(1, b.pct - a.pct);
            const t = (pct - a.pct) / span;
            return {
              scrollY: Math.round(a.scrollY + (b.scrollY - a.scrollY) * t),
              translateY: a.translateY + (b.translateY - a.translateY) * t,
              opacity: a.opacity + (b.opacity - a.opacity) * t,
              elevate: t > 0.15 ? b.elevate : a.elevate,
            };
          }
        }
        return pts[pts.length - 1];
      }

      function applyScrub(pct) {
        const st = interpolateTimeline(pct);
        readout.textContent = pct + '% · y=' + st.scrollY + 'px';
        const ty = reduced ? 0 : st.translateY;
        const op = reduced ? 1 : st.opacity;
        sticky.style.transform = 'translateY(' + ty.toFixed(2) + 'px)';
        sticky.style.opacity = op.toFixed(3);
        sticky.classList.toggle('is-elevated', pct > 6);
        canvas.style.transform = 'translateY(' + (reduced ? 0 : -(pct * 0.9)).toFixed(1) + 'px)';
        cards.forEach((c) => {
          const th = Number(c.getAttribute('data-reveal-at') || 0);
          c.classList.toggle('is-visible', reduced || pct >= th);
        });
        hudTy.textContent = ty.toFixed(1) + 'px';
        hudOp.textContent = op.toFixed(2);
      }

      function renderChips() {
        chipsGrid.innerHTML = '';
        kfCountPill.textContent = SPEC.chips.length + ' keyframes';
        if (!SPEC.chips.length) {
          const empty = document.createElement('div');
          empty.className = 'empty-chips';
          empty.textContent = 'No @keyframes rules extracted on this surface (transition-driven motion only).';
          chipsGrid.appendChild(empty);
          return;
        }
        SPEC.chips.forEach((chip) => {
          const el = document.createElement('button');
          el.type = 'button';
          el.className = 'kf-chip';
          el.title = 'Click to replay ' + chip.name;
          const scaledMs = Math.max(80, Math.round(chip.durationMs / speed));
          const iter = chip.infinite ? 'infinite' : '1';
          el.innerHTML =
            '<span class="kf-swatch-wrap"><span class="kf-swatch"></span></span>' +
            '<span class="kf-meta"><span class="kf-name"></span><span class="kf-dur"></span></span>';
          el.querySelector('.kf-name').textContent = chip.name;
          el.querySelector('.kf-dur').textContent = scaledMs + 'ms · ' + (chip.infinite ? 'loop' : 'once');
          const swatch = el.querySelector('.kf-swatch');
          swatch.style.animation = chip.name + ' ' + scaledMs + 'ms ease-in-out ' + iter;
          el.addEventListener('click', () => {
            swatch.style.animation = 'none';
            void swatch.offsetWidth;
            swatch.style.animation = chip.name + ' ' + Math.max(80, Math.round(chip.durationMs / speed)) + 'ms ease-in-out ' + iter;
          });
          chipsGrid.appendChild(el);
        });
      }

      function triggerReveal() {
        revealTarget.classList.add('is-hidden');
        setTimeout(() => revealTarget.classList.remove('is-hidden'), reduced ? 10 : Math.round(140 / speed));
      }

      function startReplay() {
        if (replayRaf) cancelAnimationFrame(replayRaf);
        if (reduced) {
          slider.value = '50';
          applyScrub(50);
          triggerReveal();
          return;
        }
        const totalMs = Math.round(2400 / speed);
        const t0 = performance.now();
        triggerReveal();
        renderChips();
        const tick = (now) => {
          const p = Math.min(1, (now - t0) / totalMs);
          const pct = Math.round(p * 100);
          slider.value = String(pct);
          applyScrub(pct);
          if (p < 1) replayRaf = requestAnimationFrame(tick);
          else replayRaf = null;
        };
        replayRaf = requestAnimationFrame(tick);
      }

      slider.addEventListener('input', () => {
        if (replayRaf) { cancelAnimationFrame(replayRaf); replayRaf = null; }
        applyScrub(Number(slider.value));
      });

      btnReplay.addEventListener('click', startReplay);
      btnReveal.addEventListener('click', triggerReveal);

      speedBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          speed = Number(btn.getAttribute('data-speed')) || 1;
          root.style.setProperty('--speed', String(speed));
          speedBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
          renderChips();
        });
      });

      btnReduced.addEventListener('click', () => {
        reduced = !reduced;
        root.setAttribute('data-reduced-motion', String(reduced));
        btnReduced.setAttribute('aria-pressed', String(reduced));
        btnReduced.classList.toggle('is-warn', reduced);
        btnReduced.textContent = reduced ? 'Reduced Motion: On' : 'Reduced Motion: Off';
        applyScrub(Number(slider.value));
      });

      applyScrub(0);
      renderChips();
    })();
  </script>
</body>
</html>
`;
}

async function runFromSpec(args) {
  const specPath = path.resolve(args.fromSpec);
  const specDir = path.dirname(specPath);
  const outDir = path.resolve(args.outDir || specDir);
  await mkdir(outDir, { recursive: true });
  const spec = JSON.parse(await readFile(specPath, 'utf8'));
  const cssPath = path.join(specDir, spec.css_file || 'motion.css');
  const cssText = existsSync(cssPath) ? await readFile(cssPath, 'utf8') : '';
  const sandboxHtml = buildMotionSandbox({
    sourceUrl: spec.source_url || '',
    mode: spec.mode || 'scroll',
    animations: spec.animations_detected || [],
    styleDiffs: spec.style_diffs || [],
    keyframesMeta: spec.keyframes || [],
    cssText,
  });
  const sandboxPath = path.join(outDir, 'sandbox.html');
  await writeFile(sandboxPath, sandboxHtml, 'utf8');
  const nextSpec = { ...spec, sandbox_file: 'sandbox.html', css_file: spec.css_file || 'motion.css' };
  delete nextSpec.snippet_file;
  const outSpecPath = path.join(outDir, path.basename(specPath));
  await writeFile(outSpecPath, JSON.stringify(nextSpec, null, 2) + '\n', 'utf8');
  console.log(JSON.stringify({ ok: true, mode: 'from-spec', sandbox_path: sandboxPath, spec_path: outSpecPath }, null, 2));
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  if (args.fromSpec) { return await runFromSpec(args); }

  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);

  try {
    const hostSlug = new URL(args.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const outDir = path.resolve(args.outDir || `/tmp/opencode/motion/${hostSlug}-${args.mode}`);
    await mkdir(outDir, { recursive: true });

    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeout });
    await page.waitForTimeout(1800);

    const frameRecords = [];
    const keyframes = [];
    const animationsMap = new Map();
    const trackedSnapshots = [];

    const collectLiveAnimations = async (stepLabel) => {
      const batch = await page.evaluate((step) => {
        const describeEl = (el) => {
          if (!el || el.nodeType !== 1) return 'document';
          const tag = el.tagName.toLowerCase();
          if (el.id) return `${tag}#${el.id}`;
          const cls = typeof el.className === 'string'
            ? el.className.trim().split(/\s+/).filter((c) => c && !c.includes(':') && !c.includes('[')).slice(0, 2)
            : [];
          return cls.length ? `${tag}.${cls.join('.')}` : tag;
        };

        const sanitizeKeyframes = (kfs) => {
          if (!Array.isArray(kfs)) return [];
          return kfs.slice(0, 12).map((kf) => {
            const clean = {};
            for (const [k, v] of Object.entries(kf)) {
              if (v === null || v === undefined) continue;
              if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') {
                clean[k] = v;
              }
            }
            return clean;
          });
        };

        const out = [];
        let anims = [];
        try { anims = document.getAnimations({ subtree: true }); } catch {
          try { anims = document.getAnimations(); } catch {}
        }

        for (const anim of anims.slice(0, 60)) {
          const effect = anim.effect;
          const targetEl = effect && 'target' in effect ? effect.target : null;
          const timing = effect && typeof effect.getTiming === 'function' ? effect.getTiming() : {};
          let kfs = [];
          try {
            if (effect && typeof effect.getKeyframes === 'function') {
              kfs = sanitizeKeyframes(effect.getKeyframes());
            }
          } catch {}

          const isCssAnim = typeof CSSAnimation !== 'undefined' && anim instanceof CSSAnimation;
          const isCssTrans = typeof CSSTransition !== 'undefined' && anim instanceof CSSTransition;
          const kind = isCssAnim ? 'CSSAnimation' : isCssTrans ? 'CSSTransition' : 'WAAPI';
          const animationName = isCssAnim ? anim.animationName : undefined;
          const transitionProperty = isCssTrans ? anim.transitionProperty : undefined;
          const name = animationName || transitionProperty || anim.id || 'waapi-animation';

          out.push({
            kind,
            target: describeEl(targetEl),
            tag: targetEl && targetEl.tagName ? targetEl.tagName.toLowerCase() : 'document',
            name,
            animationName,
            transitionProperty,
            playState: anim.playState || 'unknown',
            duration: typeof timing.duration === 'number' ? Math.round(timing.duration) : String(timing.duration ?? 'auto'),
            easing: timing.easing || 'linear',
            delay: typeof timing.delay === 'number' ? Math.round(timing.delay) : 0,
            iterations: timing.iterations === Infinity ? 'infinite' : (timing.iterations ?? 1),
            fill: timing.fill || 'none',
            first_seen_step: step,
            keyframes: kfs,
          });
        }
        return out;
      }, stepLabel);

      for (const item of batch) {
        const key = `${item.kind}|${item.target}|${item.name}`;
        if (!animationsMap.has(key)) {
          animationsMap.set(key, item);
        }
      }
    };

    const readTrackedStyles = async (stepMeta) => {
      const styles = await page.evaluate(() => {
        const nodes = Array.from(document.querySelectorAll('[data-motion-track]'));
        return nodes.map((el) => {
          const cs = getComputedStyle(el);
          return {
            trackId: el.getAttribute('data-motion-track'),
            target: el.getAttribute('data-motion-label') || el.tagName.toLowerCase(),
            tag: el.tagName.toLowerCase(),
            styles: {
              position: cs.position,
              transform: cs.transform,
              opacity: cs.opacity,
              clipPath: cs.clipPath,
              backgroundColor: cs.backgroundColor,
              top: cs.top,
              boxShadow: cs.boxShadow,
            },
          };
        });
      });
      trackedSnapshots.push({ ...stepMeta, elements: styles });
    };

    const registerTrackedElements = async (selectorHint, textHint, mode) => {
      return await page.evaluate(({ selector, text, mode }) => {
        const describeEl = (el) => {
          const tag = el.tagName.toLowerCase();
          if (el.id) return `${tag}#${el.id}`;
          const role = el.getAttribute('role');
          if (role) return `${tag}[role="${role}"]`;
          const cls = typeof el.className === 'string'
            ? el.className.trim().split(/\s+/).filter((c) => c && !c.includes(':') && !c.includes('[')).slice(0, 2)
            : [];
          const textHintStr = (el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 28);
          if (cls.length) return `${tag}.${cls.join('.')}`;
          if (['h1', 'h2', 'h3', 'a', 'button'].includes(tag) && textHintStr) {
            return `${tag}("${textHintStr}")`;
          }
          return tag;
        };

        let rootEl = null;
        if (selector) rootEl = document.querySelector(selector);
        else if (text) {
          const lower = text.toLowerCase();
          const hit = Array.from(document.querySelectorAll('h1,h2,h3,section')).find((n) => (n.textContent || '').toLowerCase().includes(lower));
          rootEl = hit ? (hit.closest('section, article, main > div') || hit) : null;
        }

        const picked = [];
        const seen = new Set();
        const addEl = (el) => {
          if (!el || el.nodeType !== 1 || seen.has(el) || picked.length >= 12) return;
          const r = el.getBoundingClientRect();
          if (r.width < 10 && r.height < 10) return;
          seen.add(el);
          picked.push(el);
        };

        if (mode === 'hover' && rootEl) {
          addEl(rootEl);
        }

        for (const el of document.querySelectorAll('header, nav, [data-sticky], [style*="sticky"]')) {
          addEl(el);
        }

        if (rootEl) addEl(rootEl);
        const scope = rootEl || document;
        for (const el of scope.querySelectorAll('h1, h2, main > section, section')) {
          const r = el.getBoundingClientRect();
          if (r.top + window.scrollY <= 2600) addEl(el);
        }

        for (const el of Array.from(scope.querySelectorAll('header *, section *, canvas, video, img')).slice(0, 350)) {
          if (picked.length >= 12) break;
          const r = el.getBoundingClientRect();
          if (r.top + window.scrollY > 2600 || r.width < 20) continue;
          const cs = getComputedStyle(el);
          if (
            cs.position === 'sticky' ||
            cs.position === 'fixed' ||
            (cs.transform && cs.transform !== 'none') ||
            parseFloat(cs.opacity) < 0.99 ||
            (cs.transitionDuration && cs.transitionDuration !== '0s')
          ) {
            addEl(el);
          }
        }

        picked.forEach((el, idx) => {
          el.setAttribute('data-motion-track', `t${idx}`);
          el.setAttribute('data-motion-label', describeEl(el));
        });

        return picked.map((el, idx) => ({
          trackId: `t${idx}`,
          label: el.getAttribute('data-motion-label'),
        }));
      }, { selector: selectorHint, text: textHint, mode });
    };

    await registerTrackedElements(args.selector, args.text, args.mode);

    if (args.mode === 'scroll') {
      const range = await page.evaluate(({ selector, text }) => {
        let el = null;
        if (selector) el = document.querySelector(selector);
        else if (text) {
          const lower = text.toLowerCase();
          const hit = Array.from(document.querySelectorAll('h1,h2,h3,section')).find((n) => (n.textContent || '').toLowerCase().includes(lower));
          el = hit ? (hit.closest('section, article, main > div') || hit) : null;
        }
        const docH = Math.max(document.documentElement.scrollHeight - window.innerHeight, 1);
        if (!el) return { startY: 0, endY: Math.min(docH, 2400), target: 'viewport-top-2400px' };
        const r = el.getBoundingClientRect();
        const top = Math.max(0, Math.round(r.top + window.scrollY - 120));
        const end = Math.min(docH, Math.round(top + Math.max(r.height, 900)));
        return { startY: top, endY: Math.max(top + 300, end), target: selector || text };
      }, { selector: args.selector, text: args.text });

      for (let i = 0; i < args.steps; i++) {
        const progress = i / (args.steps - 1);
        const scrollY = Math.round(range.startY + (range.endY - range.startY) * progress);
        await page.evaluate((y) => window.scrollTo({ top: y, behavior: 'instant' }), scrollY);
        await page.waitForTimeout(450);

        await collectLiveAnimations(`step-${i}`);

        const metrics = await page.evaluate(() => {
          const animated = [];
          const stickyEls = [];
          for (const el of Array.from(document.querySelectorAll('section, section *, header, nav, canvas, video')).slice(0, 300)) {
            const r = el.getBoundingClientRect();
            if (r.bottom < 0 || r.top > window.innerHeight || r.width < 20) continue;
            const cs = getComputedStyle(el);
            if (cs.position === 'sticky' || cs.position === 'fixed') {
              stickyEls.push({ tag: el.tagName.toLowerCase(), top: Math.round(r.top), height: Math.round(r.height) });
            }
            if ((cs.transform && cs.transform !== 'none') || parseFloat(cs.opacity) < 0.99 || (cs.clipPath && cs.clipPath !== 'none')) {
              if (animated.length < 10) {
                animated.push({
                  tag: el.tagName.toLowerCase(),
                  transform: cs.transform,
                  opacity: cs.opacity,
                  clip_path: cs.clipPath !== 'none' ? cs.clipPath : undefined,
                  transition: cs.transitionDuration !== '0s' ? `${cs.transitionProperty} ${cs.transitionDuration} ${cs.transitionTimingFunction}` : undefined,
                });
              }
            }
          }
          return { scrollY: Math.round(window.scrollY), sticky_count: stickyEls.length, animated_samples: animated };
        });

        await readTrackedStyles({ step: i, scrollY: metrics.scrollY, label: `step-${i}` });

        const frameFile = `frame-${i}.jpg`;
        const framePath = path.join(outDir, frameFile);
        await page.screenshot({ path: framePath, type: 'jpeg', quality: 84 });
        const pct = Math.round(progress * 100);
        frameRecords.push({ path: framePath, label: `${pct}% · y=${metrics.scrollY}px · anim=${metrics.animated_samples.length}` });
        keyframes.push({ step: i, progress_pct: pct, file: frameFile, ...metrics });
      }
    } else {
      const sel = args.selector || 'a, button';
      const loc = page.locator(sel).first();
      await loc.scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await collectLiveAnimations('idle');
      await readTrackedStyles({ step: 0, scrollY: 0, label: 'idle' });

      const beforeBox = await loc.boundingBox();
      const beforeStyle = await loc.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { transform: cs.transform, bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, shadow: cs.boxShadow, transition: `${cs.transitionProperty} ${cs.transitionDuration} ${cs.transitionTimingFunction}` };
      });
      const f0 = path.join(outDir, 'frame-0.jpg');
      await loc.screenshot({ path: f0, type: 'jpeg', quality: 88 });
      frameRecords.push({ path: f0, label: 'idle' });
      keyframes.push({ state: 'idle', file: 'frame-0.jpg', bbox: beforeBox, style: beforeStyle });

      await loc.hover();
      await page.waitForTimeout(350);
      await collectLiveAnimations('hover');
      await readTrackedStyles({ step: 1, scrollY: 0, label: 'hover' });

      const afterBox = await loc.boundingBox();
      const afterStyle = await loc.evaluate((el) => {
        const cs = getComputedStyle(el);
        return { transform: cs.transform, bg: cs.backgroundColor, color: cs.color, border: cs.borderColor, shadow: cs.boxShadow };
      });
      const f1 = path.join(outDir, 'frame-1.jpg');
      await loc.screenshot({ path: f1, type: 'jpeg', quality: 88 });
      const hoverDrift = beforeBox && afterBox ? { dx: Math.round(afterBox.x - beforeBox.x), dy: Math.round(afterBox.y - beforeBox.y) } : null;
      frameRecords.push({ path: f1, label: `hover · drift=(${hoverDrift?.dx ?? 0},${hoverDrift?.dy ?? 0})` });
      keyframes.push({ state: 'hover', file: 'frame-1.jpg', bbox: afterBox, hover_drift: hoverDrift, style: afterStyle });
    }

    const detectedAnimNames = Array.from(animationsMap.values())
      .map((a) => a.animationName)
      .filter(Boolean);

    const cssData = await page.evaluate(({ selector, animNames }) => {
      const keyframesOut = [];
      const keyframesSeen = new Set();
      const motionRulesOut = [];
      const motionRulesSeen = new Set();
      const reducedMotionOut = [];
      const reducedMotionSeen = new Set();

      const targetRoot = selector ? document.querySelector(selector) : null;
      const sampleElements = Array.from(
        (targetRoot || document).querySelectorAll('[data-motion-track], header, nav, section, h1, h2, a, button')
      ).slice(0, 80);

      const hasMotionProp = (style) => {
        if (!style) return false;
        const cssText = style.cssText || '';
        return (
          /\b(transition|animation|transform)\b/i.test(cssText) ||
          /position\s*:\s*sticky/i.test(cssText)
        );
      };

      const matchesRegion = (selectorText) => {
        if (!selectorText) return false;
        const cleaned = selectorText.replace(/::?[a-zA-Z-]+(\([^)]*\))?/g, '').trim();
        if (!cleaned) return false;
        for (const el of sampleElements) {
          try {
            if (el.matches(cleaned)) return true;
          } catch {}
        }
        return false;
      };

      const walkRules = (ruleList, inReducedMotion = false) => {
        if (!ruleList) return;
        for (const rule of Array.from(ruleList)) {
          if (rule.type === 7 || rule.constructor?.name === 'CSSKeyframesRule') {
            const name = rule.name || '';
            if (!keyframesSeen.has(name) && (animNames.includes(name) || keyframesOut.length < 24)) {
              keyframesSeen.add(name);
              keyframesOut.push(rule.cssText);
            }
            continue;
          }

          if (rule.type === 4 || rule.constructor?.name === 'CSSMediaRule') {
            const cond = rule.conditionText || rule.media?.mediaText || '';
            if (cond.includes('prefers-reduced-motion')) {
              const txt = rule.cssText;
              if (!reducedMotionSeen.has(txt)) {
                reducedMotionSeen.add(txt);
                reducedMotionOut.push(txt);
              }
              continue;
            }
            walkRules(rule.cssRules, inReducedMotion);
            continue;
          }

          if (rule.cssRules && rule.cssRules.length > 0 && rule.type !== 1) {
            walkRules(rule.cssRules, inReducedMotion);
            continue;
          }

          if (rule.type === 1 && hasMotionProp(rule.style)) {
            if (motionRulesOut.length >= 60) continue;
            const sel = rule.selectorText || '';
            const txt = rule.cssText;
            if (!motionRulesSeen.has(txt) && (matchesRegion(sel) || /position\s*:\s*sticky/i.test(txt))) {
              motionRulesSeen.add(txt);
              motionRulesOut.push(txt);
            }
          }
        }
      };

      for (const sheet of Array.from(document.styleSheets)) {
        try {
          walkRules(sheet.cssRules);
        } catch {
          // Ignore cross-origin stylesheets cleanly
        }
      }

      return {
        keyframes: keyframesOut,
        motionRules: motionRulesOut,
        reducedMotionRules: reducedMotionOut,
      };
    }, { selector: args.selector, animNames: detectedAnimNames });

    await ctx.close();

    const trackedProps = ['position', 'transform', 'opacity', 'clipPath', 'backgroundColor', 'top', 'boxShadow'];
    const styleDiffs = [];
    for (let s = 1; s < trackedSnapshots.length; s++) {
      const prev = trackedSnapshots[s - 1];
      const curr = trackedSnapshots[s];
      const prevMap = new Map(prev.elements.map((e) => [e.trackId, e]));
      for (const el of curr.elements) {
        const before = prevMap.get(el.trackId);
        if (!before) continue;
        const changes = {};
        for (const prop of trackedProps) {
          const fromVal = before.styles[prop];
          const toVal = el.styles[prop];
          if (fromVal !== toVal) {
            changes[prop] = { from: fromVal, to: toVal };
          }
        }
        const changedKeys = Object.keys(changes);
        if (changedKeys.length > 0) {
          const changeDesc = changedKeys.map((k) => `${k} ${changes[k].from} -> ${changes[k].to}`).join('; ');
          const prefix = args.mode === 'scroll'
            ? `scrollY ${prev.scrollY} -> ${curr.scrollY}`
            : `${prev.label} -> ${curr.label}`;
          styleDiffs.push({
            target: el.target,
            tag: el.tag,
            from_step: prev.step,
            to_step: curr.step,
            from_scrollY: prev.scrollY,
            to_scrollY: curr.scrollY,
            changes,
            summary: `${prefix}: ${el.target} ${changeDesc}`,
          });
        }
      }
    }

    const animationsDetected = Array.from(animationsMap.values());
    const motionCss = buildMotionCss({ sourceUrl: args.url, mode: args.mode, cssData });
    const sandboxHtml = buildMotionSandbox({
      sourceUrl: args.url,
      mode: args.mode,
      animations: animationsDetected,
      styleDiffs,
      cssData,
      keyframesMeta: keyframes,
      cssText: motionCss,
    });

    const cssPath = path.join(outDir, 'motion.css');
    const sandboxPath = path.join(outDir, 'sandbox.html');
    const contactSheetPath = path.join(outDir, 'contact-sheet.jpg');
    const specPath = path.join(outDir, 'motion-spec.json');

    await Promise.all([
      writeFile(cssPath, motionCss, 'utf8'),
      writeFile(sandboxPath, sandboxHtml, 'utf8'),
      stitchContactSheet(browser, frameRecords, contactSheetPath),
    ]);

    const spec = {
      schema_version: 1,
      source_url: args.url,
      mode: args.mode,
      captured_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      contact_sheet: 'contact-sheet.jpg',
      css_file: 'motion.css',
      sandbox_file: 'sandbox.html',
      reduced_motion_rules_detected: cssData.reducedMotionRules.length,
      css_stats: {
        keyframes_count: cssData.keyframes.length,
        motion_rules_count: cssData.motionRules.length,
        reduced_motion_blocks_count: cssData.reducedMotionRules.length,
      },
      animations_detected: animationsDetected,
      style_diffs: styleDiffs,
      keyframes,
    };
    await writeFile(specPath, JSON.stringify(spec, null, 2) + '\n', 'utf8');

    console.log(JSON.stringify({
      ok: true,
      out_dir: outDir,
      spec_path: specPath,
      contact_sheet: contactSheetPath,
      css_path: cssPath,
      sandbox_path: sandboxPath,
      frames: keyframes.length,
      animations_detected: animationsDetected.length,
      style_diffs: styleDiffs.length,
      keyframes_css_rules: cssData.keyframes.length,
      motion_css_rules: cssData.motionRules.length,
      reduced_motion_rules: cssData.reducedMotionRules.length,
    }, null, 2));
  } finally {
    await browser.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => {
    console.error(`capture_motion failed: ${err.message}`);
    process.exit(1);
  });
}
