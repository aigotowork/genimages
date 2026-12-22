import { BoardView } from '@/features/board-view/BoardView';
import { CanvasStudio } from '@/features/canvas-studio/CanvasStudio';
import { CompareModal } from '@/features/compare/CompareModal';
import { DesignDrawer } from '@/features/design-system/DesignDrawer';
import { VisualRoleModal } from '@/features/design-system/VisualRoleModal';
import { GalleryViewer } from '@/features/gallery-viewer/GalleryViewer';
import { LibraryWorkbenchView } from '@/features/library-workbench/LibraryWorkbenchView';
import { BoardPickerModal } from '@/features/modals/BoardPickerModal';
import { EntityModal } from '@/features/modals/EntityModal';
import {
  type ActiveProductContextInfo,
  ProductWorkbenchShell,
} from '@/features/product-workbench/ProductWorkbenchShell';
import { RunDetailModal } from '@/features/run-detail/RunDetailModal';
import { RunGridView } from '@/features/run-grid/RunGridView';
import { SettingsModal } from '@/features/settings/SettingsModal';
import { WorkbenchRail } from '@/features/shell/WorkbenchRail';
import { Sidebar } from '@/features/sidebar/Sidebar';
import { StyleAtlasView } from '@/features/style-atlas/StyleAtlasView';
import { BatchBar } from '@/features/topbar/BatchBar';
import { Topbar } from '@/features/topbar/Topbar';
import { WalkthroughWorkbenchView } from '@/features/walkthrough-workbench/WalkthroughWorkbenchView';
import { apiFetch } from '@/shared/api/client';
import { queryKeys, useOverviewQuery } from '@/shared/api/queries';
import type { OverviewResponse } from '@/shared/api/types';
import { bindSystemThemeListener } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';
import { ToastViewport } from '@/shared/ui/ToastViewport';
import { useQueryClient } from '@tanstack/react-query';
import { type ComponentType, useCallback, useEffect, useRef, useState } from 'react';

const STORAGE_PRODUCT_ID_KEY = 'genimages:v32:active-product';
const STORAGE_PRODUCT_META_KEY = 'genimages:v7:active-product-context';

const ScopedLibraryWorkbenchView = LibraryWorkbenchView as ComponentType<{
  overview?: OverviewResponse;
  activeProductId?: string;
  activeProductVisualGroup?: string;
}>;

function loadStoredProductContext(): ActiveProductContextInfo {
  if (typeof window === 'undefined') return { id: '', title: '', visualGroup: '' };
  try {
    const raw = window.localStorage.getItem(STORAGE_PRODUCT_META_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ActiveProductContextInfo>;
      if (parsed && typeof parsed.id === 'string') {
        return {
          id: parsed.id,
          title: typeof parsed.title === 'string' ? parsed.title : '',
          visualGroup: typeof parsed.visualGroup === 'string' ? parsed.visualGroup : '',
        };
      }
    }
    const id = window.localStorage.getItem(STORAGE_PRODUCT_ID_KEY) ?? '';
    return { id, title: '', visualGroup: '' };
  } catch {
    return { id: '', title: '', visualGroup: '' };
  }
}

