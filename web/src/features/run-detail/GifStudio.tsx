import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { copyToClipboard, fileUrl, thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { ArtifactRecord, PreviewBg, RunManifestDetail } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, LinkButton } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { Pause, Play, Plus, SkipBack, SkipForward, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { alignmentLabels } from './RunMetadata';

function parseInitialDelay(run: RunManifestDetail): number {
  const rawMs = run.mode_config?.delay_ms;
  if (typeof rawMs === 'number' && Number.isFinite(rawMs) && rawMs > 0) return rawMs;
  const rawStr = run.mode_config?.delay;
  if (typeof rawStr === 'string') {
    const n = Number.parseInt(rawStr, 10);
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

const FIELD_CLS =
  'cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]';

export function GifStudio({
  run,
  onDirtyChange,
}: { run: RunManifestDetail; onDirtyChange: (dirty: boolean) => void }) {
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

  const initPrefs = usePrefsStore.getState();
  const [bg, setBg] = useState<PreviewBg>(initPrefs.transparentBg);
  const [speed, setSpeed] = useState<number>(1);
  const [pixelated, setPixelated] = useState(initPrefs.gifPixelated);
  const [pingPong, setPingPong] = useState(initPingPong);
  const [delayMs, setDelayMs] = useState(initDelay);
  const [align, setAlign] = useState<string>(initAlign);
  const [removeHoles, setRemoveHoles] = useState(initRemoveHoles);
  const [tolerance, setTolerance] = useState<number>(initTolerance);
  const [disabledFrames, setDisabledFrames] = useState<number[]>(initDisabled);

  const [playing, setPlaying] = useState(true);
  const [seqCursor, setSeqCursor] = useState(0);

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

  useEffect(() => onDirtyChange(dirty), [dirty, onDirtyChange]);
  const canExclude = new Set(activeFrames.map((f, i) => f.frame_index ?? i)).size > 1;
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
    const nextIdx =
      ((((curIdx >= 0 ? curIdx : 0) + delta) % activeFrames.length) + activeFrames.length) %
      activeFrames.length;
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
      if (!exists && !canExclude) return prev;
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
    if (!activeFrames.length || reprocess.isPending) return;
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

  const rowTag =
    'inline-flex flex-none items-center rounded-md bg-[var(--panel-3)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-2)]';

  return (
    <div className="flex flex-col gap-4">
      {/* Preview controls + server composition controls, visually separated by intent */}
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center gap-2.5 text-[12px] text-[var(--text-2)]">
          <span className={rowTag}>即时预览</span>
          <select
            aria-label="预览底色"
            value={bg}
            onChange={(e) => setBg(e.target.value as PreviewBg)}
            className={FIELD_CLS}
          >
            <option value="bg-checker">棋盘格底</option>
            <option value="bg-light">纯白底</option>
            <option value="bg-dark">暗黑底</option>
            <option value="bg-green">绿幕底</option>
          </select>

          <select
            aria-label="播放倍速"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            className={FIELD_CLS}
          >
            <option value={0.25}>0.25x</option>
            <option value={0.5}>0.5x</option>
            <option value={1}>1x</option>
            <option value={1.5}>1.5x</option>
            <option value={2}>2x</option>
          </select>

          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input type="checkbox" checked={pixelated} onChange={(e) => setPixelated(e.target.checked)} />
            <span>像素清晰</span>
          </label>
        </div>

        <fieldset
          disabled={reprocess.isPending}
          className="m-0 flex min-w-0 flex-wrap items-center gap-2.5 border-t border-[var(--border)] pt-3 text-[12px] text-[var(--text-2)]"
        >
          <span className={rowTag}>服务端合成</span>
          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input type="checkbox" checked={pingPong} onChange={(e) => setPingPong(e.target.checked)} />
            <span>往返循环</span>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--muted)]">延迟</span>
            <input
              type="number"
              min={16}
              max={2000}
              step={10}
              value={delayMs}
              onChange={(e) => setDelayMs(Math.max(16, Number(e.target.value) || 80))}
              className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <span className="text-[var(--muted)]">ms</span>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--muted)]">对齐</span>
            <select value={align} onChange={(e) => setAlign(e.target.value)} className={FIELD_CLS}>
              {Object.entries(alignmentLabels).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>

          <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
            <input type="checkbox" checked={removeHoles} onChange={(e) => setRemoveHoles(e.target.checked)} />
            <span>抠内部空洞</span>
          </label>

          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--muted)]">容差</span>
            <input
              type="number"
              min={0}
              max={150}
              value={tolerance}
              onChange={(e) => setTolerance(Number(e.target.value))}
              className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <Button
            variant={dirty ? 'primary' : 'ghost'}
            onClick={handleReprocess}
            disabled={reprocess.isPending || !activeFrames.length}
            className="px-3 py-1.5 text-xs"
          >
            {dirty && <span className="h-1.5 w-1.5 rounded-full bg-current" />}
            {reprocess.isPending ? '合成中…' : dirty ? '重新合成 *' : '重新合成'}
          </Button>

          <div className="ml-auto flex flex-wrap items-center gap-1.5">
            {gifArt && (
              <LinkButton
                variant="mini"
                href={fileUrl(run.run_id, gifArt.path, run.version, cacheBust)}
                download
              >
                下载 GIF
              </LinkButton>
            )}
            {webpArt && (
              <LinkButton
                variant="mini"
                href={fileUrl(run.run_id, webpArt.path, run.version, cacheBust)}
                download
              >
                下载 WebP
              </LinkButton>
            )}
            {gifAbsPath && (
              <Button variant="mini" onClick={() => copyToClipboard(gifAbsPath, '已复制 GIF 绝对路径')}>
                复制 GIF 路径
              </Button>
            )}
          </div>
        </fieldset>
      </div>

      <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]">
        <div
          onClick={handleOpenStageViewer}
          className={`flex h-[200px] w-full max-w-[560px] cursor-zoom-in items-center justify-center overflow-hidden rounded-xl border border-[var(--border)] p-4 sm:h-[340px] ${bg}`}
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

        <div className="flex flex-wrap items-center justify-center gap-2">
          <Button
            variant="ghost"
            onClick={() => stepFrame(-1)}
            className="h-8 px-2.5 py-1 text-xs"
            title="上一帧 (←)"
            aria-label="上一帧"
          >
            <SkipBack className="h-3.5 w-3.5" />
          </Button>
          <Button
            variant="primary"
            onClick={() => setPlaying((p) => !p)}
            className="h-8 min-w-[92px] px-3.5 py-1 text-xs"
            title="播放 / 暂停 (Space)"
          >
            {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {playing ? '暂停' : '播放'}
          </Button>
          <Button
            variant="ghost"
            onClick={() => stepFrame(1)}
            className="h-8 px-2.5 py-1 text-xs"
            title="下一帧 (→)"
            aria-label="下一帧"
          >
            <SkipForward className="h-3.5 w-3.5" />
          </Button>
          <span className="ml-2 text-[12px] tabular-nums text-[var(--muted)]">
            有效帧 {activeFrames.length} / {frames.length}
            {!useNativeAnim && currentFrame ? ` · 当前 #${(currentFrame.frame_index ?? 0) + 1}` : ''}
            {useNativeAnim ? ' · 合成预览' : ''}
          </span>
        </div>
      </div>

      <div className="flex flex-col gap-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
          <span>帧序列 · 横向滚动查看</span>
          <div className="flex items-center gap-2">
            {!canExclude && <output className="font-medium text-amber-700">至少保留 1 帧</output>}
            {disabledFrames.length > 0 && (
              <Button variant="mini" disabled={reprocess.isPending} onClick={() => setDisabledFrames([])}>
                恢复全部帧
              </Button>
            )}
            <span className="hidden md:inline">← / → 步进 · Space 播放/暂停</span>
          </div>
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
                className={`relative flex w-24 flex-none flex-col overflow-hidden rounded-xl border bg-[var(--panel)] transition ${
                  isDisabled
                    ? 'border-dashed border-red-300 opacity-50'
                    : isCurrent
                      ? 'cursor-pointer border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                      : 'cursor-pointer border-[var(--border)] hover:border-[var(--border-strong)]'
                }`}
              >
                <button
                  type="button"
                  disabled={reprocess.isPending || (!isDisabled && !canExclude)}
                  title={isDisabled ? '恢复此帧' : !canExclude ? '至少保留 1 帧' : '剔除此帧'}
                  aria-label={isDisabled ? '恢复此帧' : '剔除此帧'}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleFrameDisabled(fIdx);
                  }}
                  className={`absolute top-1 right-1 z-10 flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border text-[11px] font-bold shadow-sm backdrop-blur-sm transition-colors disabled:opacity-40 ${
                    isDisabled
                      ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)] hover:brightness-110'
                      : 'border-[var(--danger-border)] bg-[var(--panel)]/90 text-[var(--danger)] hover:bg-[var(--danger-soft)]'
                  }`}
                >
                  {isDisabled ? <Plus className="h-3 w-3" /> : <X className="h-3 w-3" />}
                </button>
                <div className={`flex h-20 items-center justify-center p-1.5 ${bg}`}>
                  <SmartImage
                    src={thumbUrl(run.run_id, art.path, 160, run.version, cacheBust)}
                    alt={art.label || `Frame ${fIdx + 1}`}
                    retryable={false}
                    className={`max-h-full max-w-full object-contain ${pixelated ? 'pixelated' : ''}`}
                  />
                </div>
                <div className="flex items-center justify-between bg-[var(--panel-2)] px-1.5 py-1 text-[10px] text-[var(--muted)]">
                  <span className={isDisabled ? 'line-through' : ''}>#{fIdx + 1}</span>
                  <span className="tabular-nums">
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
