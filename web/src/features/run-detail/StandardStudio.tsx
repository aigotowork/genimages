import { ArtifactActions } from '@/entities/artifact/ArtifactActions';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import type { BoardRecord, RunManifestDetail } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';

export function StandardStudio({ run, boards }: { run: RunManifestDetail; boards: BoardRecord[] }) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);

  const handleOpen = (index: number) => {
    const slides = run.artifacts.map((art) => toViewerSlideFromArtifact(run, art, cacheBust));
    openViewer(slides, index);
  };

  if (run.artifacts.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
        暂无生成图片
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {run.artifacts.map((art, index) => (
        <div
          key={art.id}
          className="flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)] transition hover:border-indigo-400/50"
        >
          <div
            onClick={() => handleOpen(index)}
            className="flex min-h-[220px] flex-1 cursor-zoom-in items-center justify-center bg-[#0b0d12] p-3"
          >
            <img
              src={thumbUrl(run.run_id, art.path, 640, run.version, cacheBust)}
              alt={art.label || art.id}
              loading="lazy"
              className="max-h-[420px] max-w-full rounded-md object-contain"
            />
          </div>
          <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-3 py-2">
            <div className="min-w-0">
              <div className="truncate text-xs font-medium text-[var(--text)]" title={art.label || art.id}>
                {art.label || art.id}
              </div>
              <div className="text-[11px] text-[var(--muted)]">
                {art.width}×{art.height}
              </div>
            </div>
            <ArtifactActions
              runId={run.run_id}
              runDir={run.run_dir}
              version={run.version}
              artifact={art}
              boards={boards}
            />
          </div>
        </div>
      ))}
    </div>
  );
}
