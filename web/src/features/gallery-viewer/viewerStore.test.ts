import { describe, expect, it } from 'vitest';
import { resolveEffectiveBg, useViewerStore } from '@/features/gallery-viewer/viewerStore';

describe('useViewerStore', () => {
  it('opens, navigates cyclically, toggles zoom, cycles bg, and syncs review', () => {
    const store = useViewerStore.getState();
    store.open(
      [
        { src: '/a.png', thumbSrc: '/a.png', title: 'A', runId: 'r1', artifactId: 'a1', isTransparent: false },
        { src: '/b.png', thumbSrc: '/b.png', title: 'B', runId: 'r1', artifactId: 'a2', isTransparent: true },
      ],
      0,
    );

    expect(useViewerStore.getState().isOpen).toBe(true);
    expect(useViewerStore.getState().index).toBe(0);
    expect(resolveEffectiveBg(useViewerStore.getState().bgMode, useViewerStore.getState().items[0])).toBe('bg-dark');

    useViewerStore.getState().prev();
    expect(useViewerStore.getState().index).toBe(1);
    expect(resolveEffectiveBg(useViewerStore.getState().bgMode, useViewerStore.getState().items[1])).toBe('bg-checker');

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
