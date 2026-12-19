import { create } from 'zustand';
import type { GroupByMode, LayoutMode } from '@/shared/api/types';

interface BoardPickerTarget {
  runId: string;
  artifactId: string;
}

interface UiState {
  view: string;
  layoutMode: LayoutMode;
  groupBy: GroupByMode;
  search: string;
  pageLimit: number;
  selectedRunIds: string[];
  detailRunId: string | null;
  compareRunIds: [string, string] | null;
  entityModalKind: 'group' | 'board' | null;
  boardPickerTarget: BoardPickerTarget | null;
  mobileSidebarOpen: boolean;
  cacheBust: number;

  setView: (view: string) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  setGroupBy: (groupBy: GroupByMode) => void;
  setSearch: (q: string) => void;
  loadMore: () => void;
  toggleSelectRun: (runId: string) => void;
  clearSelectedRuns: () => void;
  openDetail: (runId: string) => void;
  closeDetail: () => void;
  openCompare: (ids: [string, string]) => void;
  closeCompare: () => void;
  openEntityModal: (kind: 'group' | 'board') => void;
  closeEntityModal: () => void;
  openBoardPicker: (target: BoardPickerTarget) => void;
  closeBoardPicker: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  bumpCacheBust: () => void;
}

export const useUiStore = create<UiState>((set) => ({
  view: 'all',
  layoutMode: 'grid',
  groupBy: 'none',
  search: '',
  pageLimit: 60,
  selectedRunIds: [],
  detailRunId: null,
  compareRunIds: null,
  entityModalKind: null,
  boardPickerTarget: null,
  mobileSidebarOpen: false,
  cacheBust: 0,

  setView: (view) =>
    set((s) => ({
      view,
      pageLimit: 60,
      selectedRunIds: [],
      mobileSidebarOpen: false,
      layoutMode: view.startsWith('board:') && s.layoutMode === 'canvas' ? 'grid' : s.layoutMode,
    })),

  setLayoutMode: (layoutMode) => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (layoutMode === 'canvas') url.searchParams.set('view', 'canvas');
      else url.searchParams.delete('view');
      window.history.replaceState({}, '', url.toString());
    }
    set((s) => ({
      layoutMode,
      view: layoutMode === 'canvas' && s.view.startsWith('board:') ? 'all' : s.view,
    }));
  },

  setGroupBy: (groupBy) => set({ groupBy }),
  setSearch: (search) => set({ search, pageLimit: 60 }),
  loadMore: () => set((s) => ({ pageLimit: s.pageLimit + 60 })),

  toggleSelectRun: (runId) =>
    set((s) => ({
      selectedRunIds: s.selectedRunIds.includes(runId)
        ? s.selectedRunIds.filter((id) => id !== runId)
        : [...s.selectedRunIds, runId],
    })),
  clearSelectedRuns: () => set({ selectedRunIds: [] }),

  openDetail: (runId) => set({ detailRunId: runId }),
  closeDetail: () => set({ detailRunId: null }),
  openCompare: (compareRunIds) => set({ compareRunIds }),
  closeCompare: () => set({ compareRunIds: null }),
  openEntityModal: (entityModalKind) => set({ entityModalKind }),
  closeEntityModal: () => set({ entityModalKind: null }),
  openBoardPicker: (boardPickerTarget) => set({ boardPickerTarget }),
  closeBoardPicker: () => set({ boardPickerTarget: null }),
  setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
  bumpCacheBust: () => set((s) => ({ cacheBust: s.cacheBust + 1 })),
}));
