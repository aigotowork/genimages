import { useEffect, useMemo, useState } from 'react';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { copyToClipboard, fileUrl, thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { ArtifactRecord, PreviewBg, RunManifestDetail } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';

function parseInitialDelay(run: RunManifestDetail): number {
  const rawMs = run.mode_config?.delay_ms;
  if (typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs > 0) return rawMs;
  const rawStr = run.mode_config?.delay;
  if (typeof rawStr === 'string') {
    const n = parseInt(rawStr, 10);
    if (Number.isFinite(n) && n > 0) return n;
  }
  return 80;
}

function getInitialDisabled(run: RunManifestDetail, frames: ArtifactRecord[]): number[] {
  if (Array.isArray(run.processing_policy?.disabled_frames)) {
    return [...run.processing_policy.disabled_frames].sort((a, b) => a - b);
  }
  return frames
    .map((f, idx) => (f.disabled ? (f.frame_index ?? idx) : -1))
    .filter((i) => i >= 0)
    .sort((a, b) => a - b);
}

function arraysEqual(a: number[], b: number[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

export function GifStudio({ run }: { run: RunManifestDetail }) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);
  const reprocess = useReprocessRunMutation();

  const frames = useMemo(
    () =>
      run.artifacts
        .filter((a) => a.kind === 'gif_frame')
        .sort((a, b) => (a.frame_index ?? 0) - (b.frame_index ?? 0)),
    [run.artifacts],
  );
  const gifArt = useMemo(() => run.artifacts.find((a) => a.kind === 'animation_gif'), [run.artifacts]);
  const webpArt = useMemo(() => run.artifacts.find((a) => a.kind === 'animation_webp'), [run.artifacts]);

  const initDelay = useMemo(() => parseInitialDelay(run), [run]);
  const initPingPong = Boolean(run.processing_policy?.ping_pong);
  const initAlign = run.processing_policy?.align || 'bottom-center';
  const initRemoveHoles = Boolean(run.processing_policy?.remove_holes);
  const initTolerance = run.processing_policy?.tolerance ?? 30;
  const initDisabled = useMemo(() => getInitialDisabled(run, frames), [run, frames]);

  const [bg, setBg] = useState<PreviewBg>('bg-checker');
  const [speed, setSpeed] = useState<number>(1);
  const [pixelated, setPixelated] = useState(false);
  const [pingPong, setPingPong] = useState(initPingPong);
  const [delayMs, setDelayMs] = useState(initDelay);
  const [align, setAlign] = useState<string>(initAlign);
  const [removeHoles, setRemoveHoles] = useState(initRemoveHoles);
  const [tolerance, setTolerance] = useState<number>(initTolerance);
  const [disabledFrames, setDisabledFrames] = useState<number[]>(initDisabled);

  const [playing, setPlaying] = useState(true);
  const [seqCursor, setSeqCursor] = useState(0);

  useEffect(() => {
    setPingPong(initPingPong);
    setDelayMs(initDelay);
    setAlign(initAlign);
    setRemoveHoles(initRemoveHoles);
    setTolerance(initTolerance);
    setDisabledFrames(initDisabled);
    setSeqCursor(0);
  }, [run.run_id, initPingPong, initDelay, initAlign, initRemoveHoles, initTolerance, initDisabled]);

  const disabledSet = useMemo(() => new Set(disabledFrames), [disabledFrames]);

  const dirty =
    delayMs !== initDelay ||
    pingPong !== initPingPong ||
    align !== initAlign ||
    removeHoles !== initRemoveHoles ||
    tolerance !== initTolerance ||
    !arraysEqual(disabledFrames, initDisabled);

  const activeFrames = useMemo(
    () => frames.filter((f, idx) => !disabledSet.has(f.frame_index ?? idx)),
    [frames, disabledSet],
  );

  const playbackSequence = useMemo(() => {
    if (activeFrames.length === 0) return [];
    if (!pingPong || activeFrames.length <= 2) return activeFrames;
    return [...activeFrames, ...activeFrames.slice(1, -1).reverse()];
  }, [activeFrames, pingPong]);

  const useNativeAnim = playing && speed === 1 && !dirty && Boolean(webpArt || gifArt);

  useEffect(() => {
    if (!playing || useNativeAnim || playbackSequence.length <= 1) return;
    const stepMs = Math.max(16, Math.round(delayMs / speed));
    const id = window.setInterval(() => {
      setSeqCursor((c) => (c + 1) % playbackSequence.length);
    }, stepMs);
    return () => window.clearInterval(id);
  }, [playing, useNativeAnim, playbackSequence.length, delayMs, speed]);

  const safeCursor = playbackSequence.length > 0 ? seqCursor % playbackSequence.length : 0;
  const currentFrame = playbackSequence[safeCursor] ?? activeFrames[0] ?? frames[0];

  const stepFrame = (delta: number) => {
    if (activeFrames.length === 0) return;
    setPlaying(false);
    const curId = currentFrame?.id;
    const curIdx = activeFrames.findIndex((f) => f.id === curId);
    const nextIdx = (((curIdx >= 0 ? curIdx : 0) + delta) % activeFrames.length + activeFrames.length) % activeFrames.length;
    setSeqCursor(nextIdx);
  };

  useKeyScope('detail', true, (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepFrame(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepFrame(1);
    } else if (e.key === ' ') {
      e.preventDefault();
      setPlaying((p) => !p);
    }
  });

  const toggleFrameDisabled = (frameIdx: number) => {
    setDisabledFrames((prev) => {
      const exists = prev.includes(frameIdx);
      const next = exists ? prev.filter((i) => i !== frameIdx) : [...prev, frameIdx].sort((a, b) => a - b);
      return next;
    });
  };

  const handleSeekFrame = (art: ArtifactRecord) => {
    const activeIdx = activeFrames.findIndex((f) => f.id === art.id);
    if (activeIdx >= 0) {
      setPlaying(false);
      setSeqCursor(activeIdx);
    }
  };

  const handleReprocess = async () => {
    try {
      await reprocess.mutateAsync({
        runId: run.run_id,
        payload: {
          delay_ms: delayMs,
          ping_pong: pingPong,
          align,
          remove_holes: removeHoles,
          tolerance,
          disabled_frames: disabledFrames,
        },
      });
      showToast('已重新合成动图');
    } catch (err) {
      showToast(`重新合成失败：${(err as Error).message}`);
    }
  };

  const handleOpenStageViewer = () => {
    const queue: ArtifactRecord[] = [];
    if (webpArt) queue.push(webpArt);
    if (gifArt) queue.push(gifArt);
    queue.push(...frames);
    const slides = queue.map((a) => toViewerSlideFromArtifact(run, a, cacheBust));
    if (!slides.length) return;
    const targetId = useNativeAnim ? (webpArt ?? gifArt)?.id : currentFrame?.id;
    const idx = targetId ? queue.findIndex((a) => a.id === targetId) : 0;
    openViewer(slides, idx >= 0 ? idx : 0);
  };

  const gifAbsPath = gifArt ? (run.run_dir ? `${run.run_dir}/${gifArt.path}` : gifArt.abs_path || '') : '';
  const stageArt = useNativeAnim ? (webpArt ?? gifArt) : currentFrame;
  const stageSrc = stageArt ? fileUrl(run.run_id, stageArt.path, run.version, cacheBust) : '';

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-xs text-[var(--muted)]">
        <select
          aria-label="预览底色"
          value={bg}
          onChange={(e) => setBg(e.target.value as PreviewBg)}
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          <option value="bg-checker">棋盘格底</option>
          <option value="bg-dark">暗黑底</option>
          <option value="bg-light">纯白底</option>
          <option value="bg-green">绿幕底</option>
        </select>

        <select
          aria-label="播放倍速"
          value={speed}
          onChange={(e) => setSpeed(Number(e.target.value))}
          className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
        >
          <option value={0.25}>0.25x</option>
          <option value={0.5}>0.5x</option>
          <option value={1}>1x</option>
          <option value={1.5}>1.5x</option>
          <option value={2}>2x</option>
        </select>

        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={pixelated} onChange={(e) => setPixelated(e.target.checked)} />
          <span>像素清晰</span>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input type="checkbox" checked={pingPong} onChange={(e) => setPingPong(e.target.checked)} />
          <span>往返循环</span>
        </label>

        <label className="inline-flex items-center gap-1">
          <span>延迟(ms)</span>
          <input
            type="number"
            min={16}
            max={2000}
            step={10}
            value={delayMs}
            onChange={(e) => setDelayMs(Math.max(16, Number(e.target.value) || 80))}
            className="w-16 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </label>

        <label className="inline-flex items-center gap-1">
          <span>对齐</span>
          <select
            value={align}
            onChange={(e) => setAlign(e.target.value)}
            className="rounded-md border border-[var(--border)] bg-[var(--bg)] px-2 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            <option value="cell">cell</option>
            <option value="center">center</option>
            <option value="bottom-center">bottom-center</option>
          </select>
        </label>

        <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
          <input
            type="checkbox"
            checked={removeHoles}
            onChange={(e) => setRemoveHoles(e.target.checked)}
          />
          <span>抠内部空洞</span>
        </label>

        <label className="inline-flex items-center gap-1">
          <span>容差</span>
          <input
            type="number"
            min={0}
            max={150}
            value={tolerance}
            onChange={(e) => setTolerance(Number(e.target.value))}
            className="w-14 rounded-md border border-[var(--border)] bg-[var(--bg)] px-1.5 py-1 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </label>

        <Button
          variant="ghost"
          onClick={handleReprocess}
          disabled={reprocess.isPending}
          className={`px-2.5 py-1 text-xs ${
            dirty
              ? '!border-amber-400/65 !bg-amber-500/20 !text-amber-200 hover:!bg-amber-500/30'
              : ''
          }`}
        >
          {reprocess.isPending ? '合成中…' : dirty ? '重新合成 *' : '重新合成'}
        </Button>

        <div className="ml-auto flex items-center gap-1.5">
          {gifArt && (
            <LinkButton
              variant="mini"
              href={fileUrl(run.run_id, gifArt.path, run.version, cacheBust)}
              download
              className="px-2 py-1"
            >
              下载 GIF
            </LinkButton>
          )}
          {webpArt && (
            <LinkButton
              variant="mini"
              href={fileUrl(run.run_id, webpArt.path, run.version, cacheBust)}
              download
              className="px-2 py-1"
            >
              下载 WebP
            </LinkButton>
          )}
          {gifAbsPath && (
            <Button
              variant="mini"
              onClick={() => copyToClipboard(gifAbsPath, '已复制 GIF 绝对路径')}
              className="px-2 py-1"
            >
              复制 GIF 路径
            </Button>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-4">
        <div
          onClick={handleOpenStageViewer}
          className={`flex h-[320px] w-full max-w-[520px] cursor-zoom-in items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] p-4 ${bg}`}
        >
          {stageSrc ? (
            <img
              src={stageSrc}
              alt={stageArt?.label || run.title}
              className={`max-h-full max-w-full object-contain ${pixelated ? 'pixelated' : ''}`}
            />
          ) : (
            <span className="text-xs text-[var(--muted)]">暂无可播放帧</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Button variant="ghost" onClick={() => stepFrame(-1)} className="px-2.5 py-1 text-xs" title="上一帧 (←)">
            ◀ 上一帧
          </Button>
          <Button
            variant="primary"
            onClick={() => setPlaying((p) => !p)}
            className="min-w-[84px] px-3 py-1 text-xs"
            title="播放 / 暂停 (Space)"
          >
            {playing ? '⏸ 暂停' : '▶ 播放'}
          </Button>
          <Button variant="ghost" onClick={() => stepFrame(1)} className="px-2.5 py-1 text-xs" title="下一帧 (→)">
            下一帧 ▶
          </Button>
          <span className="ml-2 text-xs tabular-nums text-[var(--muted)]">
            有效帧 {activeFrames.length} / {frames.length}
            {!useNativeAnim && currentFrame ? ` · 当前 #${(currentFrame.frame_index ?? 0) + 1}` : ''}
            {useNativeAnim ? ' · 合成预览' : ''}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <div className="flex items-center justify-between text-xs text-[var(--muted)]">
          <span>帧序列（点击定位，右上角 × / + 剔除或恢复帧）</span>
          <span>快捷键：← / → 步进，Space 播放/暂停</span>
        </div>
        <div className="flex gap-2 overflow-x-auto pb-2">
          {frames.map((art, idx) => {
            const fIdx = art.frame_index ?? idx;
            const isDisabled = disabledSet.has(fIdx);
            const isCurrent = !useNativeAnim && currentFrame?.id === art.id;
            return (
              <div
                key={art.id}
                onClick={() => !isDisabled && handleSeekFrame(art)}
                className={`relative flex w-24 flex-none flex-col overflow-hidden rounded-lg border transition ${
                  isDisabled
                    ? 'border-dashed border-red-500/40 opacity-45'
                    : isCurrent
                      ? 'border-[var(--accent)] ring-2 ring-indigo-500/40 cursor-pointer'
                      : 'border-[var(--border)] hover:border-slate-500 cursor-pointer'
                }`}
              >
                <button
                  type="button"
                  title={isDisabled ? '恢复此帧' : '剔除此帧'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFrameDisabled(fIdx);
                  }}
                  className={`absolute right-1 top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full border text-[11px] font-bold transition cursor-pointer ${
                    isDisabled
                      ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200 hover:bg-emerald-500/40'
                      : 'border-red-400/50 bg-black/70 text-red-300 hover:bg-red-500/40'
                  }`}
                >
                  {isDisabled ? '+' : '×'}
                </button>
                <div className={`flex h-20 items-center justify-center p-1.5 ${bg}`}>
                  <img
                    src={thumbUrl(run.run_id, art.path, 160, run.version, cacheBust)}
                    alt={art.label || `Frame ${fIdx + 1}`}
                    loading="lazy"
                    className={`max-h-full max-w-full object-contain ${pixelated ? 'pixelated' : ''}`}
                  />
                </div>
                <div className="flex items-center justify-between bg-[var(--panel-2)] px-1.5 py-1 text-[10px] text-[var(--muted)]">
                  <span className={isDisabled ? 'line-through' : ''}>#{fIdx + 1}</span>
                  <span>
                    {art.width}×{art.height}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
