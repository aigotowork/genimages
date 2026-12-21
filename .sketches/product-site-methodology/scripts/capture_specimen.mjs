#!/usr/bin/env node
/**
 * Atomic Specimen Capture Tool (Playwright + Chrome/Chromium).
 * Produces a CaptureBundle conforming to patterns/capture-bundle-schema.json:
 * - screens/{1440,390}-fold-{1,2,3}.jpg & {1440,390}-full.jpg (compact JPEG q=84)
 * - semantics.json (H1-H3 outline, ARIA landmarks, primary actions, polarity + accent telemetry)
 * - manifest.json (with top-level sections[] index)
 * - rendered.html (optional via --save-html)
 */

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const DEFAULT_SPECIMENS_DIR = process.env.PLAYBOOK_DATA_DIR
  ? path.join(path.resolve(process.env.PLAYBOOK_DATA_DIR), 'specimens')
  : path.join(ROOT, 'patterns', 'specimens');

const HELP_TEXT = `Usage: node scripts/capture_specimen.mjs <url> [options]

Options:
  --slug <slug>        Optional kebab-case slug (default: inherited from inbox.jsonl by URL, else derived)
  --out-root <dir>     Output specimens root directory (default: ${DEFAULT_SPECIMENS_DIR})
  --timeout <ms>       Navigation timeout in ms (default: 30000)
  --save-html          Also save full post-JS rendered.html (omitted by default to keep bundles lean)
  --skip-init          Do not auto-run specimen_store.py specimen init / inbox status updates
  -h, --help           Show this help message

Env overrides:
  PLAYWRIGHT_CORE_PATH Path to playwright-core module or package.json (for cross-repo portability)
  PLAYBOOK_DATA_DIR    Override mutable specimens directory

Behavior:
  Captures 1440x900 and 390x844 fold-1/2/3 + full-page screenshots, section landmarks, semantics.json,
  and manifest.json atomically into <out-root>/<slug>/capture/.
  Unless --skip-init is set, inherits custom slug & discovery_context from inbox.jsonl, runs
  'specimen_store.py specimen init' (preserving human curation), and advances inbox status to 'captured'.
  On failure, records 'capture_failed' + error message in inbox.jsonl so Agents never retry blindly.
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
      try {
        return createRequire(pkg)('playwright-core');
      } catch {
        // try next
      }
    }
  }
  return createRequire(import.meta.url)('playwright-core');
}

export function normalizeUrl(rawUrl) {
  let u = String(rawUrl || '').trim();
  if (!u) throw new Error('URL cannot be empty');
  if (!/^https?:\/\//i.test(u)) u = 'https://' + u;
  const parsed = new URL(u);
  if (!parsed.host) throw new Error(`Invalid URL: ${rawUrl}`);
  let p = parsed.pathname || '/';
  if (p !== '/' && p.endsWith('/')) p = p.replace(/\/+$/, '');
  return `${parsed.protocol.toLowerCase()}//${parsed.host.toLowerCase()}${p}${parsed.search}`;
}

export function slugifyUrl(rawUrl) {
  const parsed = new URL(normalizeUrl(rawUrl));
  const host = parsed.host.toLowerCase().replace(/^www\./, '');
  const p = parsed.pathname.replace(/^\/+|\/+$/g, '');
  const raw = p ? `${host}-${p}` : host;
  const slug = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-+/g, '-')
    .slice(0, 60)
    .replace(/^-+|-+$/g, '');
  return slug || 'specimen';
}

