import { MODE_LABEL, STATUS_LABEL, toViewerSlideFromMedia } from '@/entities/artifact/model';
import { RunCard } from '@/entities/run/RunCard';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { fetchMediaStream, useDeleteGroupMutation, usePatchRunMutation } from '@/shared/api/queries';
import type { GroupByMode, OverviewResponse, RunCardSummary } from '@/shared/api/types';
import { confirmAction } from '@/shared/store/confirmStore';
import { type GridDensity, usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import {
  Archive,
  CheckCircle2,
  Circle,
  Film,
  FolderOpen,
  Image,
  LayoutGrid,
  Loader2,
  Pencil,
  Search,
  Smartphone,
  Sparkles,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { type ReactNode, useCallback, useMemo } from 'react';

interface RunSection {
  key: string;
  label: string;
  runs: RunCardSummary[];
}

function groupRuns(runs: RunCardSummary[], groupBy: GroupByMode): RunSection[] {
  if (groupBy === 'none') {
    return [{ key: '__all__', label: '', runs }];
  }
  const map = new Map<string, RunSection>();
  for (const run of runs) {
    let key: string;
    let label: string;
    if (groupBy === 'group') {
      key = run.group || '__ungrouped__';
      label = run.group || '未分组';
    } else if (groupBy === 'mode') {
      key = run.mode || 'unknown';
      label = MODE_LABEL[run.mode] || run.mode || '未知模式';
    } else if (groupBy === 'status') {
      key = run.review_status || 'pending';
      label = STATUS_LABEL[run.review_status] || run.review_status;
    } else {
      const day = (run.created_at || '').slice(0, 10);
      key = day || 'unknown';
      label = day || '未知日期';
    }
    const existing = map.get(key);
    if (existing) {
      existing.runs.push(run);
    } else {
      map.set(key, { key, label, runs: [run] });
    }
  }
  return Array.from(map.values());
}

function scopeMeta(view: string): { label: string; icon: ReactNode } | null {
  if (view === 'all') return null;
  if (view === 'starred') return { label: '已星标', icon: <Star className="h-3.5 w-3.5 text-amber-500" /> };
  if (view === 'archived')
    return { label: '已归档', icon: <Archive className="h-3.5 w-3.5 text-[var(--muted)]" /> };
  if (view === 'status:approved')
    return { label: '已通过', icon: <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600" /> };
  if (view === 'status:rejected')
    return { label: '已驳回', icon: <X className="h-3.5 w-3.5 text-red-500" /> };
  if (view === 'status:pending')
    return { label: '待审阅', icon: <Circle className="h-3.5 w-3.5 text-[#b3ac9f]" /> };
  if (view.startsWith('mode:')) {
    const mode = view.slice(5);
    const icons: Record<string, ReactNode> = {
      'app-proto': <Smartphone className="h-3.5 w-3.5 text-blue-600" />,
      'spirits-assets': <Sparkles className="h-3.5 w-3.5 text-emerald-600" />,
      'spirits-gif': <Film className="h-3.5 w-3.5 text-pink-600" />,
      standard: <Image className="h-3.5 w-3.5 text-amber-600" />,
    };
    return { label: MODE_LABEL[mode] || mode, icon: icons[mode] ?? <Image className="h-3.5 w-3.5" /> };
  }
  if (view.startsWith('group:')) {
    return { label: view.slice(6), icon: <FolderOpen className="h-3.5 w-3.5 text-[var(--muted)]" /> };
  }
  return null;
}

const GRID_DENSITY_CLASS: Record<GridDensity, string> = {
  compact: 'grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 2xl:grid-cols-6',
  standard: 'grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5',
  large: 'grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4',
};

const SKELETON_SLOTS = ['sk-1', 'sk-2', 'sk-3', 'sk-4', 'sk-5', 'sk-6', 'sk-7', 'sk-8'];

function GridSkeleton() {
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
      {SKELETON_SLOTS.map((slot) => (
        <div
          key={slot}
          className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)]"
        >
          <div className="h-[188px] animate-pulse bg-[var(--panel-3)]" />
          <div className="space-y-2 px-3.5 py-3">
            <div className="h-3.5 w-3/4 animate-pulse rounded bg-[var(--panel-3)]" />
            <div className="h-3 w-1/2 animate-pulse rounded bg-[var(--panel-3)]" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RunGridView({
  overview,
  isLoading,
}: {
  overview?: OverviewResponse;
  isLoading: boolean;
}) {
  const view = useUiStore((s) => s.view);
  const search = useUiStore((s) => s.search);
  const groupBy = useUiStore((s) => s.groupBy);
  const selectedRunIds = useUiStore((s) => s.selectedRunIds);
  const cacheBust = useUiStore((s) => s.cacheBust);
  const toggleSelectRun = useUiStore((s) => s.toggleSelectRun);
  const openDetail = useUiStore((s) => s.openDetail);
  const loadMore = useUiStore((s) => s.loadMore);
  const setView = useUiStore((s) => s.setView);
  const setSearch = useUiStore((s) => s.setSearch);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const gridDensity = usePrefsStore((s) => s.gridDensity);

  const showToast = useToastStore((s) => s.showToast);
  const patchRun = usePatchRunMutation();
  const deleteGroup = useDeleteGroupMutation();

  const runs = overview?.runs ?? [];
  const selectedSet = useMemo(() => new Set(selectedRunIds), [selectedRunIds]);
  const sections = useMemo(() => groupRuns(runs, groupBy), [runs, groupBy]);

  const trimmedSearch = search.trim();
  const activeGroup = useMemo(() => {
    if (!view.startsWith('group:')) return null;
    const name = view.slice(6);
    return overview?.groups?.find((g) => g.name === name) ?? null;
  }, [view, overview?.groups]);

  const groupTotal = activeGroup ? (overview?.stats?.by_group?.[activeGroup.name] ?? 0) : 0;
  const scope = scopeMeta(view);
  const scopeLabel = view.startsWith('group:') ? view.slice(6) : (scope?.label ?? '全部资源');

  const handleOpenGallery = useCallback(
    async (runId: string, artifactId?: string) => {
      try {
        const res = await fetchMediaStream(view, search);
        const slides = (res.items || []).map((it) => toViewerSlideFromMedia(it, cacheBust));
        if (!slides.length) {
          openDetail(runId, artifactId);
          return;
        }
        let idx = -1;
        if (artifactId) {
          idx = slides.findIndex((s) => s.runId === runId && s.artifactId === artifactId);
        }
        if (idx < 0) {
          idx = slides.findIndex((s) => s.runId === runId);
        }
        if (idx < 0) {
          openDetail(runId, artifactId);
          return;
        }
        useViewerStore.getState().open(slides, idx, { source: 'grid' });
      } catch {
        openDetail(runId, artifactId);
      }
    },
    [view, search, cacheBust, openDetail],
  );

  const handleToggleStar = useCallback(
    (run: RunCardSummary) => {
      patchRun.mutate(
        { runId: run.run_id, patch: { starred: !run.starred } },
        {
          onError: (err) => {
            showToast(err instanceof Error ? err.message : '星标更新失败');
          },
        },
      );
    },
    [patchRun, showToast],
  );

  const handleDeleteEmptyGroup = async () => {
    if (!activeGroup) return;
    const ok = await confirmAction({
      title: `删除空分组「${activeGroup.name}」？`,
      description: '该分组下暂无任务，删除后不会影响其他资源。',
      confirmText: '删除分组',
      variant: 'danger',
    });
    if (!ok) return;
    try {
      await deleteGroup.mutateAsync({ groupId: activeGroup.id, groupName: activeGroup.name });
      showToast(`已删除分组「${activeGroup.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除分组失败');
    }
  };

  const resetAll = () => {
    setSearch('');
    if (view !== 'all') setView('all');
  };

  const scopeBar =
    view !== 'all' || trimmedSearch ? (
      <div className="mb-5 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5 shadow-[var(--shadow-sm)]">
        <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1.5 text-[12.5px]">
          <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--text)]">
            {activeGroup ? (
              <span
                className="inline-block h-2.5 w-2.5 rounded-full"
                style={{ backgroundColor: activeGroup.color || '#6366f1' }}
              />
            ) : (
              scope?.icon
            )}
            {scopeLabel}
          </span>
          {trimmedSearch && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-3)] py-0.5 pr-1 pl-2 text-[12px] text-[var(--text-2)]">
              <Search className="h-3 w-3 text-[var(--muted)]" />
              <span className="max-w-[180px] truncate" title={trimmedSearch}>
                {trimmedSearch}
              </span>
              <button
                type="button"
                onClick={() => setSearch('')}
                aria-label="清空搜索词"
                title="清空搜索词（保留当前范围）"
                className="cursor-pointer rounded-full p-0.5 text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--text)]"
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          )}
          <span className="tabular-nums text-[var(--muted)]">
            {activeGroup
              ? trimmedSearch
                ? `命中 ${runs.length} / 组内 ${groupTotal}`
                : `共 ${groupTotal} 项`
              : trimmedSearch
                ? `命中 ${overview?.total_filtered ?? runs.length} 项`
                : ''}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {view !== 'all' && (
            <Button variant="mini" onClick={() => setView('all')} className="text-[11.5px]">
              {trimmedSearch ? '在全部资源中搜索' : '查看全部资源'}
            </Button>
          )}
          {(trimmedSearch || view !== 'all') && (
            <Button variant="mini-accent" onClick={resetAll} className="text-[11.5px]">
              重置全部条件
            </Button>
          )}
        </div>
      </div>
    ) : null;

  if (isLoading && runs.length === 0) {
    return (
      <div className="flex-1 overflow-y-auto px-5 py-5">
        <div className="mb-4 flex items-center gap-2 text-[12.5px] text-[var(--muted)]">
          <Loader2 className="h-3.5 w-3.5 animate-spin" />
          <span>正在加载资源…</span>
        </div>
        <GridSkeleton />
      </div>
    );
  }

  if (!isLoading && runs.length === 0) {
    // Empty project group (no keyword): dedicated guidance + management actions
    if (activeGroup && !trimmedSearch && groupTotal === 0) {
      return (
        <div className="flex flex-1 flex-col overflow-y-auto px-5 py-5">
          {scopeBar}
          <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 px-6 py-16 text-center">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--panel-3)] text-[var(--muted)]">
              <FolderOpen className="h-6 w-6" />
            </div>
            <div className="text-[15px] font-semibold text-[var(--text)]">
              分组「{activeGroup.name}」暂无资源
            </div>
            <p className="m-0 max-w-md text-[12.5px] leading-relaxed text-[var(--text-2)]">
              可前往全部资源勾选任务后批量移入，或直接重命名、清理这个空分组。
            </p>
            <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
              <Button variant="primary" onClick={() => setView('all')} className="text-xs">
                <LayoutGrid className="h-3.5 w-3.5" />
                <span>浏览全部资源</span>
              </Button>
              <Button
                variant="ghost"
                onClick={() => openEntityModal({ kind: 'group', mode: 'edit', entity: activeGroup })}
                className="text-xs"
              >
                <Pencil className="h-3.5 w-3.5" />
                <span>重命名分组</span>
              </Button>
              <Button
                variant="danger"
                onClick={() => void handleDeleteEmptyGroup()}
                disabled={deleteGroup.isPending}
                className="text-xs"
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>删除空分组</span>
              </Button>
            </div>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-1 flex-col overflow-y-auto px-5 py-5">
        {scopeBar}
        <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[var(--panel-3)] text-[var(--muted)]">
            <Search className="h-5 w-5" />
          </div>
          <div className="text-[15px] font-semibold text-[var(--text)]">
            {trimmedSearch ? `没有匹配「${trimmedSearch}」的资源` : '当前范围内暂无资源'}
          </div>
          <p className="m-0 max-w-md text-[12.5px] leading-relaxed text-[var(--text-2)]">
            {trimmedSearch
              ? activeGroup
                ? groupTotal === 0
                  ? `分组「${activeGroup.name}」本身为空。可以在全部资源中搜索该关键词，或重置全部条件。`
                  : `分组「${activeGroup.name}」内共 ${groupTotal} 项，均未命中该关键词。可以扩大范围到全部资源搜索。`
                : `当前范围内共 ${overview?.total_filtered ?? 0} 项，均未命中该关键词。`
              : '尝试切换左侧筛选视图，或清空搜索条件。'}
          </p>
          <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
            {trimmedSearch && view !== 'all' && (
              <Button variant="primary" onClick={() => setView('all')} className="text-xs">
                <Search className="h-3.5 w-3.5" />
                <span>在全部资源中搜索</span>
              </Button>
            )}
            {trimmedSearch && view === 'all' && (
              <Button variant="primary" onClick={() => setSearch('')} className="text-xs">
                <X className="h-3.5 w-3.5" />
                <span>清空搜索</span>
              </Button>
            )}
            {(trimmedSearch || view !== 'all') && (
              <Button variant="ghost" onClick={resetAll} className="text-xs">
                <span>重置全部条件</span>
              </Button>
            )}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-3 py-4 sm:px-5 sm:py-5">
      {scopeBar}
      <div className="space-y-7">
        {sections.map((section) => (
          <section key={section.key}>
            {section.label && (
              <div className="mb-3 flex items-center gap-2">
                <h2 className="m-0 text-[13px] font-semibold tracking-tight text-[var(--text)]">
                  {section.label}
                </h2>
                <span className="rounded-full bg-[var(--panel-3)] px-2 py-[1px] text-[11px] tabular-nums text-[var(--muted)]">
                  {section.runs.length}
                </span>
                <div className="ml-1 h-px flex-1 bg-[var(--border)]" />
              </div>
            )}
            <div className={GRID_DENSITY_CLASS[gridDensity]}>
              {section.runs.map((run) => (
                <RunCard
                  key={run.run_id}
                  run={run}
                  density={gridDensity}
                  selected={selectedSet.has(run.run_id)}
                  onOpenGallery={(runId, artifactId) => void handleOpenGallery(runId, artifactId)}
                  onOpenDetail={openDetail}
                  onToggleSelect={toggleSelectRun}
                  onToggleStar={handleToggleStar}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {overview?.has_more && (
        <div className="mt-7 flex justify-center pb-4">
          <Button variant="ghost" onClick={loadMore}>
            加载更多（已显示 {runs.length} / {overview.total_filtered}）
          </Button>
        </div>
      )}
    </div>
  );
}
