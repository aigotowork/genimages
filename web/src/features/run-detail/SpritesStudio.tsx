import { ArtifactActions } from '@/entities/artifact/ArtifactActions';
import { toViewerSlideFromArtifact } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { fileUrl, thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { ArtifactRecord, BoardRecord, PreviewBg, RunManifestDetail } from '@/shared/api/types';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { Loader2, RefreshCw } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type SpritesTab = 'sprites' | 'raw';
type CardSize = 'size-s' | 'size-m' | 'size-l';

const SIZE_MIN_PX: Record<CardSize, number> = {
  'size-s': 170,
  'size-m': 230,
  'size-l': 310,
};

const SIZE_IMG_H: Record<CardSize, string> = {
  'size-s': 'h-28',
  'size-m': 'h-40',
  'size-l': 'h-56',
};

const SIZE_LABEL: Record<CardSize, string> = {
  'size-s': '小图',
  'size-m': '中图',
  'size-l': '大图',
};

const FIELD_CLS =
  'cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]';

export function SpritesStudio({ run, boards }: { run: RunManifestDetail; boards: BoardRecord[] }) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);
  const reprocess = useReprocessRunMutation();

  const initPrefs = usePrefsStore.getState();
  const [tab, setTab] = useState<SpritesTab>('sprites');
  const [bg, setBg] = useState<PreviewBg>(initPrefs.transparentBg);
  const [cardSize, setCardSize] = useState<CardSize>(initPrefs.spriteCardSize);
  const [showGrid, setShowGrid] = useState(initPrefs.showSpriteGrid);
  const [removeHoles, setRemoveHoles] = useState(Boolean(run.processing_policy?.remove_holes));
  const [tolerance, setTolerance] = useState<number>(run.processing_policy?.tolerance ?? 30);
  const [padding, setPadding] = useState<number>(run.processing_policy?.padding ?? 4);

  useEffect(() => {
    setRemoveHoles(Boolean(run.processing_policy?.remove_holes));
    setTolerance(run.processing_policy?.tolerance ?? 30);
    setPadding(run.processing_policy?.padding ?? 4);
  }, [run.processing_policy?.remove_holes, run.processing_policy?.tolerance, run.processing_policy?.padding]);

  const { sprites, raws } = useMemo(() => {
    return {
      sprites: run.artifacts.filter((a) => a.kind === 'sprite_asset'),
      raws: run.artifacts.filter((a) => a.kind === 'raw'),
    };
  }, [run.artifacts]);

  const currentList = tab === 'sprites' ? sprites : raws;

  const handleOpenViewer = (art: ArtifactRecord) => {
    const idx = currentList.findIndex((item) => item.id === art.id);
    const slides = currentList.map((item) => toViewerSlideFromArtifact(run, item, cacheBust));
    openViewer(slides, idx >= 0 ? idx : 0);
  };

  const handleReprocess = async () => {
    try {
      await reprocess.mutateAsync({
        runId: run.run_id,
        payload: {
          tolerance,
          padding,
          remove_holes: removeHoles,
        },
      });
      showToast('已重新抠图');
    } catch (err) {
      showToast(`重抠图失败：${(err as Error).message}`);
    }
  };

  const renderGridOverlay = (cols?: number, rows?: number) => {
    const c = Number(cols) || 0;
    const r = Number(rows) || 0;
    if (c <= 1 && r <= 1) return null;
    const lines: Array<{ x1: string; y1: string; x2: string; y2: string; key: string }> = [];
    for (let i = 1; i < c; i++) {
      const pct = `${(i / c) * 100}%`;
      lines.push({ x1: pct, y1: '0%', x2: pct, y2: '100%', key: `c-${i}` });
    }
    for (let j = 1; j < r; j++) {
      const pct = `${(j / r) * 100}%`;
      lines.push({ x1: '0%', y1: pct, x2: '100%', y2: pct, key: `r-${j}` });
    }
    return (
      <svg className="pointer-events-none absolute inset-0 h-full w-full" preserveAspectRatio="none">
        {lines.map((l) => (
          <line
            key={l.key}
            x1={l.x1}
            y1={l.y1}
            x2={l.x2}
            y2={l.y2}
            stroke="#6366f1"
            strokeWidth="1.5"
            strokeDasharray="6 4"
            strokeOpacity="0.8"
          />
        ))}
      </svg>
    );
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-3 shadow-[var(--shadow-sm)]">
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="inline-flex items-center rounded-[10px] bg-[var(--panel-3)] p-1">
            {(
              [
                ['sprites', `单体素材 (${sprites.length})`],
                ['raw', `原始图集 (${raws.length})`],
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

          <div className="flex flex-wrap items-center gap-2 text-[12px] text-[var(--text-2)]">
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

            {tab === 'sprites' ? (
              <fieldset
                className="m-0 inline-flex min-w-0 items-center rounded-[10px] border-0 bg-[var(--panel-3)] p-0.5"
                aria-label="卡片尺寸"
              >
                {(['size-s', 'size-m', 'size-l'] as CardSize[]).map((size) => (
                  <button
                    key={size}
                    type="button"
                    onClick={() => setCardSize(size)}
                    aria-pressed={cardSize === size}
                    className={`cursor-pointer rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
                      cardSize === size
                        ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {SIZE_LABEL[size]}
                  </button>
                ))}
              </fieldset>
            ) : (
              <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                <input type="checkbox" checked={showGrid} onChange={(e) => setShowGrid(e.target.checked)} />
                <span>网格切线</span>
              </label>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 border-t border-[var(--border)] pt-3 text-[12px] text-[var(--text-2)]">
          <span className="rounded-md bg-[var(--panel-3)] px-1.5 py-0.5 text-[11px] font-semibold text-[var(--text-2)]">
            重抠图参数
          </span>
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
          <label className="inline-flex items-center gap-1.5">
            <span className="text-[var(--muted)]">留白</span>
            <input
              type="number"
              min={0}
              max={64}
              value={padding}
              onChange={(e) => setPadding(Number(e.target.value))}
              className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>
          <Button
            variant="primary"
            onClick={handleReprocess}
            disabled={reprocess.isPending}
            className="ml-auto px-3 py-1.5 text-xs"
          >
            {reprocess.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5" />
            )}
            {reprocess.isPending ? '抠图中…' : '重新抠图'}
          </Button>
        </div>
      </div>

      {tab === 'sprites' &&
        (sprites.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
            暂无单体素材
          </div>
        ) : (
          <div
            className="grid gap-3.5"
            style={{ gridTemplateColumns: `repeat(auto-fill, minmax(${SIZE_MIN_PX[cardSize]}px, 1fr))` }}
          >
            {sprites.map((art) => (
              <div
                key={art.id}
                className="group flex min-w-0 flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)]"
              >
                <div
                  onClick={() => handleOpenViewer(art)}
                  className={`relative flex cursor-zoom-in items-center justify-center p-3 ${SIZE_IMG_H[cardSize]} ${bg}`}
                >
                  <SmartImage
                    src={thumbUrl(run.run_id, art.path, 360, run.version, cacheBust)}
                    alt={art.label || art.id}
                    className="max-h-full max-w-full object-contain"
                  />
                  <div className="secondary-actions absolute top-2 right-2 flex items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--panel)]/92 p-1 shadow-[var(--shadow-sm)] backdrop-blur-sm">
                    <ArtifactActions
                      mode="secondary"
                      runId={run.run_id}
                      runDir={run.run_dir}
                      group={run.group}
                      version={run.version}
                      artifact={art}
                      boards={boards}
                    />
                  </div>
                </div>
                <div className="flex flex-1 flex-col gap-2 border-t border-[var(--border)] p-3">
                  <div
                    className="line-clamp-2 text-[12.5px] leading-snug font-medium text-[var(--text)]"
                    title={art.label || art.id}
                  >
                    {art.label || art.id}
                  </div>
                  <div className="mt-auto flex items-center justify-between gap-2">
                    <span className="text-[11px] tabular-nums text-[var(--muted)]">
                      {art.width}×{art.height}
                    </span>
                    <ArtifactActions mode="review" runId={run.run_id} artifact={art} boards={boards} />
                  </div>
                </div>
              </div>
            ))}
          </div>
        ))}

      {tab === 'raw' &&
        (raws.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/60 py-14 text-center text-xs text-[var(--muted)]">
            暂无原始图集
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {raws.map((art, idx) => {
              const grid = run.jobs?.[idx]?.metadata?.grid || run.processing_policy?.grid;
              return (
                <div
                  key={art.id}
                  className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
                >
                  <div
                    onClick={() => handleOpenViewer(art)}
                    className={`relative flex cursor-zoom-in items-center justify-center p-3 ${bg}`}
                  >
                    <div className="relative inline-block max-w-full">
                      <SmartImage
                        src={fileUrl(run.run_id, art.path, run.version, cacheBust)}
                        alt={art.label || art.id}
                        fill={false}
                        wrapperClassName="min-h-[180px]"
                        className="block max-h-[460px] max-w-full object-contain"
                      />
                      {showGrid && renderGridOverlay(grid?.cols, grid?.rows)}
                    </div>
                  </div>
                  <div className="flex flex-col gap-2 border-t border-[var(--border)] px-3.5 py-3">
                    <div className="min-w-0">
                      <div className="truncate text-[12.5px] font-medium text-[var(--text)]">
                        {art.label || art.id}
                        {grid?.cols && grid?.rows ? ` (${grid.cols}×${grid.rows})` : ''}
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
            })}
          </div>
        ))}
    </div>
  );
}