function lookupInboxSlug(url) {
  try {
    const storePy = path.join(__dirname, 'specimen_store.py');
    const out = execFileSync('python3', [storePy, 'inbox', 'lookup', url], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    const item = JSON.parse(out);
    return item?.slug || '';
  } catch {
    return '';
  }
}

function parseArgs(argv) {
  const out = { url: '', slug: '', outRoot: DEFAULT_SPECIMENS_DIR, timeout: 30000, skipInit: false, saveHtml: false };
  const needVal = (flag, idx) => {
    if (idx + 1 >= argv.length || argv[idx + 1].startsWith('--')) {
      console.error(`Missing value for ${flag}\n\n${HELP_TEXT}`);
      process.exit(2);
    }
    return argv[idx + 1];
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') {
      console.log(HELP_TEXT);
      process.exit(0);
    } else if (a === '--slug') {
      out.slug = needVal('--slug', i);
      i++;
    } else if (a === '--out-root') {
      out.outRoot = path.resolve(needVal('--out-root', i));
      i++;
    } else if (a === '--timeout') {
      const n = Number(needVal('--timeout', i));
      if (!Number.isFinite(n) || n <= 0) {
        console.error(`Invalid --timeout value: ${argv[i + 1]}`);
        process.exit(2);
      }
      out.timeout = n;
      i++;
    } else if (a === '--skip-init') {
      out.skipInit = true;
    } else if (a === '--save-html') {
      out.saveHtml = true;
    } else if (!a.startsWith('--') && !out.url) {
      out.url = a;
    }
  }
  if (!out.url) {
    console.error(HELP_TEXT);
    process.exit(2);
  }
  out.url = normalizeUrl(out.url);
  return out;
}

async function launchBrowser(chromium) {
  try {
    return { browser: await chromium.launch({ channel: 'chrome' }), tool: 'playwright-core/chrome' };
  } catch {
    return { browser: await chromium.launch(), tool: 'playwright-core/chromium' };
  }
}

async function dismissCommonOverlays(page) {
  const selectors = [
    'button:has-text("Accept all")',
    'button:has-text("Accept")',
    'button:has-text("Got it")',
    'button:has-text("同意")',
    '[aria-label="Close" i]',
  ];
  for (const sel of selectors) {
    const loc = page.locator(sel).first();
    if (await loc.isVisible({ timeout: 250 }).catch(() => false)) {
      await loc.click({ timeout: 800 }).catch(() => {});
      await page.waitForTimeout(200);
      break;
    }
  }
}

