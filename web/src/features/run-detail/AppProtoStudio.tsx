import { ArtifactActions } from '@/entities/artifact/ArtifactActions';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { ArtifactRecord, BoardRecord, RunManifestDetail } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { Loader2, Scissors } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type ProtoTab = 'frames' | 'design' | 'raw';

export function AppProtoStudio({
  run,
  boards,
  highlightedArtifactId,
}: {
  run: RunManifestDetail;
  boards: BoardRecord[];
  highlightedArtifactId?: string | null;
}) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);
  const reprocess = useReprocessRunMutation();

  const { screens, components, designSystems, raws } = useMemo(() => {
    const frames = run.artifacts.filter((a) => a.kind === 'proto_frame');
    return {
      screens: frames.filter((a) => a.metadata?.frame_role === 'screen'),
      components: frames.filter((a) => a.metadata?.frame_role !== 'screen'),
      designSystems: run.artifacts.filter((a) => a.kind === 'design_system'),
      raws: run.artifacts.filter((a) => a.kind === 'raw'),
    };
  }, [run.artifacts]);

  const orderedFrames = useMemo(() => [...screens, ...components], [screens, components]);

  const isLandscapeOrDesktop = useMemo(() => {
    const platform = String(run.mode_config?.platform ?? '').toLowerCase();
    if (platform === 'web' || platform === 'desktop') return true;
    const firstFrame = orderedFrames[0];
    return Boolean(
      firstFrame && firstFrame.width > 0 && firstFrame.height > 0 && firstFrame.width > firstFrame.height,
    );
  }, [run.mode_config?.platform, orderedFrames]);

  const [tab, setTab] = useState<ProtoTab>('frames');
  const [phoneFrame, setPhoneFrame] = useState(() => !isLandscapeOrDesktop);
  const [scale, setScale] = useState(250);
  const [tolerance, setTolerance] = useState<number>(
    run.processing_policy?.slice_tolerance ?? run.processing_policy?.tolerance ?? 18,
  );

  useEffect(() => {
    if (!run.run_id) return;
    setPhoneFrame(!isLandscapeOrDesktop);
  }, [run.run_id, isLandscapeOrDesktop]);

  useEffect(() => {
    setTolerance(run.processing_policy?.slice_tolerance ?? run.processing_policy?.tolerance ?? 18);
  }, [run.processing_policy?.slice_tolerance, run.processing_policy?.tolerance]);

  const currentList: ArtifactRecord[] =
    tab === 'frames' ? orderedFrames : tab === 'design' ? designSystems : raws;

  const handleOpenViewer = (art: ArtifactRecord) => {
    const idx = currentList.findIndex((item) => item.id === art.id);
    const slides = currentList.map((item) => toViewerSlideFromArtifact(run, item, cacheBust));
    openViewer(slides, idx >= 0 ? idx : 0);
  };

  const handleReprocess = async () => {
    try {
      await reprocess.mutateAsync({
        runId: run.run_id,
        payload: { tolerance },
      });
      showToast('已重新切图');
    } catch (err) {
      showToast(`重新切图失败：${(err as Error).message}`);
    }
  };

  const renderArtifactCard = (art: ArtifactRecord, usePhone: boolean) => {
    const isHighlighted = Boolean(highlightedArtifactId && art.id === highlightedArtifactId);
    return (
      <div
        key={art.id}
        className={`group flex flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] transition duration-200 hover:-translate-y-0.5 hover:shadow-[var(--shadow-md)] ${
          isHighlighted
            ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/40 shadow-[var(--shadow-md)]'
            : 'border-[var(--border)] shadow-[var(--shadow-sm)] hover:border-[var(--border-strong)]'
        }`}
      >
        <div
          onClick={() => handleOpenViewer(art)}
          className="relative flex flex-1 cursor-zoom-in items-center justify-center bg-[var(--panel-3)] p-4"
        >
          {isHighlighted && (
            <span className="pointer-events-none absolute top-2.5 left-2.5 z-10 rounded-full border border-[var(--accent-border)] bg-[var(--accent)] px-2 py-0.5 text-[10.5px] font-semibold text-white shadow-sm">
              搜索命中
            </span>
          )}
          <div
            className={
              usePhone
                ? 'overflow-hidden rounded-[26px] border-[6px] border-[#24231f] bg-black shadow-[0_14px_36px_-12px_rgba(28,25,23,0.45)]'
                : 'overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]'
            }
          >
            <SmartImage
              src={thumbUrl(run.run_id, art.path, Math.max(480, scale * 2), run.version, cacheBust)}
              alt={art.label || art.id}
              fill={false}
              wrapperClassName="min-h-[160px] w-full"
              className="block h-auto max-h-[520px] w-full object-contain"
            />
          </div>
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
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-[var(--shadow-sm)]">
        <div className="inline-flex items-center rounded-[10px] bg-[var(--panel-3)] p-1">
          {(
            [
              ['frames', `切分 Frames (${orderedFrames.length})`],
              ['design', `设计系统 (${designSystems.length})`],
              ['raw', `原始画布 (${raws.length})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`cursor-pointer rounded-lg px-3 py-1.5 text-[12px] font-medium transition-colors ${
                tab === key
                  ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--muted)] hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[12px] text-[var(--text-2)]">
          {tab === 'frames' && (
            <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
              <input type="checkbox" checked={phoneFrame} onChange={(e) => setPhoneFrame(e.target.checked)} />
              <span>手机框预览</span>
            </label>
          )}

          <label className="inline-flex items-center gap-2">
            <span className="text-[var(--muted)]">缩放</span>
            <input
              type="range"
              min={180}
              max={420}
              step={10}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
              className="w-24 accent-[var(--accent)]"
            />
            <span className="w-10 text-right tabular-nums text-[var(--text)]">{scale}px</span>
          </label>

          {/* Re-slice controls only apply to sliced frames and raw sheets, never the design system tab. */}
          {tab !== 'design' && (
            <div className="flex items-center gap-2 border-l border-[var(--border)] pl-3">
              <label className="inline-flex items-center gap-1.5">
                <span className="text-[var(--muted)]">容差</span>
                <input
                  type="number"
                  min={0}
                  max={120}
                  value={tolerance}
                  onChange={(e) => setTolerance(Number(e.target.value))}
                  className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
              <Button
                variant="primary"
                onClick={handleReprocess}
                disabled={reprocess.isPending}
                className="px-3 py-1.5 text-xs"
              >
                {reprocess.isPending ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Scissors className="h-3.5 w-3.5" />
                )}
                {reprocess.isPending ? '切图中…' : '重新切图'}
              </Button>
            </div>
          )}
        </div>
      </div>

      {tab === 'frames' && (
        <div className="flex flex-col gap-6">
          {orderedFrames.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
              暂无切分 Frames
            </div>
          ) : (
            <>
              {screens.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h4 className="m-0 text-[12px] font-semibold tracking-wide text-[var(--text-2)]">
                    主屏幕 Screens
                    <span className="ml-2 font-normal text-[var(--muted)]">{screens.length}</span>
                  </h4>
                  <div
                    className="grid gap-3.5"
                    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${scale}px), 1fr))` }}
                  >
                    {screens.map((art) => renderArtifactCard(art, phoneFrame))}
                  </div>
                </section>
              )}

              {components.length > 0 && (
                <section className="flex flex-col gap-3">
                  <h4 className="m-0 text-[12px] font-semibold tracking-wide text-[var(--text-2)]">
                    组件状态 Frames
                    <span className="ml-2 font-normal text-[var(--muted)]">{components.length}</span>
                  </h4>
                  <div
                    className="grid gap-3.5"
                    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${scale}px), 1fr))` }}
                  >
                    {components.map((art) => renderArtifactCard(art, phoneFrame))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'design' &&
        (designSystems.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
            暂无设计系统图
          </div>
        ) : (
          <div
            className="grid gap-3.5"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.max(scale, 320)}px), 1fr))`,
            }}
          >
            {designSystems.map((art) => renderArtifactCard(art, false))}
          </div>
        ))}

      {tab === 'raw' &&
        (raws.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
            暂无原始画布
          </div>
        ) : (
          <div
            className="grid gap-3.5"
            style={{
              gridTemplateColumns: `repeat(auto-fill, minmax(min(100%, ${Math.max(scale, 320)}px), 1fr))`,
            }}
          >
            {raws.map((art) => renderArtifactCard(art, false))}
          </div>
        ))}
    </div>
  );
}
