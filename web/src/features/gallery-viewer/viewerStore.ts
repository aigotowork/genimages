import type { PreviewBg, ReviewStatus, RunManifestDetail, ViewerSlide } from '@/shared/api/types';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { create } from 'zustand';

export const BG_CYCLE: PreviewBg[] = ['bg-dark', 'bg-checker', 'bg-light', 'bg-green'];

export interface ViewerContext {
  source?: 'grid' | 'canvas' | 'pack' | 'detail' | 'board' | 'compare';
  group?: string;
}

interface ViewerSession {
  items: ViewerSlide[];
  index: number;
  zoomed: boolean;
  bgMode: 'auto' | PreviewBg;
  filmstripOpen: boolean;
  context: ViewerContext | null;
}

interface ViewerState extends ViewerSession {
  isOpen: boolean;
  suspended: ViewerSession | null;
  syncRun: (run: RunManifestDetail) => void;
  open: (items: ViewerSlide[], startIndex?: number, context?: ViewerContext) => void;
  close: () => void;
  suspend: () => void;
  resume: (cacheBust?: number) => void;
  goTo: (idx: number) => void;
  next: () => void;
  prev: () => void;
  toggleZoom: () => void;
  setZoomed: (zoomed: boolean) => void;
  setBgMode: (bg: 'auto' | PreviewBg) => void;
  cycleBg: () => void;
  toggleFilmstrip: () => void;
  updateItemReview: (runId: string, artifactId: string, reviewStatus: ReviewStatus) => void;
}

export function resolveEffectiveBg(bgMode: 'auto' | PreviewBg, item?: ViewerSlide): PreviewBg {
  if (bgMode !== 'auto') return bgMode;
  const prefs = usePrefsStore.getState();
  return item?.isTransparent ? prefs.transparentBg : prefs.opaqueBg;
}

function withUpdatedBust(url: string, cacheBust: number): string {
  if (!url) return url;
  try {
    const u = new URL(url, 'http://localhost');
    const curV = u.searchParams.get('v') || '';
    const baseV = curV.includes('_') ? curV.split('_')[0] : curV;
    u.searchParams.set('v', baseV ? `${baseV}_${cacheBust}` : String(cacheBust));
    return `${u.pathname}${u.search}`;
  } catch {
    return url;
  }
}

export const useViewerStore = create<ViewerState>((set, get) => ({
  isOpen: false,
  suspended: null,
  items: [],
  index: 0,
  zoomed: false,
  bgMode: 'auto',
  filmstripOpen: true,
  context: null,

  open: (items, startIndex, context) => {
    const valid = items.filter((it) => Boolean(it?.src));
    if (!valid.length) return;
    const clamped = Math.max(0, Math.min(valid.length - 1, startIndex ?? 0));
    set({
      isOpen: true,
      items: valid,
      index: clamped,
      zoomed: false,
      bgMode: 'auto',
      context: context ?? null,
    });
  },

  close: () => set({ isOpen: false, items: [], zoomed: false, context: null }),

  suspend: () => {
    const { items, index, zoomed, bgMode, filmstripOpen, context } = get();
    set({ isOpen: false, suspended: { items, index, zoomed, bgMode, filmstripOpen, context } });
  },

  resume: (cacheBust) =>
    set(({ suspended }) => {
      if (!suspended) return {};
      const items =
        cacheBust === undefined
          ? suspended.items
          : suspended.items.map((it) => ({
              ...it,
              src: withUpdatedBust(it.src, cacheBust),
              thumbSrc: withUpdatedBust(it.thumbSrc, cacheBust),
            }));
      return { ...suspended, items, isOpen: true, suspended: null };
    }),

  syncRun: (run) =>
    set(({ items, suspended }) => {
      const byId = new Map(run.artifacts.map((a) => [a.id, a]));
      const sync = (slide: ViewerSlide) => {
        const art = slide.runId === run.run_id && slide.artifactId && byId.get(slide.artifactId);
        return art
          ? {
              ...slide,
              runTitle: run.title,
              width: art.width,
              height: art.height,
              reviewStatus: art.review_status,
            }
          : slide;
      };
      return {
        items: items.map(sync),
        suspended: suspended && { ...suspended, items: suspended.items.map(sync) },
      };
    }),

  goTo: (idx) => {
    const n = get().items.length;
    if (!n) return;
    set({ index: ((idx % n) + n) % n, zoomed: false });
  },

  next: () => get().goTo(get().index + 1),
  prev: () => get().goTo(get().index - 1),
  toggleZoom: () => set((s) => ({ zoomed: !s.zoomed })),
  setZoomed: (zoomed) => set((s) => (s.zoomed === zoomed ? s : { zoomed })),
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
