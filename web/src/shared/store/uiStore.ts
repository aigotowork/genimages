import type { BoardRecord, GroupByMode, GroupRecord, LayoutMode, VisualRole } from '@/shared/api/types';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { create } from 'zustand';

export type WorkbenchId = 'product' | 'visual' | 'library' | 'walkthrough';
export type SettingsSection = 'appearance' | 'preview' | 'provider' | 'defaults' | 'network';
export type DesignDrawerTab = 'product' | 'prd' | 'system' | 'contract';

interface BoardPickerTarget {
  runId: string;
  artifactId: string;
}

export interface VisualRoleTarget {
  runId: string;
  artifactId: string;
  path?: string;
  label?: string;
  group?: string;
  initialRole?: VisualRole;
  width?: number;
  height?: number;
}

export interface OpenDetailOptions {
  returnToViewer?: boolean;
  artifactId?: string | null;
}

export type EntityModalState =
  | { kind: 'group'; mode: 'create' }
  | { kind: 'group'; mode: 'edit'; entity: GroupRecord }
  | { kind: 'board'; mode: 'create' }
  | { kind: 'board'; mode: 'edit'; entity: BoardRecord };

interface UiState {
  workbench: WorkbenchId;
  view: string;
  layoutMode: LayoutMode;
  groupBy: GroupByMode;
  search: string;
  pageLimit: number;
  selectedRunIds: string[];
  detailRunId: string | null;
  detailInitialArtifactId: string | null;
  detailReturnToViewer: boolean;
  compareRunIds: [string, string] | null;
  entityModal: EntityModalState | null;
  boardPickerTarget: BoardPickerTarget | null;
  mobileSidebarOpen: boolean;
  settingsOpen: boolean;
  settingsSection: SettingsSection;
  designDrawerGroup: string | null;
  designDrawerTab: DesignDrawerTab;
  visualRoleTarget: VisualRoleTarget | null;
  cacheBust: number;

  setWorkbench: (workbench: WorkbenchId) => void;
  setView: (view: string) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  setGroupBy: (groupBy: GroupByMode) => void;
  setSearch: (q: string) => void;
  loadMore: () => void;
  toggleSelectRun: (runId: string) => void;
  clearSelectedRuns: () => void;
  openDetail: (runId: string, artifactIdOrOpts?: string | null | OpenDetailOptions) => void;
  closeDetail: () => void;
  openCompare: (ids: [string, string]) => void;
  closeCompare: () => void;
  openEntityModal: (state: EntityModalState) => void;
  closeEntityModal: () => void;
  openBoardPicker: (target: BoardPickerTarget) => void;
  closeBoardPicker: () => void;
  setMobileSidebarOpen: (open: boolean) => void;
  openSettings: (section?: SettingsSection) => void;
  closeSettings: () => void;
  setSettingsSection: (section: SettingsSection) => void;
  openDesignDrawer: (group: string, tab?: DesignDrawerTab) => void;
  closeDesignDrawer: () => void;
  setDesignDrawerTab: (tab: DesignDrawerTab) => void;
  openVisualRoleModal: (target: VisualRoleTarget) => void;
  closeVisualRoleModal: () => void;
  bumpCacheBust: () => void;
}

const bootPrefs = usePrefsStore.getState();

export const useUiStore = create<UiState>((set) => ({
  workbench: 'product',
  view: 'all',
  layoutMode: bootPrefs.defaultLayout,
  groupBy: bootPrefs.defaultGroupBy,
  search: '',
  pageLimit: bootPrefs.pageSize,
  selectedRunIds: [],
  detailRunId: null,
  detailInitialArtifactId: null,
  detailReturnToViewer: false,
  compareRunIds: null,
  entityModal: null,
  boardPickerTarget: null,
  mobileSidebarOpen: false,
  settingsOpen: false,
  settingsSection: 'appearance',
  designDrawerGroup: null,
  designDrawerTab: 'product',
  visualRoleTarget: null,
  cacheBust: 0,

  setWorkbench: (workbench) => {
    if (typeof window !== 'undefined') {
      const url = new URL(window.location.href);
      if (workbench === 'product') url.searchParams.delete('workbench');
      else url.searchParams.set('workbench', workbench);
      if (workbench !== 'visual') url.searchParams.delete('view');
      window.history.replaceState({}, '', url.toString());
    }
    set({
      workbench,
      mobileSidebarOpen: false,
    });
  },

  setView: (view) =>
    set((s) => ({
      workbench: 'visual',
      view,
      pageLimit: usePrefsStore.getState().pageSize,
      selectedRunIds: [],
      mobileSidebarOpen: false,
      layoutMode:
        (view.startsWith('board:') || view === 'style-atlas') && s.layoutMode === 'canvas'
          ? 'grid'
          : s.layoutMode,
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
      view:
        layoutMode === 'canvas' && (s.view.startsWith('board:') || s.view === 'style-atlas') ? 'all' : s.view,
    }));
  },

  setGroupBy: (groupBy) => set({ groupBy }),
  setSearch: (search) => set({ search, pageLimit: usePrefsStore.getState().pageSize }),
  loadMore: () => set((s) => ({ pageLimit: s.pageLimit + usePrefsStore.getState().pageSize })),

  toggleSelectRun: (runId) =>
    set((s) => ({
      selectedRunIds: s.selectedRunIds.includes(runId)
        ? s.selectedRunIds.filter((id) => id !== runId)
        : [...s.selectedRunIds, runId],
    })),
  clearSelectedRuns: () => set({ selectedRunIds: [] }),

  openDetail: (runId, artifactIdOrOpts) => {
    const opts: OpenDetailOptions =
      typeof artifactIdOrOpts === 'string' || artifactIdOrOpts == null
        ? { artifactId: artifactIdOrOpts ?? null }
        : artifactIdOrOpts;
    set({
      detailRunId: runId,
      detailInitialArtifactId: opts.artifactId ?? null,
      detailReturnToViewer: Boolean(opts.returnToViewer),
    });
  },
  closeDetail: () =>
    set({
      detailRunId: null,
      detailInitialArtifactId: null,
      detailReturnToViewer: false,
    }),
  openCompare: (compareRunIds) => set({ compareRunIds }),
  closeCompare: () => set({ compareRunIds: null }),
  openEntityModal: (entityModal) => set({ entityModal }),
  closeEntityModal: () => set({ entityModal: null }),
  openBoardPicker: (boardPickerTarget) => set({ boardPickerTarget }),
  closeBoardPicker: () => set({ boardPickerTarget: null }),
  setMobileSidebarOpen: (mobileSidebarOpen) => set({ mobileSidebarOpen }),
  openSettings: (section) =>
    set((s) => ({
      settingsOpen: true,
      settingsSection: section ?? s.settingsSection,
      mobileSidebarOpen: false,
    })),
  closeSettings: () => set({ settingsOpen: false }),
  setSettingsSection: (settingsSection) => set({ settingsSection }),
  openDesignDrawer: (group, tab) =>
    set((s) => ({
      designDrawerGroup: group,
      designDrawerTab: tab ?? s.designDrawerTab,
      mobileSidebarOpen: false,
    })),
  closeDesignDrawer: () => set({ designDrawerGroup: null }),
  setDesignDrawerTab: (designDrawerTab) => set({ designDrawerTab }),
  openVisualRoleModal: (visualRoleTarget) => set({ visualRoleTarget }),
  closeVisualRoleModal: () => set({ visualRoleTarget: null }),
  bumpCacheBust: () => set((s) => ({ cacheBust: s.cacheBust + 1 })),
}));
