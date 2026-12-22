import type { SelectedDeskObject, StudioMode } from '@/features/product-workbench/sliceTypes';
import type { LayoutMode } from '@/shared/api/types';
import type { WorkbenchId } from '@/shared/store/uiStore';

export type FoundationsTab = 'brief' | 'scope' | 'domain' | 'tokens';
export type AtlasTab = 'families' | 'worlds' | 'coverage' | 'governance';
export type LibraryTab = 'references' | 'components';
export type PolymorphicStudioMode = 'spec' | 'wireframe' | 'comp' | 'live' | 'audit';
export type ProductDrawerKind = 'collab' | 'lint';

export const FOUNDATIONS_TABS: readonly FoundationsTab[] = ['brief', 'scope', 'domain', 'tokens'];
export const ATLAS_TABS: readonly AtlasTab[] = ['families', 'worlds', 'coverage', 'governance'];
export const LIBRARY_TABS: readonly LibraryTab[] = ['references', 'components'];
export const STUDIO_MODES: readonly PolymorphicStudioMode[] = ['spec', 'wireframe', 'comp', 'live', 'audit'];

export function isFoundationsTab(v?: string | null): v is FoundationsTab {
  return Boolean(v && (FOUNDATIONS_TABS as readonly string[]).includes(v));
}

export function isAtlasTab(v?: string | null): v is AtlasTab {
  return Boolean(v && (ATLAS_TABS as readonly string[]).includes(v));
}

export function isLibraryTab(v?: string | null): v is LibraryTab {
  return Boolean(v && (LIBRARY_TABS as readonly string[]).includes(v));
}

export function isPolymorphicStudioMode(v?: string | null): v is PolymorphicStudioMode {
  return Boolean(v && (STUDIO_MODES as readonly string[]).includes(v));
}

export function safeDecodeSegment(raw?: string): string {
  if (!raw) return '';
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

export function buildProductPath(
  productId: string,
  mode?: StudioMode,
  foundationsTab: FoundationsTab = 'brief',
): string {
  const pid = encodeURIComponent(productId);
  if (!mode) return `/products/${pid}`;
  if (mode.kind === 'slice') {
    return `/products/${pid}/slices/${encodeURIComponent(mode.screenId)}`;
  }
  if (mode.kind === 'flow') return `/products/${pid}/flow`;
  if (mode.kind === 'decisions') return `/products/${pid}/decisions`;
  return `/products/${pid}/foundations/${foundationsTab}`;
}

export interface VisualUrlOptions {
  q?: string;
  run?: string | null;
  artifact?: string | null;
}

export function buildVisualPath(
  view: string,
  layoutMode: LayoutMode = 'grid',
  atlasTab: AtlasTab = 'families',
  opts?: VisualUrlOptions,
): string {
  let base = '/visual/runs';
  const params = new URLSearchParams();

  if (view === 'style-atlas') {
    base = `/visual/atlas/${atlasTab}`;
  } else if (view.startsWith('board:')) {
    base = `/visual/boards/${encodeURIComponent(view.slice(6))}`;
  } else if (view.startsWith('group:')) {
    const group = encodeURIComponent(view.slice(6));
    base = layoutMode === 'canvas' ? `/visual/groups/${group}/canvas` : `/visual/groups/${group}`;
  } else if (layoutMode === 'canvas') {
    base = '/visual/canvas';
    if (view === 'starred') params.set('filter', 'starred');
    else if (view === 'status:approved') params.set('filter', 'approved');
    else if (view === 'status:pending') params.set('filter', 'pending');
    else if (view === 'archived') params.set('filter', 'archived');
  } else if (view === 'starred') {
    base = '/visual/runs/starred';
  } else if (view === 'status:approved') {
    base = '/visual/runs/approved';
  } else if (view === 'status:pending') {
    base = '/visual/runs/pending';
  } else if (view === 'archived') {
    base = '/visual/runs/archived';
  } else {
    base = '/visual/runs';
  }

  if (opts?.q?.trim()) params.set('q', opts.q.trim());
  if (opts?.run) params.set('run', opts.run);
  if (opts?.run && opts?.artifact) params.set('artifact', opts.artifact);

  const qs = params.toString();
  return qs ? `${base}?${qs}` : base;
}

export interface LibraryUrlOptions {
  product?: string;
  scope?: 'product' | 'all';
  pattern?: string;
  kind?: string;
}

export function buildLibraryPath(tab: LibraryTab = 'references', opts?: LibraryUrlOptions): string {
  const params = new URLSearchParams();
  if (opts?.product) params.set('product', opts.product);
  if (opts?.scope) params.set('scope', opts.scope);
  if (opts?.pattern) params.set('pattern', opts.pattern);
  if (opts?.kind) params.set('kind', opts.kind);
  const qs = params.toString();
  return qs ? `/library/${tab}?${qs}` : `/library/${tab}`;
}

export function buildWalkthroughPath(projectId?: string): string {
  if (!projectId) return '/walkthrough';
  return `/walkthrough/${encodeURIComponent(projectId)}`;
}

export function serializeInspect(selected: SelectedDeskObject | null): string | null {
  if (!selected) return null;
  if (selected.kind === 'breadboard' || selected.kind === 'comp' || selected.kind === 'prototype') {
    return selected.kind;
  }
  if (selected.kind === 'exploration') return `exploration:${selected.topicId}`;
  if (selected.kind === 'pin') return `pin:${selected.refId}`;
  return null;
}

export function parseInspect(raw: string | null, screenId: string): SelectedDeskObject | null {
  if (!raw || !screenId) return null;
  if (raw === 'breadboard' || raw === 'comp' || raw === 'prototype') {
    return { kind: raw, screenId };
  }
  if (raw.startsWith('exploration:')) {
    const topicId = raw.slice('exploration:'.length).trim();
    return topicId ? { kind: 'exploration', topicId } : null;
  }
  if (raw.startsWith('pin:')) {
    const refId = raw.slice('pin:'.length).trim();
    return refId ? { kind: 'pin', refId } : null;
  }
  return null;
}

export interface ParsedVisualRoute {
  view: string;
  layoutMode: LayoutMode;
  atlasTab: AtlasTab;
  q: string;
  runId: string | null;
  artifactId: string | null;
}

function filterSegmentToView(seg: string | undefined): string {
  if (seg === 'starred') return 'starred';
  if (seg === 'approved') return 'status:approved';
  if (seg === 'pending') return 'status:pending';
  if (seg === 'archived') return 'archived';
  return 'all';
}

export function parseVisualRoute(pathname: string, search: string): ParsedVisualRoute {
  const params = new URLSearchParams(search);
  const q = params.get('q') ?? '';
  const runId = params.get('run') || null;
  const artifactId = runId ? params.get('artifact') || null : null;
  const segments = pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);

  // /visual/atlas/:tab
  if (segments[1] === 'atlas') {
    const tab = isAtlasTab(segments[2]) ? segments[2] : 'families';
    return { view: 'style-atlas', layoutMode: 'grid', atlasTab: tab, q, runId, artifactId };
  }

  // /visual/boards/:boardId
  if (segments[1] === 'boards' && segments[2]) {
    return {
      view: `board:${safeDecodeSegment(segments[2])}`,
      layoutMode: 'grid',
      atlasTab: 'families',
      q,
      runId,
      artifactId,
    };
  }

  // /visual/groups/:groupName(/canvas)
  if (segments[1] === 'groups' && segments[2]) {
    const groupName = safeDecodeSegment(segments[2]);
    const isCanvas = segments[3] === 'canvas';
    return {
      view: `group:${groupName}`,
      layoutMode: isCanvas ? 'canvas' : 'grid',
      atlasTab: 'families',
      q,
      runId,
      artifactId,
    };
  }

  // /visual/canvas
  if (segments[1] === 'canvas') {
    const filter = params.get('filter') ?? undefined;
    return {
      view: filterSegmentToView(filter),
      layoutMode: 'canvas',
      atlasTab: 'families',
      q,
      runId,
      artifactId,
    };
  }

  // /visual/runs(/:filter)
  if (segments[1] === 'runs') {
    return {
      view: filterSegmentToView(segments[2]),
      layoutMode: 'grid',
      atlasTab: 'families',
      q,
      runId,
      artifactId,
    };
  }

  return { view: 'all', layoutMode: 'grid', atlasTab: 'families', q, runId, artifactId };
}

