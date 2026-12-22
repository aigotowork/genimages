import type { BoardRecord, GroupByMode, GroupRecord, LayoutMode, VisualRole } from '@/shared/api/types';
import { navigateViaRouter } from '@/shared/routing/routerBridge';
import {
  type AtlasTab,
  buildLibraryPath,
  buildVisualPath,
  buildWalkthroughPath,
  detectWorkbenchFromPath,
  parseVisualRoute,
} from '@/shared/routing/routes';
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
  atlasTab: AtlasTab;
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

  syncFromLocation: (pathname: string, search: string) => void;
  setWorkbench: (workbench: WorkbenchId) => void;
  setView: (view: string) => void;
  setLayoutMode: (mode: LayoutMode) => void;
  setAtlasTab: (tab: AtlasTab) => void;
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

function currentUrlWithRun(runId: string | null, artifactId: string | null): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  if (runId) {
    url.searchParams.set('run', runId);
    if (artifactId) url.searchParams.set('artifact', artifactId);
    else url.searchParams.delete('artifact');
  } else {
    url.searchParams.delete('run');
    url.searchParams.delete('artifact');
  }
  return `${url.pathname}${url.search}`;
}

export const useUiStore = create<UiState>((set, get) => ({
  workbench: 'product',
  view: 'all',
  layoutMode: bootPrefs.defaultLayout,
  atlasTab: 'families',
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

  syncFromLocation: (pathname, search) => {
    const wb = detectWorkbenchFromPath(pathname);
    const params = new URLSearchParams(search);
    const urlRunId = params.get('run') || null;
    const urlArtifactId = urlRunId ? params.get('artifact') || null : null;

    if (wb === 'visual') {
      const parsed = parseVisualRoute(pathname, search);
      set((s) => ({
        workbench: 'visual',
        view: parsed.view,
        layoutMode: parsed.layoutMode,
        atlasTab: parsed.atlasTab,
        search: parsed.q,
        pageLimit:
          s.view !== parsed.view || s.search !== parsed.q ? usePrefsStore.getState().pageSize : s.pageLimit,
        selectedRunIds: s.view !== parsed.view ? [] : s.selectedRunIds,
        mobileSidebarOpen: false,
        detailRunId: parsed.runId,
        detailInitialArtifactId: parsed.artifactId,
      }));
      return;
    }

    set((s) => ({
      workbench: wb,
      mobileSidebarOpen: false,
      detailRunId: urlRunId,
      detailInitialArtifactId: urlArtifactId,
      detailReturnToViewer: urlRunId ? s.detailReturnToViewer : false,
    }));
  },

  setWorkbench: (workbench) => {
    set({ workbench, mobileSidebarOpen: false });
    if (workbench === 'product') {
      navigateViaRouter('/products');
    } else if (workbench === 'visual') {
      const s = get();
      navigateViaRouter(buildVisualPath(s.view, s.layoutMode, s.atlasTab, { q: s.search }));
    } else if (workbench === 'library') {
      navigateViaRouter(buildLibraryPath('references'));
    } else if (workbench === 'walkthrough') {
      navigateViaRouter(buildWalkthroughPath());
    }
  },

  setView: (view) => {
    const s = get();
    const nextLayout: LayoutMode =
      (view.startsWith('board:') || view === 'style-atlas') && s.layoutMode === 'canvas'
        ? 'grid'
        : s.layoutMode;
    set({
      workbench: 'visual',
      view,
      pageLimit: usePrefsStore.getState().pageSize,
      selectedRunIds: [],
      mobileSidebarOpen: false,
      layoutMode: nextLayout,
    });
    navigateViaRouter(
      buildVisualPath(view, nextLayout, s.atlasTab, {
        q: view === 'style-atlas' ? '' : s.search,
      }),
    );
  },

  setLayoutMode: (layoutMode) => {
    const s = get();
    const nextView =
      layoutMode === 'canvas' && (s.view.startsWith('board:') || s.view === 'style-atlas') ? 'all' : s.view;
    set({
      workbench: 'visual',
      layoutMode,
      view: nextView,
    });
    navigateViaRouter(buildVisualPath(nextView, layoutMode, s.atlasTab, { q: s.search }));
  },

  setAtlasTab: (atlasTab) => {
    set({ workbench: 'visual', view: 'style-atlas', layoutMode: 'grid', atlasTab });
    navigateViaRouter(buildVisualPath('style-atlas', 'grid', atlasTab));
  },

  setGroupBy: (groupBy) => set({ groupBy }),

  setSearch: (search) => {
    const s = get();
    set({ search, pageLimit: usePrefsStore.getState().pageSize });
    if (s.workbench === 'visual' && s.view !== 'style-atlas') {
      navigateViaRouter(
        buildVisualPath(s.view, s.layoutMode, s.atlasTab, {
          q: search,
          run: s.detailRunId,
          artifact: s.detailInitialArtifactId,
        }),
        { replace: true },
      );
    }
  },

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
    const artifactId = opts.artifactId ?? null;
    set({
      detailRunId: runId,
      detailInitialArtifactId: artifactId,
      detailReturnToViewer: Boolean(opts.returnToViewer),
    });
    const nextUrl = currentUrlWithRun(runId, artifactId);
    if (nextUrl) navigateViaRouter(nextUrl);
  },

  closeDetail: () => {
    set({
      detailRunId: null,
      detailInitialArtifactId: null,
      detailReturnToViewer: false,
    });
    const nextUrl = currentUrlWithRun(null, null);
    if (nextUrl) navigateViaRouter(nextUrl, { replace: true });
  },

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
