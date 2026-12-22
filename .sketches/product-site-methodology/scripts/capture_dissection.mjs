#!/usr/bin/env node
/**
 * Full-Page Dissection Capture Engine (v1)
 * Captures:
 *   1. media/full-desktop.jpg   (1440px tall continuous desktop screenshot, up to --max-height)
 *   2. media/hero-desktop.jpg   (1440x900 above-the-fold hero screenshot)
 *   3. facets/layout.json       (1:1 pixel-aligned bbox bands + interactive controls + canvas)
 *   4. facets/motion/spec.json, motion.css, sandbox.html + media/motion-frame-*.jpg + contact-sheet
 *      (Real extracted choreography & stagger replay sandbox, NOT a generic hardcoded placeholder)
 *
 * Usage:
 *   node scripts/capture_dissection.mjs <url> --id <subject-id> --out <subject-dir> [--max-height 7200]
 */

import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const HELP_TEXT = `Usage: node scripts/capture_dissection.mjs <url> --id <subject-id> --out <subject-dir> [options]

Options:
  --id <subject-id>     Kebab-case subject ID (required)
  --out <subject-dir>   Output subject directory (required, e.g. data/subjects/onlook-com)
  --max-height <px>     Max tall desktop screenshot height in px (default: 7200)
  --timeout <ms>        Navigation timeout in ms (default: 45000)
  --skip-motion         Skip writing facets/motion/* (keep existing motion files)
  -h, --help            Show this help message
`;

function loadPlaywright() {
  if (process.env.PLAYWRIGHT_CORE_PATH) {
    const p = path.resolve(process.env.PLAYWRIGHT_CORE_PATH);
    return createRequire(p.endsWith('.json') ? p : import.meta.url)(p.endsWith('.json') ? 'playwright-core' : p);
  }
  const candidates = [
    '/home/long/works/longwork/ui-ux-walkthrough/site/package.json',
    path.join(ROOT, 'package.json'),
    path.resolve(ROOT, '../../../ui-ux-walkthrough/site/package.json'),
  ];
  for (const pkg of candidates) {
    if (existsSync(pkg)) {
      try {
        return createRequire(pkg)('playwright-core');
      } catch {
        // try next
      }
    }
  }
  return createRequire(import.meta.url)('playwright-core');
}

