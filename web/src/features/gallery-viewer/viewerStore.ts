import { create } from 'zustand';
import type { PreviewBg, ReviewStatus, ViewerSlide } from '@/shared/api/types';

export const BG_CYCLE: PreviewBg[] = ['bg-dark', 'bg-checker', 'bg-light', 'bg-green'];

interface ViewerState {
  isOpen: boolean;
  items: ViewerSlide[];
  index: number;
  zoomed: boolean;
  bgMode: 'auto' | PreviewBg;
  filmstripOpen: boolean;

  open: (items: ViewerSlide[], startIndex?: number) => void;
  close: () => void;
  goTo: (idx: number) => void;
  next: () => void;
  prev: () => void;
  toggleZoom: () => void;
  setBgMode: (bg: 'auto' | PreviewBg) => void;
  cycleBg: () => void;
  toggleFilmstrip: () => void;
  updateItemReview: (runId: string, artifactId: string, reviewStatus: ReviewStatus) => void;
}

export function resolveEffectiveBg(bgMode: 'auto' | PreviewBg, item?: ViewerSlide): PreviewBg {
  if (bgMode !== 'auto') return bgMode;
  return item?.isTransparent ? 'bg-checker' : 'bg-dark';
}

export const useViewerStore = create<ViewerState>((set, get) => ({
  isOpen: false,
  items: [],
  index: 0,
  zoomed: false,
  bgMode: 'auto',
  filmstripOpen: true,

  open: (items, startIndex = 0) => {
    const valid = items.filter((it) => Boolean(it?.src));
    if (!valid.length) return;
    const clamped = Math.max(0, Math.min(valid.length - 1, startIndex));
    set({ isOpen: true, items: valid, index: clamped, zoomed: false, bgMode: 'auto' });
  },

  close: () => set({ isOpen: false, zoomed: false }),

  goTo: (idx) => {
    const n = get().items.length;
    if (!n) return;
    set({ index: ((idx % n) + n) % n, zoomed: false });
  },

  next: () => get().goTo(get().index + 1),
  prev: () => get().goTo(get().index - 1),
  toggleZoom: () => set((s) => ({ zoomed: !s.zoomed })),
  setBgMode: (bgMode) => set({ bgMode }),

  cycleBg: () => {
    const { bgMode, items, index } = get();
    const cur = resolveEffectiveBg(bgMode, items[index]);
    const nextBg = BG_CYCLE[(BG_CYCLE.indexOf(cur) + 1) % BG_CYCLE.length];
    set({ bgMode: nextBg });
  },

  toggleFilmstrip: () => set((s) => ({ filmstripOpen: !s.filmstripOpen })),

  updateItemReview: (runId, artifactId, reviewStatus) =>
    set((s) => ({
      items: s.items.map((it) =>
        it.runId === runId && it.artifactId === artifactId ? { ...it, reviewStatus } : it,
      ),
    })),
}));
