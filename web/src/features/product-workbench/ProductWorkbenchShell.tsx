import { BriefDecisionSpace } from '@/features/product-workbench/BriefDecisionSpace';
import { CollabInboxDrawer } from '@/features/product-workbench/CollabInboxDrawer';
import { CreateProductModal } from '@/features/product-workbench/CreateProductModal';
import { EvolutionVerifySpace, type StreamSection } from '@/features/product-workbench/EvolutionVerifySpace';
import { LintDrawer } from '@/features/product-workbench/LintDrawer';
import { type MapInspectorTab, ProductMapSpace } from '@/features/product-workbench/ProductMapSpace';
import {
  type PolymorphicMode,
  ScreenPolymorphicStudio,
} from '@/features/product-workbench/ScreenPolymorphicStudio';
import {
  deriveProductVerifyFromSnapshot,
  useProductProjectQuery,
  useProductProjectsQuery,
  useProductVerifyQuery,
} from '@/shared/api/queries';
import type { OverviewResponse } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import {
  Compass,
  GitBranch,
  History,
  Inbox,
  Layers,
  Loader2,
  Plus,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

export type WorkbenchSpace = 'brief' | 'map' | 'stream';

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
  const listQuery = useProductProjectsQuery();
  const products = listQuery.data?.products ?? [];

  const [selectedId, setSelectedId] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(STORAGE_PRODUCT_KEY) ?? '';
    } catch {
      return '';
    }
  });
  const [space, setSpace] = useState<WorkbenchSpace>('brief');
  const [mapInspectorTab, setMapInspectorTab] = useState<MapInspectorTab | null>(null);
  const [mapCausalRef, setMapCausalRef] = useState<string | null>(null);
  const [streamSection, setStreamSection] = useState<StreamSection>('explore');

  const [createOpen, setCreateOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [lintOpen, setLintOpen] = useState(false);
  const [studioTarget, setStudioTarget] = useState<{
    screenId: string;
    mode: PolymorphicMode;
  } | null>(null);

  const activeId = selectedId || products[0]?.id || '';
  const projectQuery = useProductProjectQuery(activeId || null);
  const project = projectQuery.data ?? null;
  const verifyQuery = useProductVerifyQuery(project?.id ?? null);
  const landedProjectRef = useRef<string>('');

  useEffect(() => {
    if (listQuery.isLoading || products.length === 0) return;
    if (!selectedId) {
      setSelectedId(products[0].id);
      return;
    }
    const inList = products.some((p) => p.id === selectedId);
    const matchesLoaded = projectQuery.data?.id === selectedId;
    if (!inList && !matchesLoaded && !projectQuery.isFetching) {
      setSelectedId(products[0].id);
    }
  }, [products, selectedId, listQuery.isLoading, projectQuery.data?.id, projectQuery.isFetching]);

  useEffect(() => {
    if (!selectedId || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_PRODUCT_KEY, selectedId);
    } catch {
      /* ignore */
    }
  }, [selectedId]);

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

  // Smart Progressive Disclosure landing:
  // New 0-image product (<=1 screen and no features/comps) -> 'brief'
  // Mature product with screens -> 'map'
  useEffect(() => {
    if (!project || landedProjectRef.current === project.id) return;
    landedProjectRef.current = project.id;
    setMapInspectorTab(null);
    setMapCausalRef(null);
    setStreamSection('explore');
    const hasComps = project.flow.nodes.some((n) => n.representation_flags?.visual_comp);
    const isColdStart =
      project.flow.nodes.length <= 1 && (project.feature_space?.features.length ?? 0) === 0 && !hasComps;
    setSpace(isColdStart ? 'brief' : 'map');
  }, [project]);

  const groupOptions = useMemo(() => (overview?.groups ?? []).map((g) => g.name), [overview?.groups]);

  const activeIteration = useMemo(() => {
    const list = project?.iterations ?? [];
    if (list.length === 0) return null;
    return list.find((it) => it.iteration_id === project?.active_iteration_id) ?? list[0] ?? null;
  }, [project?.iterations, project?.active_iteration_id]);

  const collabBadgeCount = useMemo(() => {
    if (!project) return 0;
    const pendingProposals = (project.collab?.proposals ?? []).filter((p) => p.status === 'pending').length;
    const openThreads = (project.collab?.threads ?? []).filter((t) => t.status === 'open').length;
    const nextActions = (project.next_actions ?? []).length;
    return pendingProposals + openThreads + nextActions;
  }, [project]);

  const verify = useMemo(() => {
    if (verifyQuery.data) return verifyQuery.data;
    return project ? deriveProductVerifyFromSnapshot(project) : null;
  }, [verifyQuery.data, project]);

  const isEmptyGraph = Boolean(
    project &&
      project.flow.nodes.length <= 1 &&
      (project.feature_space?.features.length ?? 0) === 0 &&
      (project.architecture?.entities.length ?? 0) === 0,
  );

  const gateStatusLabel = useMemo(() => {
    if (isEmptyGraph || !verify) return '待起步';
    if (verify.gate_status === 'blocked') return `${verify.blockers.length} 项阻断`;
    if (verify.gate_status === 'needs_attention') return `${verify.warnings.length} 项待关注`;
    return '已就绪';
  }, [isEmptyGraph, verify]);

  const gateToneCls = useMemo(() => {
    if (isEmptyGraph || !verify) {
      return {
        icon: 'text-[var(--muted)]',
        pill: 'bg-[var(--panel-2)] text-[var(--muted)]',
      };
    }
    if (verify.gate_status === 'blocked') {
      return {
        icon: 'text-[var(--danger)]',
        pill: 'bg-[var(--danger-soft)] text-[var(--danger)]',
      };
    }
    if (verify.gate_status === 'needs_attention') {
      return {
        icon: 'text-[var(--tone-amber-text)]',
        pill: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
      };
    }
    return {
      icon: 'text-[var(--tone-emerald-text)]',
      pill: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
    };
  }, [isEmptyGraph, verify]);

  const handleJumpToTarget = (targetRef: string, fallbackStage?: string) => {
    if (!project) return;
    if (targetRef.startsWith('screen:')) {
      const sid = targetRef.slice(7).split('#')[0];
      const exists = project.flow.nodes.some((n) => n.screen_id === sid);
      if (exists) {
        setStudioTarget({ screenId: sid, mode: 'spec' });
        return;
      }
      setSpace('map');
      return;
    }
    if (targetRef.startsWith('feature:')) {
      setMapInspectorTab('scope');
      setMapCausalRef(targetRef === 'feature:all' ? null : targetRef);
      setSpace('map');
      return;
    }
    if (targetRef.startsWith('topic:')) {
      setStreamSection('explore');
      setSpace('stream');
      return;
    }
    if (
      targetRef.startsWith('entity:') ||
      targetRef.startsWith('journey:') ||
      targetRef.startsWith('rule:')
    ) {
      setMapInspectorTab('domain');
      setMapCausalRef(targetRef.startsWith('entity:') ? targetRef : null);
      setSpace('map');
      return;
    }
    if (targetRef.startsWith('feedback:')) {
      setStreamSection('live');
      setSpace('stream');
      return;
    }
    if (targetRef === 'system') {
      setMapInspectorTab('system');
      setSpace('map');
      return;
    }
    const stageKey = fallbackStage || targetRef;
    if (stageKey === 'explore' || stageKey === 'features') {
      setStreamSection('explore');
      setSpace('stream');
    } else if (stageKey === 'verify' || stageKey === 'stream') {
      setStreamSection('live');
      setSpace('stream');
    } else if (stageKey === 'flow' || stageKey === 'map') {
      setSpace('map');
    } else if (stageKey === 'architecture') {
      setMapInspectorTab('domain');
      setSpace('map');
    } else if (stageKey === 'system') {
      setMapInspectorTab('system');
      setSpace('map');
    } else {
      setSpace('brief');
    }
  };

  const SPACES: Array<{
    id: WorkbenchSpace;
    step: string;
    label: string;
    shortLabel: string;
    icon: typeof Compass;
  }> = [
    { id: 'brief', step: '01', label: '规划与决策', shortLabel: '规划', icon: Compass },
    { id: 'map', step: '02', label: '产品画布', shortLabel: '画布', icon: GitBranch },
    { id: 'stream', step: '03', label: '演进与验闭', shortLabel: '演进', icon: History },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* V6 Single-Row Slim Topbar (<= 56px on desktop, clean wrap on 390px mobile) */}
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-3 py-2 backdrop-blur-sm sm:px-5">
        <h1 className="sr-only">产品设计工作台{project ? ` · ${project.title}` : ''}</h1>
        <div className="mx-auto flex min-h-[36px] max-w-[1560px] flex-wrap items-center justify-between gap-2">
          {/* Left: Product Selector + Create + Compact Active Iteration Pill */}
          <div className="flex min-w-0 items-center gap-1.5">
            <select
              aria-label="选择产品项目"
              value={activeId}
              onChange={(e) => {
                setSelectedId(e.target.value);
                setStudioTarget(null);
              }}
              className="h-8.5 min-w-0 max-w-[180px] cursor-pointer truncate rounded-[9px] border border-[var(--border)] bg-[var(--panel)] py-0 pr-6 pl-2.5 text-[13px] font-bold tracking-tight text-[var(--text)] shadow-[var(--shadow-sm)] outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent)]"
            >
              {products.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>

            <Button
              variant="ghost"
              aria-label="从 0 新建产品"
              onClick={() => setCreateOpen(true)}
              className="min-h-8 flex-none px-2 text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              <span className="hidden sm:inline">新建</span>
            </Button>

            {activeIteration && (
              <button
                type="button"
                onClick={() => setSpace('stream')}
                title={`当前迭代：${activeIteration.title}`}
                className="hidden min-h-7 max-w-[136px] flex-none cursor-pointer items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] xl:inline-flex"
              >
                <Layers className="h-3 w-3 flex-none text-[var(--accent)]" />
                <span className="truncate">{activeIteration.title}</span>
              </button>
            )}
          </div>

          {/* Center: 3-Space Segmented Switcher (zero collision with global nav) */}
          <nav
            aria-label="产品三空间导航"
            className="order-3 flex w-full items-center justify-center rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5 md:order-2 md:w-auto"
          >
            {SPACES.map((sp) => {
              const Icon = sp.icon;
              const active = space === sp.id;
              return (
                <button
                  key={sp.id}
                  type="button"
                  onClick={() => setSpace(sp.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-7.5 flex-1 cursor-pointer items-center justify-center gap-1.5 whitespace-nowrap rounded-[8px] px-3 py-1 text-[12px] font-medium transition-colors md:flex-none ${
                    active
                      ? 'bg-[var(--panel)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--text-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="hidden font-mono text-[10px] lg:inline">{sp.step}</span>
                  <Icon className="h-3.5 w-3.5 flex-none" />
                  <span className="hidden sm:inline">{sp.label}</span>
                  <span className="sm:hidden">{sp.shortLabel}</span>
                </button>
              );
            })}
          </nav>

          {/* Right: Unified Gate Status Badge + Collab Center + Refresh */}
          <div className="order-2 flex min-h-8 w-full flex-none items-center justify-end gap-1 sm:w-auto md:order-3">
            {project && (
              <Button
                variant="ghost"
                aria-label="打开统一验闭门禁与体检报告"
                onClick={() => setLintOpen(true)}
                className="min-h-8 px-2 text-xs"
              >
                <ShieldCheck className={`h-3.5 w-3.5 ${gateToneCls.icon}`} />
                <span
                  className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] font-semibold tabular-nums ${gateToneCls.pill}`}
                >
                  {gateStatusLabel}
                </span>
              </Button>
            )}
            {project && (
              <Button
                variant="ghost"
                aria-label="打开人机协作中心"
                onClick={() => setCollabOpen(true)}
                className="min-h-8 px-2 text-xs"
              >
                <Inbox className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="hidden lg:inline">协作中心</span>
                {collabBadgeCount > 0 && (
                  <span className="rounded-full bg-[var(--accent-soft)] px-1.5 py-0.2 font-mono text-[10px] font-semibold text-[var(--accent)] tabular-nums">
                    {collabBadgeCount}
                  </span>
                )}
              </Button>
            )}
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
                className="min-h-8 px-2 text-xs"
              >
                <RefreshCw className="h-3.5 w-3.5" />
              </Button>
            )}
          </div>
        </div>
      </header>

      {/* Active Space Body */}
      {listQuery.isLoading || (activeId && projectQuery.isLoading && !project) ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          正在加载产品设计空间…
        </div>
      ) : !project ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="m-0 text-sm font-medium text-[var(--text)]">还没有产品设计项目</p>
          <p className="m-0 text-xs text-[var(--muted)]">
            从 0 创建一个产品，先写活文档、在画布勾勒页面流并持续演进。
          </p>
          <Button variant="primary" onClick={() => setCreateOpen(true)} className="min-h-9 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建第一个产品
          </Button>
        </div>
      ) : space === 'map' ? (
        <ProductMapSpace
          project={project}
          initialInspectorTab={mapInspectorTab}
          initialCausalRef={mapCausalRef}
          onOpenScreen={(screenId, initialMode) =>
            setStudioTarget({ screenId, mode: initialMode ?? 'wireframe' })
          }
          onGoExplore={() => {
            setStreamSection('explore');
            setSpace('stream');
          }}
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {space === 'brief' && (
            <BriefDecisionSpace
              project={project}
              onGoSpace={(target, opts) => {
                if (target === 'stream' && opts?.streamSection) {
                  setStreamSection(opts.streamSection);
                }
                setSpace(target);
              }}
              onJumpToTarget={handleJumpToTarget}
              onOpenLint={() => setLintOpen(true)}
            />
          )}
          {space === 'stream' && (
            <EvolutionVerifySpace
              project={project}
              initialSection={streamSection}
              onOpenScreen={(screenId, initialMode) =>
                setStudioTarget({ screenId, mode: initialMode ?? 'spec' })
              }
              onJumpToTarget={handleJumpToTarget}
              onOpenLint={() => setLintOpen(true)}
            />
          )}
        </div>
      )}

      <CreateProductModal
        open={createOpen}
        groupOptions={groupOptions}
        onClose={() => setCreateOpen(false)}
        onCreated={(newId) => {
          setCreateOpen(false);
          landedProjectRef.current = newId;
          setSelectedId(newId);
          setStudioTarget(null);
          setSpace('brief');
        }}
      />

      {project && (
        <LintDrawer
          open={lintOpen}
          project={project}
          onJumpToTarget={handleJumpToTarget}
          onClose={() => setLintOpen(false)}
        />
      )}

      {project && (
        <CollabInboxDrawer
          open={collabOpen}
          project={project}
          activeStage={space}
          onJumpToTarget={handleJumpToTarget}
          onClose={() => setCollabOpen(false)}
        />
      )}

      {project && studioTarget && (
        <ScreenPolymorphicStudio
          project={project}
          screenId={studioTarget.screenId}
          initialMode={studioTarget.mode}
          onSelectScreen={(sid) => setStudioTarget((prev) => (prev ? { ...prev, screenId: sid } : null))}
          onClose={() => setStudioTarget(null)}
        />
      )}
    </div>
  );
}
