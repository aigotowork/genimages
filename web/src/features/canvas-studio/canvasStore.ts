import type { GenerationMode } from '@/shared/api/types';
import { create } from 'zustand';

export interface SubRefItem {
  node_id: string;
  run_id: string;
  artifact_id: string;
  path: string;
  version: string;
  title: string;
  group: string;
}

interface CanvasState {
  selectedIds: string[];
  subRefs: Record<string, SubRefItem>;
  composerMode: GenerationMode;
  composerModeLocked: boolean;
  openPackId: string | null;

  setSelectedIds: (ids: string[]) => void;
  toggleSelectId: (id: string) => void;
  clearSelection: () => void;
  toggleSubRef: (item: SubRefItem) => void;
  removeSubRef: (nodeId: string) => void;
  clearAllRefs: () => void;
  setComposerMode: (mode: GenerationMode, userLocked?: boolean) => void;
  setOpenPackId: (id: string | null) => void;
}

export const useCanvasStore = create<CanvasState>((set) => ({
  selectedIds: [],
  subRefs: {},
  composerMode: 'app-proto',
  composerModeLocked: false,
  openPackId: null,

  setSelectedIds: (selectedIds) => set({ selectedIds }),

  toggleSelectId: (id) =>
    set((s) => ({
      selectedIds: s.selectedIds.includes(id)
        ? s.selectedIds.filter((item) => item !== id)
        : [...s.selectedIds, id],
    })),

  clearSelection: () => set({ selectedIds: [] }),

  toggleSubRef: (item) =>
    set((s) => {
      const next = { ...s.subRefs };
      if (next[item.node_id]) {
        delete next[item.node_id];
      } else {
        next[item.node_id] = item;
      }
      return { subRefs: next };
    }),

  removeSubRef: (nodeId) =>
    set((s) => {
      if (!(nodeId in s.subRefs)) return s;
      const next = { ...s.subRefs };
      delete next[nodeId];
      return { subRefs: next };
    }),

  clearAllRefs: () => set({ selectedIds: [], subRefs: {} }),

  setComposerMode: (composerMode, userLocked) =>
    set((s) => ({
      composerMode,
      composerModeLocked: userLocked !== undefined ? userLocked : s.composerModeLocked,
    })),

  setOpenPackId: (openPackId) => set({ openPackId }),
}));
