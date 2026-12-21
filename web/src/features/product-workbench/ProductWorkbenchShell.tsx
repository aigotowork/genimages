import { CollabInboxDrawer } from '@/features/product-workbench/CollabInboxDrawer';
import { ConceptMoodboardStage } from '@/features/product-workbench/ConceptMoodboardStage';
import { CreateProductModal } from '@/features/product-workbench/CreateProductModal';
import { FlowCanvasStage } from '@/features/product-workbench/FlowCanvasStage';
import { LiveAuditStage } from '@/features/product-workbench/LiveAuditStage';
import {
  type PolymorphicMode,
  ScreenPolymorphicStudio,
} from '@/features/product-workbench/ScreenPolymorphicStudio';
import { SystemComponentsStage } from '@/features/product-workbench/SystemComponentsStage';
import { useProductProjectQuery, useProductProjectsQuery } from '@/shared/api/queries';
import type { OverviewResponse } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import {
  CheckCircle2,
  Compass,
  GitBranch,
  Globe,
  Inbox,
  Loader2,
  Palette,
  Plus,
  RefreshCw,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type WorkbenchStage = 'concept' | 'flow' | 'system' | 'verify';

const STORAGE_PRODUCT_KEY = 'genimages:v32:active-product';

export interface ProductWorkbenchShellProps {
  overview?: OverviewResponse;
  onRefresh?: () => void;
}

export function ProductWorkbenchShell({ overview, onRefresh }: ProductWorkbenchShellProps) {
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
  const [stage, setStage] = useState<WorkbenchStage>('flow');
  const [createOpen, setCreateOpen] = useState(false);
  const [collabOpen, setCollabOpen] = useState(false);
  const [studioTarget, setStudioTarget] = useState<{
    screenId: string;
    mode: PolymorphicMode;
  } | null>(null);

  const activeId = selectedId || products[0]?.id || '';
  const projectQuery = useProductProjectQuery(activeId || null);
  const project = projectQuery.data ?? null;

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

  const groupOptions = useMemo(() => (overview?.groups ?? []).map((g) => g.name), [overview?.groups]);
  const dnaColors = Object.entries(project?.design_system?.tokens?.colors ?? {}).slice(0, 5);

  const collabBadgeCount = useMemo(() => {
    if (!project) return 0;
    const pendingProposals = (project.collab?.proposals ?? []).filter((p) => p.status === 'pending').length;
    const openThreads = (project.collab?.threads ?? []).filter((t) => t.status === 'open').length;
    const nextActions = (project.next_actions ?? []).length;
    return pendingProposals + openThreads + nextActions;
  }, [project]);

  const STAGES: Array<{
    id: WorkbenchStage;
    step: string;
    label: string;
    shortLabel: string;
    icon: typeof Compass;
    done?: boolean;
  }> = [
    {
      id: 'concept',
      step: '01',
      label: '概念与情绪板',
      shortLabel: '概念',
      icon: Compass,
      done: project?.stage_progress.concept,
    },
    {
      id: 'flow',
      step: '02',
      label: '流程与线框画布',
      shortLabel: '流程',
      icon: GitBranch,
      done: project?.stage_progress.flow,
    },
    {
      id: 'system',
      step: '03',
      label: '视觉与组件',
      shortLabel: '视觉',
      icon: Palette,
      done: project?.stage_progress.system,
    },
    {
      id: 'verify',
      step: '04',
      label: '活体与验证',
      shortLabel: '验证',
      icon: Globe,
      done: project?.stage_progress.verify,
    },
  ];

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Clean Product-First Top Header */}
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-2.5 backdrop-blur-sm sm:px-7">
        <h1 className="sr-only">产品设计工作台{project ? ` · ${project.title}` : ''}</h1>
        <div className="mx-auto flex max-w-[1440px] flex-col gap-2.5">
          <div className="flex h-9 items-center justify-between gap-2">
            {/* Left: Product Project Selector + Create + Visual DNA Swatches */}
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <select
                aria-label="选择产品项目"
                value={activeId}
                onChange={(e) => {
                  setSelectedId(e.target.value);
                  setStudioTarget(null);
                }}
                className="h-9 min-w-0 max-w-[240px] flex-1 cursor-pointer rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-3 text-[13.5px] font-bold tracking-tight text-[var(--text)] shadow-[var(--shadow-sm)] outline-none hover:border-[var(--border-strong)] focus:border-[var(--accent)]"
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
                className="min-h-8 flex-none px-2.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                <span className="hidden sm:inline">新建产品</span>
              </Button>

              {project?.design_system && (
                <div className="hidden min-w-0 items-center gap-2 border-l border-[var(--border)] pl-3 lg:flex">
                  {dnaColors.length > 0 && (
                    <div className="flex items-center -space-x-1" title={project.design_system.world_name}>
                      {dnaColors.map(([k, hex]) => (
                        <span
                          key={k}
                          style={{ backgroundColor: hex }}
                          className="h-3.5 w-3.5 rounded-full border border-[var(--panel)] shadow-sm"
                        />
                      ))}
                    </div>
                  )}
                  <span className="truncate text-[12px] font-medium text-[var(--text-2)]">
                    {project.design_system.world_name}
                  </span>
                </div>
              )}
            </div>

            {/* Right: Collab Inbox + Refresh */}
            <div className="flex flex-none items-center gap-1.5">
              {project && (
                <Button
                  variant="ghost"
                  aria-label="打开人机协作中心"
                  onClick={() => setCollabOpen(true)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Inbox className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span className="hidden sm:inline">协作中心</span>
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
                    onRefresh();
                  }}
                  className="min-h-8 px-2 text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              )}
            </div>
          </div>

          {/* 4-Stage Product Design Progression Bar */}
          <nav aria-label="产品设计四阶段" className="grid h-8.5 grid-cols-4 items-center gap-1 sm:flex">
            {STAGES.map((st) => {
              const Icon = st.icon;
              const active = stage === st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  onClick={() => setStage(st.id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-8 cursor-pointer items-center justify-center gap-1 whitespace-nowrap rounded-[9px] px-1.5 py-1 text-[12px] font-medium transition-colors sm:justify-start sm:gap-1.5 sm:px-3 sm:text-[12.5px] ${
                    active
                      ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                      : 'text-[var(--text-2)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]'
                  }`}
                >
                  <span className="hidden font-mono text-[10.5px] sm:inline">{st.step}</span>
                  <Icon className="h-3.5 w-3.5 flex-none" />
                  <span className="hidden sm:inline">{st.label}</span>
                  <span className="sm:hidden">{st.shortLabel}</span>
                  {st.done && (
                    <CheckCircle2 className="hidden h-3 w-3 text-[var(--tone-emerald-text)] sm:inline" />
                  )}
                </button>
              );
            })}
          </nav>
        </div>
      </header>

      {/* Stage Workspace Body */}
      {listQuery.isLoading || (activeId && projectQuery.isLoading && !project) ? (
        <div className="flex flex-1 items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
          正在加载产品设计空间…
        </div>
      ) : !project ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
          <p className="m-0 text-sm font-medium text-[var(--text)]">还没有产品设计项目</p>
          <p className="m-0 text-xs text-[var(--muted)]">从 0 创建一个产品，先写概念画像与流程画布。</p>
          <Button variant="primary" onClick={() => setCreateOpen(true)} className="min-h-9 px-4 text-xs">
            <Plus className="h-3.5 w-3.5" />
            新建第一个产品
          </Button>
        </div>
      ) : stage === 'flow' ? (
        <FlowCanvasStage
          project={project}
          onOpenScreen={(screenId, initialMode) =>
            setStudioTarget({ screenId, mode: initialMode ?? 'wireframe' })
          }
        />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          {stage === 'concept' && <ConceptMoodboardStage project={project} />}
          {stage === 'system' && (
            <SystemComponentsStage
              project={project}
              onOpenScreen={(screenId, initialMode) =>
                setStudioTarget({ screenId, mode: initialMode ?? 'comp' })
              }
            />
          )}
          {stage === 'verify' && <LiveAuditStage project={project} />}
        </div>
      )}

      <CreateProductModal
        open={createOpen}
        groupOptions={groupOptions}
        onClose={() => setCreateOpen(false)}
        onCreated={(newId) => {
          setCreateOpen(false);
          setSelectedId(newId);
          setStudioTarget(null);
          setStage('concept');
        }}
      />

      {project && (
        <CollabInboxDrawer
          open={collabOpen}
          project={project}
          activeStage={stage}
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
