#!/usr/bin/env node
/**
 * Atomic Site Map & Conversion Flow Inspector.
 * Extracts:
 *   1. Top-level navigation tree & footer links
 *   2. Primary & secondary CTAs (above-the-fold + full page) with destination URLs
 *   3. Single-page Scroll Persuasion Timeline (ordered sections with page %, heading, proof media, exit CTA)
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const HELP_TEXT = `Usage: node scripts/inspect_sitemap.mjs <url> [options]

Options:
  --out <file.json>  Optional path to write JSON report (always prints summary to stdout)
  --timeout <ms>     Navigation timeout in ms (default: 30000)
  -h, --help         Show this help message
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
  const out = { url: '', outFile: '', timeout: 30000 };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log(HELP_TEXT); process.exit(0); }
    else if (a === '--out') out.outFile = argv[++i] || '';
    else if (a === '--timeout') out.timeout = Number(argv[++i] || 30000);
    else if (!a.startsWith('-') && !out.url) out.url = a;
    else { console.error(`Unknown arg: ${a}`); process.exit(2); }
  }
  if (!out.url) { console.error(`URL is required.\n\n${HELP_TEXT}`); process.exit(2); }
  if (!/^https?:\/\//i.test(out.url)) out.url = 'https://' + out.url;
  return out;
}

async function launchBrowser(chromium) {
  try { return await chromium.launch({ channel: 'chrome', headless: true }); }
  catch { return await chromium.launch({ headless: true }); }
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);

  try {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await ctx.newPage();
    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeout });
    await page.waitForTimeout(1600);

    const data = await page.evaluate(() => {
      const docHeight = Math.max(document.documentElement.scrollHeight, 900);
      const clean = (s) => (s || '').replace(/\s+/g, ' ').trim();

      const extractLinks = (root) => {
        if (!root) return [];
        const seen = new Set();
        const items = [];
        for (const a of root.querySelectorAll('a[href]')) {
          const text = clean(a.textContent).slice(0, 60);
          const href = a.getAttribute('href') || '';
          const key = `${text}|${href}`;
          if (!text || seen.has(key)) continue;
          seen.add(key);
          items.push({ text, href });
        }
        return items.slice(0, 40);
      };

      const navLinks = extractLinks(document.querySelector('header nav, header, nav'));
      const footerLinks = extractLinks(document.querySelector('footer'));

      const heroCtas = [];
      for (const el of document.querySelectorAll('main a, main button, section a, section button')) {
        const r = el.getBoundingClientRect();
        if (r.top < 0 || r.bottom > 920 || r.width < 40 || r.height < 24) continue;
        const text = clean(el.textContent).slice(0, 60);
        if (!text) continue;
        heroCtas.push({
          tag: el.tagName.toLowerCase(),
          text,
          href: el.getAttribute('href') || null,
          y: Math.round(r.top),
        });
      }

      const timeline = [];
      const blocks = Array.from(document.querySelectorAll('main > section, main > div, body > section, section, footer'));
      const seenBlocks = new Set();
      for (const el of blocks) {
        if (seenBlocks.has(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 300 || r.height < 140) continue;
        if (el.tagName === 'DIV' && el.querySelectorAll('section').length >= 2) continue;
        seenBlocks.add(el);
        const topY = Math.round(r.top + window.scrollY);
        const h = el.querySelector('h1, h2, h3');
        const words = clean(el.innerText || el.textContent).split(/\s+/).filter(Boolean).length;
        const ctas = Array.from(el.querySelectorAll('a, button'))
          .map((c) => clean(c.textContent).slice(0, 48))
          .filter(Boolean)
          .slice(0, 4);
        const media = {
          images: el.querySelectorAll('img').length,
          code_blocks: el.querySelectorAll('pre, code').length,
          tabs: el.querySelectorAll('[role="tab"]').length,
          canvas_or_video: el.querySelectorAll('canvas, video, iframe').length,
        };
        timeline.push({
          order: timeline.length + 1,
          tag: el.tagName.toLowerCase(),
          page_pct: Math.round((topY / docHeight) * 100),
          y: topY,
          height: Math.round(r.height),
          heading: clean(h?.innerText || h?.textContent).slice(0, 90),
          approx_words: words,
          proof_media: media,
          exit_ctas: ctas,
        });
      }

      return {
        title: document.title,
        final_url: location.href,
        document_height_px: docHeight,
        nav_links: navLinks,
        hero_ctas: heroCtas.slice(0, 8),
        persuasion_timeline: timeline.slice(0, 20),
        footer_links_count: footerLinks.length,
        footer_links_sample: footerLinks.slice(0, 20),
      };
    });

    const report = {
      schema_version: 1,
      captured_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      ...data,
    };

    if (args.outFile) {
      const outPath = path.resolve(args.outFile);
      await mkdir(path.dirname(outPath), { recursive: true });
      await writeFile(outPath, JSON.stringify(report, null, 2) + '\n', 'utf8');
    }
    console.log(JSON.stringify(report, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(`inspect_sitemap failed: ${err.message}`);
  process.exit(1);
});