async function captureViewport(browser, url, width, height, screensDir, timeout, saveHtml) {
  const ctx = await browser.newContext({
    viewport: { width, height },
    deviceScaleFactor: 1,
    hasTouch: width < 500,
    reducedMotion: 'no-preference',
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(timeout);
  try {
    await page.goto(url, { waitUntil: 'domcontentloaded', timeout });
    await page.waitForLoadState('networkidle', { timeout: 6000 }).catch(() => {});
    await page.evaluate(() => document.fonts?.ready).catch(() => {});
    await page.waitForTimeout(700);
    await dismissCommonOverlays(page);

    const files = {};
    const shotOpts = name => ({ path: path.join(screensDir, name), type: 'jpeg', quality: 84 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(150);
    await page.screenshot(shotOpts(`${width}-fold-1.jpg`));
    files[`${width}_fold_1`] = `screens/${width}-fold-1.jpg`;

    const scrollHeight = await page.evaluate(() => document.documentElement.scrollHeight);
    if (scrollHeight > height * 1.15) {
      await page.evaluate(y => window.scrollTo(0, y), height);
      await page.waitForTimeout(450);
      await page.screenshot(shotOpts(`${width}-fold-2.jpg`));
      files[`${width}_fold_2`] = `screens/${width}-fold-2.jpg`;
    }
    if (scrollHeight > height * 2.15) {
      await page.evaluate(y => window.scrollTo(0, y), height * 2);
      await page.waitForTimeout(450);
      await page.screenshot(shotOpts(`${width}-fold-3.jpg`));
      files[`${width}_fold_3`] = `screens/${width}-fold-3.jpg`;
    }

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(250);
    try {
      await page.screenshot({ ...shotOpts(`${width}-full.jpg`), fullPage: true });
      files[`${width}_full`] = `screens/${width}-full.jpg`;
    } catch (err) {
      console.warn(`[warn] fullPage screenshot skipped at ${width}px: ${err.message}`);
    }

    let renderedHtml = '';
    let semantics = null;
    let sections = [];
    const finalUrl = page.url();
    const title = await page.title();

    if (width >= 1000) {
      if (saveHtml) renderedHtml = await page.content();
      let ariaSnapshot = '';
      try {
        ariaSnapshot = await page.locator('body').ariaSnapshot();
      } catch {
        ariaSnapshot = '';
      }
      const extracted = await page.evaluate(ariaText => {
        const isVisible = el => {
          const st = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          return st.display !== 'none' && st.visibility !== 'hidden' && Number(st.opacity) > 0 && r.width > 0 && r.height > 0;
        };
        const headings = [...document.querySelectorAll('h1, h2, h3')].slice(0, 60).map(el => ({
          level: el.tagName,
          text: (el.innerText || el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 180),
          visible: isVisible(el),
        })).filter(h => h.text);

        const landmarks = [...document.querySelectorAll('header, nav, main, aside, footer, section[aria-label], [role]')].slice(0, 60).map(el => ({
          tag: el.tagName.toLowerCase(),
          role: el.getAttribute('role') || el.tagName.toLowerCase(),
          aria_label: el.getAttribute('aria-label') || el.getAttribute('aria-labelledby') || '',
        }));

        const primaryActions = [...document.querySelectorAll('a, button')].filter(el => {
          if (!isVisible(el)) return false;
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.top < 900 && r.width >= 24 && r.height >= 20;
        }).slice(0, 30).map(el => {
          const r = el.getBoundingClientRect();
          return {
            tag: el.tagName.toLowerCase(),
            text: (el.innerText || el.getAttribute('aria-label') || '').trim().replace(/\s+/g, ' ').slice(0, 80),
            href: el.getAttribute('href') || '',
            role: el.getAttribute('role') || '',
            rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) },
          };
        }).filter(a => a.text);

        const sectionNodes = [...document.querySelectorAll('main > section, section[id], footer')].filter(isVisible).slice(0, 16);
        const sectionList = sectionNodes.map((el, idx) => {
          const r = el.getBoundingClientRect();
          const h = el.querySelector('h1, h2, h3');
          return {
            id: el.id || `section-${idx + 1}`,
            tag: el.tagName.toLowerCase(),
            heading: (h?.innerText || el.getAttribute('aria-label') || el.id || `Section ${idx + 1}`).trim().replace(/\s+/g, ' ').slice(0, 100),
            y: Math.round(r.top + window.scrollY),
            height: Math.round(r.height),
          };
        });

        const bodyStyle = getComputedStyle(document.body);
        const h1El = document.querySelector('h1');
        const h1Style = h1El ? getComputedStyle(h1El) : null;
        const parseRgb = str => {
          const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(str || '');
          return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null;
        };
        const bgRgb = parseRgb(bodyStyle.backgroundColor);
        let polarity = 'unknown';
        if (bgRgb) {
          const lum = 0.2126 * bgRgb[0] + 0.7152 * bgRgb[1] + 0.0722 * bgRgb[2];
          polarity = lum >= 140 ? 'light' : 'dark';
        }
        const accentSet = new Set();
        for (const el of document.querySelectorAll('a, button')) {
          if (!isVisible(el)) continue;
          const st = getComputedStyle(el);
          for (const c of [st.backgroundColor, st.color]) {
            const rgb = parseRgb(c);
            if (!rgb) continue;
            const spread = Math.max(...rgb) - Math.min(...rgb);
            if (spread >= 45) accentSet.add(c);
          }
          if (accentSet.size >= 5) break;
        }

        const firstFoldText = [...document.querySelectorAll('h1,h2,h3,p,a,button,li,span')].filter(el => {
          if (!isVisible(el) || el.children.length > 0) return false;
          const r = el.getBoundingClientRect();
          return r.top >= 0 && r.bottom <= 900;
        }).map(el => (el.innerText || '').trim()).join(' ');

        let hasReducedMotion = false;
        for (const sheet of document.styleSheets) {
          try {
            for (const rule of sheet.cssRules || []) {
              if (rule.cssText && rule.cssText.includes('prefers-reduced-motion')) {
                hasReducedMotion = true;
                break;
              }
            }
          } catch {
            // cross-origin stylesheet
          }
          if (hasReducedMotion) break;
        }

        return {
          sections: sectionList,
          semantics: {
            title: document.title,
            lang: document.documentElement.lang || '',
            meta_description: document.querySelector('meta[name="description"]')?.getAttribute('content') || '',
            headings,
            landmarks,
            primary_actions: primaryActions,
            aria_snapshot: ariaText.slice(0, 12000),
            telemetry: {
              polarity,
              body_font: bodyStyle.fontFamily,
              body_font_size: bodyStyle.fontSize,
              body_bg: bodyStyle.backgroundColor,
              body_color: bodyStyle.color,
              h1_font: h1Style?.fontFamily || '',
              h1_font_size: h1Style?.fontSize || '',
              accent_colors: [...accentSet],
              first_fold_word_count: firstFoldText.trim() ? firstFoldText.trim().split(/\s+/).length : 0,
              first_fold_cta_count: primaryActions.length,
              has_reduced_motion_css: hasReducedMotion,
              img_count: document.images.length,
              svg_count: document.querySelectorAll('svg').length,
            },
          },
        };
      }, ariaSnapshot);
      semantics = extracted.semantics;
      sections = extracted.sections;
    }

    return { width, height, scrollHeight, files, renderedHtml, semantics, sections, finalUrl, title };
  } finally {
    await ctx.close();
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const inheritedSlug = !args.slug && !args.skipInit ? lookupInboxSlug(args.url) : '';
  const slug = args.slug || inheritedSlug || slugifyUrl(args.url);
  const specimenRoot = path.join(args.outRoot, slug);
  const captureDir = path.join(specimenRoot, 'capture');
  const stagingDir = path.join(specimenRoot, `.capture.tmp-${process.pid}-${Date.now()}`);
  const screensDir = path.join(stagingDir, 'screens');
  await mkdir(screensDir, { recursive: true });

  const { chromium } = loadPlaywright();
  const { browser, tool } = await launchBrowser(chromium);
  try {
    const desktop = await captureViewport(browser, args.url, 1440, 900, screensDir, args.timeout, args.saveHtml);
    const mobile = await captureViewport(browser, args.url, 390, 844, screensDir, args.timeout, false);

    if (args.saveHtml && desktop.renderedHtml) {
      await writeFile(path.join(stagingDir, 'rendered.html'), desktop.renderedHtml, 'utf8');
    }
    await writeFile(path.join(stagingDir, 'semantics.json'), JSON.stringify(desktop.semantics, null, 2) + '\n', 'utf8');

    const manifestFiles = {
      ...desktop.files,
      ...mobile.files,
      semantics_json: 'semantics.json',
    };
    if (args.saveHtml && desktop.renderedHtml) {
      manifestFiles.rendered_html = 'rendered.html';
    }

    const manifest = {
      schema_version: 1,
      slug,
      url: args.url,
      final_url: desktop.finalUrl,
      title: desktop.title,
      captured_at: new Date().toISOString().replace(/\.\d+Z$/, 'Z'),
      tool,
      viewports: {
        desktop: { width: 1440, height: 900, scroll_height: desktop.scrollHeight },
        mobile: { width: 390, height: 844, scroll_height: mobile.scrollHeight },
      },
      files: manifestFiles,
      sections: desktop.sections,
    };
    await writeFile(path.join(stagingDir, 'manifest.json'), JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    const backupDir = path.join(specimenRoot, `.capture.bak-${process.pid}-${Date.now()}`);
    if (existsSync(captureDir)) {
      await rename(captureDir, backupDir);
    }
    try {
      await rename(stagingDir, captureDir);
    } catch (swapErr) {
      if (existsSync(backupDir) && !existsSync(captureDir)) {
        await rename(backupDir, captureDir).catch(() => {});
      }
      throw swapErr;
    }
    await rm(backupDir, { recursive: true, force: true }).catch(() => {});

    if (!args.skipInit && args.outRoot === DEFAULT_SPECIMENS_DIR) {
      const storePy = path.join(__dirname, 'specimen_store.py');
      execFileSync('python3', [storePy, 'specimen', 'init', slug, '--url', args.url, '--title', desktop.title || ''], { stdio: 'inherit' });
      try {
        execFileSync('python3', [storePy, 'inbox', 'status', slug, 'captured'], { stdio: 'ignore' });
      } catch {
        // slug may not be in inbox
      }
    }

    console.log(JSON.stringify({ ok: true, slug, captureDir, title: desktop.title, sections: desktop.sections.length, files: Object.keys(manifestFiles) }));
  } catch (err) {
    await rm(stagingDir, { recursive: true, force: true }).catch(() => {});
    if (!args.skipInit && args.outRoot === DEFAULT_SPECIMENS_DIR) {
      try {
        const storePy = path.join(__dirname, 'specimen_store.py');
        execFileSync('python3', [storePy, 'inbox', 'fail', slug, '--reason', String(err?.message || err).slice(0, 240)], { stdio: 'ignore' });
      } catch {
        // not in inbox
      }
    }
    throw err;
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(err => {
    console.error(err);
    process.exit(1);
  });
}