export function App() {
  const qc = useQueryClient();
  const workbench = useUiStore((s) => s.workbench);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const view = useUiStore((s) => s.view);
  const setView = useUiStore((s) => s.setView);
  const layoutMode = useUiStore((s) => s.layoutMode);
  const search = useUiStore((s) => s.search);
  const pageLimit = useUiStore((s) => s.pageLimit);
  const detailRunId = useUiStore((s) => s.detailRunId);
  const compareRunIds = useUiStore((s) => s.compareRunIds);
  const setLayoutMode = useUiStore((s) => s.setLayoutMode);
  const openDetail = useUiStore((s) => s.openDetail);
  const openSettings = useUiStore((s) => s.openSettings);
  const bumpCacheBust = useUiStore((s) => s.bumpCacheBust);
  const showToast = useToastStore((s) => s.showToast);

  const [activeProduct, setActiveProduct] = useState<ActiveProductContextInfo>(() =>
    loadStoredProductContext(),
  );
  const prevWorkbenchRef = useRef(workbench);

  const handleActiveProductChange = useCallback((info: ActiveProductContextInfo) => {
    setActiveProduct((prev) => {
      if (prev.id === info.id && prev.title === info.title && prev.visualGroup === info.visualGroup) {
        return prev;
      }
      try {
        window.localStorage.setItem(STORAGE_PRODUCT_META_KEY, JSON.stringify(info));
      } catch {
        /* ignore */
      }
      return info;
    });
  }, []);

  // When switching from Product workbench -> Visual workbench, auto-scope gallery to active product's visual_group
  useEffect(() => {
    const prev = prevWorkbenchRef.current;
    prevWorkbenchRef.current = workbench;
    if (workbench === 'visual' && prev !== 'visual' && activeProduct.visualGroup) {
      const targetView = `group:${activeProduct.visualGroup}`;
      if (view === 'all' || view.startsWith('group:')) {
        setView(targetView);
      }
    }
  }, [workbench, activeProduct.visualGroup, view, setView]);

  const { data: overview, isLoading } = useOverviewQuery(view, search, pageLimit);
  const lastFingerprintRef = useRef<string>('');

  // Bind system theme listener and Cmd/Ctrl+, shortcut for Settings
  useEffect(() => {
    bindSystemThemeListener();
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === ',') {
        e.preventDefault();
        openSettings();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [openSettings]);

  // Sync initial URL params (?workbench=visual&view=canvas&run=xxx)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const wb = params.get('workbench');
    if (wb === 'product' || wb === 'visual' || wb === 'library' || wb === 'walkthrough') {
      setWorkbench(wb);
    }
    if (params.get('view') === 'canvas') {
      setWorkbench('visual');
      setLayoutMode('canvas');
    }
    const runParam = params.get('run');
    if (runParam) {
      setWorkbench('visual');
      openDetail(runParam);
    }
  }, [setWorkbench, setLayoutMode, openDetail]);

  // Track overview fingerprint
  useEffect(() => {
    if (!overview) return;
    const st = overview.stats;
    lastFingerprintRef.current = `${st.total_runs}:${st.total_artifacts}:${overview.groups.length}:${overview.boards.length}`;
  }, [overview]);

  // Background auto-refresh when new runs arrive from CLI/Agent
  useEffect(() => {
    const timer = setInterval(async () => {
      if (document.hidden || detailRunId || compareRunIds) return;
      try {
        const data = await apiFetch<OverviewResponse>('/api/overview?page=1&limit=1');
        const fp = `${data.stats?.total_runs}:${data.stats?.total_artifacts}:${(data.groups || []).length}:${(data.boards || []).length}`;
        if (lastFingerprintRef.current && fp !== lastFingerprintRef.current) {
          lastFingerprintRef.current = fp;
          qc.invalidateQueries({ queryKey: queryKeys.overviewAll });
          qc.invalidateQueries({ queryKey: queryKeys.canvasAll });
          qc.invalidateQueries({ queryKey: queryKeys.designAll });
        }
      } catch {
        /* ignore transient poll errors */
      }
    }, 12_000);
    return () => clearInterval(timer);
  }, [detailRunId, compareRunIds, qc]);

  const handleRefresh = async () => {
    bumpCacheBust();
    await Promise.all([
      qc.invalidateQueries({ queryKey: queryKeys.overviewAll }),
      qc.invalidateQueries({ queryKey: queryKeys.canvasAll }),
      qc.invalidateQueries({ queryKey: queryKeys.boardsAll }),
      qc.invalidateQueries({ queryKey: queryKeys.catalogWorldsAll }),
      qc.invalidateQueries({ queryKey: queryKeys.designAll }),
      qc.invalidateQueries({ queryKey: queryKeys.referencesAll }),
      qc.invalidateQueries({ queryKey: queryKeys.walkthroughOverview }),
    ]);
    showToast('已刷新');
  };

  const isVisual = workbench === 'visual';
  const isBoardView = isVisual && view.startsWith('board:');
  const isStyleAtlas = isVisual && view === 'style-atlas';
  const isCanvas = isVisual && layoutMode === 'canvas' && !isBoardView && !isStyleAtlas;

  return (
    <div
      className={`flex h-dvh flex-col overflow-hidden md:grid ${
        isVisual ? 'md:grid-cols-[68px_224px_1fr]' : 'md:grid-cols-[68px_1fr]'
      }`}
    >
      <WorkbenchRail
        activeProductTitle={activeProduct.title}
        activeProductVisualGroup={activeProduct.visualGroup}
      />
      {isVisual && <Sidebar overview={overview} activeProductVisualGroup={activeProduct.visualGroup} />}

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isVisual && (
          <Topbar
            overview={overview}
            onRefresh={handleRefresh}
            activeProduct={activeProduct}
            onReturnToProduct={() => setWorkbench('product')}
          />
        )}
        {isVisual && !isCanvas && !isStyleAtlas && <BatchBar overview={overview} />}

        {workbench === 'product' ? (
          <ErrorBoundary label="产品设计工作台">
            <ProductWorkbenchShell
              overview={overview}
              onRefresh={handleRefresh}
              onActiveProductChange={handleActiveProductChange}
            />
          </ErrorBoundary>
        ) : workbench === 'library' ? (
          <ErrorBoundary label="参考与组件工作台">
            <ScopedLibraryWorkbenchView
              overview={overview}
              activeProductId={activeProduct.id}
              activeProductVisualGroup={activeProduct.visualGroup}
            />
          </ErrorBoundary>
        ) : workbench === 'walkthrough' ? (
          <ErrorBoundary label="体验走查工作台">
            <WalkthroughWorkbenchView />
          </ErrorBoundary>
        ) : isCanvas ? (
          <CanvasStudio active={isCanvas} />
        ) : isStyleAtlas ? (
          <ErrorBoundary label="美学图谱">
            <StyleAtlasView />
          </ErrorBoundary>
        ) : isBoardView ? (
          <BoardView boardId={view.slice(6)} />
        ) : (
          <RunGridView overview={overview} isLoading={isLoading} />
        )}
      </main>

      <RunDetailModal groups={overview?.groups ?? []} boards={overview?.boards ?? []} />
      <CompareModal />
      <EntityModal />
      <BoardPickerModal boards={overview?.boards ?? []} />
      <SettingsModal />
      <DesignDrawer />
      <VisualRoleModal groups={overview?.groups ?? []} />
      <GalleryViewer />
      <ConfirmDialog />
      <ToastViewport />
    </div>
  );
}
