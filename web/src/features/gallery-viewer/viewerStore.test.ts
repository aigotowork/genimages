import { resolveEffectiveBg, useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { describe, expect, it } from 'vitest';

describe('useViewerStore', () => {
  it('restores the comparison queue after opening a second gallery inside detail', () => {
    const store = useViewerStore.getState();
    const queue = ['A', 'B'].map((title) => ({
      title,
      src: `/${title}.png?v=12_0`,
      thumbSrc: `/${title}.png`,
    }));
    store.open(queue, 1, { source: 'compare' });
    store.toggleZoom();
    store.setBgMode('bg-green');
    store.suspend();
    store.open([queue[0]]);
    store.close();
    store.resume(3);
    expect(useViewerStore.getState()).toMatchObject({
      isOpen: true,
      index: 1,
      zoomed: true,
      bgMode: 'bg-green',
      context: { source: 'compare' },
    });
    expect(useViewerStore.getState().items[1].src).toBe('/B.png?v=12_3');
    store.close();
  });
  it('opens, navigates cyclically, toggles zoom, cycles bg, and syncs review', () => {
    const store = useViewerStore.getState();
    store.open(
      [
        {
          src: '/a.png',
          thumbSrc: '/a.png',
          title: 'A',
          runId: 'r1',
          artifactId: 'a1',
          isTransparent: false,
        },
        { src: '/b.png', thumbSrc: '/b.png', title: 'B', runId: 'r1', artifactId: 'a2', isTransparent: true },
      ],
      0,
    );

    expect(useViewerStore.getState().isOpen).toBe(true);
    expect(useViewerStore.getState().index).toBe(0);
    expect(resolveEffectiveBg(useViewerStore.getState().bgMode, useViewerStore.getState().items[0])).toBe(
      'bg-light',
    );

    useViewerStore.getState().prev();
    expect(useViewerStore.getState().index).toBe(1);
    expect(resolveEffectiveBg(useViewerStore.getState().bgMode, useViewerStore.getState().items[1])).toBe(
      'bg-checker',
    );

    useViewerStore.getState().toggleZoom();
    expect(useViewerStore.getState().zoomed).toBe(true);

    useViewerStore.getState().next();
    expect(useViewerStore.getState().index).toBe(0);
    expect(useViewerStore.getState().zoomed).toBe(false);

    useViewerStore.getState().updateItemReview('r1', 'a1', 'approved');
    expect(useViewerStore.getState().items[0].reviewStatus).toBe('approved');

    useViewerStore.getState().close();
    expect(useViewerStore.getState().isOpen).toBe(false);
  });
});