function parseArgs(argv) {
  const out = {
    url: '',
    id: '',
    outDir: '',
    maxHeight: 7200,
    timeout: 45000,
    skipMotion: false,
  };
  const needVal = (flag, i) => {
    if (i + 1 >= argv.length || argv[i + 1].startsWith('--')) {
      console.error(`Missing value for ${flag}\n\n${HELP_TEXT}`);
      process.exit(2);
    }
    return argv[i + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(HELP_TEXT);
      process.exit(0);
    } else if (a === '--id') {
      out.id = needVal('--id', i++);
    } else if (a === '--out') {
      out.outDir = needVal('--out', i++);
    } else if (a === '--max-height') {
      out.maxHeight = Math.max(900, Math.min(16000, Number(needVal('--max-height', i++)) || 7200));
    } else if (a === '--timeout') {
      out.timeout = Math.max(5000, Number(needVal('--timeout', i++)) || 45000);
    } else if (a === '--skip-motion') {
      out.skipMotion = true;
    } else if (!a.startsWith('-') && !out.url) {
      out.url = a;
    } else {
      console.error(`Unknown argument: ${a}\n\n${HELP_TEXT}`);
      process.exit(2);
    }
  }
  if (!out.url || !out.id || !out.outDir) {
    console.error(`url, --id, and --out are required.\n\n${HELP_TEXT}`);
    process.exit(2);
  }
  if (!/^https?:\/\//i.test(out.url)) out.url = 'https://' + out.url;
  return out;
}

async function launchBrowser(chromium) {
  try {
    return await chromium.launch({ channel: 'chrome', headless: true });
  } catch {
    return await chromium.launch({ headless: true });
  }
}

async function dismissCookieBanners(page) {
  await page.evaluate(() => {
    const clickRx = /^(accept|accept all|allow all|agree|decline|reject|reject all|got it|ok|dismiss|close|i agree|continue|同意|接受|拒绝|知道了)$/i;
    const consentRx = /(cookie|consent|gdpr|privacy|tracking|preferences|we use cookies)/i;

    // 1. Click buttons inside cookie/consent dialogs or fixed bottom/top overlays
    for (const btn of Array.from(document.querySelectorAll('button, [role="button"], a'))) {
      const txt = (btn.innerText || btn.textContent || '').replace(/\s+/g, ' ').trim();
      const aria = (btn.getAttribute('aria-label') || '').trim();
      if (!clickRx.test(txt) && !clickRx.test(aria)) continue;
      const r = btn.getBoundingClientRect();
      if (r.width < 16 || r.height < 16) continue;
      const container = btn.closest('[role="dialog"], [role="alertdialog"], [id*="cookie" i], [class*="cookie" i], [id*="consent" i], [class*="consent" i], aside, section, div');
      const containerText = (container?.textContent || '').slice(0, 400);
      const isOverlay = (() => {
        let cur = btn;
        while (cur && cur !== document.body) {
          const cs = getComputedStyle(cur);
          if (cs.position === 'fixed' || cs.position === 'sticky') return true;
          cur = cur.parentElement;
        }
        return false;
      })();
      if (consentRx.test(containerText) || (isOverlay && (r.y > window.innerHeight * 0.55 || r.y < 120))) {
        try { btn.click(); } catch {}
      }
    }

    // 2. Force-hide any remaining fixed/sticky cookie or consent overlays
    for (const el of Array.from(document.querySelectorAll('div, section, aside, form, [role="dialog"], [role="alertdialog"]'))) {
      const cs = getComputedStyle(el);
      if (cs.position !== 'fixed' && cs.position !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.width < 120 || r.height < 36 || r.height > 480) continue;
      // Never hide the primary top navigation header
      if (el.tagName === 'HEADER' || el.tagName === 'NAV' || (r.top <= 10 && r.height <= 96 && el.querySelectorAll('nav a').length >= 2)) {
        continue;
      }
      const idCls = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''} ${el.getAttribute('aria-label') || ''}`;
      const txt = (el.textContent || '').slice(0, 400);
      if (consentRx.test(idCls) || consentRx.test(txt)) {
        el.style.setProperty('display', 'none', 'important');
        el.style.setProperty('visibility', 'hidden', 'important');
        el.style.setProperty('pointer-events', 'none', 'important');
      }
    }
  }).catch(() => {});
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

function slugifyId(str, fallback = 'node') {
  const s = String(str || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);
  return s && /^[a-z0-9]/.test(s) ? s : fallback;
}

async function stitchContactSheet(browser, frameRecords, outPath) {
  if (!frameRecords.length) return;
  const cards = [];
  for (const fr of frameRecords) {
    const b64 = (await readFile(fr.path)).toString('base64');
    cards.push(`<figure><img src="data:image/jpeg;base64,${b64}"/><figcaption>${escapeHtml(fr.label)}</figcaption></figure>`);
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
  await p.screenshot({ path: outPath, type: 'jpeg', quality: 84, fullPage: true });
  await ctx.close();
}

function buildMotionCss({ sourceUrl, cssData }) {
  const lines = [
    `/* Extracted real choreography & keyframes from ${sourceUrl} */`,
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

function groupChoreography(rawAnimations, cssKeyframes) {
  // Build lookup of CSS @keyframes text by name
  const kfTextByName = new Map();
  for (const css of cssKeyframes || []) {
    const m = /@keyframes\s+([a-zA-Z0-9_-]+)/.exec(css);
    if (m && !kfTextByName.has(m[1])) kfTextByName.set(m[1], css);
  }

  const groups = new Map();
  for (const anim of rawAnimations || []) {
    // Skip meaningless scrollbar-color transitions
    if (anim.kind === 'CSSTransition' && anim.transitionProperty === 'scrollbar-color') continue;
    const key = anim.animationName
      ? `kf:${anim.animationName}`
      : `${anim.kind}:${anim.name}:${anim.duration}`;
    if (!groups.has(key)) {
      groups.set(key, {
        id: slugifyId(anim.animationName || anim.name || 'anim', 'anim'),
        name: anim.animationName || anim.name || 'waapi-animation',
        kind: anim.kind,
        duration_ms: typeof anim.duration === 'number' ? anim.duration : 600,
        easing: anim.easing || 'ease-out',
        iterations: anim.iterations ?? 1,
        fill: anim.fill || 'both',
        count: 0,
        delays_ms: [],
        sample_targets: [],
        keyframes: anim.keyframes || [],
        css_keyframes: anim.animationName ? (kfTextByName.get(anim.animationName) || null) : null,
      });
    }
    const g = groups.get(key);
    g.count += 1;
    const d = typeof anim.delay === 'number' ? Math.round(anim.delay) : 0;
    g.delays_ms.push(d);
    if (g.sample_targets.length < 4 && anim.target && !g.sample_targets.includes(anim.target)) {
      g.sample_targets.push(anim.target);
    }
    if ((!g.keyframes || g.keyframes.length === 0) && anim.keyframes && anim.keyframes.length > 0) {
      g.keyframes = anim.keyframes;
    }
  }

  // Also include prominent CSS @keyframes even if they finished before capture
  const skipNames = new Set(['scroll-shadow-line', 'scroll-shadow-line-y', 'fade-out']);
  for (const [name, css] of kfTextByName.entries()) {
    if (skipNames.has(name)) continue;
    if (!groups.has(`kf:${name}`)) {
      groups.set(`kf:${name}`, {
        id: slugifyId(name, 'kf'),
        name,
        kind: 'CSSKeyframes',
        duration_ms: /pulse|blink|spin|disco|shimmer|shine|plop|marquee|scroll/i.test(name) ? 1800 : 700,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        iterations: /pulse|blink|spin|disco|shimmer|shine|plop|marquee|scroll/i.test(name) ? 'infinite' : 1,
        fill: 'both',
        count: 1,
        delays_ms: [0],
        sample_targets: ['stylesheet @keyframes'],
        keyframes: [],
        css_keyframes: css,
      });
    }
  }

  const list = Array.from(groups.values()).map((g) => {
    const sortedUnique = Array.from(new Set(g.delays_ms)).sort((a, b) => a - b);
    let staggerMs = 0;
    if (sortedUnique.length >= 2) {
      const diffs = [];
      for (let i = 1; i < sortedUnique.length; i++) {
        const diff = sortedUnique[i] - sortedUnique[i - 1];
        if (diff > 0) diffs.push(diff);
      }
      if (diffs.length) {
        diffs.sort((a, b) => a - b);
        staggerMs = diffs[Math.floor(diffs.length / 2)];
      }
    }
    const isStaggered = g.count >= 3 && sortedUnique.length >= 2;
    const isLoop = g.iterations === 'infinite';
    const role = isStaggered
      ? 'staggered-choreography'
      : isLoop
        ? 'ambient-loop'
        : 'entrance-reveal';
    return {
      id: g.id,
      name: g.name,
      kind: g.kind,
      role,
      count: g.count,
      duration_ms: Math.min(Math.max(Number(g.duration_ms) || 500, 120), 12000),
      raw_duration_ms: g.duration_ms,
      easing: g.easing,
      iterations: g.iterations,
      fill: g.fill,
      stagger_ms: staggerMs,
      unique_delays_ms: sortedUnique.slice(0, 24),
      sample_targets: g.sample_targets,
      keyframes: g.keyframes.slice(0, 8),
      css_keyframes: g.css_keyframes,
    };
  });

  // Rank: staggered choreography first, then real live CSSAnimation/WAAPI entrances, then ambient loops, then stylesheet-only
  const score = (g) => {
    let s = 0;
    if (g.role === 'staggered-choreography') s += 100;
    if (g.kind === 'CSSAnimation' || g.kind === 'WAAPI') s += 40;
    if (g.role === 'entrance-reveal') s += 20;
    if (g.count > 1) s += Math.min(30, g.count * 2);
    if (g.css_keyframes || g.keyframes.length >= 2) s += 15;
    if (g.raw_duration_ms > 20000) s -= 25;
    return s;
  };
  list.sort((a, b) => score(b) - score(a));
  return list;
}

function buildRealChoreographySandbox({ sourceUrl, hostLabel, choreographyGroups, cssData, transitions }) {
  const topGroups = choreographyGroups.slice(0, 8);
  const primaryStagger = topGroups.find((g) => g.role === 'staggered-choreography') || null;
  const entranceTracks = topGroups.filter((g) => g.role !== 'ambient-loop').slice(0, 5);
  const loopTracks = topGroups.filter((g) => g.role === 'ambient-loop').slice(0, 4);

  // Build CSS @keyframes block from real extracted keyframes
  const embeddedCssBlocks = [];
  const seenNames = new Set();
  for (const g of topGroups) {
    if (g.css_keyframes && !seenNames.has(g.name)) {
      seenNames.add(g.name);
      embeddedCssBlocks.push(g.css_keyframes);
    }
  }
  for (const rawKf of (cssData.keyframes || []).slice(0, 14)) {
    const m = /@keyframes\s+([a-zA-Z0-9_-]+)/.exec(rawKf);
    if (m && !seenNames.has(m[1])) {
      seenNames.add(m[1]);
      embeddedCssBlocks.push(rawKf);
    }
  }

  const primaryTransition = transitions[0] || { durationMs: 200, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' };
  const payload = {
    sourceUrl,
    hostLabel,
    primaryStagger,
    entranceTracks,
    loopTracks,
    allTracks: topGroups,
    primaryTransition,
    reducedMotionRulesCount: (cssData.reducedMotionRules || []).length,
  };

  return `<!doctype html>
<html lang="en" data-reduced-motion="false">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>Real Choreography Sandbox · ${escapeHtml(hostLabel)}</title>
  <style>
    :root {
      --bg: #fafafa;
      --surface: #ffffff;
      --surface-2: #f4f4f5;
      --border: #e4e4e7;
      --border-strong: #d4d4d8;
      --ink: #18181b;
      --muted: #71717a;
      --accent: #18181b;
      --accent-blue: #2563eb;
      --accent-soft: #eff6ff;
      --speed: 1;
      --tr-dur: ${primaryTransition.durationMs}ms;
      --tr-ease: ${primaryTransition.easing};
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
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 20;
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      gap: 8px 12px;
      padding: 10px 14px;
      background: rgba(255, 255, 255, 0.94);
      backdrop-filter: blur(8px);
      border-bottom: 1px solid var(--border);
    }
    .btn {
      appearance: none;
      border: 1px solid var(--border-strong);
      background: var(--surface);
      color: var(--ink);
      border-radius: 6px;
      padding: 5px 10px;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 140ms ease, border-color 140ms ease, transform 120ms ease;
    }
    .btn:hover { background: var(--surface-2); }
    .btn:active { transform: scale(0.97); }
    .btn.is-primary {
      background: var(--ink);
      border-color: var(--ink);
      color: #ffffff;
    }
    .btn.is-active {
      background: var(--accent-soft);
      border-color: var(--accent-blue);
      color: var(--accent-blue);
    }
    .btn.is-warn {
      background: #fef3c7;
      border-color: #f59e0b;
      color: #92400e;
    }
    .seg {
      display: inline-flex;
      background: var(--surface-2);
      border: 1px solid var(--border);
      border-radius: 7px;
      padding: 2px;
      gap: 2px;
    }
    .seg .btn { border: none; background: transparent; padding: 4px 8px; color: var(--muted); }
    .seg .btn.is-active { background: var(--surface); color: var(--ink); box-shadow: 0 1px 2px rgba(0,0,0,0.06); }
    .scrub-wrap {
      display: inline-flex;
      align-items: center;
      gap: 8px;
      flex: 1 1 200px;
      min-width: 170px;
    }
    .scrub-label {
      font-size: 11px;
      font-weight: 600;
      text-transform: uppercase;
      letter-spacing: 0.04em;
      color: var(--muted);
      white-space: nowrap;
    }
    input[type="range"] { flex: 1; accent-color: var(--ink); cursor: pointer; }
    .mono {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--muted);
    }
    .stage {
      max-width: 1080px;
      margin: 0 auto;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }
    .panel {
      background: var(--surface);
      border: 1px solid var(--border);
      border-radius: 10px;
      padding: 14px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .panel-head {
      display: flex;
      flex-wrap: wrap;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .panel-title { font-size: 12px; font-weight: 600; color: var(--ink); }
    .pill {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      padding: 2px 8px;
      border-radius: 999px;
      background: var(--surface-2);
      border: 1px solid var(--border);
      color: var(--muted);
    }

    /* Staggered Choreography Stage */
    .stagger-stage {
      display: grid;
      grid-template-columns: repeat(auto-fill, minmax(92px, 1fr));
      gap: 10px;
      padding: 16px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: #111216;
      min-height: 164px;
      align-content: center;
    }
    .stagger-tile {
      height: 68px;
      border-radius: 8px;
      border: 1px solid rgba(255, 255, 255, 0.14);
      background: linear-gradient(155deg, rgba(255,255,255,0.12), rgba(255,255,255,0.03));
      display: flex;
      flex-direction: column;
      justify-content: space-between;
      padding: 8px;
      color: #f4f4f5;
      will-change: transform, opacity;
    }
    .stagger-tile .idx {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: rgba(255,255,255,0.65);
    }
    .stagger-tile .delay-tag {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      color: #93c5fd;
    }

    /* Multi-Track Choreography Timeline */
    .tracks-list {
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .track-row {
      display: grid;
      grid-template-columns: 185px 1fr 110px;
      align-items: center;
      gap: 12px;
      padding: 9px 10px;
      border: 1px solid var(--border);
      border-radius: 8px;
      background: var(--surface);
      cursor: pointer;
      transition: border-color 140ms ease, background 140ms ease;
    }
    .track-row:hover { border-color: var(--border-strong); background: var(--surface-2); }
    @media (max-width: 640px) {
      .track-row { grid-template-columns: 1fr; }
    }
    .track-meta { display: flex; flex-direction: column; gap: 2px; min-width: 0; }
    .track-name {
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 12px;
      font-weight: 600;
      color: var(--ink);
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .track-sub { font-size: 11px; color: var(--muted); }
    .track-lane {
      position: relative;
      height: 36px;
      border-radius: 6px;
      background: #14161b;
      border: 1px solid rgba(255,255,255,0.08);
      overflow: hidden;
      display: flex;
      align-items: center;
      padding: 0 12px;
      gap: 8px;
    }
    .track-specimen {
      height: 20px;
      min-width: 56px;
      padding: 0 10px;
      border-radius: 5px;
      background: linear-gradient(135deg, #e4e4e7, #a1a1aa);
      color: #09090b;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 10px;
      font-weight: 600;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      will-change: transform, opacity;
    }
    .track-timing {
      text-align: right;
      font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
      font-size: 11px;
      color: var(--muted);
    }

    /* Tactile Transition Probe */
    .probe-row {
      display: flex;
      flex-wrap: wrap;
      gap: 10px;
      align-items: center;
    }
    .probe-card {
      flex: 1 1 160px;
      padding: 10px 12px;
      border-radius: 8px;
      border: 1px solid var(--border);
      background: var(--surface-2);
      cursor: pointer;
      user-select: none;
      transition: transform calc(var(--tr-dur) / var(--speed)) var(--tr-ease),
                  border-color calc(var(--tr-dur) / var(--speed)) var(--tr-ease),
                  background-color calc(var(--tr-dur) / var(--speed)) var(--tr-ease);
    }
    .probe-card:hover {
      transform: translateY(-2px);
      border-color: var(--ink);
      background: var(--surface);
    }
    .probe-card:active { transform: translateY(0) scale(0.98); }

    html[data-reduced-motion="true"] *,
    html[data-reduced-motion="true"] *::before,
    html[data-reduced-motion="true"] *::after {
      animation-duration: 0.01ms !important;
      animation-iteration-count: 1 !important;
      transition-duration: 0.01ms !important;
    }

    /* Extracted @keyframes from ${escapeHtml(hostLabel)} */
${embeddedCssBlocks.join('\n\n')}
  </style>
</head>
<body>
  <div class="toolbar" role="toolbar" aria-label="Choreography Playback Controls">
    <button type="button" class="btn is-primary" id="btn-replay">Replay All</button>
    <button type="button" class="btn" id="btn-pause">Pause</button>
    <div class="seg" role="group" aria-label="Playback Speed">
      <button type="button" class="btn" data-speed="0.5">0.5x</button>
      <button type="button" class="btn is-active" data-speed="1">1x</button>
      <button type="button" class="btn" data-speed="2">2x</button>
    </div>
    <label class="scrub-wrap">
      <span class="scrub-label">Timeline</span>
      <input type="range" id="scrub" min="0" max="100" value="0" step="1" />
      <span class="mono" id="scrub-val">0% · 0ms</span>
    </label>
    <button type="button" class="btn" id="btn-reduced" aria-pressed="false">Reduced Motion: Off</button>
  </div>

  <main class="stage">
    <section class="panel" id="stagger-panel" style="display:none;">
      <div class="panel-head">
        <span class="panel-title" id="stagger-title">Staggered Entrance Choreography</span>
        <span class="pill" id="stagger-pill"></span>
      </div>
      <div class="stagger-stage" id="stagger-stage"></div>
      <div class="mono" id="stagger-meta"></div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <span class="panel-title">Extracted Live Animations &amp; Keyframes (${escapeHtml(hostLabel)})</span>
        <span class="pill" id="tracks-pill"></span>
      </div>
      <div class="tracks-list" id="tracks-list"></div>
    </section>

    <section class="panel">
      <div class="panel-head">
        <span class="panel-title">Interactive Transition Probe</span>
        <span class="pill">${primaryTransition.durationMs}ms · ${escapeHtml(primaryTransition.easing)}</span>
      </div>
      <div class="probe-row">
        <div class="probe-card" tabindex="0"><strong>Hover Lift</strong><div class="mono">Extracted curve &amp; timing</div></div>
        <div class="probe-card" tabindex="0"><strong>Press Detent</strong><div class="mono">Click &amp; hold to feel response</div></div>
      </div>
    </section>
  </main>

  <script>
    (function () {
      const SPEC = ${safeJsonForScript(payload)};
      const root = document.documentElement;
      const btnReplay = document.getElementById('btn-replay');
      const btnPause = document.getElementById('btn-pause');
      const btnReduced = document.getElementById('btn-reduced');
      const speedBtns = Array.from(document.querySelectorAll('[data-speed]'));
      const scrub = document.getElementById('scrub');
      const scrubVal = document.getElementById('scrub-val');
      const staggerPanel = document.getElementById('stagger-panel');
      const staggerTitle = document.getElementById('stagger-title');
      const staggerPill = document.getElementById('stagger-pill');
      const staggerStage = document.getElementById('stagger-stage');
      const staggerMeta = document.getElementById('stagger-meta');
      const tracksList = document.getElementById('tracks-list');
      const tracksPill = document.getElementById('tracks-pill');

      let speed = 1;
      let reduced = false;
      let paused = false;
      let activeAnims = [];
      let totalTimelineMs = 1600;
      let rafId = null;

      function cleanKeyframes(kfs) {
        if (!Array.isArray(kfs) || kfs.length < 2) return null;
        const mapped = kfs.map((kf) => {
          const out = {};
          for (const [k, v] of Object.entries(kf)) {
            if (['offset', 'computedOffset', 'easing', 'composite'].includes(k)) {
              if (k === 'offset' && typeof v === 'number') out.offset = v;
              continue;
            }
            if (typeof v === 'string' || typeof v === 'number') out[k] = v;
          }
          return out;
        }).filter((o) => Object.keys(o).some((k) => k !== 'offset'));
        return mapped.length >= 2 ? mapped : null;
      }

      function animateSpecimen(el, track, delayMs) {
        const dur = Math.max(120, Math.min(track.duration_ms || 600, 6000));
        const iter = track.iterations === 'infinite' ? Infinity : (Number(track.iterations) || 1);
        const ease = (track.easing && !String(track.easing).startsWith('linear(')) ? track.easing : 'cubic-bezier(0.22, 1, 0.36, 1)';
        const waapiKfs = cleanKeyframes(track.keyframes);

        if (waapiKfs && typeof el.animate === 'function') {
          const anim = el.animate(waapiKfs, {
            duration: dur,
            delay: delayMs,
            easing: ease,
            iterations: iter,
            fill: 'both',
          });
          anim.playbackRate = speed;
          if (paused) anim.pause();
          activeAnims.push(anim);
          return dur + delayMs;
        }

        // Fallback to real extracted CSS @keyframes animation
        el.style.animation = 'none';
        void el.offsetWidth;
        const iterStr = iter === Infinity ? 'infinite' : String(iter);
        el.style.animation = track.name + ' ' + dur + 'ms ' + ease + ' ' + delayMs + 'ms ' + iterStr + ' both';
        const elAnims = el.getAnimations ? el.getAnimations() : [];
        for (const a of elAnims) {
          a.playbackRate = speed;
          if (paused) a.pause();
          activeAnims.push(a);
        }
        return dur + delayMs;
      }

      function buildStage() {
        activeAnims.forEach((a) => { try { a.cancel(); } catch {} });
        activeAnims = [];
        let maxEnd = 1200;

        // 1. Primary Staggered Choreography Stage (e.g. tileIn / hero-intro)
        if (SPEC.primaryStagger) {
          const g = SPEC.primaryStagger;
          staggerPanel.style.display = 'flex';
          staggerTitle.textContent = 'Staggered Choreography · ' + g.name;
          staggerPill.textContent = g.count + ' elements · +' + g.stagger_ms + 'ms stagger · ' + g.duration_ms + 'ms';
          staggerMeta.textContent = 'easing: ' + g.easing + ' | delays: ' + g.unique_delays_ms.slice(0, 8).map((d) => d + 'ms').join(', ') + (g.unique_delays_ms.length > 8 ? ' ...' : '');
          staggerStage.innerHTML = '';
          const delays = g.unique_delays_ms.length >= 2
            ? g.unique_delays_ms.slice(0, 12)
            : Array.from({ length: 8 }, (_, i) => i * (g.stagger_ms || 60));
          delays.forEach((d, idx) => {
            const tile = document.createElement('div');
            tile.className = 'stagger-tile';
            tile.innerHTML = '<span class="idx">#' + String(idx + 1).padStart(2, '0') + '</span><span class="delay-tag">+' + d + 'ms</span>';
            staggerStage.appendChild(tile);
            const end = animateSpecimen(tile, g, d);
            if (end > maxEnd && g.iterations !== 'infinite') maxEnd = end;
          });
        } else {
          staggerPanel.style.display = 'none';
        }

        // 2. All Extracted Live Tracks
        tracksList.innerHTML = '';
        const tracks = SPEC.allTracks || [];
        tracksPill.textContent = tracks.length + ' extracted tracks';
        if (!tracks.length) {
          const empty = document.createElement('div');
          empty.className = 'mono';
          empty.textContent = 'Transition-only surface (no @keyframes or WAAPI tracks active).';
          tracksList.appendChild(empty);
        } else {
          tracks.forEach((track) => {
            const row = document.createElement('div');
            row.className = 'track-row';
            row.title = 'Click to replay ' + track.name;

            const meta = document.createElement('div');
            meta.className = 'track-meta';
            const nm = document.createElement('div');
            nm.className = 'track-name';
            nm.textContent = track.name;
            const sub = document.createElement('div');
            sub.className = 'track-sub';
            sub.textContent = track.role + ' · ' + track.count + 'x · ' + track.kind;
            meta.appendChild(nm);
            meta.appendChild(sub);

            const lane = document.createElement('div');
            lane.className = 'track-lane';
            const specimenCount = track.role === 'staggered-choreography' ? Math.min(5, Math.max(3, track.unique_delays_ms.length)) : 1;
            const rowSpecimens = [];
            for (let i = 0; i < specimenCount; i++) {
              const sp = document.createElement('div');
              sp.className = 'track-specimen';
              sp.textContent = specimenCount > 1 ? ('+' + (track.unique_delays_ms[i] ?? i * (track.stagger_ms || 50)) + 'ms') : track.name.slice(0, 14);
              lane.appendChild(sp);
              rowSpecimens.push({ el: sp, delay: track.unique_delays_ms[i] ?? (i * (track.stagger_ms || 50)) });
            }

            const timing = document.createElement('div');
            timing.className = 'track-timing';
            timing.textContent = track.duration_ms + 'ms' + (track.iterations === 'infinite' ? ' · loop' : '');

            row.appendChild(meta);
            row.appendChild(lane);
            row.appendChild(timing);
            tracksList.appendChild(row);

            rowSpecimens.forEach(({ el, delay }) => {
              const end = animateSpecimen(el, track, delay);
              if (end > maxEnd && track.iterations !== 'infinite') maxEnd = end;
            });

            row.addEventListener('click', () => {
              rowSpecimens.forEach(({ el, delay }) => animateSpecimen(el, track, delay));
            });
          });
        }

        totalTimelineMs = Math.max(800, Math.min(maxEnd, 6000));
        startScrubTracker();
      }

      function startScrubTracker() {
        if (rafId) cancelAnimationFrame(rafId);
        const tick = () => {
          if (!paused && activeAnims.length > 0) {
            const sample = activeAnims.find((a) => typeof a.currentTime === 'number');
            if (sample && typeof sample.currentTime === 'number') {
              const ms = Math.min(totalTimelineMs, Math.max(0, Math.round(sample.currentTime)));
              const pct = Math.round((ms / totalTimelineMs) * 100);
              scrub.value = String(pct);
              scrubVal.textContent = pct + '% · ' + ms + 'ms';
            }
          }
          rafId = requestAnimationFrame(tick);
        };
        rafId = requestAnimationFrame(tick);
      }

      scrub.addEventListener('input', () => {
        const pct = Number(scrub.value);
        const ms = Math.round((pct / 100) * totalTimelineMs);
        scrubVal.textContent = pct + '% · ' + ms + 'ms';
        paused = true;
        btnPause.textContent = 'Play';
        activeAnims.forEach((a) => {
          try { a.pause(); a.currentTime = ms; } catch {}
        });
      });

      btnReplay.addEventListener('click', () => {
        paused = false;
        btnPause.textContent = 'Pause';
        buildStage();
      });

      btnPause.addEventListener('click', () => {
        paused = !paused;
        btnPause.textContent = paused ? 'Play' : 'Pause';
        activeAnims.forEach((a) => {
          try { paused ? a.pause() : a.play(); } catch {}
        });
      });

      speedBtns.forEach((btn) => {
        btn.addEventListener('click', () => {
          speed = Number(btn.getAttribute('data-speed')) || 1;
          root.style.setProperty('--speed', String(speed));
          speedBtns.forEach((b) => b.classList.toggle('is-active', b === btn));
          activeAnims.forEach((a) => { try { a.playbackRate = speed; } catch {} });
        });
      });

      btnReduced.addEventListener('click', () => {
        reduced = !reduced;
        root.setAttribute('data-reduced-motion', String(reduced));
        btnReduced.setAttribute('aria-pressed', String(reduced));
        btnReduced.classList.toggle('is-warn', reduced);
        btnReduced.textContent = reduced ? 'Reduced Motion: On' : 'Reduced Motion: Off';
        if (reduced) {
          activeAnims.forEach((a) => { try { a.finish(); } catch {} });
        } else {
          buildStage();
        }
      });

      buildStage();
    })();
  </script>
</body>
</html>
`;
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const outDir = path.resolve(args.outDir);
  const mediaDir = path.join(outDir, 'media');
  const facetsDir = path.join(outDir, 'facets');
  const motionDir = path.join(facetsDir, 'motion');
  await mkdir(mediaDir, { recursive: true });
  await mkdir(motionDir, { recursive: true });

  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);

  try {
    const ctx = await browser.newContext({
      viewport: { width: 1440, height: 900 },
      deviceScaleFactor: 1,
    });
    const page = await ctx.newPage();

    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeout });
    // Brief pause to let initial entrance animations (hero-intro, tileIn) spin up while still running
    await page.waitForTimeout(350);

    const rawAnimations = [];
    const seenAnimKeys = new Set();
    const collectAnimations = async (stepLabel) => {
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
          return kfs.slice(0, 10).map((kf) => {
            const clean = {};
            for (const [k, v] of Object.entries(kf)) {
              if (v === null || v === undefined) continue;
              if (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean') clean[k] = v;
            }
            return clean;
          });
        };
        let anims = [];
        try { anims = document.getAnimations({ subtree: true }); } catch {
          try { anims = document.getAnimations(); } catch {}
        }
        // Preserve up to 160 animations so sibling stagger delays (e.g. 96 tileIn) are captured accurately
        return anims.slice(0, 160).map((anim, idx) => {
          const effect = anim.effect;
          const targetEl = effect && 'target' in effect ? effect.target : null;
          const timing = effect && typeof effect.getTiming === 'function' ? effect.getTiming() : {};
          let kfs = [];
          try {
            if (effect && typeof effect.getKeyframes === 'function') kfs = sanitizeKeyframes(effect.getKeyframes());
          } catch {}
          const isCssAnim = typeof CSSAnimation !== 'undefined' && anim instanceof CSSAnimation;
          const isCssTrans = typeof CSSTransition !== 'undefined' && anim instanceof CSSTransition;
          const kind = isCssAnim ? 'CSSAnimation' : isCssTrans ? 'CSSTransition' : 'WAAPI';
          const animationName = isCssAnim ? anim.animationName : undefined;
          const transitionProperty = isCssTrans ? anim.transitionProperty : undefined;
          const name = animationName || transitionProperty || anim.id || 'waapi-animation';
          return {
            idx,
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
          };
        });
      }, stepLabel);

      for (const item of batch) {
        // Keep distinct delays & distinct sibling instances for stagger detection
        const key = `${item.kind}|${item.name}|${item.delay}|${item.duration}|${item.target}|${item.idx}`;
        if (!seenAnimKeys.has(key)) {
          seenAnimKeys.add(key);
          const { idx: _idx, ...clean } = item;
          rawAnimations.push(clean);
        }
      }
    };

    await collectAnimations('initial-load');
    await page.waitForTimeout(1400);
    await dismissCookieBanners(page);
    await page.waitForTimeout(300);
    await collectAnimations('after-settle');

    // Scroll once through the page to trigger lazy-loaded sections & scroll-reveal animations
    const docHeightInitial = await page.evaluate(() => Math.max(
      document.body.scrollHeight,
      document.documentElement.scrollHeight,
      900
    ));
    const scanMaxY = Math.min(docHeightInitial, args.maxHeight);
    const motionFrames = [];
    const motionKeyframesMeta = [];
    const motionStepCount = 5;
    const motionSampleYs = new Set(
      Array.from({ length: motionStepCount }, (_, i) =>
        Math.round((Math.min(docHeightInitial - 900, 2800) * i) / (motionStepCount - 1))
      ).map((y) => Math.max(0, y))
    );

    for (let y = 0; y <= scanMaxY; y += 650) {
      await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: 'instant' }), y);
      await page.waitForTimeout(320);
      await collectAnimations(`scroll-${y}`);
    }

    // Capture 5 motion scroll frames for contact sheet
    if (!args.skipMotion) {
      const ys = Array.from(motionSampleYs).sort((a, b) => a - b);
      while (ys.length < 3) ys.push(Math.min(scanMaxY, ys.length * 600));
      for (let i = 0; i < ys.length; i++) {
        const sy = ys[i];
        await page.evaluate((pos) => window.scrollTo({ top: pos, behavior: 'instant' }), sy);
        await page.waitForTimeout(350);
        await collectAnimations(`motion-step-${i}`);
        const fname = `motion-frame-${i}.jpg`;
        const fpath = path.join(mediaDir, fname);
        await page.screenshot({ path: fpath, type: 'jpeg', quality: 80 });
        const pct = ys.length > 1 ? Math.round((i / (ys.length - 1)) * 100) : 0;
        motionFrames.push({ path: fpath, label: `${pct}% · y=${sy}px` });
        motionKeyframesMeta.push({
          step: i,
          progress_pct: pct,
          file: `media/${fname}`,
          scrollY: sy,
        });
      }
    }

    // Return to top, wait for layout stability, dismiss any cookie banner again
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: 'instant' }));
    await page.waitForTimeout(500);
    await dismissCookieBanners(page);
    await page.waitForTimeout(250);

    // Measure final document height after lazy sections loaded
    const docMetrics = await page.evaluate(() => ({
      title: document.title || '',
      docHeight: Math.max(document.body.scrollHeight, document.documentElement.scrollHeight, 900),
      docWidth: document.documentElement.scrollWidth || 1440,
    }));
    const capturedHeight = Math.min(docMetrics.docHeight, args.maxHeight);

    // 1. Capture hero-desktop.jpg (1440x900)
    const heroImgPath = path.join(mediaDir, 'hero-desktop.jpg');
    await page.screenshot({ path: heroImgPath, type: 'jpeg', quality: 84 });

    // 2. Capture tall continuous full-desktop.jpg (1440 x capturedHeight)
    const fullImgPath = path.join(mediaDir, 'full-desktop.jpg');
    await page.screenshot({
      path: fullImgPath,
      type: 'jpeg',
      quality: 82,
      fullPage: true,
      clip: { x: 0, y: 0, width: 1440, height: capturedHeight },
    });

    // 3. Extract 1:1 pixel-aligned semantic bands & interactive controls from live DOM
    const domExtraction = await page.evaluate(({ maxH, pageUrl }) => {
      const normText = (s) => (s || '').replace(/\s+/g, ' ').trim();
      const isVisible = (el) => {
        if (!el || el.nodeType !== 1) return false;
        const cs = getComputedStyle(el);
        if (cs.display === 'none' || cs.visibility === 'hidden' || parseFloat(cs.opacity) === 0) return false;
        const r = el.getBoundingClientRect();
        return r.width > 1 && r.height > 1;
      };
      const getPageBox = (el) => {
        const r = el.getBoundingClientRect();
        const x = Math.max(0, Math.round(r.left + window.scrollX));
        const y = Math.max(0, Math.round(r.top + window.scrollY));
        const width = Math.min(1440 - x, Math.round(r.width));
        const height = Math.round(r.height);
        return { x, y, width, height };
      };

      const candidates = [];
      const seen = new Set();
      const addCand = (el, hint = '') => {
        if (!el || seen.has(el) || !isVisible(el)) return;
        const box = getPageBox(el);
        const minH = hint === 'StickyBar' ? 36 : 60;
        if (box.y >= maxH || box.width < 300 || box.height < minH) return;
        // Skip full-page wrappers
        if (box.height > Math.max(maxH * 0.85, 2400) && el.children.length >= 3) return;
        seen.add(el);
        candidates.push({ el, box, hint });
      };

      // A. Top navigation bar (header, nav, or fixed top bar div)
      const topBarCandidates = [
        ...Array.from(document.querySelectorAll('header, nav')),
        ...Array.from(document.querySelectorAll('body > div, body > div > div, body > div > header')).filter((el) => {
          const cs = getComputedStyle(el);
          return cs.position === 'fixed' || cs.position === 'sticky';
        }),
      ];
      for (const el of topBarCandidates) {
        if (!isVisible(el)) continue;
        const b = getPageBox(el);
        if (b.y <= 140 && b.height >= 36 && b.height <= 140 && b.width >= 600) {
          addCand(el, 'StickyBar');
          break;
        }
      }

      // B. Recursive band collector for main / body wrapper trees (handles both <section> and Next.js <div> stacks)
      const collectBandsFromContainer = (container, depth = 0) => {
        if (!container || depth > 5) return;
        const kids = Array.from(container.children).filter((c) => {
          const tag = c.tagName;
          if (['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG', 'LINK', 'META'].includes(tag)) return false;
          return isVisible(c);
        });
        if (kids.length === 0) return;

        // Unwrap single-child wrappers
        if (kids.length === 1 && !['SECTION', 'FOOTER', 'HEADER', 'ARTICLE'].includes(kids[0].tagName)) {
          collectBandsFromContainer(kids[0], depth + 1);
          return;
        }

        for (const kid of kids) {
          const tag = kid.tagName;
          const b = getPageBox(kid);
          if (b.y >= maxH) continue;
          if (tag === 'HEADER' && b.height <= 160) { addCand(kid, 'StickyBar'); continue; }
          if (tag === 'FOOTER') { addCand(kid, 'FooterBand'); continue; }
          if (tag === 'SECTION' || tag === 'ARTICLE') {
            if (b.height >= 60 && b.width >= 300) {
              // If a giant section wraps multiple sub-sections, descend
              const innerSections = Array.from(kid.children).filter((c) => c.tagName === 'SECTION' && isVisible(c));
              if (innerSections.length >= 2) {
                collectBandsFromContainer(kid, depth + 1);
              } else {
                addCand(kid, '');
              }
            }
            continue;
          }
          // For DIV / MAIN containers: if very tall and contains multiple vertical children, descend
          const visibleBlockKids = Array.from(kid.children).filter((c) => {
            if (!isVisible(c)) return false;
            const cb = getPageBox(c);
            return cb.width >= 300 && cb.height >= 60;
          });
          const verticalSpread = visibleBlockKids.length >= 2
            ? (getPageBox(visibleBlockKids[visibleBlockKids.length - 1]).y - getPageBox(visibleBlockKids[0]).y)
            : 0;
          if (tag === 'MAIN' || (b.height > 1500 && visibleBlockKids.length >= 2 && verticalSpread > 300)) {
            collectBandsFromContainer(kid, depth + 1);
          } else if (b.height >= 60 && b.width >= 300) {
            addCand(kid, '');
          }
        }
      };

      const mainEl = document.querySelector('main');
      if (mainEl && isVisible(mainEl) && getPageBox(mainEl).height >= 400) {
        collectBandsFromContainer(mainEl, 0);
      } else {
        collectBandsFromContainer(document.body, 0);
      }

      // Ensure <footer> is captured if within maxH
      const footerEl = document.querySelector('footer');
      if (footerEl && isVisible(footerEl)) addCand(footerEl, 'FooterBand');

      // Sort by y ascending and prune strongly overlapping duplicates
      candidates.sort((a, b) => a.box.y - b.box.y || b.box.width - a.box.width);
      const bands = [];
      for (const c of candidates) {
        const dup = bands.find((kept) => {
          if (kept.el.contains(c.el) || c.el.contains(kept.el)) {
            const overlapTop = Math.max(kept.box.y, c.box.y);
            const overlapBot = Math.min(kept.box.y + kept.box.height, c.box.y + c.box.height);
            const overlap = Math.max(0, overlapBot - overlapTop);
            const minH = Math.max(1, Math.min(kept.box.height, c.box.height));
            return overlap / minH > 0.72;
          }
          return false;
        });
        if (!dup) bands.push(c);
      }

      // Classify each band and extract up to 6 key interactive/structural child nodes with exact bbox
      const classifyBand = (el, box, hint, idx) => {
        if (hint === 'StickyBar') return 'StickyBar';
        if (hint === 'FooterBand' || el.tagName === 'FOOTER') return 'FooterBand';
        const idCls = `${el.id || ''} ${typeof el.className === 'string' ? el.className : ''}`.toLowerCase();
        const heading = normText(el.querySelector('h1, h2, h3')?.innerText || '').toLowerCase();
        if (el.querySelector('table') || /compar|matrix|vs\b/.test(idCls) || /compar|vs\b|对比/.test(heading)) {
          return 'ComparisonMatrix';
        }
        // Check for multi-column grid (BentoGrid)
        const grids = [el, ...Array.from(el.querySelectorAll('div, ul')).slice(0, 20)];
        for (const g of grids) {
          const cs = getComputedStyle(g);
          if (cs.display === 'grid' || cs.display === 'inline-grid') {
            const cols = cs.gridTemplateColumns.split(' ').filter((t) => t && t !== 'none' && !t.startsWith('0px')).length;
            if (cols >= 3) return 'BentoGrid';
            if (cols === 2 && g.children.length >= 4) return 'BentoGrid';
          }
        }
        // Check for 2-column horizontal split (SplitStage)
        const directVisible = Array.from(el.children).filter((c) => isVisible(c));
        const splitTarget = directVisible.length === 1 ? Array.from(directVisible[0].children).filter((c) => isVisible(c)) : directVisible;
        if (splitTarget.length === 2) {
          const b0 = getPageBox(splitTarget[0]);
          const b1 = getPageBox(splitTarget[1]);
          if (b0.width >= 260 && b1.width >= 260 && Math.abs(b0.y - b1.y) < 160 && Math.abs(b0.x - b1.x) > 200) {
            return 'SplitStage';
          }
        }
        if (idx === 1 && box.y < 300 && el.querySelector('h1') && el.querySelector('video, canvas, img')) {
          return 'SplitStage';
        }
        return 'StackSection';
      };

      const extractedBands = bands.slice(0, 18).map((item, idx) => {
        const { el, box, hint } = item;
        const clampedH = Math.max(40, Math.min(box.height, maxH - box.y));
        const bandBox = { x: box.x, y: box.y, width: box.width, height: clampedH };
        const type = classifyBand(el, bandBox, hint, idx);
        const headingEl = el.querySelector('h1, h2, h3');
        const headingText = normText(headingEl?.innerText || headingEl?.textContent || '').slice(0, 80);
        const domId = el.id || '';
        const bandRole = type === 'StickyBar'
          ? 'global-navigation'
          : type === 'FooterBand'
            ? 'global-footer'
            : idx <= 1 && el.querySelector('h1')
              ? 'hero-opening'
              : type === 'ComparisonMatrix'
                ? 'proof-comparison'
                : type === 'BentoGrid'
                  ? 'feature-bento'
                  : 'content-section';

        const children = [];
        const usedBoxes = [];
        const overlapsUsed = (b) => usedBoxes.some((u) => {
          const ox = Math.max(0, Math.min(u.x + u.width, b.x + b.width) - Math.max(u.x, b.x));
          const oy = Math.max(0, Math.min(u.y + u.height, b.y + b.height) - Math.max(u.y, b.y));
          const area = Math.max(1, Math.min(u.width * u.height, b.width * b.height));
          return (ox * oy) / area > 0.6;
        });

        const pushChild = (node) => {
          if (children.length >= 6) return;
          if (!node.bbox || node.bbox.y >= maxH || node.bbox.width < 20 || node.bbox.height < 16) return;
          if (node.bbox.y > bandBox.y + bandBox.height + 16 || node.bbox.y + node.bbox.height < bandBox.y - 16) return;
          if (overlapsUsed(node.bbox)) return;
          usedBoxes.push(node.bbox);
          children.push(node);
        };

        // 1. Tablist
        const tablist = el.querySelector('[role="tablist"]');
        if (tablist && isVisible(tablist)) {
          const tb = getPageBox(tablist);
          const tabs = tablist.querySelectorAll('[role="tab"], button').length;
          pushChild({
            kind: 'TabBar',
            role: 'tab-switcher',
            label: `Tab Bar (${tabs || 2} tabs)`,
            bbox: { x: tb.x, y: tb.y, width: tb.width, height: Math.min(tb.height, maxH - tb.y) },
            props: { count: Math.max(2, tabs), orientation: 'horizontal' },
            raw_target: null,
          });
        }

        // 2. Code stage (<pre>)
        const preEl = el.querySelector('pre');
        if (preEl && isVisible(preEl)) {
          const pb = getPageBox(preEl);
          if (pb.width >= 200 && pb.height >= 60) {
            pushChild({
              kind: 'CodeStage',
              role: 'code-viewer',
              label: 'Code Stage',
              bbox: { x: pb.x, y: pb.y, width: pb.width, height: Math.min(pb.height, maxH - pb.y) },
            });
          }
        }

        // 3. Media showcase (video, canvas, iframe, or prominent img)
        const mediaEl = el.querySelector('video, canvas, iframe') ||
          Array.from(el.querySelectorAll('img')).find((img) => {
            if (!isVisible(img)) return false;
            const ib = getPageBox(img);
            return ib.width >= 260 && ib.height >= 150;
          });
        if (mediaEl && isVisible(mediaEl)) {
          const mb = getPageBox(mediaEl);
          if (mb.width >= 200 && mb.height >= 120) {
            pushChild({
              kind: 'MediaShowcase',
              role: `${mediaEl.tagName.toLowerCase()}-showcase`,
              label: `${mediaEl.tagName.toUpperCase()} Visual Anchor`,
              bbox: { x: mb.x, y: mb.y, width: mb.width, height: Math.min(mb.height, maxH - mb.y) },
            });
          }
        }

        // 4. Primary heading ContentBlock
        if (headingEl && isVisible(headingEl) && headingText) {
          const hb = getPageBox(headingEl);
          pushChild({
            kind: 'ContentBlock',
            role: headingEl.tagName === 'H1' ? 'hero-headline' : 'section-heading',
            label: headingText.slice(0, 64),
            bbox: { x: hb.x, y: hb.y, width: hb.width, height: Math.min(hb.height, maxH - hb.y) },
          });
        }

        // 5. Key interactive actions (a, button)
        const controls = Array.from(el.querySelectorAll('a, button')).filter((c) => {
          if (!isVisible(c)) return false;
          if (c.getAttribute('role') === 'tab') return false;
          const txt = normText(c.innerText || c.textContent || c.getAttribute('aria-label') || '');
          if (!txt || txt.length > 42) return false;
          const cb = getPageBox(c);
          return cb.width >= 28 && cb.height >= 20 && cb.y < maxH;
        });
        for (const ctrl of controls) {
          if (children.length >= 6) break;
          const cb = getPageBox(ctrl);
          const txt = normText(ctrl.innerText || ctrl.textContent || ctrl.getAttribute('aria-label') || '');
          const href = ctrl.tagName === 'A' ? (ctrl.getAttribute('href') || '') : '';
          const ariaControls = ctrl.getAttribute('aria-controls') || '';
          const isCopy = /copy|复制/i.test(txt) || /copy/i.test(ctrl.getAttribute('aria-label') || '');
          pushChild({
            kind: 'Action',
            role: type === 'StickyBar' ? 'nav-action' : 'interactive-action',
            label: txt,
            bbox: { x: cb.x, y: cb.y, width: cb.width, height: Math.min(cb.height, maxH - cb.y) },
            href,
            ariaControls,
            isCopy,
          });
        }

        return {
          domId,
          type,
          role: bandRole,
          heading: headingText,
          bbox: bandBox,
          children,
          approxWords: normText(el.innerText || '').split(' ').filter(Boolean).length,
        };
      });

      // Extract global typography & palette summary for metadata
      const bodyCs = getComputedStyle(document.body);
      const h1El = document.querySelector('h1');
      const h1Cs = h1El ? getComputedStyle(h1El) : null;
      const allLinks = Array.from(document.querySelectorAll('header a, nav a')).slice(0, 12).map((a) => ({
        text: normText(a.innerText || a.textContent),
        href: a.getAttribute('href') || '',
      })).filter((l) => l.text);

      const heroCtas = Array.from(document.querySelectorAll('a, button')).filter((el) => {
        if (!isVisible(el)) return false;
        const b = getPageBox(el);
        const txt = normText(el.innerText || el.textContent);
        return b.y >= 120 && b.y <= 900 && b.width >= 60 && b.height >= 28 && txt && txt.length <= 36;
      }).slice(0, 8).map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: normText(el.innerText || el.textContent),
        href: el.getAttribute('href') || null,
        y: getPageBox(el).y,
      }));

      return {
        url: pageUrl,
        bands: extractedBands,
        nav_links: allLinks,
        hero_ctas: heroCtas,
        h1: h1El ? normText(h1El.innerText || h1El.textContent) : '',
        h1_style: h1Cs ? {
          font_family: h1Cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
          font_size: h1Cs.fontSize,
          font_weight: h1Cs.fontWeight,
          color: h1Cs.color,
        } : null,
        body_style: {
          bg: bodyCs.backgroundColor,
          color: bodyCs.color,
          font_family: bodyCs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
          font_size: bodyCs.fontSize,
        },
      };
    }, { maxH: capturedHeight, pageUrl: args.url });

    // 4. Extract CSS @keyframes, motion rules, and reduced-motion rules
    const detectedAnimNames = Array.from(new Set(rawAnimations.map((a) => a.animationName).filter(Boolean)));
    const cssData = await page.evaluate((animNames) => {
      const keyframesOut = [];
      const keyframesSeen = new Set();
      const motionRulesOut = [];
      const motionRulesSeen = new Set();
      const reducedMotionOut = [];
      const reducedMotionSeen = new Set();
      const transitionsOut = [];

      const walkRules = (ruleList) => {
        if (!ruleList) return;
        for (const rule of Array.from(ruleList)) {
          if (rule.type === 7 || rule.constructor?.name === 'CSSKeyframesRule') {
            const name = rule.name || '';
            if (!keyframesSeen.has(name) && (animNames.includes(name) || keyframesOut.length < 32)) {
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
            walkRules(rule.cssRules);
            continue;
          }
          if (rule.cssRules && rule.cssRules.length > 0 && rule.type !== 1) {
            walkRules(rule.cssRules);
            continue;
          }
          if (rule.type === 1 && rule.style) {
            const ct = rule.style.cssText || '';
            if (/\b(animation|transition|transform)\b/i.test(ct) && motionRulesOut.length < 60) {
              const txt = rule.cssText;
              if (!motionRulesSeen.has(txt)) {
                motionRulesSeen.add(txt);
                motionRulesOut.push(txt);
              }
            }
          }
        }
      };

      for (const sheet of Array.from(document.styleSheets)) {
        try { walkRules(sheet.cssRules); } catch {}
      }

      // Sample computed transitions on interactive controls
      const seenTr = new Set();
      for (const el of Array.from(document.querySelectorAll('a, button')).slice(0, 40)) {
        const cs = getComputedStyle(el);
        if (cs.transitionDuration && cs.transitionDuration !== '0s') {
          const durRaw = cs.transitionDuration.split(',')[0].trim();
          const easeMatch = cs.transitionTimingFunction.match(/cubic-bezier\([^)]+\)|steps\([^)]+\)|[a-z-]+/i);
          const ease = easeMatch ? easeMatch[0].trim() : 'cubic-bezier(0.22, 1, 0.36, 1)';
          const ms = durRaw.endsWith('ms') ? parseFloat(durRaw) : parseFloat(durRaw) * 1000;
          if (Number.isFinite(ms) && ms >= 80 && ms <= 800) {
            const key = `${Math.round(ms)}|${ease}`;
            if (!seenTr.has(key)) {
              seenTr.add(key);
              transitionsOut.push({ durationMs: Math.round(ms), easing: ease });
            }
          }
        }
      }

      return {
        keyframes: keyframesOut,
        motionRules: motionRulesOut,
        reducedMotionRules: reducedMotionOut,
        transitions: transitionsOut.slice(0, 6),
      };
    }, detectedAnimNames);

    await ctx.close();

    // Assemble valid PageBlueprint JSON with exact 1:1 bbox coordinates
    const usedIds = new Set(['page-root']);
    const allocId = (base) => {
      const clean = slugifyId(base, 'band');
      if (!usedIds.has(clean)) { usedIds.add(clean); return clean; }
      let n = 2;
      while (usedIds.has(`${clean}-${n}`)) n++;
      const next = `${clean}-${n}`;
      usedIds.add(next);
      return next;
    };

    // First pass: assign band IDs so internal #anchor links can resolve accurately
    const domIdToBandId = new Map();
    const bandShells = domExtraction.bands.map((b, idx) => {
      const preferred = b.domId
        ? b.domId
        : b.type === 'StickyBar'
          ? 'top-nav'
          : b.type === 'FooterBand'
            ? 'site-footer'
            : b.role === 'hero-opening'
              ? 'hero-stage'
              : (b.heading ? `band-${idx + 1}-${slugifyId(b.heading, 'section')}` : `band-${idx + 1}-${b.type.toLowerCase()}`);
      const id = allocId(preferred);
      if (b.domId) domIdToBandId.set(b.domId, id);
      return { ...b, id };
    });

    const navigationGraph = [];
    const navEdgeSeen = new Set();
    const addNavEdge = (from, to, intent, label) => {
      const k = `${from}|${to}|${intent}`;
      if (navEdgeSeen.has(k)) return;
      navEdgeSeen.add(k);
      navigationGraph.push({ from, to, intent, label });
    };

    const rootChildren = bandShells.map((band, bIdx) => {
      const bandLabel = band.heading
        ? band.heading
        : band.type === 'StickyBar'
          ? 'Sticky Top Navigation Bar'
          : band.type === 'FooterBand'
            ? 'Global Footer Band'
            : `Band ${bIdx + 1} (${band.type})`;

      const childNodes = [];
      let stageTargetId = null;

      // First create non-tab children so TabBar can link to a sibling stage if present
      const prepared = band.children.map((ch, cIdx) => {
        const cid = allocId(`${band.id}-${slugifyId(ch.label || ch.kind, `el-${cIdx + 1}`)}`);
        if (!stageTargetId && (ch.kind === 'CodeStage' || ch.kind === 'MediaShowcase')) {
          stageTargetId = cid;
        }
        return { ...ch, id: cid };
      });

      for (const ch of prepared) {
        const node = {
          id: ch.id,
          type: ch.kind,
          role: ch.role,
          label: ch.label,
          bbox: ch.bbox,
        };
        if (ch.props && Object.keys(ch.props).length > 0) {
          node.props = { ...ch.props };
        }
        if (ch.kind === 'TabBar') {
          const targetId = stageTargetId || band.id;
          node.props = { ...(node.props || {}), linkedTo: targetId };
          node.interactions = [{
            trigger: 'click',
            intent: 'switch_tab',
            target: `#${targetId}`,
            label: `Switch view in ${bandLabel.slice(0, 36)}`,
          }];
          addNavEdge(ch.id, `#${targetId}`, 'switch_tab', node.interactions[0].label);
        } else if (ch.kind === 'Action') {
          let intent = 'navigate';
          let target = ch.href || '/';
          if (ch.isCopy) {
            intent = 'copy';
            target = `#${ch.id}`;
          } else if (ch.href && ch.href.startsWith('#')) {
            const rawAnchor = ch.href.slice(1);
            const mapped = domIdToBandId.get(rawAnchor);
            if (mapped) {
              intent = 'scroll_to';
              target = `#${mapped}`;
            } else {
              intent = 'navigate';
              target = `/${ch.href}`;
            }
          } else if (!ch.href) {
            intent = 'scroll_to';
            target = `#${band.id}`;
          }
          node.interactions = [{
            trigger: 'click',
            intent,
            target,
            label: ch.label,
          }];
          addNavEdge(ch.id, target, intent, ch.label);
        }
        childNodes.push(node);
      }

      const bandNode = {
        id: band.id,
        type: band.type,
        role: band.role,
        label: bandLabel,
        bbox: band.bbox,
      };
      if (band.type === 'StickyBar') bandNode.props = { sticky: true };
      if (childNodes.length > 0) bandNode.children = childNodes;
      return bandNode;
    });

    const hostLabel = new URL(args.url).hostname.replace(/^www\./, '');
    const layoutBlueprint = {
      schema_version: 1,
      id: args.id,
      source_url: args.url,
      surface_archetype: 'product-launch-site',
      title: `${docMetrics.title || hostLabel} · 1:1 Dissection Blueprint`,
      layout_summary: `${rootChildren.length}-band 1:1 coordinate-bound layout (${1440}x${capturedHeight}px): ` +
        rootChildren.slice(0, 6).map((b) => `${b.type}(${b.label.slice(0, 24)})`).join(' -> ') +
        (rootChildren.length > 6 ? ` -> +${rootChildren.length - 6} bands` : ''),
      canvas: {
        width: 1440,
        height: capturedHeight,
        full_image: 'media/full-desktop.jpg',
        hero_image: 'media/hero-desktop.jpg',
      },
      navigation_graph: navigationGraph,
      root: {
        id: 'page-root',
        role: 'page',
        label: docMetrics.title || hostLabel,
        children: rootChildren,
      },
    };

    const layoutPath = path.join(facetsDir, 'layout.json');
    await writeFile(layoutPath, JSON.stringify(layoutBlueprint, null, 2) + '\n', 'utf8');

    // 5. Build Real Choreography Motion Sandbox + motion.css + spec.json
    let motionSummary = null;
    if (!args.skipMotion) {
      const choreographyGroups = groupChoreography(rawAnimations, cssData.keyframes);
      const motionCss = buildMotionCss({ sourceUrl: args.url, cssData });
      const sandboxHtml = buildRealChoreographySandbox({
        sourceUrl: args.url,
        hostLabel,
        choreographyGroups,
        cssData,
        transitions: cssData.transitions,
      });

      const contactSheetPath = path.join(mediaDir, 'motion-contact-sheet.jpg');
      await Promise.all([
        writeFile(path.join(motionDir, 'motion.css'), motionCss, 'utf8'),
        writeFile(path.join(motionDir, 'sandbox.html'), sandboxHtml, 'utf8'),
        stitchContactSheet(browser, motionFrames, contactSheetPath),
      ]);

      const motionSpec = {
        schema_version: 1,
        source_url: args.url,
        mode: 'choreography',
        captured_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
        contact_sheet: 'media/motion-contact-sheet.jpg',
        css_file: 'motion.css',
        sandbox_file: 'sandbox.html',
        reduced_motion_rules_detected: cssData.reducedMotionRules.length,
        css_stats: {
          keyframes_count: cssData.keyframes.length,
          motion_rules_count: cssData.motionRules.length,
          reduced_motion_blocks_count: cssData.reducedMotionRules.length,
        },
        choreography_groups: choreographyGroups.slice(0, 12),
        animations_detected: rawAnimations.slice(0, 80),
        style_diffs: [],
        keyframes: motionKeyframesMeta,
      };
      await writeFile(path.join(motionDir, 'spec.json'), JSON.stringify(motionSpec, null, 2) + '\n', 'utf8');
      motionSummary = {
        raw_animations: rawAnimations.length,
        choreography_groups: choreographyGroups.slice(0, 6).map((g) => ({
          name: g.name,
          role: g.role,
          count: g.count,
          duration_ms: g.duration_ms,
          stagger_ms: g.stagger_ms,
        })),
        keyframes_css: cssData.keyframes.length,
        reduced_motion_rules: cssData.reducedMotionRules.length,
      };
    }

    console.log(JSON.stringify({
      ok: true,
      id: args.id,
      url: args.url,
      title: docMetrics.title,
      doc_height: docMetrics.docHeight,
      captured_height: capturedHeight,
      bands_count: rootChildren.length,
      nav_edges_count: navigationGraph.length,
      h1: domExtraction.h1,
      h1_style: domExtraction.h1_style,
      body_style: domExtraction.body_style,
      nav_links: domExtraction.nav_links,
      hero_ctas: domExtraction.hero_ctas,
      motion: motionSummary,
    }, null, 2));
  } finally {
    await browser.close();
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  run().catch((err) => {
    console.error(`capture_dissection failed: ${err.stack || err.message}`);
    process.exit(1);
  });
}