export function detectWorkbenchFromPath(pathname: string): WorkbenchId {
  if (pathname === '/visual' || pathname.startsWith('/visual/')) return 'visual';
  if (pathname === '/library' || pathname.startsWith('/library/')) return 'library';
  if (pathname === '/walkthrough' || pathname.startsWith('/walkthrough/')) return 'walkthrough';
  return 'product';
}

export type ParsedProductRoute =
  | { productId: string; subkind: 'index' }
  | { productId: string; subkind: 'slice'; screenId: string }
  | { productId: string; subkind: 'flow' }
  | { productId: string; subkind: 'foundations'; foundationsTab: FoundationsTab }
  | { productId: string; subkind: 'decisions' };

export function parseProductRoute(pathname: string): ParsedProductRoute {
  const segments = pathname
    .replace(/^\/+|\/+$/g, '')
    .split('/')
    .filter(Boolean);
  if (segments[0] !== 'products' || !segments[1]) {
    return { productId: '', subkind: 'index' };
  }
  const productId = safeDecodeSegment(segments[1]);
  const section = segments[2];
  if (section === 'slices' && segments[3]) {
    return { productId, subkind: 'slice', screenId: safeDecodeSegment(segments[3]) };
  }
  if (section === 'flow') {
    return { productId, subkind: 'flow' };
  }
  if (section === 'foundations') {
    const tab = isFoundationsTab(segments[3]) ? segments[3] : 'brief';
    return { productId, subkind: 'foundations', foundationsTab: tab };
  }
  if (section === 'decisions') {
    return { productId, subkind: 'decisions' };
  }
  return { productId, subkind: 'index' };
}

export function resolveLegacyRedirect(search: string): string | null {
  if (!search) return null;
  const params = new URLSearchParams(search);
  const wb = params.get('workbench');
  const view = params.get('view');
  const run = params.get('run');

  if (run) {
    return buildVisualPath('all', view === 'canvas' ? 'canvas' : 'grid', 'families', {
      run,
      artifact: params.get('artifact'),
    });
  }
  if (view === 'canvas') {
    return '/visual/canvas';
  }
  if (wb === 'visual') return '/visual/runs';
  if (wb === 'library') return '/library/references';
  if (wb === 'walkthrough') return '/walkthrough';
  if (wb === 'product') return '/products';
  return null;
}
