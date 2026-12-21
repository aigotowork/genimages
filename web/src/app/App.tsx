import { BoardView } from '@/features/board-view/BoardView';
import { CanvasStudio } from '@/features/canvas-studio/CanvasStudio';
import { CompareModal } from '@/features/compare/CompareModal';
import { DesignDrawer } from '@/features/design-system/DesignDrawer';
import { VisualRoleModal } from '@/features/design-system/VisualRoleModal';
import { GalleryViewer } from '@/features/gallery-viewer/GalleryViewer';
import { BoardPickerModal } from '@/features/modals/BoardPickerModal';
import { EntityModal } from '@/features/modals/EntityModal';
import { ProductWorkspaceView } from '@/features/product-workspace/ProductWorkspaceView';
import { RunDetailModal } from '@/features/run-detail/RunDetailModal';
import { RunGridView } from '@/features/run-grid/RunGridView';
import { SettingsModal } from '@/features/settings/SettingsModal';
import { Sidebar } from '@/features/sidebar/Sidebar';
import { StyleAtlasView } from '@/features/style-atlas/StyleAtlasView';
import { BatchBar } from '@/features/topbar/BatchBar';
import { Topbar } from '@/features/topbar/Topbar';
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
import { useEffect, useRef } from 'react';

export function App() {
  const qc = useQueryClient();
  const view = useUiStore((s) => s.view);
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

  // Sync initial URL params (?view=canvas&run=xxx)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get('view') === 'canvas') setLayoutMode('canvas');
    const runParam = params.get('run');
    if (runParam) openDetail(runParam);
  }, [setLayoutMode, openDetail]);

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
    ]);
    showToast('已刷新');
  };

  const isBoardView = view.startsWith('board:');
  const isStyleAtlas = view === 'style-atlas';
  const isProductWorkspace = view === 'product-workspace';
  const isCanvas = layoutMode === 'canvas' && !isBoardView && !isStyleAtlas && !isProductWorkspace;

  return (
    <div className="grid h-dvh grid-cols-1 overflow-hidden md:grid-cols-[256px_1fr]">
      <Sidebar overview={overview} />
      <main className="flex h-dvh min-w-0 flex-col overflow-hidden">
        <Topbar overview={overview} onRefresh={handleRefresh} />
        {!isCanvas && !isStyleAtlas && !isProductWorkspace && <BatchBar overview={overview} />}

        {isCanvas ? (
          <CanvasStudio active={isCanvas} />
        ) : isProductWorkspace ? (
          <ErrorBoundary label="产品工作台">
            <ProductWorkspaceView overview={overview} />
          </ErrorBoundary>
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
