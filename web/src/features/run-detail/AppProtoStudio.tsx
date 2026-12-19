import { useEffect, useMemo, useState } from 'react';
import { ArtifactActions } from '@/entities/artifact/ArtifactActions';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { ArtifactRecord, BoardRecord, RunManifestDetail } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';

type ProtoTab = 'frames' | 'design' | 'raw';

export function AppProtoStudio({ run, boards }: { run: RunManifestDetail; boards: BoardRecord[] }) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);
  const reprocess = useReprocessRunMutation();

  const [tab, setTab] = useState<ProtoTab>('frames');
  const [phoneFrame, setPhoneFrame] = useState(true);
  const [scale, setScale] = useState(250);
  const [tolerance, setTolerance] = useState<number>(
    run.processing_policy?.slice_tolerance ?? run.processing_policy?.tolerance ?? 18,
  );

  useEffect(() => {
    setTolerance(run.processing_policy?.slice_tolerance ?? run.processing_policy?.tolerance ?? 18);
  }, [run.run_id, run.processing_policy?.slice_tolerance, run.processing_policy?.tolerance]);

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

  const renderArtifactCard = (art: ArtifactRecord, usePhone: boolean) => (
    <div
      key={art.id}
      className="group flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)] transition hover:border-indigo-400/50"
    >
      <div
        onClick={() => handleOpenViewer(art)}
        className="relative flex flex-1 cursor-zoom-in items-center justify-center bg-[#0b0d12] p-3"
      >
        <div
          className={
            usePhone
              ? 'overflow-hidden rounded-[22px] border-[5px] border-[#262c3d] bg-black shadow-[0_10px_28px_rgba(0,0,0,0.55)]'
              : 'overflow-hidden rounded-lg'
          }
        >
          <img
            src={thumbUrl(run.run_id, art.path, Math.max(480, scale * 2), run.version, cacheBust)}
            alt={art.label || art.id}
            loading="lazy"
            className="block h-auto max-h-[520px] w-full object-contain"
          />
        </div>
      </div>
      <div className="flex items-center justify-between gap-2 border-t border-[var(--border)] px-2.5 py-2">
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
  );

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
        <div className="flex items-center gap-1">
          {([
            ['frames', `切分 Frames (${orderedFrames.length})`],
            ['design', `设计系统 (${designSystems.length})`],
            ['raw', `原始画布 (${raws.length})`],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`rounded-lg px-3 py-1.5 text-xs font-medium transition cursor-pointer ${
                tab === key
                  ? 'bg-[var(--accent)] text-white'
                  : 'text-[var(--muted)] hover:bg-white/5 hover:text-[var(--text)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-xs text-[var(--muted)]">
          {tab === 'frames' && (
            <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={phoneFrame}
                onChange={(e) => setPhoneFrame(e.target.checked)}
              />
              <span>手机框预览</span>
            </label>
          )}

          <label className="inline-flex items-center gap-1.5">
            <span>缩放</span>
            <input
              type="range"
              min={180}
              max={420}
              step={10}
              value={scale}
              onChange={(e) => setScale(Number(e.target.value))}
              className="w-24 accent-[var(--accent)]"
            />
            <span className="w-9 text-right tabular-nums text-[var(--text)]">{scale}px</span>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span>容差</span>
            <input
              type="number"
              min={0}
              max={120}
              value={tolerance}
              onChange={(e) => setTolerance(Number(e.target.value))}
              className="w-16 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <Button
            variant="ghost"
            onClick={handleReprocess}
            disabled={reprocess.isPending}
            className="px-2.5 py-1 text-xs"
          >
            {reprocess.isPending ? '切图中…' : '重新切图'}
          </Button>
        </div>
      </div>

      {tab === 'frames' && (
        <div className="flex flex-col gap-5">
          {orderedFrames.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
              暂无切分 Frames
            </div>
          ) : (
            <>
              {screens.length > 0 && (
                <section className="flex flex-col gap-2.5">
                  <h4 className="m-0 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    主屏幕 Screens ({screens.length})
                  </h4>
                  <div
                    className="grid gap-3.5"
                    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${scale}px, 1fr))` }}
                  >
                    {screens.map((art) => renderArtifactCard(art, phoneFrame))}
                  </div>
                </section>
              )}

              {components.length > 0 && (
                <section className="flex flex-col gap-2.5">
                  <h4 className="m-0 text-xs font-semibold uppercase tracking-wider text-[var(--muted)]">
                    组件状态 Frames ({components.length})
                  </h4>
                  <div
                    className="grid gap-3.5"
                    style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${scale}px, 1fr))` }}
                  >
                    {components.map((art) => renderArtifactCard(art, phoneFrame))}
                  </div>
                </section>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'design' && (
        designSystems.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
            暂无设计系统图
          </div>
        ) : (
          <div
            className="grid gap-3.5"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(scale, 320)}px, 1fr))` }}
          >
            {designSystems.map((art) => renderArtifactCard(art, false))}
          </div>
        )
      )}

      {tab === 'raw' && (
        raws.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
            暂无原始画布
          </div>
        ) : (
          <div
            className="grid gap-3.5"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${Math.max(scale, 320)}px, 1fr))` }}
          >
            {raws.map((art) => renderArtifactCard(art, false))}
          </div>
        )
      )}
    </div>
  );
}
