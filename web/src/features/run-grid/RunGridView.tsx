import { useCallback, useMemo } from 'react';
import { FolderOpen, Loader2 } from 'lucide-react';
import { MODE_LABEL, STATUS_LABEL, toViewerSlideFromMedia } from '@/entities/artifact/model';
import { RunCard } from '@/entities/run/RunCard';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { fetchMediaStream, usePatchRunMutation } from '@/shared/api/queries';
import type { GroupByMode, OverviewResponse, RunCardSummary } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';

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

  const showToast = useToastStore((s) => s.showToast);
  const patchRun = usePatchRunMutation();

  const runs = overview?.runs ?? [];
  const selectedSet = useMemo(() => new Set(selectedRunIds), [selectedRunIds]);
  const sections = useMemo(() => groupRuns(runs, groupBy), [runs, groupBy]);

  const handleOpenGallery = useCallback(
    async (runId: string, artifactId?: string) => {
      try {
        const res = await fetchMediaStream(view, search);
        const slides = (res.items || []).map((it) => toViewerSlideFromMedia(it, cacheBust));
        if (!slides.length) {
          openDetail(runId);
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
          openDetail(runId);
          return;
        }
        useViewerStore.getState().open(slides, idx);
      } catch {
        openDetail(runId);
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

  if (isLoading && runs.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center text-sm text-[var(--muted)]">
        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
        <span>正在加载资源...</span>
      </div>
    );
  }

  if (!isLoading && runs.length === 0) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-center text-[var(--muted)]">
        <FolderOpen className="h-10 w-10 opacity-45" />
        <div className="text-sm font-medium text-[var(--text)]">暂无匹配的资源</div>
        <div className="text-xs">尝试切换左侧筛选视图或清空搜索条件</div>
      </div>
    );
  }

  return (
    <div className="flex-1 overflow-y-auto px-5 py-4">
      <div className="space-y-6">
        {sections.map((section) => (
          <section key={section.key}>
            {section.label && (
              <div className="mb-3 flex items-center gap-2">
                <h2 className="text-sm font-semibold text-[var(--text)]">{section.label}</h2>
                <span className="rounded-full bg-white/6 px-2 py-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                  {section.runs.length}
                </span>
              </div>
            )}
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
              {section.runs.map((run) => (
                <RunCard
                  key={run.run_id}
                  run={run}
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
        <div className="mt-6 flex justify-center pb-4">
          <Button variant="ghost" onClick={loadMore}>
            加载更多（已显示 {runs.length} / {overview.total_filtered}）
          </Button>
        </div>
      )}
    </div>
  );
}
