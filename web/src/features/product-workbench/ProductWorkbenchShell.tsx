import { useAgentUiStore } from '@/features/agent-hub/agentStore';
import { CollabInboxDrawer } from '@/features/product-workbench/CollabInboxDrawer';
import { CreateProductModal } from '@/features/product-workbench/CreateProductModal';
import { FlowCanvasStage } from '@/features/product-workbench/FlowCanvasStage';
import { LintDrawer } from '@/features/product-workbench/LintDrawer';
import { ProductDecisionsView } from '@/features/product-workbench/ProductDecisionsView';
import { ProductFoundationsView } from '@/features/product-workbench/ProductFoundationsView';
import {
  type PolymorphicMode,
  ScreenPolymorphicStudio,
} from '@/features/product-workbench/ScreenPolymorphicStudio';
import { SliceDeskCanvas } from '@/features/product-workbench/SliceDeskCanvas';
import { SliceInspectorRail } from '@/features/product-workbench/SliceInspectorRail';
import { SliceNavigator } from '@/features/product-workbench/SliceNavigator';
import type { SelectedDeskObject, StudioMode } from '@/features/product-workbench/sliceTypes';
import { getBuildPackDownloadUrl } from '@/shared/api/agentQueries';
import { copyToClipboard } from '@/shared/api/client';
import {
  useCreateProductIterationMutation,
  usePatchProductFlowMutation,
  usePatchProductMetaMutation,
  useProductProjectQuery,
  useProductProjectsQuery,
  useProductVerifyQuery,
} from '@/shared/api/queries';
import type { IterationStatus, OverviewResponse, ScreenRole } from '@/shared/api/types';
import {
  type FoundationsTab,
  buildProductPath,
  isPolymorphicStudioMode,
  parseInspect,
  parseProductRoute,
  serializeInspect,
} from '@/shared/routing/routes';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import {
  Bot,
  Check,
  ChevronDown,
  Download,
  Inbox,
  Layers,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
  X,
} from 'lucide-react';
import { type FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';

const STORAGE_PRODUCT_KEY = 'genimages:v32:active-product';

export interface ActiveProductContextInfo {
  id: string;
  title: string;
  visualGroup: string;
}

export interface ProductWorkbenchShellProps {
  overview?: OverviewResponse;
  onRefresh?: () => void;
  onActiveProductChange?: (info: ActiveProductContextInfo) => void;
}

export function ProductWorkbenchShell({
  overview,
  onRefresh,
  onActiveProductChange,
}: ProductWorkbenchShellProps) {
  const showToast = useToastStore((s) => s.showToast);
  const openAgentDrawer = useAgentUiStore((s) => s.openAgentDrawer);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const listQuery = useProductProjectsQuery();
  const products = listQuery.data?.products ?? [];
  const patchFlow = usePatchProductFlowMutation();
  const patchMeta = usePatchProductMetaMutation();
  const createIteration = useCreateProductIterationMutation();

  const parsedRoute = useMemo(() => parseProductRoute(location.pathname), [location.pathname]);
  const routeProductId = parsedRoute.productId;

  const mode: StudioMode = useMemo(() => {
    if (parsedRoute.subkind === 'slice') return { kind: 'slice', screenId: parsedRoute.screenId };
    if (parsedRoute.subkind === 'flow') return { kind: 'flow' };
    if (parsedRoute.subkind === 'decisions') return { kind: 'decisions' };
    return { kind: 'foundations' };
  }, [parsedRoute]);

  const foundationsTab: FoundationsTab =
    parsedRoute.subkind === 'foundations' ? parsedRoute.foundationsTab : 'brief';

  const selected: SelectedDeskObject | null = useMemo(() => {
    if (mode.kind !== 'slice') return null;
    return parseInspect(searchParams.get('inspect'), mode.screenId);
  }, [mode, searchParams]);

  const drawerParam = searchParams.get('drawer');
  const collabOpen = drawerParam === 'collab';
  const lintOpen = drawerParam === 'lint';

  const studioTarget = useMemo(() => {
    const raw = searchParams.get('studio');
    if (!isPolymorphicStudioMode(raw)) return null;
    const sid = searchParams.get('studioScreen') || (mode.kind === 'slice' ? mode.screenId : '');
    if (!sid) return null;
    return { screenId: sid, mode: raw };
  }, [searchParams, mode]);

  const [createOpen, setCreateOpen] = useState(false);
  const [addScreenOpen, setAddScreenOpen] = useState(false);
  const [newScreenTitle, setNewScreenTitle] = useState('');
  const [newScreenRoute, setNewScreenRoute] = useState('/');
  const [newScreenRole, setNewScreenRole] = useState<ScreenRole>('companion');
  const [linkCopied, setLinkCopied] = useState(false);

  // Iteration switcher & creator popover
  const [iterPopoverOpen, setIterPopoverOpen] = useState(false);
  const [showNewIterForm, setShowNewIterForm] = useState(false);
  const [newIterTitle, setNewIterTitle] = useState('');
  const [newIterStatus, setNewIterStatus] = useState<IterationStatus>('planned');
  const [newIterGoal, setNewIterGoal] = useState('');
  const iterPopoverRef = useRef<HTMLDivElement>(null);

  const activeId = routeProductId || products[0]?.id || '';
  const projectQuery = useProductProjectQuery(activeId || null);
  const project = projectQuery.data ?? null;
  const verifyQuery = useProductVerifyQuery(project?.id ?? null);

  const updateQueryParam = useCallback(
    (updates: Record<string, string | null>, replace = false) => {
      setSearchParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(updates)) {
            if (v == null || v === '') next.delete(k);
            else next.set(k, v);
          }
          return next;
        },
        { replace },
      );
    },
    [setSearchParams],
  );

  const setSelected = useCallback(
    (obj: SelectedDeskObject | null) => {
      updateQueryParam({ inspect: serializeInspect(obj) }, false);
    },
    [updateQueryParam],
  );

  const setCollabOpen = useCallback(
    (open: boolean) => {
      updateQueryParam({ drawer: open ? 'collab' : null }, !open);
    },
    [updateQueryParam],
  );

  const setLintOpen = useCallback(
    (open: boolean) => {
      updateQueryParam({ drawer: open ? 'lint' : null }, !open);
    },
    [updateQueryParam],
  );

  // Redirect /products -> /products/<stored-or-first> once products list loads
  useEffect(() => {
    if (listQuery.isLoading || products.length === 0) return;
    if (!routeProductId) {
      let stored = '';
      try {
        stored = window.localStorage.getItem(STORAGE_PRODUCT_KEY) ?? '';
      } catch {
        /* ignore */
      }
      const target = products.some((p) => p.id === stored) ? stored : products[0].id;
      navigate(buildProductPath(target), { replace: true });
      return;
    }
    const inList = products.some((p) => p.id === routeProductId);
    const matchesLoaded = projectQuery.data?.id === routeProductId;
    if (!inList && !matchesLoaded && !projectQuery.isFetching) {
      navigate(buildProductPath(products[0].id), { replace: true });
    }
  }, [
    products,
    routeProductId,
    listQuery.isLoading,
    projectQuery.data?.id,
    projectQuery.isFetching,
    navigate,
  ]);

  useEffect(() => {
    if (!routeProductId || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_PRODUCT_KEY, routeProductId);
    } catch {
      /* ignore */
    }
  }, [routeProductId]);

  // Broadcast active product context to sibling workbenches (Visual / Library)
  useEffect(() => {
    if (!onActiveProductChange) return;
    if (project) {
      onActiveProductChange({
        id: project.id,
        title: project.title,
        visualGroup: project.visual_group || '',
      });
      return;
    }
    const matchedSummary = products.find((p) => p.id === activeId);
    if (matchedSummary) {
      onActiveProductChange({
        id: matchedSummary.id,
        title: matchedSummary.title,
        visualGroup: matchedSummary.visual_group || '',
      });
    }
  }, [project, products, activeId, onActiveProductChange]);

  // Smart default landing when visiting /products/:productId index route
  useEffect(() => {
    if (!project || parsedRoute.subkind !== 'index' || project.id !== routeProductId) return;
    const nodes = project.flow.nodes;
    const firstWithProto = nodes.find((n) => n.has_prototype || n.prototype_html?.trim())?.screen_id;
    const firstScreenId = firstWithProto || nodes[0]?.screen_id;
    if (firstScreenId) {
      navigate(buildProductPath(project.id, { kind: 'slice', screenId: firstScreenId }), { replace: true });
    } else {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'brief'), { replace: true });
    }
  }, [project, parsedRoute.subkind, routeProductId, navigate]);

  // Recover cleanly if current slice screen was removed
  useEffect(() => {
    if (!project || parsedRoute.subkind !== 'slice' || project.id !== routeProductId) return;
    const exists = project.flow.nodes.some((n) => n.screen_id === parsedRoute.screenId);
    if (!exists) {
      const fallback = project.flow.nodes[0]?.screen_id;
      navigate(
        fallback
          ? buildProductPath(project.id, { kind: 'slice', screenId: fallback })
          : buildProductPath(project.id, { kind: 'foundations' }, 'brief'),
        { replace: true },
      );
    }
  }, [project, parsedRoute, routeProductId, navigate]);

  const groupOptions = useMemo(() => (overview?.groups ?? []).map((g) => g.name), [overview?.groups]);

  const activeIteration = useMemo(() => {
    const list = project?.iterations ?? [];
    if (list.length === 0) return null;
    return list.find((it) => it.iteration_id === project?.active_iteration_id) ?? list[0] ?? null;
  }, [project?.iterations, project?.active_iteration_id]);

  useEffect(() => {
    if (!iterPopoverOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIterPopoverOpen(false);
        setShowNewIterForm(false);
      }
    };
    const onPointerDown = (e: PointerEvent) => {
      if (iterPopoverRef.current && !iterPopoverRef.current.contains(e.target as Node)) {
        setIterPopoverOpen(false);
        setShowNewIterForm(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('pointerdown', onPointerDown, true);
    };
  }, [iterPopoverOpen]);

  const popoverContextKey = `${routeProductId}:${mode.kind}:${mode.kind === 'slice' ? mode.screenId : ''}`;
  useEffect(() => {
    if (popoverContextKey) {
      setIterPopoverOpen(false);
      setShowNewIterForm(false);
    }
  }, [popoverContextKey]);

  useEffect(() => {
    if (!addScreenOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddScreenOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [addScreenOpen]);

  const handleSwitchIteration = async (iterationId: string) => {
    if (!project) return;
    if (project.active_iteration_id === iterationId) {
      setIterPopoverOpen(false);
      return;
    }
    try {
      await patchMeta.mutateAsync({
        projectId: project.id,
        payload: {
          active_iteration_id: iterationId,
        } as unknown as Parameters<typeof patchMeta.mutateAsync>[0]['payload'],
      });
      setIterPopoverOpen(false);
      showToast('已切换当前迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换迭代失败');
    }
  };

  const handleCreateIteration = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !newIterTitle.trim()) {
      showToast('请填写迭代名称');
      return;
    }
    try {
      await createIteration.mutateAsync({
        projectId: project.id,
        payload: {
          title: newIterTitle.trim(),
          status: newIterStatus,
          goal_md: newIterGoal.trim() || undefined,
          set_active: true,
        },
      });
      setNewIterTitle('');
      setNewIterStatus('planned');
      setNewIterGoal('');
      setShowNewIterForm(false);
      setIterPopoverOpen(false);
      showToast('已新建并切换到该迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建迭代失败');
    }
  };

  const collabBadgeCount = useMemo(() => {
    if (!project) return 0;
    const pendingProposals = (project.collab?.proposals ?? []).filter((p) => p.status === 'pending').length;
    const openThreads = (project.collab?.threads ?? []).filter((t) => t.status === 'open').length;
    return pendingProposals + openThreads;
  }, [project]);

  const verifyReport = verifyQuery.data ?? null;
  const lintScore = project?.lint?.score ?? 100;
  const lintErrors = project?.lint?.error_count ?? 0;
  const lintWarnings = project?.lint?.warning_count ?? 0;
  const verifyBlockerCount = verifyReport?.blockers?.length ?? lintErrors;
  const verifyGateStatus =
    verifyReport?.gate_status ??
    (lintErrors > 0 ? 'blocked' : lintWarnings > 0 ? 'needs_attention' : 'ready');

  const lintToneCls = useMemo(() => {
    if (verifyGateStatus === 'blocked' || verifyBlockerCount > 0) {
      return {
        icon: 'text-[var(--danger)]',
        pill: 'bg-[var(--danger-soft)] text-[var(--danger)]',
        label: verifyBlockerCount > 0 ? `${lintScore} · ${verifyBlockerCount}阻断` : `${lintScore} · 阻断`,
      };
    }
    if (verifyGateStatus === 'needs_attention' || lintWarnings > 0) {
      return {
        icon: 'text-[var(--tone-amber-text)]',
        pill: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
        label: String(lintScore),
      };
    }
    return {
      icon: 'text-[var(--tone-emerald-text)]',
      pill: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
      label: String(lintScore),
    };
  }, [verifyGateStatus, verifyBlockerCount, lintScore, lintWarnings]);

  const focusBreadcrumb = useMemo(() => {
    if (!project) return '';
    if (mode.kind === 'flow') return '全产品流图';
    if (mode.kind === 'foundations') return '简报与规范';
    if (mode.kind === 'decisions') return '决策与反馈';
    const idx = project.flow.nodes.findIndex((n) => n.screen_id === mode.screenId);
    const node = idx >= 0 ? project.flow.nodes[idx] : null;
    if (!node) return '切片工作台';
    return `Slice ${String(idx + 1).padStart(2, '0')} · ${node.title}`;
  }, [project, mode]);

  const openStudio = useCallback(
    (screenId: string, initialMode?: PolymorphicMode) => {
      const targetMode = initialMode ?? 'wireframe';
      const updates: Record<string, string | null> = { studio: targetMode };
      if (mode.kind !== 'slice' || mode.screenId !== screenId) {
        updates.studioScreen = screenId;
      } else {
        updates.studioScreen = null;
      }
      updateQueryParam(updates, false);
    },
    [mode, updateQueryParam],
  );

  const handleSelectMode = useCallback(
    (nextMode: StudioMode) => {
      const pid = project?.id || activeId;
      if (!pid) return;
      navigate(buildProductPath(pid, nextMode, foundationsTab));
    },
    [project?.id, activeId, foundationsTab, navigate],
  );

  const handleSelectFoundationsTab = useCallback(
    (tab: FoundationsTab) => {
      const pid = project?.id || activeId;
      if (!pid) return;
      navigate(buildProductPath(pid, { kind: 'foundations' }, tab));
    },
    [project?.id, activeId, navigate],
  );

  const handleCopyShareLink = useCallback(async () => {
    if (typeof window === 'undefined') return;
    await copyToClipboard(window.location.href, '已复制当前页面链接');
    setLinkCopied(true);
    window.setTimeout(() => setLinkCopied(false), 1400);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (project && focusBreadcrumb) {
      document.title = `${focusBreadcrumb} · ${project.title} — genimages Studio`;
    } else if (project) {
      document.title = `${project.title} — genimages Studio`;
    } else {
      document.title = '产品设计工作台 — genimages Studio';
    }
  }, [project, focusBreadcrumb]);

  const handleJumpToTarget = (targetRef: string, fallbackStage?: string) => {
    if (!project) return;
    if (targetRef.startsWith('screen:')) {
      const sid = targetRef.slice(7).split('#')[0];
      const exists = project.flow.nodes.some((n) => n.screen_id === sid);
      if (exists) {
        navigate(buildProductPath(project.id, { kind: 'slice', screenId: sid }));
        return;
      }
      navigate(buildProductPath(project.id, { kind: 'flow' }));
      return;
    }
    if (targetRef.startsWith('topic:') || targetRef.startsWith('feedback:')) {
      navigate(buildProductPath(project.id, { kind: 'decisions' }));
      return;
    }
    if (targetRef.startsWith('feature:')) {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'scope'));
      return;
    }
    if (
      targetRef.startsWith('entity:') ||
      targetRef.startsWith('journey:') ||
      targetRef.startsWith('rule:')
    ) {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'domain'));
      return;
    }
    if (targetRef === 'system') {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'tokens'));
      return;
    }
    if (targetRef === 'concept') {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'brief'));
      return;
    }
    const stageKey = fallbackStage || targetRef;
    if (stageKey === 'explore' || stageKey === 'verify' || stageKey === 'stream') {
      navigate(buildProductPath(project.id, { kind: 'decisions' }));
    } else if (stageKey === 'flow' || stageKey === 'map') {
      navigate(buildProductPath(project.id, { kind: 'flow' }));
    } else {
      navigate(buildProductPath(project.id, { kind: 'foundations' }, 'brief'));
    }
  };

  const handleCreateScreen = async (e: FormEvent) => {
    e.preventDefault();
    if (!project || !newScreenTitle.trim()) {
      showToast('请填写页面标题');
      return;
    }
    const maxX = project.flow.nodes.reduce((acc, n) => Math.max(acc, n.x), -300);
    const prevIds = new Set(project.flow.nodes.map((n) => n.screen_id));
    try {
      const updated = await patchFlow.mutateAsync({
        projectId: project.id,
        payload: {
          add_node: {
            title: newScreenTitle.trim(),
            route: newScreenRoute.trim() || '/',
            role: newScreenRole,
            x: maxX + 360,
            y: 90,
            key_blocks: ['顶部导航', '核心内容区', '主行动按钮'],
          },
        },
      });
      const created = updated?.flow?.nodes?.find((n) => !prevIds.has(n.screen_id));
      setNewScreenTitle('');
      setNewScreenRoute('/');
      setNewScreenRole('companion');
      setAddScreenOpen(false);
      if (created) {
        navigate(buildProductPath(project.id, { kind: 'slice', screenId: created.screen_id }));
      }
      showToast('已新增页面切片');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增页面失败');
    }
  };

  const collabActiveStage = useMemo(() => {
    if (mode.kind === 'foundations') return 'brief' as const;
    if (mode.kind === 'decisions') return 'stream' as const;
    return 'flow' as const;
  }, [mode.kind]);

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* V9 Ultra-Quiet 44px Top Utility Bar */}
      <header className="flex h-10 flex-none items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--panel)]/95 px-2 backdrop-blur-sm sm:h-11 sm:gap-3 sm:px-3">
        <h1 className="sr-only">产品设计工作台{project ? ` · ${project.title}` : ''}</h1>

        {/* Left: Product Switcher + Create + Active Iteration Pill */}
        <div className="flex min-w-0 flex-1 items-center gap-1 sm:flex-initial sm:gap-1.5">
          <select
            aria-label="选择产品项目"
            value={activeId}
            onChange={(e) => {
              const nextId = e.target.value;
              if (nextId) navigate(buildProductPath(nextId));
            }}
            className="h-7.5 min-w-0 max-w-[168px] flex-1 cursor-pointer truncate rounded-lg border border-[var(--border)] bg-[var(--bg)] py-0 pr-5 pl-2 text-[12px] font-semibold tracking-tight text-[var(--text)] outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent)] sm:max-w-[180px] sm:flex-initial sm:pr-6 sm:text-[12.5px]"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title}
              </option>
            ))}
          </select>

          <button
            type="button"
            aria-label="从 0 新建产品"
            title="新建产品项目"
            onClick={() => setCreateOpen(true)}
            className="inline-flex h-7.5 min-h-7 w-7.5 min-w-7 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--bg)] text-[var(--accent)] transition-colors hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]"
          >
            <Plus className="h-4 w-4" />
          </button>

          {project && (
            <div ref={iterPopoverRef} className="relative flex-none sm:min-w-0 sm:shrink">
              <button
                type="button"
                aria-label={
                  activeIteration ? `切换或新建迭代（当前：${activeIteration.title}）` : '切换或新建迭代'
                }
                aria-expanded={iterPopoverOpen}
                aria-haspopup="true"
                onClick={() => setIterPopoverOpen((v) => !v)}
                title={activeIteration ? `当前迭代：${activeIteration.title}` : '新建迭代'}
                className="relative inline-flex h-7.5 min-h-7 w-7.5 cursor-pointer items-center justify-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-0 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text)] sm:w-auto sm:max-w-[164px] sm:gap-1.5 sm:px-2.5 sm:text-[11.5px]"
              >
                <Layers className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
                {activeIteration && (
                  <span className="absolute top-1 right-1 h-1.5 w-1.5 rounded-full bg-[var(--accent)] sm:hidden" />
                )}
                <span className="hidden truncate sm:inline">
                  {activeIteration ? activeIteration.title : '迭代'}
                </span>
                <ChevronDown className="hidden h-3 w-3 flex-none text-[var(--muted)] sm:inline" />
              </button>

              {iterPopoverOpen && (
                <section
                  aria-label="迭代切换与管理"
                  className="absolute top-full left-0 z-[70] mt-1.5 flex w-[min(18rem,calc(100vw-1rem))] flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5 shadow-[var(--shadow-lg)]"
                >
                  <div className="flex items-center justify-between px-1">
                    <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      迭代周期 ({(project.iterations ?? []).length})
                    </span>
                    <button
                      type="button"
                      onClick={() => setShowNewIterForm((v) => !v)}
                      className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    >
                      <Plus className="h-3 w-3" />
                      新建迭代
                    </button>
                  </div>

                  {(project.iterations ?? []).length === 0 ? (
                    <p className="m-0 px-1 py-2 text-[11.5px] text-[var(--muted)]">尚未创建迭代周期。</p>
                  ) : (
                    <div className="flex max-h-56 flex-col gap-0.5 overflow-y-auto">
                      {(project.iterations ?? []).map((it) => {
                        const isActive = activeIteration?.iteration_id === it.iteration_id;
                        const statusCls =
                          it.status === 'active'
                            ? 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                            : it.status === 'shipped'
                              ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                              : 'bg-[var(--panel-2)] text-[var(--muted)]';
                        return (
                          <button
                            key={it.iteration_id}
                            type="button"
                            disabled={patchMeta.isPending}
                            onClick={() => void handleSwitchIteration(it.iteration_id)}
                            className={`flex min-h-8 w-full cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left transition-colors ${
                              isActive
                                ? 'bg-[var(--accent-soft)]/60 text-[var(--text)]'
                                : 'text-[var(--text-2)] hover:bg-[var(--bg)] hover:text-[var(--text)]'
                            }`}
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="flex h-3.5 w-3.5 flex-none items-center justify-center">
                                {isActive && <Check className="h-3.5 w-3.5 text-[var(--accent)]" />}
                              </span>
                              <span className="truncate text-[12px] font-medium">{it.title}</span>
                            </div>
                            <span
                              className={`flex-none rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${statusCls}`}
                            >
                              {it.status}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {showNewIterForm && (
                    <form
                      onSubmit={(e) => void handleCreateIteration(e)}
                      className="flex flex-col gap-2 border-t border-[var(--border)] pt-2.5"
                    >
                      <input
                        required
                        aria-label="迭代名称"
                        value={newIterTitle}
                        onChange={(e) => setNewIterTitle(e.target.value)}
                        placeholder="例如：M2 互动打磨"
                        className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                      <div className="flex items-center gap-2">
                        <select
                          aria-label="迭代状态"
                          value={newIterStatus}
                          onChange={(e) => setNewIterStatus(e.target.value as IterationStatus)}
                          className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                        >
                          <option value="planned">planned</option>
                          <option value="active">active</option>
                          <option value="shipped">shipped</option>
                          <option value="archived">archived</option>
                        </select>
                        <Button
                          type="submit"
                          variant="primary"
                          disabled={createIteration.isPending}
                          className="min-h-8 px-2.5 text-xs"
                        >
                          创建
                        </Button>
                      </div>
                      <input
                        aria-label="迭代目标"
                        value={newIterGoal}
                        onChange={(e) => setNewIterGoal(e.target.value)}
                        placeholder="迭代核心目标（可选）"
                        className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </form>
                  )}
                </section>
              )}
            </div>
          )}
        </div>

        {/* Center: Quiet Focus Breadcrumb */}
        {project && (
          <div className="hidden min-w-0 items-center gap-1.5 truncate text-[12px] md:flex">
            <span className="truncate text-[var(--muted)]">{project.title}</span>
            <span className="text-[var(--border-strong)]">/</span>
            <span className="truncate font-medium text-[var(--text)]">{focusBreadcrumb}</span>
          </div>
        )}

        {/* Right: Compact Lint Score + Collab Inbox + Refresh */}
        <div className="flex flex-none items-center gap-1">
          {project && (
            <Button
              variant="ghost"
              aria-label="派发 OpenCode 专用 Agent"
              title="派发 OpenCode 专用 Agent"
              onClick={() => {
                const activeNode =
                  mode.kind === 'slice'
                    ? project.flow.nodes.find((n) => n.screen_id === mode.screenId)
                    : undefined;
                openAgentDrawer({
                  productId: project.id,
                  productTitle: project.title,
                  screenId: activeNode?.screen_id,
                  screenTitle: activeNode?.title,
                  taskKind: activeNode ? 'design-slice' : 'shape-product',
                });
              }}
              className="h-7.5 min-h-7 gap-1 px-2 text-xs text-[var(--accent)]"
            >
              <Bot className="h-3.5 w-3.5" />
              <span className="hidden sm:inline">Agent</span>
            </Button>
          )}
          {project && (
            <a
              href={getBuildPackDownloadUrl(project.id, mode.kind === 'slice' ? mode.screenId : undefined)}
              download
              aria-label="导出切片工程交付包 (.zip)"
              title="导出 Slice Build Pack (.zip)"
              className="inline-flex h-7.5 w-7.5 min-h-7 min-w-7 items-center justify-center rounded-lg text-[var(--text-2)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
            >
              <Download className="h-3.5 w-3.5" />
            </a>
          )}
          {project && (
            <Button
              variant="ghost"
              aria-label="打开门禁与一致性体检报告"
              title={
                verifyGateStatus === 'blocked'
                  ? `门禁阻断（${verifyBlockerCount} 项阻断）`
                  : verifyGateStatus === 'needs_attention'
                    ? '门禁需关注'
                    : '门禁通过'
              }
              onClick={() => setLintOpen(true)}
              className="h-7.5 min-h-7 px-2 text-xs"
            >
              <ShieldCheck className={`h-3.5 w-3.5 ${lintToneCls.icon}`} />
              <span
                className={`rounded-full px-1.5 py-0.2 font-mono text-[10.5px] font-semibold tabular-nums ${lintToneCls.pill}`}
              >
                {lintToneCls.label}
              </span>
            </Button>
          )}
          {project && (
            <Button
              variant="ghost"
              aria-label="打开人机协作中心"
              onClick={() => setCollabOpen(true)}
              className="h-7.5 min-h-7 px-2 text-xs"
            >
              <Inbox className="h-3.5 w-3.5 text-[var(--accent)]" />
              {collabBadgeCount > 0 && (
                <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.2 font-mono text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                  {collabBadgeCount}
                </span>
              )}
            </Button>
          )}
          <Button
            variant="ghost"
            aria-label="复制当前页面分享链接"
            title="复制当前页面链接"
            onClick={() => void handleCopyShareLink()}
            className="h-7.5 w-7.5 min-h-7 min-w-7 p-0"
          >
            {linkCopied ? (
              <Check className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
            ) : (
              <Link2 className="h-3.5 w-3.5" />
            )}
          </Button>
          {onRefresh && (
            <Button
              variant="ghost"
              aria-label="刷新"
              onClick={() => {
                void listQuery.refetch();
                void projectQuery.refetch();
                void verifyQuery.refetch();
                onRefresh();
              }}
              className="h-7.5 w-7.5 min-h-7 min-w-7 p-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          )}
        </div>
      </header>

      {/* Main V9 Slice Studio Workspace */}
      {listQuery.isLoading || (activeId && projectQuery.isLoading && !project) ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          正在加载切片设计工作台…
        </div>
      ) : !project ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="m-0 text-sm font-medium text-[var(--text)]">还没有产品设计项目</p>
          <p className="m-0 text-xs text-[var(--muted)]">
            从 0 创建一个产品，先写简报、拆垂直切片并直接在画布上交互体验。
          </p>
          <Button variant="primary" onClick={() => setCreateOpen(true)} className="min-h-9 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建第一个产品
          </Button>
        </div>
      ) : (
        <div className="relative flex min-h-0 flex-1 flex-col overflow-hidden md:flex-row">
          <SliceNavigator
            project={project}
            mode={mode}
            onSelectMode={handleSelectMode}
            onAddScreen={() => setAddScreenOpen(true)}
          />

          <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
            {mode.kind === 'slice' && (
              <SliceDeskCanvas
                project={project}
                screenId={mode.screenId}
                selected={selected}
                onSelect={setSelected}
                onSwitchSlice={(sid) => {
                  navigate(buildProductPath(project.id, { kind: 'slice', screenId: sid }));
                }}
                onOpenFullStudio={openStudio}
              />
            )}
            {mode.kind === 'flow' && (
              <FlowCanvasStage
                project={project}
                onOpenScreen={(sid) => {
                  navigate(buildProductPath(project.id, { kind: 'slice', screenId: sid }));
                }}
              />
            )}
            {mode.kind === 'foundations' && (
              <ProductFoundationsView
                project={project}
                activeTab={foundationsTab}
                onSelectTab={handleSelectFoundationsTab}
                onSelectSlice={(sid) => {
                  navigate(buildProductPath(project.id, { kind: 'slice', screenId: sid }));
                }}
                onAddScreen={() => setAddScreenOpen(true)}
              />
            )}
            {mode.kind === 'decisions' && (
              <ProductDecisionsView
                project={project}
                onSelectSlice={(sid) => {
                  navigate(buildProductPath(project.id, { kind: 'slice', screenId: sid }));
                }}
                onOpenLint={() => setLintOpen(true)}
              />
            )}
          </div>

          {mode.kind === 'slice' && selected !== null && (
            <SliceInspectorRail
              project={project}
              selected={selected}
              onClose={() => setSelected(null)}
              onOpenFullStudio={openStudio}
            />
          )}
        </div>
      )}

      {/* Quick Add Screen Modal */}
      {project && addScreenOpen && (
        <dialog
          open
          aria-modal="true"
          aria-label="新增垂直切片页面"
          className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-transparent p-4"
        >
          <button
            type="button"
            aria-label="关闭新增页面弹窗"
            onClick={() => setAddScreenOpen(false)}
            className="fixed inset-0 cursor-default border-0 bg-[#1a1815]/45 backdrop-blur-[2px]"
          />
          <form
            onSubmit={(e) => void handleCreateScreen(e)}
            className="relative z-10 flex w-full max-w-[420px] flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-lg)]"
          >
            <div className="flex items-center justify-between">
              <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">新增页面切片</h2>
              <Button
                type="button"
                variant="ghost"
                aria-label="关闭"
                onClick={() => setAddScreenOpen(false)}
                className="h-7.5 w-7.5 p-0"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
            <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
              页面标题 *
              <input
                required
                value={newScreenTitle}
                onChange={(e) => setNewScreenTitle(e.target.value)}
                placeholder="例如：工作区概览 / 详情页"
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </label>
            <div className="grid grid-cols-2 gap-2.5">
              <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
                路由路径
                <input
                  value={newScreenRoute}
                  onChange={(e) => setNewScreenRoute(e.target.value)}
                  placeholder="/overview"
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
                页面角色
                <select
                  value={newScreenRole}
                  onChange={(e) => setNewScreenRole(e.target.value as ScreenRole)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="anchor">主锚点</option>
                  <option value="companion">伴随页</option>
                  <option value="modal">弹层</option>
                  <option value="edge-state">边界态</option>
                </select>
              </label>
            </div>
            <div className="flex justify-end gap-2 pt-1">
              <Button
                type="button"
                variant="ghost"
                onClick={() => setAddScreenOpen(false)}
                className="min-h-8 px-3 text-xs"
              >
                取消
              </Button>
              <Button
                type="submit"
                variant="primary"
                disabled={patchFlow.isPending}
                className="min-h-8 px-3.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                创建切片
              </Button>
            </div>
          </form>
        </dialog>
      )}

      <CreateProductModal
        open={createOpen}
        groupOptions={groupOptions}
        onClose={() => setCreateOpen(false)}
        onCreated={(newId) => {
          setCreateOpen(false);
          navigate(buildProductPath(newId, { kind: 'foundations' }, 'brief'));
        }}
      />

      {project && (
        <LintDrawer
          open={lintOpen}
          project={project}
          verifyReport={verifyReport}
          onJumpToTarget={handleJumpToTarget}
          onClose={() => setLintOpen(false)}
        />
      )}

      {project && (
        <CollabInboxDrawer
          open={collabOpen}
          project={project}
          activeStage={collabActiveStage}
          onJumpToTarget={handleJumpToTarget}
          onClose={() => setCollabOpen(false)}
        />
      )}

      {project && studioTarget && (
        <ScreenPolymorphicStudio
          project={project}
          screenId={studioTarget.screenId}
          initialMode={studioTarget.mode}
          onSelectScreen={(sid) =>
            updateQueryParam(
              { studioScreen: mode.kind === 'slice' && mode.screenId === sid ? null : sid },
              true,
            )
          }
          onOpenFoundations={() => {
            updateQueryParam({ studio: null, studioScreen: null }, true);
            navigate(buildProductPath(project.id, { kind: 'foundations' }, 'brief'));
          }}
          onClose={() => updateQueryParam({ studio: null, studioScreen: null }, true)}
        />
      )}
    </div>
  );
}
