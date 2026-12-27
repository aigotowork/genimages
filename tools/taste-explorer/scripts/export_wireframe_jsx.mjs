#!/usr/bin/env node
/**
 * Semantic Wireframe Blueprint Validator & React JSX Exporter.
 * Usage:
 *   node scripts/export_wireframe_jsx.mjs <blueprint.json> [--out <file.tsx>] [--check]
 *
 * Validates a PageBlueprint JSON against the 12 semantic primitives + internal reference integrity,
 * and exports clean, idiomatic, human- and Agent-readable semantic React JSX.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

export const ALLOWED_PRIMITIVES = new Set([
  // Layout containers
  'StickyBar',
  'SplitStage',
  'StackSection',
  'BentoGrid',
  'ComparisonMatrix',
  'FooterBand',
  // Semantic blocks / interactive primitives
  'ContentBlock',
  'TabBar',
  'CodeStage',
  'MediaShowcase',
  'MetricStrip',
  'Action',
]);

export const ALLOWED_INTENTS = new Set([
  'navigate',
  'switch_tab',
  'copy',
  'open_drawer',
  'scroll_to',
]);

const ALLOWED_TRIGGERS = new Set(['click', 'hover', 'focus', 'scroll', 'submit']);
const ID_PATTERN = /^[a-z0-9][a-z0-9_-]*$/;

const HELP_TEXT = `Usage: node scripts/export_wireframe_jsx.mjs <blueprint.json> [options]

Options:
  --out <file.tsx>   Write generated JSX to file (default: stdout)
  --check            Validate only without printing JSX
  -h, --help         Show this help message
`;

function parseArgs(argv) {
  const out = { input: '', outFile: '', checkOnly: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '-h' || a === '--help') { console.log(HELP_TEXT); process.exit(0); }
    else if (a === '--out') {
      if (i + 1 >= argv.length) { console.error('Missing value for --out'); process.exit(2); }
      out.outFile = argv[++i];
    } else if (a === '--check') {
      out.checkOnly = true;
    } else if (!a.startsWith('-') && !out.input) {
      out.input = a;
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  if (!out.input) {
    console.error(`Blueprint JSON path is required.\n\n${HELP_TEXT}`);
    process.exit(2);
  }
  return out;
}

export function validateBlueprint(bp) {
  const errors = [];
  if (!bp || typeof bp !== 'object') {
    return { valid: false, errors: ['Blueprint must be a JSON object'] };
  }

  if (bp.schema_version !== 1) errors.push(`schema_version must be 1 (got ${JSON.stringify(bp.schema_version)})`);
  for (const req of ['id', 'source_url', 'surface_archetype', 'title', 'layout_summary']) {
    if (typeof bp[req] !== 'string' || !bp[req].trim()) {
      errors.push(`Missing or empty top-level field: ${req}`);
    }
  }
  if (!Array.isArray(bp.navigation_graph)) {
    errors.push('navigation_graph must be an array');
  }
  if (!bp.root || typeof bp.root !== 'object' || !Array.isArray(bp.root.children) || bp.root.children.length === 0) {
    errors.push('root must be an object with non-empty children array');
    return { valid: false, errors };
  }

  const ids = new Set();
  if (typeof bp.root.id === 'string' && bp.root.id) {
    ids.add(bp.root.id);
  } else {
    errors.push('root.id is required');
  }

  const pendingRefs = [];

  const walk = (node, trail) => {
    if (!node || typeof node !== 'object') {
      errors.push(`${trail}: node must be an object`);
      return;
    }
    if (typeof node.id !== 'string' || !ID_PATTERN.test(node.id)) {
      errors.push(`${trail}: invalid or missing id "${node.id}"`);
    } else if (ids.has(node.id)) {
      errors.push(`${trail}: duplicate node id "${node.id}"`);
    } else {
      ids.add(node.id);
    }

    if (!ALLOWED_PRIMITIVES.has(node.type)) {
      errors.push(`${trail} (${node.id || '?'}): disallowed primitive type "${node.type}"`);
    }
    if (typeof node.role !== 'string' || !node.role.trim()) {
      errors.push(`${trail} (${node.id || '?'}): missing role`);
    }
    if (typeof node.label !== 'string' || !node.label.trim()) {
      errors.push(`${trail} (${node.id || '?'}): missing label`);
    }

    if (node.props && typeof node.props === 'object') {
      if (typeof node.props.linkedTo === 'string' && node.props.linkedTo.trim()) {
        pendingRefs.push({
          source: `${node.id}.props.linkedTo`,
          target: node.props.linkedTo.replace(/^#/, ''),
        });
      }
    }

    if (node.interactions !== undefined) {
      if (!Array.isArray(node.interactions)) {
        errors.push(`${trail} (${node.id}): interactions must be an array`);
      } else {
        node.interactions.forEach((ix, idx) => {
          if (!ix || typeof ix !== 'object') {
            errors.push(`${node.id}.interactions[${idx}]: must be an object`);
            return;
          }
          if (!ALLOWED_TRIGGERS.has(ix.trigger)) {
            errors.push(`${node.id}.interactions[${idx}]: invalid trigger "${ix.trigger}"`);
          }
          if (!ALLOWED_INTENTS.has(ix.intent)) {
            errors.push(`${node.id}.interactions[${idx}]: invalid intent "${ix.intent}"`);
          }
          if (typeof ix.target !== 'string' || !ix.target.trim()) {
            errors.push(`${node.id}.interactions[${idx}]: missing target`);
          } else {
            const isInternalRef =
              ix.target.startsWith('#') ||
              (ix.intent !== 'navigate' && !ix.target.startsWith('/') && !/^https?:\/\//i.test(ix.target));
            if (isInternalRef) {
              pendingRefs.push({
                source: `${node.id}.interactions[${idx}].target`,
                target: ix.target.replace(/^#/, ''),
              });
            }
          }
          if (typeof ix.label !== 'string' || !ix.label.trim()) {
            errors.push(`${node.id}.interactions[${idx}]: missing label`);
          }
        });
      }
    }

    if (node.children !== undefined) {
      if (!Array.isArray(node.children)) {
        errors.push(`${trail} (${node.id}): children must be an array`);
      } else {
        node.children.forEach((child, idx) => walk(child, `${trail}/${node.id || idx}[${idx}]`));
      }
    }
  };

  bp.root.children.forEach((child, idx) => walk(child, `root[${idx}]`));

  // Verify navigation_graph references
  if (Array.isArray(bp.navigation_graph)) {
    bp.navigation_graph.forEach((edge, idx) => {
      if (!edge || typeof edge !== 'object') {
        errors.push(`navigation_graph[${idx}]: must be an object`);
        return;
      }
      if (!ALLOWED_INTENTS.has(edge.intent)) {
        errors.push(`navigation_graph[${idx}]: invalid intent "${edge.intent}"`);
      }
      if (typeof edge.from !== 'string' || !ids.has(edge.from.replace(/^#/, ''))) {
        errors.push(`navigation_graph[${idx}].from "${edge.from}" does not reference a valid node id`);
      }
      if (typeof edge.to === 'string' && edge.to.startsWith('#')) {
        pendingRefs.push({
          source: `navigation_graph[${idx}].to`,
          target: edge.to.replace(/^#/, ''),
        });
      }
    });
  }

  for (const ref of pendingRefs) {
    if (!ids.has(ref.target)) {
      errors.push(`Broken internal reference at ${ref.source}: target "${ref.target}" not found in blueprint`);
    }
  }

  return { valid: errors.length === 0, errors, nodeCount: ids.size };
}

function escapeAttr(val) {
  return String(val).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function formatProp(key, val) {
  if (val === undefined || val === null) return null;
  if (typeof val === 'boolean') return val ? key : `${key}={false}`;
  if (typeof val === 'number') return `${key}={${val}}`;
  if (typeof val === 'string') return `${key}="${escapeAttr(val)}"`;
  return `${key}={${JSON.stringify(val)}}`;
}

function renderNodeJsx(node, depth) {
  const indent = '  '.repeat(depth);
  const attrs = [
    formatProp('id', node.id),
    formatProp('role', node.role),
    formatProp('label', node.label),
  ];

  const props = node.props && typeof node.props === 'object' ? node.props : {};
  for (const [k, v] of Object.entries(props)) {
    const formatted = formatProp(k, v);
    if (formatted) attrs.push(formatted);
  }

  const interactions = Array.isArray(node.interactions) ? node.interactions : [];
  if (node.type === 'Action' && interactions.length === 1) {
    const ix = interactions[0];
    attrs.push(formatProp('intent', ix.intent));
    attrs.push(formatProp('target', ix.target));
    if (ix.trigger && ix.trigger !== 'click') {
      attrs.push(formatProp('trigger', ix.trigger));
    }
  } else if (interactions.length > 0) {
    const compact = interactions.map((ix) => ({
      trigger: ix.trigger,
      intent: ix.intent,
      target: ix.target,
      label: ix.label,
    }));
    attrs.push(`interactions={${JSON.stringify(compact)}}`);
  }

  const attrStr = attrs.filter(Boolean).join(' ');
  const children = Array.isArray(node.children) ? node.children : [];

  if (children.length === 0) {
    return `${indent}<${node.type} ${attrStr} />`;
  }

  const childLines = children.map((c) => renderNodeJsx(c, depth + 1)).join('\n');
  return `${indent}<${node.type} ${attrStr}>\n${childLines}\n${indent}</${node.type}>`;
}

export function renderBlueprintJsx(bp) {
  const navLines = (bp.navigation_graph || []).map(
    (e) => ` *   - ${e.from} --[${e.intent}]--> ${e.to} (${e.label})`
  );
  const header = [
    '/**',
    ` * PageBlueprint: ${bp.title} (${bp.id})`,
    ` * Source: ${bp.source_url}`,
    ` * Archetype: ${bp.surface_archetype}`,
    ` * Layout: ${bp.layout_summary}`,
    ' * Navigation Graph:',
    ...(navLines.length ? navLines : [' *   (none)']),
    ' */',
  ].join('\n');

  const body = bp.root.children.map((child) => renderNodeJsx(child, 1)).join('\n');
  return `${header}\n<PageBlueprint id="${escapeAttr(bp.id)}" archetype="${escapeAttr(bp.surface_archetype)}" title="${escapeAttr(bp.title)}">\n${body}\n</PageBlueprint>\n`;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const rawText = await readFile(path.resolve(args.input), 'utf8');
  const bp = JSON.parse(rawText);
  const result = validateBlueprint(bp);

  if (!result.valid) {
    console.error(`Validation failed for ${args.input} (${result.errors.length} error(s)):`);
    for (const err of result.errors) console.error(`  - ${err}`);
    process.exit(1);
  }

  if (args.checkOnly) {
    console.log(JSON.stringify({ ok: true, id: bp.id, nodes: result.nodeCount, errors: 0 }));
    return;
  }

  const jsx = renderBlueprintJsx(bp);
  if (args.outFile) {
    const outPath = path.resolve(args.outFile);
    await mkdir(path.dirname(outPath), { recursive: true });
    await writeFile(outPath, jsx, 'utf8');
    console.log(JSON.stringify({ ok: true, id: bp.id, nodes: result.nodeCount, out: outPath }));
  } else {
    process.stdout.write(jsx);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(`export_wireframe_jsx failed: ${err.message}`);
    process.exit(1);
  });
}
