import { useMemo } from 'react';
import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import { useRunDetailQuery } from '@/shared/api/queries';
import type { ArtifactRecord, RunManifestDetail } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';

function pickCompareArtifacts(run?: RunManifestDetail): ArtifactRecord[] {
  if (!run) return [];
  const nonRaw = run.artifacts.filter((a) => a.kind !== 'raw');
  const list = nonRaw.length > 0 ? nonRaw : run.artifacts;
  return list.slice(0, 12);
}

export function CompareModal() {
  const compareRunIds = useUiStore((s) => s.compareRunIds);
  const closeCompare = useUiStore((s) => s.closeCompare);
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);

  const leftQuery = useRunDetailQuery(compareRunIds?.[0] ?? null);
  const rightQuery = useRunDetailQuery(compareRunIds?.[1] ?? null);

  const leftItems = useMemo(() => pickCompareArtifacts(leftQuery.data), [leftQuery.data]);
  const rightItems = useMemo(() => pickCompareArtifacts(rightQuery.data), [rightQuery.data]);

  const allSlides = useMemo(() => {
    const leftSlides = leftQuery.data
      ? leftItems.map((art) => toViewerSlideFromArtifact(leftQuery.data!, art, cacheBust))
      : [];
    const rightSlides = rightQuery.data
      ? rightItems.map((art) => toViewerSlideFromArtifact(rightQuery.data!, art, cacheBust))
      : [];
    return [...leftSlides, ...rightSlides];
  }, [leftQuery.data, rightQuery.data, leftItems, rightItems, cacheBust]);

  const renderColumn = (
    run: RunManifestDetail | undefined,
    items: ArtifactRecord[],
    isLoading: boolean,
    offset: number,
    sideLabel: string,
  ) => (
    <div className="flex min-h-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)]">
      <div className="flex items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2.5">
        {run ? (
          <div className="flex min-w-0 items-center gap-2">
            <ModeBadge mode={run.mode} />
            <span className="truncate text-sm font-semibold text-[var(--text)]" title={run.title}>
              {run.title || run.run_id}
            </span>
          </div>
        ) : (
          <span className="text-xs text-[var(--muted)]">{sideLabel}</span>
        )}
        {run && (
          <span className="flex-none text-[11px] text-[var(--muted)]">
            {items.length} / {run.artifacts.length}
          </span>
        )}
      </div>

      <div className="flex-1 overflow-y-auto p-3">
        {isLoading ? (
          <div className="py-16 text-center text-xs text-[var(--muted)]">加载中…</div>
        ) : !run || items.length === 0 ? (
          <div className="py-16 text-center text-xs text-[var(--muted)]">暂无可对比产物</div>
        ) : (
          <div className="grid grid-cols-2 gap-2.5">
            {items.map((art, idx) => (
              <div
                key={art.id}
                onClick={() => openViewer(allSlides, offset + idx)}
                className="group flex cursor-zoom-in flex-col overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--bg)] transition hover:border-indigo-400/50"
              >
                <div className="flex h-40 items-center justify-center bg-checker p-2">
                  <img
                    src={thumbUrl(run.run_id, art.path, 420, run.version, cacheBust)}
                    alt={art.label || art.id}
                    loading="lazy"
                    className="max-h-full max-w-full object-contain"
                  />
                </div>
                <div className="flex items-center justify-between gap-1 border-t border-[var(--border)] px-2 py-1 text-[11px]">
                  <span className="truncate text-[var(--text)]" title={art.label || art.id}>
                    {art.label || art.id}
                  </span>
                  <span className="flex-none text-[10px] text-[var(--muted)]">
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
      open={Boolean(compareRunIds)}
      onOpenChange={(open) => {
        if (!open) closeCompare();
      }}
      title="并排对比"
    >
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="text-sm font-semibold text-[var(--text)]">并排对比</span>
          <span className="text-xs text-[var(--muted)]">每侧最多展示 12 项非原图产物，点击可大图联播</span>
        </div>
        <Button variant="icon" onClick={closeCompare} title="关闭" aria-label="关闭">
          ✕
        </Button>
      </header>

      <div className="grid min-h-0 flex-1 grid-cols-1 gap-4 p-4 md:grid-cols-2">
        {renderColumn(leftQuery.data, leftItems, leftQuery.isLoading, 0, '左侧任务')}
        {renderColumn(rightQuery.data, rightItems, rightQuery.isLoading, leftItems.length, '右侧任务')}
      </div>
    </ModalShell>
  );
}
