import { describe, expect, it } from 'vitest';
import {
  buildLibraryPath,
  buildProductPath,
  buildVisualPath,
  buildWalkthroughPath,
  detectWorkbenchFromPath,
  parseInspect,
  parseProductRoute,
  parseVisualRoute,
  resolveLegacyRedirect,
  serializeInspect,
} from './routes';

describe('Studio canonical URL routing', () => {
  it('builds product workbench paths for every mode', () => {
    expect(buildProductPath('songkeep')).toBe('/products/songkeep');
    expect(buildProductPath('songkeep', { kind: 'slice', screenId: 'for-you-premiere' })).toBe(
      '/products/songkeep/slices/for-you-premiere',
    );
    expect(buildProductPath('songkeep', { kind: 'flow' })).toBe('/products/songkeep/flow');
    expect(buildProductPath('songkeep', { kind: 'foundations' }, 'domain')).toBe(
      '/products/songkeep/foundations/domain',
    );
    expect(buildProductPath('songkeep', { kind: 'decisions' })).toBe('/products/songkeep/decisions');
  });

  it('round-trips visual routes including group names, canvas, boards, atlas, and run modal params', () => {
    const groupUrl = buildVisualPath('group:Gift-Music-4K', 'grid', 'families', {
      q: 'darkroom',
      run: 'run-42',
      artifact: 'art-1',
    });
    expect(groupUrl).toBe('/visual/groups/Gift-Music-4K?q=darkroom&run=run-42&artifact=art-1');
    const [gPath, gSearch] = groupUrl.split('?');
    expect(parseVisualRoute(gPath, `?${gSearch}`)).toEqual({
      view: 'group:Gift-Music-4K',
      layoutMode: 'grid',
      atlasTab: 'families',
      q: 'darkroom',
      runId: 'run-42',
      artifactId: 'art-1',
    });

    const canvasUrl = buildVisualPath('group:My Group 4K', 'canvas');
    expect(canvasUrl).toBe('/visual/groups/My%20Group%204K/canvas');
    expect(parseVisualRoute(canvasUrl, '')).toMatchObject({
      view: 'group:My Group 4K',
      layoutMode: 'canvas',
    });

    const boardUrl = buildVisualPath('board:b-123');
    expect(boardUrl).toBe('/visual/boards/b-123');
    expect(parseVisualRoute(boardUrl, '')).toMatchObject({ view: 'board:b-123', layoutMode: 'grid' });

    const atlasUrl = buildVisualPath('style-atlas', 'grid', 'governance');
    expect(atlasUrl).toBe('/visual/atlas/governance');
    expect(parseVisualRoute(atlasUrl, '')).toMatchObject({
      view: 'style-atlas',
      atlasTab: 'governance',
    });
  });

  it('builds library and walkthrough paths', () => {
    expect(buildLibraryPath('components', { product: 'songkeep', scope: 'product' })).toBe(
      '/library/components?product=songkeep&scope=product',
    );
    expect(buildLibraryPath('references', { pattern: 'flow', kind: 'website' })).toBe(
      '/library/references?pattern=flow&kind=website',
    );
    expect(buildWalkthroughPath()).toBe('/walkthrough');
    expect(buildWalkthroughPath('songkeep')).toBe('/walkthrough/songkeep');
  });

  it('serializes and parses slice inspector objects', () => {
    expect(serializeInspect({ kind: 'breadboard', screenId: 'home' })).toBe('breadboard');
    expect(parseInspect('breadboard', 'home')).toEqual({ kind: 'breadboard', screenId: 'home' });
    expect(serializeInspect({ kind: 'exploration', topicId: 't-1' })).toBe('exploration:t-1');
    expect(parseInspect('exploration:t-1', 'home')).toEqual({ kind: 'exploration', topicId: 't-1' });
    expect(serializeInspect({ kind: 'pin', refId: 'r-9' })).toBe('pin:r-9');
    expect(parseInspect('pin:r-9', 'home')).toEqual({ kind: 'pin', refId: 'r-9' });
    expect(parseInspect('unknown', 'home')).toBeNull();
  });

  it('detects workbench from pathname and resolves legacy query redirects', () => {
    expect(detectWorkbenchFromPath('/products/songkeep/slices/home')).toBe('product');
    expect(detectWorkbenchFromPath('/visual/atlas/worlds')).toBe('visual');
    expect(detectWorkbenchFromPath('/library/components')).toBe('library');
    expect(detectWorkbenchFromPath('/walkthrough/studio')).toBe('walkthrough');

    expect(resolveLegacyRedirect('?workbench=visual')).toBe('/visual/runs');
    expect(resolveLegacyRedirect('?workbench=visual&view=canvas')).toBe('/visual/canvas');
    expect(resolveLegacyRedirect('?run=r-99&artifact=a-1')).toBe('/visual/runs?run=r-99&artifact=a-1');
    expect(resolveLegacyRedirect('?workbench=library')).toBe('/library/references');
    expect(resolveLegacyRedirect('?workbench=walkthrough')).toBe('/walkthrough');
    expect(resolveLegacyRedirect('')).toBeNull();
  });

  it('parses product workbench subpaths cleanly', () => {
    expect(parseProductRoute('/products')).toEqual({ productId: '', subkind: 'index' });
    expect(parseProductRoute('/products/songkeep')).toEqual({ productId: 'songkeep', subkind: 'index' });
    expect(parseProductRoute('/products/songkeep/slices/for-you-premiere')).toEqual({
      productId: 'songkeep',
      subkind: 'slice',
      screenId: 'for-you-premiere',
    });
    expect(parseProductRoute('/products/songkeep/flow')).toEqual({ productId: 'songkeep', subkind: 'flow' });
    expect(parseProductRoute('/products/songkeep/foundations/tokens')).toEqual({
      productId: 'songkeep',
      subkind: 'foundations',
      foundationsTab: 'tokens',
    });
    expect(parseProductRoute('/products/songkeep/foundations')).toEqual({
      productId: 'songkeep',
      subkind: 'foundations',
      foundationsTab: 'brief',
    });
    expect(parseProductRoute('/products/songkeep/decisions')).toEqual({
      productId: 'songkeep',
      subkind: 'decisions',
    });
  });
});
