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
import { ArrowLeft, Layers, Sparkles } from 'lucide-react';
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
        isVisual ? 'md:grid-cols-[68px_256px_1fr]' : 'md:grid-cols-[68px_1fr]'
      }`}
    >
      <WorkbenchRail
        activeProductTitle={activeProduct.title}
        activeProductVisualGroup={activeProduct.visualGroup}
      />
      {isVisual && <Sidebar overview={overview} />}

      <main className="flex min-h-0 flex-1 flex-col overflow-hidden">
        {isVisual && activeProduct.visualGroup && (
          <div className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--accent-soft)]/35 px-4 py-1.5 text-[11.5px]">
            <div className="flex min-w-0 items-center gap-2">
              <Sparkles className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
              <span className="truncate font-medium text-[var(--text)]">
                产品上下文：{activeProduct.title || activeProduct.id}
              </span>
              <span className="rounded-md bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--accent)]">
                {activeProduct.visualGroup}
              </span>
            </div>
            <div className="flex flex-none items-center gap-1.5">
              {view === `group:${activeProduct.visualGroup}` ? (
                <button
                  type="button"
                  onClick={() => setView('all')}
                  className="inline-flex min-h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Layers className="h-3 w-3" />
                  查看全部项目
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setView(`group:${activeProduct.visualGroup}`)}
                  className="inline-flex min-h-6.5 cursor-pointer items-center gap-1 rounded-full border border-[var(--accent)]/40 bg-[var(--panel)] px-2.5 text-[11px] font-semibold text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                >
                  <Layers className="h-3 w-3" />
                  仅看 {activeProduct.visualGroup}
                </button>
              )}
              <button
                type="button"
                onClick={() => setWorkbench('product')}
                className="inline-flex min-h-6.5 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--muted)] transition-colors hover:bg-[var(--panel)] hover:text-[var(--text)]"
              >
                <ArrowLeft className="h-3 w-3" />
                返回产品设计
              </button>
            </div>
          </div>
        )}
        {isVisual && <Topbar overview={overview} onRefresh={handleRefresh} />}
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
