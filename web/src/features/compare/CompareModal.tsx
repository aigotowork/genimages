import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import { useRunDetailQuery } from '@/shared/api/queries';
import type { ArtifactRecord, RunManifestDetail } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { SmartImage } from '@/shared/ui/SmartImage';
import { ExternalLink, X } from 'lucide-react';
import { useMemo } from 'react';

function pickCompareArtifacts(run?: RunManifestDetail): { items: ArtifactRecord[]; total: number } {
  if (!run) return { items: [], total: 0 };
  const nonRaw = run.artifacts.filter((a) => a.kind !== 'raw');
  const list = nonRaw.length > 0 ? nonRaw : run.artifacts;
  return { items: list.slice(0, 12), total: list.length };
}

export function CompareModal() {
  const compareRunIds = useUiStore((s) => s.compareRunIds);
  const detailOpen = useUiStore((s) => Boolean(s.detailRunId));
  const viewerOpen = useViewerStore((s) => s.isOpen);
  const closeCompare = useUiStore((s) => s.closeCompare);
  const openDetail = useUiStore((s) => s.openDetail);
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);

  const leftQuery = useRunDetailQuery(compareRunIds?.[0] ?? null);
  const rightQuery = useRunDetailQuery(compareRunIds?.[1] ?? null);

  const leftPicked = useMemo(() => pickCompareArtifacts(leftQuery.data), [leftQuery.data]);
  const rightPicked = useMemo(() => pickCompareArtifacts(rightQuery.data), [rightQuery.data]);

  const allSlides = useMemo(() => {
    const left = leftQuery.data;
    const right = rightQuery.data;
    const leftSlides = left
      ? leftPicked.items.map((art) => toViewerSlideFromArtifact(left, art, cacheBust))
      : [];
    const rightSlides = right
      ? rightPicked.items.map((art) => toViewerSlideFromArtifact(right, art, cacheBust))
      : [];
    return [...leftSlides, ...rightSlides];
  }, [leftQuery.data, rightQuery.data, leftPicked.items, rightPicked.items, cacheBust]);

  const renderColumn = (
    run: RunManifestDetail | undefined,
    picked: { items: ArtifactRecord[]; total: number },
    isLoading: boolean,
    offset: number,
    sideLabel: string,
  ) => (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel-2)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5">
        {run ? (
          <div className="flex min-w-0 items-center gap-2">
            <ModeBadge mode={run.mode} />
            <span className="truncate text-[13px] font-semibold text-[var(--text)]" title={run.title}>
              {run.title || run.run_id}
            </span>
          </div>
        ) : (
          <span className="text-xs text-[var(--muted)]">{sideLabel}</span>
        )}
        {run && (
          <div className="flex flex-none items-center gap-2">
            <span className="text-[11px] tabular-nums text-[var(--muted)]">
              {picked.items.length} / {picked.total}
            </span>
            <button
              type="button"
              onClick={() => openDetail(run.run_id)}
              title="查看完整 Run 详情"
              className="inline-flex cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--accent)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)]"
            >
              <span>{picked.total > picked.items.length ? '查看全部' : '详情'}</span>
              <ExternalLink className="h-3 w-3" />
            </button>
          </div>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-[var(--muted)]">加载中…</div>
        ) : !run || picked.items.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--muted)]">暂无可对比产物</div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {picked.items.map((art, idx) => (
              <div
                key={art.id}
                onClick={() => openViewer(allSlides, offset + idx, { source: 'compare' })}
                className="group flex cursor-zoom-in flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] transition duration-200 hover:border-[var(--accent-border)] hover:shadow-[var(--shadow-sm)]"
              >
                <div className="flex h-40 items-center justify-center bg-[var(--panel-3)] p-2.5">
                  <SmartImage
                    src={thumbUrl(run.run_id, art.path, 420, run.version, cacheBust)}
                    alt={art.label || art.id}
                    wrapperClassName="rounded-md"
                    className="max-h-full max-w-full rounded-md object-contain shadow-[0_3px_12px_rgba(28,25,23,0.1)]"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 border-t border-[var(--border)] px-2 py-1.5 text-[11px]">
                  <span className="truncate text-[var(--text-2)]" title={art.label || art.id}>
                    {art.label || art.id}
                  </span>
                  <span className="flex-none tabular-nums text-[var(--muted)]">
                    {art.width}×{art.height}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <ModalShell
      open={Boolean(compareRunIds) && !detailOpen && !viewerOpen}
      onOpenChange={(open) => {
        if (!open) closeCompare();
      }}
      title="并排对比"
    >
      <header className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex-none text-[14px] font-semibold text-[var(--text)]">并排对比</span>
          <span className="hidden truncate text-[12px] text-[var(--muted)] md:inline">
            每侧最多展示 12 项非原图产物，点击可大图联播
          </span>
        </div>
        <Button variant="icon" onClick={closeCompare} title="关闭" aria-label="关闭" className="flex-none">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 bg-[var(--bg)] p-3 sm:p-4 md:grid-cols-2">
        {renderColumn(leftQuery.data, leftPicked, leftQuery.isLoading, 0, '左侧任务')}
        {renderColumn(
          rightQuery.data,
          rightPicked,
          rightQuery.isLoading,
          leftPicked.items.length,
          '右侧任务',
        )}
      </div>
    </ModalShell>
  );
}
