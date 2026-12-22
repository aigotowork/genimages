#!/usr/bin/env node
/**
 * Atomic Block Extractor — produces a 5-Layer Multimodal Reference Specimen Packet
 * conforming to patterns/packet-schema.json:
 *   1. packet.json       (intent/boundary + visual anchor + skeleton summary + token summary + transfer guide)
 *   2. desktop-crop.jpg  (1440x900 element crop)
 *   3. mobile-crop.jpg   (390x844 element crop)
 *   4. skeleton.html     (dehydrated semantic HTML + layout hints, stripped of brand noise)
 *   5. tokens.json       (computed typography, colors, spacing, radii, borders, shadows, layout)
 *
 * Also supports --list-sections to scout candidate semantic blocks before slicing.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

const HELP_TEXT = `Usage: node scripts/extract_block.mjs <url> [options]

Scout mode:
  node scripts/extract_block.mjs <url> --list-sections

Extract mode:
  node scripts/extract_block.mjs <url> (--selector <css> | --text <anchor> | --section-index <n>) [options]

Options:
  --list-sections        List top-level semantic sections/blocks with headings, heights, and selectors
  --selector <css>       CSS selector for target block
  --text <anchor>        Case-insensitive heading/text anchor to resolve nearest semantic section
  --section-index <n>    0-based index from --list-sections
  --id <packet-id>       Kebab-case packet ID (default: derived from host + block)
  --lens <lens>          visual | structure | interaction | motion | flow (default: structure)
  --out <dir>            Output directory (default: /tmp/opencode/packets/<id>)
  --timeout <ms>         Navigation timeout in ms (default: 30000)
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
    listSections: false,
    selector: '',
    text: '',
    sectionIndex: null,
    id: '',
    lens: 'structure',
    outDir: '',
    timeout: 30000,
  };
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
    } else if (a === '--list-sections') {
      out.listSections = true;
    } else if (a === '--selector') {
      out.selector = needVal('--selector', i++);
    } else if (a === '--text') {
      out.text = needVal('--text', i++);
    } else if (a === '--section-index') {
      out.sectionIndex = Number(needVal('--section-index', i++));
    } else if (a === '--id') {
      out.id = needVal('--id', i++);
    } else if (a === '--lens') {
      out.lens = needVal('--lens', i++);
    } else if (a === '--out') {
      out.outDir = needVal('--out', i++);
    } else if (a === '--timeout') {
      out.timeout = Number(needVal('--timeout', i++));
    } else if (!a.startsWith('-') && !out.url) {
      out.url = a;
    } else {
      console.error(`Unknown argument: ${a}\n\n${HELP_TEXT}`);
      process.exit(2);
    }
  }
  if (!out.url) {
    console.error(`URL is required.\n\n${HELP_TEXT}`);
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

async function dismissBanners(page) {
  await page.evaluate(() => {
    const rx = /^(accept|agree|got it|ok|dismiss|close|同意|接受|知道了)$/i;
    for (const btn of document.querySelectorAll('button, [role="button"]')) {
      const t = (btn.textContent || '').trim();
      if (t.length <= 20 && rx.test(t)) {
        const box = btn.getBoundingClientRect();
        if (box.width > 20 && box.height > 20 && (box.y > window.innerHeight * 0.6 || box.y < 120)) {
          try { btn.click(); } catch {}
        }
      }
    }
  }).catch(() => {});
}

async function listPageSections(page) {
  return page.evaluate(() => {
    const candidates = Array.from(document.querySelectorAll('main > section, main > div, body > section, section, header, footer'));
    const seen = new Set();
    const results = [];
    for (const el of candidates) {
      if (seen.has(el)) continue;
      const r = el.getBoundingClientRect();
      if (r.width < 300 || r.height < 120) continue;
      const nestedSections = el.querySelectorAll('section').length;
      if (el.tagName === 'DIV' && nestedSections >= 2) continue;
      seen.add(el);
      const heading = el.querySelector('h1, h2, h3');
      const headingText = (heading?.innerText || heading?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 90);
      const idSel = el.id ? `#${CSS.escape(el.id)}` : '';
      const tag = el.tagName.toLowerCase();
      results.push({
        index: results.length,
        tag,
        id: el.id || null,
        selector_hint: idSel || `${tag}:nth-of-type(${Array.from(el.parentElement?.children || []).filter(c => c.tagName === el.tagName).indexOf(el) + 1})`,
        heading: headingText,
        y: Math.round(r.top + window.scrollY),
        width: Math.round(r.width),
        height: Math.round(r.height),
        interactive_count: el.querySelectorAll('a, button, [role="tab"], input, select').length,
      });
    }
    return results.slice(0, 30);
  });
}

async function resolveTargetHandle(page, args) {
  if (args.selector) {
    const loc = page.locator(args.selector).first();
    await loc.waitFor({ state: 'attached', timeout: 8000 });
    return { handle: await loc.elementHandle(), strategy: 'selector', query: args.selector };
  }
  if (args.sectionIndex !== null && !Number.isNaN(args.sectionIndex)) {
    const sections = await listPageSections(page);
    const chosen = sections[args.sectionIndex];
    if (!chosen) throw new Error(`Section index ${args.sectionIndex} out of range (found ${sections.length})`);
    const handle = await page.evaluateHandle((idx) => {
      const candidates = Array.from(document.querySelectorAll('main > section, main > div, body > section, section, header, footer'));
      const seen = new Set();
      const kept = [];
      for (const el of candidates) {
        if (seen.has(el)) continue;
        const r = el.getBoundingClientRect();
        if (r.width < 300 || r.height < 120) continue;
        if (el.tagName === 'DIV' && el.querySelectorAll('section').length >= 2) continue;
        seen.add(el);
        kept.push(el);
      }
      return kept[idx] || null;
    }, args.sectionIndex);
    const el = handle.asElement();
    if (!el) throw new Error(`Could not resolve section index ${args.sectionIndex}`);
    return { handle: el, strategy: 'section_index', query: String(args.sectionIndex) };
  }
  if (args.text) {
    const handle = await page.evaluateHandle((needle) => {
      const norm = (s) => (s || '').replace(/\s+/g, ' ').trim().toLowerCase();
      const lower = norm(needle);
      const compact = lower.replace(/\s+/g, '');
      const headings = Array.from(document.querySelectorAll('h1, h2, h3, h4, [role="heading"], section, article'));
      let hit = headings.find((el) => {
        const t = norm(el.innerText || el.textContent);
        return t.includes(lower) || t.replace(/\s+/g, '').includes(compact);
      });
      if (!hit) return null;
      let cur = hit;
      while (cur && cur.parentElement && cur.tagName !== 'BODY') {
        const tag = cur.tagName;
        const r = cur.getBoundingClientRect();
        if ((tag === 'SECTION' || tag === 'ARTICLE' || tag === 'HEADER' || tag === 'FOOTER') && r.height >= 140) {
          return cur;
        }
        if (tag === 'DIV' && r.width >= 600 && r.height >= 240 && r.height <= 2600 && cur.parentElement.tagName === 'MAIN') {
          return cur;
        }
        cur = cur.parentElement;
      }
      return hit.closest('section, article, main > div') || hit.parentElement || hit;
    }, args.text);
    const el = handle.asElement();
    if (!el) throw new Error(`Could not find semantic block matching text: ${args.text}`);
    return { handle: el, strategy: 'text', query: args.text };
  }
  throw new Error('Specify --list-sections, --selector, --text, or --section-index');
}

async function extractDomAndTokens(page, elementHandle) {
  return page.evaluate((root) => {
    const keepAttrs = new Set(['role', 'aria-label', 'aria-selected', 'aria-expanded', 'type', 'data-state']);
    let nodeCount = 0;
    let maxDepth = 0;
    const layoutPrimitives = new Set();
    const interactiveRoles = new Set();

    function dehydrate(el, depth = 0) {
      if (depth > 8 || nodeCount > 140) return '';
      const tag = el.tagName.toLowerCase();
      if (['script', 'style', 'noscript', 'template', 'path', 'defs', 'clippath'].includes(tag)) return '';
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return '';
      nodeCount++;
      if (depth > maxDepth) maxDepth = depth;

      const attrs = [];
      for (const a of el.attributes) {
        if (keepAttrs.has(a.name)) {
          attrs.push(`${a.name}="${a.value.slice(0, 48).replace(/"/g, '&quot;')}"`);
        }
      }
      if (['grid', 'inline-grid'].includes(cs.display)) {
        layoutPrimitives.add(`grid(${cs.gridTemplateColumns.split(' ').length}c)`);
        attrs.push(`data-layout="grid"`);
      } else if (['flex', 'inline-flex'].includes(cs.display)) {
        layoutPrimitives.add(`flex-${cs.flexDirection}`);
        attrs.push(`data-layout="flex-${cs.flexDirection}"`);
      }
      if (cs.position === 'sticky') {
        layoutPrimitives.add('sticky');
        attrs.push('data-sticky="true"');
      }

      const role = el.getAttribute('role') || (['a', 'button', 'input', 'select', 'textarea'].includes(tag) ? tag : '');
      if (role) interactiveRoles.add(role);

      const indent = '  '.repeat(depth);
      const attrStr = attrs.length ? ' ' + attrs.join(' ') : '';
      if (tag === 'svg') return `${indent}<svg${attrStr} data-icon="true" />`;
      if (tag === 'img' || tag === 'canvas' || tag === 'video') {
        const r = el.getBoundingClientRect();
        return `${indent}<${tag}${attrStr} data-size="${Math.round(r.width)}x${Math.round(r.height)}" />`;
      }

      const children = Array.from(el.children).map((c) => dehydrate(c, depth + 1)).filter(Boolean);
      const directText = Array.from(el.childNodes)
        .filter((n) => n.nodeType === 3)
        .map((n) => n.textContent.replace(/\s+/g, ' ').trim())
        .filter(Boolean)
        .join(' ');

      if (!children.length) {
        const slot = directText ? (directText.length > 44 ? directText.slice(0, 41) + '...' : directText) : '';
        return `${indent}<${tag}${attrStr}>${slot}</${tag}>`;
      }
      return `${indent}<${tag}${attrStr}>\n${children.join('\n')}\n${indent}</${tag}>`;
    }

    const skeletonHtml = dehydrate(root, 0);

    const allEls = [root, ...Array.from(root.querySelectorAll('*')).slice(0, 260)];
    const fontFamilies = new Map();
    const bgColors = new Map();
    const textColors = new Map();
    const borderColors = new Map();
    const radii = new Map();
    const gaps = new Map();
    const shadows = new Set();
    const transitions = new Set();
    const typography = [];

    const bump = (map, val) => {
      if (!val || val === 'none' || val === 'normal' || val === '0px' || val === 'rgba(0, 0, 0, 0)' || val === 'transparent') return;
      map.set(val, (map.get(val) || 0) + 1);
    };

    for (const el of allEls) {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') continue;
      bump(fontFamilies, cs.fontFamily.split(',')[0].replace(/["']/g, '').trim());
      bump(bgColors, cs.backgroundColor);
      bump(textColors, cs.color);
      if (parseFloat(cs.borderTopWidth) > 0) bump(borderColors, `${cs.borderTopWidth} ${cs.borderTopStyle} ${cs.borderTopColor}`);
      bump(radii, cs.borderRadius);
      bump(gaps, cs.gap);
      if (cs.boxShadow && cs.boxShadow !== 'none') shadows.add(cs.boxShadow.slice(0, 120));
      if (cs.transitionDuration && cs.transitionDuration !== '0s') {
        transitions.add(`${cs.transitionProperty} ${cs.transitionDuration} ${cs.transitionTimingFunction}`);
      }
      if (['H1', 'H2', 'H3', 'P', 'BUTTON', 'A', 'CODE', 'PRE'].includes(el.tagName) && typography.length < 18) {
        const sample = (el.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 40);
        if (sample) {
          typography.push({
            tag: el.tagName.toLowerCase(),
            font_family: cs.fontFamily.split(',')[0].replace(/["']/g, '').trim(),
            font_size: cs.fontSize,
            font_weight: cs.fontWeight,
            line_height: cs.lineHeight,
            letter_spacing: cs.letterSpacing,
            color: cs.color,
            sample,
          });
        }
      }
    }

    const topN = (map, n = 6) =>
      Array.from(map.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, n)
        .map(([k]) => k);

    const rootCs = getComputedStyle(root);
    const bodyBg = getComputedStyle(document.body).backgroundColor;
    const rgbMatch = (rootCs.backgroundColor !== 'rgba(0, 0, 0, 0)' ? rootCs.backgroundColor : bodyBg).match(/\d+/g);
    const lum = rgbMatch ? (0.299 * Number(rgbMatch[0]) + 0.587 * Number(rgbMatch[1]) + 0.114 * Number(rgbMatch[2])) : 255;
    const polarity = lum < 110 ? 'dark' : 'light';

    const headingEntry = typography.find((t) => ['h1', 'h2', 'h3'].includes(t.tag));
    const bodyEntry = typography.find((t) => t.tag === 'p') || typography.find((t) => t.tag === 'a');
    const headingEl = root.querySelector('h1, h2, h3');

    return {
      resolved_tag: root.tagName.toLowerCase(),
      heading_text: (headingEl?.textContent || '').replace(/\s+/g, ' ').trim().slice(0, 100),
      skeleton_html: skeletonHtml,
      node_count: nodeCount,
      max_depth: maxDepth,
      layout_primitives: Array.from(layoutPrimitives),
      interactive_roles: Array.from(interactiveRoles),
      tokens: {
        polarity,
        container: {
          display: rootCs.display,
          padding: rootCs.padding,
          gap: rootCs.gap,
          max_width: rootCs.maxWidth,
          background_color: rootCs.backgroundColor,
          border: `${rootCs.borderTopWidth} ${rootCs.borderTopStyle} ${rootCs.borderTopColor}`,
          border_radius: rootCs.borderRadius,
        },
        font_families: topN(fontFamilies, 5),
        surface_colors: topN(bgColors, 6),
        text_colors: topN(textColors, 6),
        borders: topN(borderColors, 5),
        border_radii: topN(radii, 6),
        gaps: topN(gaps, 6),
        shadows: Array.from(shadows).slice(0, 5),
        transitions: Array.from(transitions).slice(0, 8),
        typography_scale: typography,
      },
      summary: {
        polarity,
        container_display: rootCs.display,
        font_families: topN(fontFamilies, 4),
        heading_px: headingEntry ? parseFloat(headingEntry.font_size) : null,
        body_px: bodyEntry ? parseFloat(bodyEntry.font_size) : null,
        surface_colors: topN(bgColors, 4),
        border_radii: topN(radii, 4),
        gaps: topN(gaps, 4),
      },
    };
  }, elementHandle);
}

async function run() {
  const args = parseArgs(process.argv.slice(2));
  const { chromium } = loadPlaywright();
  const browser = await launchBrowser(chromium);

  try {
    const context = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeout });
    await page.waitForTimeout(1800);
    await dismissBanners(page);

    if (args.listSections) {
      const sections = await listPageSections(page);
      console.log(JSON.stringify({ url: args.url, count: sections.length, sections }, null, 2));
      return;
    }

    const { handle, strategy, query } = await resolveTargetHandle(page, args);
    await handle.scrollIntoViewIfNeeded();
    await page.waitForTimeout(600);

    const desktopBox = await handle.boundingBox();
    if (!desktopBox || desktopBox.width < 10 || desktopBox.height < 10) {
      throw new Error('Resolved block has zero or invalid bounding box');
    }

    const extracted = await extractDomAndTokens(page, handle);

    const hostSlug = new URL(args.url).hostname.replace(/^www\./, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
    const blockSlug = (extracted.heading_text || query || 'block')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28) || 'block';
    const packetId = (args.id || `${hostSlug}-${blockSlug}`).replace(/[^a-z0-9-]+/g, '-').replace(/^-+|-+$/g, '');
    const outDir = path.resolve(args.outDir || `/tmp/opencode/packets/${packetId}`);
    await mkdir(outDir, { recursive: true });

    const desktopCropPath = path.join(outDir, 'desktop-crop.jpg');
    // Temporarily hide fixed/sticky chrome outside the target block so crops stay clean
    await page.evaluate((targetEl) => {
      window.__hiddenChrome = [];
      for (const el of document.querySelectorAll('header, nav, [style*="fixed"], [style*="sticky"]')) {
        if (el === targetEl || el.contains(targetEl) || targetEl.contains(el)) continue;
        const cs = getComputedStyle(el);
        if (cs.position === 'fixed' || cs.position === 'sticky') {
          window.__hiddenChrome.push([el, el.style.visibility]);
          el.style.visibility = 'hidden';
        }
      }
    }, handle);
    if (desktopBox.height <= 2200) {
      await handle.screenshot({ path: desktopCropPath, type: 'jpeg', quality: 86 });
    } else {
      await page.screenshot({
        path: desktopCropPath,
        type: 'jpeg',
        quality: 86,
        clip: {
          x: Math.max(0, desktopBox.x),
          y: Math.max(0, desktopBox.y),
          width: Math.min(1440, desktopBox.width),
          height: Math.min(900, desktopBox.height),
        },
      });
    }
    await page.evaluate(() => {
      for (const [el, prev] of window.__hiddenChrome || []) el.style.visibility = prev;
    });

    let mobileCropRel = null;
    let mobileBox = null;
    const mCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 1, isMobile: true });
    const mPage = await mCtx.newPage();
    try {
      await mPage.goto(args.url, { waitUntil: 'domcontentloaded', timeout: args.timeout });
      await mPage.waitForTimeout(1400);
      await dismissBanners(mPage);
      const mRes = await resolveTargetHandle(mPage, args);
      await mRes.handle.scrollIntoViewIfNeeded();
      await mPage.waitForTimeout(400);
      const mb = await mRes.handle.boundingBox();
      if (mb && mb.width >= 10 && mb.height >= 10) {
        mobileBox = { x: Math.round(mb.x), y: Math.round(mb.y), width: Math.round(mb.width), height: Math.round(mb.height) };
        const mPath = path.join(outDir, 'mobile-crop.jpg');
        if (mb.height <= 1800) {
          await mRes.handle.screenshot({ path: mPath, type: 'jpeg', quality: 84 });
        } else {
          await mPage.screenshot({
            path: mPath,
            type: 'jpeg',
            quality: 84,
            clip: { x: 0, y: Math.max(0, mb.y), width: 390, height: Math.min(844, mb.height) },
          });
        }
        mobileCropRel = 'mobile-crop.jpg';
      }
    } catch {
      // mobile crop optional if responsive DOM diverges drastically
    } finally {
      await mCtx.close();
    }

    await writeFile(path.join(outDir, 'skeleton.html'), extracted.skeleton_html + '\n', 'utf8');
    await writeFile(path.join(outDir, 'tokens.json'), JSON.stringify(extracted.tokens, null, 2) + '\n', 'utf8');

    const packet = {
      schema_version: 1,
      id: packetId,
      source_url: args.url,
      captured_at: new Date().toISOString().replace(/\.\d{3}Z$/, 'Z'),
      locator: {
        strategy,
        query,
        resolved_tag: extracted.resolved_tag,
        heading_text: extracted.heading_text,
      },
      intent_and_boundary: {
        focus_lens: args.lens,
        serves_archetypes: ['product-launch-site'],
        why_it_works: '[TODO: 3 句话说明该模块解决了什么认知/视觉问题]',
        tradeoffs: '[TODO: 说明它为了这个效果主动牺牲了什么]',
        do_not_copy: [
          '禁止直接照搬原品牌名称、业务文案与专属插画/3D资产',
          '禁止脱离目标产品的明暗极性与色板契约硬套原站颜色',
        ],
      },
      visual_anchor: {
        desktop_crop: 'desktop-crop.jpg',
        mobile_crop: mobileCropRel,
        desktop_bbox: {
          x: Math.round(desktopBox.x),
          y: Math.round(desktopBox.y),
          width: Math.round(desktopBox.width),
          height: Math.round(desktopBox.height),
        },
        mobile_bbox: mobileBox,
        states: [],
      },
      structure_skeleton: {
        skeleton_file: 'skeleton.html',
        node_count: extracted.node_count,
        max_depth: extracted.max_depth,
        layout_primitives: extracted.layout_primitives,
        interactive_roles: extracted.interactive_roles,
      },
      style_and_tokens: {
        tokens_file: 'tokens.json',
        summary: extracted.summary,
      },
      transfer_guide: {
        adaptation_rules: [
          '保留 skeleton.html 中的网格/分栏拓扑与主次信息密度比例',
          '将 tokens.json 中的表面色、强调色映射到目标项目的 DesignSystemSpec',
        ],
        motion_spec_ref: null,
      },
    };

    const packetPath = path.join(outDir, 'packet.json');
    await writeFile(packetPath, JSON.stringify(packet, null, 2) + '\n', 'utf8');
    console.log(JSON.stringify({ ok: true, id: packetId, out_dir: outDir, packet_path: packetPath, summary: packet.style_and_tokens.summary }, null, 2));
  } finally {
    await browser.close();
  }
}

run().catch((err) => {
  console.error(`extract_block failed: ${err.message}`);
  process.exit(1);
});
