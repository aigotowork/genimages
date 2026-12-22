import { AgentDispatchDrawer } from '@/features/agent-hub/AgentDispatchDrawer';
import { useAgentUiStore } from '@/features/agent-hub/agentStore';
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
import { CommandPalette } from '@/features/shell/CommandPalette';
import { WorkbenchRail } from '@/features/shell/WorkbenchRail';
import { Sidebar } from '@/features/sidebar/Sidebar';
import { StyleAtlasView } from '@/features/style-atlas/StyleAtlasView';
import { BatchBar } from '@/features/topbar/BatchBar';
import { Topbar } from '@/features/topbar/Topbar';
import { WalkthroughWorkbenchView } from '@/features/walkthrough-workbench/WalkthroughWorkbenchView';
import { useAgentEventStream } from '@/shared/api/agentQueries';
import { apiFetch } from '@/shared/api/client';
import {
  queryKeys,
  useOverviewQuery,
  useProductProjectQuery,
  useProductProjectsQuery,
} from '@/shared/api/queries';
import type { OverviewResponse } from '@/shared/api/types';
import { registerRouterNavigate } from '@/shared/routing/routerBridge';
import { buildProductPath, resolveLegacyRedirect } from '@/shared/routing/routes';
import { bindSystemThemeListener } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { ConfirmDialog } from '@/shared/ui/ConfirmDialog';
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary';
import { ToastViewport } from '@/shared/ui/ToastViewport';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Navigate, Route, Routes, useLocation, useNavigate } from 'react-router';

const STORAGE_PRODUCT_ID_KEY = 'genimages:v32:active-product';
const STORAGE_PRODUCT_META_KEY = 'genimages:v7:active-product-context';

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

function RootRedirect({ activeProductId }: { activeProductId: string }) {
  const location = useLocation();
  const legacy = resolveLegacyRedirect(location.search);
  if (legacy) {
    return <Navigate to={legacy} replace />;
  }
  const target = activeProductId ? buildProductPath(activeProductId) : '/products';
  return <Navigate to={target} replace />;
}

export function App() {
  const qc = useQueryClient();
  const location = useLocation();
  const navigate = useNavigate();

  const workbench = useUiStore((s) => s.workbench);
  const view = useUiStore((s) => s.view);
  const layoutMode = useUiStore((s) => s.layoutMode);
  const search = useUiStore((s) => s.search);
  const pageLimit = useUiStore((s) => s.pageLimit);
  const detailRunId = useUiStore((s) => s.detailRunId);
  const compareRunIds = useUiStore((s) => s.compareRunIds);
  const syncFromLocation = useUiStore((s) => s.syncFromLocation);
  const openSettings = useUiStore((s) => s.openSettings);
  const bumpCacheBust = useUiStore((s) => s.bumpCacheBust);
  const showToast = useToastStore((s) => s.showToast);

  const [activeProduct, setActiveProduct] = useState<ActiveProductContextInfo>(() =>
    loadStoredProductContext(),
  );
  const agentDrawerOpen = useAgentUiStore((s) => s.drawerOpen);
  const agentDrawerContext = useAgentUiStore((s) => s.drawerContext);
  const closeAgentDrawer = useAgentUiStore((s) => s.closeAgentDrawer);
  const openAgentDrawer = useAgentUiStore((s) => s.openAgentDrawer);
  const commandPaletteOpen = useAgentUiStore((s) => s.commandPaletteOpen);
  const setCommandPaletteOpen = useAgentUiStore((s) => s.setCommandPaletteOpen);
  const productsListQuery = useProductProjectsQuery();
  const activeProductQuery = useProductProjectQuery(activeProduct.id || null);
  useAgentEventStream(activeProduct.id || undefined);

  // Register navigate function for store-driven navigation
  useEffect(() => {
    registerRouterNavigate(navigate);
    return () => registerRouterNavigate(null);
  }, [navigate]);

  // URL -> Store single-direction sync on every route change
  useEffect(() => {
    syncFromLocation(location.pathname, location.search);
  }, [location.pathname, location.search, syncFromLocation]);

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

  const visualContent = isCanvas ? (
    <CanvasStudio active={isCanvas} />
  ) : isStyleAtlas ? (
    <ErrorBoundary label="美学图谱">
      <StyleAtlasView />
    </ErrorBoundary>
  ) : isBoardView ? (
    <BoardView boardId={view.slice(6)} />
  ) : (
    <RunGridView overview={overview} isLoading={isLoading} />
  );

  return (
    <div
      className={`flex h-dvh flex-col overflow-hidden md:grid ${
        isVisual ? 'md:grid-cols-[68px_224px_1fr]' : 'md:grid-cols-[68px_1fr]'
      }`}
    >
      <WorkbenchRail
        activeProductId={activeProduct.id}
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
            onReturnToProduct={() =>
              navigate(activeProduct.id ? buildProductPath(activeProduct.id) : '/products')
            }
          />
        )}
        {isVisual && !isCanvas && !isStyleAtlas && <BatchBar overview={overview} />}

        <Routes>
          <Route path="/" element={<RootRedirect activeProductId={activeProduct.id} />} />
          <Route
            path="/products/*"
            element={
              <ErrorBoundary label="产品设计工作台">
                <ProductWorkbenchShell
                  overview={overview}
                  onRefresh={handleRefresh}
                  onActiveProductChange={handleActiveProductChange}
                />
              </ErrorBoundary>
            }
          />
          <Route path="/visual" element={<Navigate to="/visual/runs" replace />} />
          <Route path="/visual/*" element={visualContent} />
          <Route path="/library" element={<Navigate to="/library/references" replace />} />
          <Route
            path="/library/:tab"
            element={
              <ErrorBoundary label="参考与组件工作台">
                <LibraryWorkbenchView
                  overview={overview}
                  activeProductId={activeProduct.id}
                  activeProductTitle={activeProduct.title}
                />
              </ErrorBoundary>
            }
          />
          <Route
            path="/walkthrough"
            element={
              <ErrorBoundary label="体验走查工作台">
                <WalkthroughWorkbenchView />
              </ErrorBoundary>
            }
          />
          <Route
            path="/walkthrough/:projectId"
            element={
              <ErrorBoundary label="体验走查工作台">
                <WalkthroughWorkbenchView />
              </ErrorBoundary>
            }
          />
          <Route path="*" element={<RootRedirect activeProductId={activeProduct.id} />} />
        </Routes>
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
      <AgentDispatchDrawer
        open={agentDrawerOpen}
        onClose={closeAgentDrawer}
        productId={agentDrawerContext.productId || activeProduct.id || undefined}
        productTitle={agentDrawerContext.productTitle || activeProduct.title || undefined}
        screenId={agentDrawerContext.screenId}
        screenTitle={agentDrawerContext.screenTitle}
        initialTaskKind={agentDrawerContext.taskKind}
        initialBriefId={agentDrawerContext.briefId}
        initialNote={agentDrawerContext.note}
      />
      <CommandPalette
        open={commandPaletteOpen}
        onOpenChange={setCommandPaletteOpen}
        products={(productsListQuery.data?.products ?? []).map((p) => ({ id: p.id, title: p.title }))}
        activeProductId={activeProduct.id || undefined}
        screens={(activeProductQuery.data?.flow?.nodes ?? []).map((n) => ({
          screen_id: n.screen_id,
          title: n.title,
        }))}
        onDispatchAgent={(taskKind) =>
          openAgentDrawer({
            productId: activeProduct.id || undefined,
            productTitle: activeProduct.title || undefined,
            taskKind,
          })
        }
      />
      <ToastViewport />
    </div>
  );
}
