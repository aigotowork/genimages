import { ArtifactActions } from '@/entities/artifact/ArtifactActions';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import type { BoardRecord, RunManifestDetail } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { SmartImage } from '@/shared/ui/SmartImage';

export function StandardStudio({ run, boards }: { run: RunManifestDetail; boards: BoardRecord[] }) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);

  const handleOpen = (index: number) => {
    const slides = run.artifacts.map((art) => toViewerSlideFromArtifact(run, art, cacheBust));
    openViewer(slides, index);
  };

  if (run.artifacts.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
        暂无生成图片
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {run.artifacts.map((art, index) => (
        <div
          key={art.id}
          className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)]"
        >
          <div
            onClick={() => handleOpen(index)}
            className="flex min-h-[220px] flex-1 cursor-zoom-in items-center justify-center bg-[var(--panel-3)] p-3.5"
          >
            <SmartImage
              src={thumbUrl(run.run_id, art.path, 640, run.version, cacheBust)}
              alt={art.label || art.id}
              wrapperClassName="min-h-[192px] rounded-lg"
              className="max-h-[420px] max-w-full rounded-lg object-contain shadow-[0_4px_16px_rgba(28,25,23,0.1)]"
            />
          </div>
          <div className="flex flex-col gap-2 border-t border-[var(--border)] px-3.5 py-3">
            <div className="min-w-0">
              <div
                className="truncate text-[12.5px] font-medium text-[var(--text)]"
                title={art.label || art.id}
              >
                {art.label || art.id}
              </div>
              <div className="text-[11px] tabular-nums text-[var(--muted)]">
                {art.width}×{art.height}
              </div>
            </div>
            <ArtifactActions
              runId={run.run_id}
              runDir={run.run_dir}
              group={run.group}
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
