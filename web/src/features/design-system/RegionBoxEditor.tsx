import { parseRegionsText } from '@/features/design-system/model';
import type { VisualRegion, VisualRegionKind } from '@/shared/api/types';
import { Crosshair, X } from 'lucide-react';
import { type PointerEvent, useMemo, useRef, useState } from 'react';

export interface RegionKindStyle {
  kind: VisualRegionKind;
  label: string;
  stroke: string;
  fill: string;
  badgeBg: string;
}

export const REGION_KIND_OPTIONS: RegionKindStyle[] = [
  {
    kind: 'text',
    label: 'Text 文本',
    stroke: '#38bdf8',
    fill: 'rgba(56, 189, 248, 0.16)',
    badgeBg: '#0284c7',
  },
  {
    kind: 'plate',
    label: 'Plate 底板',
    stroke: '#a78bfa',
    fill: 'rgba(167, 139, 250, 0.16)',
    badgeBg: '#7c3aed',
  },
  {
    kind: 'chrome',
    label: 'Chrome 壳层',
    stroke: '#fbbf24',
    fill: 'rgba(251, 191, 36, 0.16)',
    badgeBg: '#d97706',
  },
  {
    kind: 'image',
    label: 'Image 图像',
    stroke: '#34d399',
    fill: 'rgba(52, 211, 153, 0.16)',
    badgeBg: '#059669',
  },
  {
    kind: 'texture',
    label: 'Texture 纹理',
    stroke: '#f472b6',
    fill: 'rgba(244, 114, 182, 0.16)',
    badgeBg: '#db2777',
  },
  {
    kind: 'control',
    label: 'Control 控件',
    stroke: '#fb7185',
    fill: 'rgba(251, 113, 133, 0.16)',
    badgeBg: '#e11d48',
  },
];

const KIND_STYLE_MAP: Record<VisualRegionKind, RegionKindStyle> = Object.fromEntries(
  REGION_KIND_OPTIONS.map((opt) => [opt.kind, opt]),
) as Record<VisualRegionKind, RegionKindStyle>;

export function clampNormalized(value: number): number {
  const clamped = Math.min(1, Math.max(0, Number.isFinite(value) ? value : 0));
  return Math.round(clamped * 1000) / 1000;
}

export function normalizeDragBox(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
  minSize = 0.02,
): [number, number, number, number] | null {
  const sx = clampNormalized(startX);
  const sy = clampNormalized(startY);
  const ex = clampNormalized(endX);
  const ey = clampNormalized(endY);

  const x = Math.min(sx, ex);
  const y = Math.min(sy, ey);
  const rawW = Math.abs(ex - sx);
  const rawH = Math.abs(ey - sy);

  const w = clampNormalized(Math.min(rawW, 1 - x));
  const h = clampNormalized(Math.min(rawH, 1 - y));

  if (w < minSize || h < minSize) return null;
  return [x, y, w, h];
}

export function formatRegionsText(regions: VisualRegion[]): string {
  return regions
    .map((r) => `${r.id}:${r.kind}:${r.bbox.map((n) => clampNormalized(n)).join(',')}`)
    .join('\n');
}

export function nextRegionId(kind: VisualRegionKind, existing: VisualRegion[]): string {
  const used = new Set(existing.map((r) => r.id));
  let idx = 1;
  while (used.has(`${kind}_${idx}`)) {
    idx += 1;
  }
  return `${kind}_${idx}`;
}

export interface RegionBoxEditorProps {
  imageUrl?: string;
  imageAlt?: string;
  regionsText: string;
  onRegionsTextChange: (next: string) => void;
}

interface DragState {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

export function RegionBoxEditor({
  imageUrl,
  imageAlt,
  regionsText,
  onRegionsTextChange,
}: RegionBoxEditorProps) {
  const [activeKind, setActiveKind] = useState<VisualRegionKind>('plate');
  const [drag, setDrag] = useState<DragState | null>(null);
  const [imgError, setImgError] = useState(false);
  const canvasRef = useRef<HTMLDivElement | null>(null);

  const parsed = useMemo(() => parseRegionsText(regionsText), [regionsText]);
  const regions = parsed.ok ? parsed.regions : [];

  const getNormalizedPoint = (e: PointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clampNormalized((e.clientX - rect.left) / rect.width),
      y: clampNormalized((e.clientY - rect.top) / rect.height),
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    setDrag({ startX: pt.x, startY: pt.y, endX: pt.x, endY: pt.y });
  };

  const handlePointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    const pt = getNormalizedPoint(e);
    if (!pt) return;
    setDrag((prev) => (prev ? { ...prev, endX: pt.x, endY: pt.y } : null));
  };

  const finishDrag = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pt = getNormalizedPoint(e);
    const endX = pt ? pt.x : drag.endX;
    const endY = pt ? pt.y : drag.endY;
    const bbox = normalizeDragBox(drag.startX, drag.startY, endX, endY);
    setDrag(null);
    if (!bbox) return;

    const nextRegion: VisualRegion = {
      id: nextRegionId(activeKind, regions),
      kind: activeKind,
      bbox,
    };
    onRegionsTextChange(formatRegionsText([...regions, nextRegion]));
  };

  const handleRemoveRegion = (id: string) => {
    const next = regions.filter((r) => r.id !== id);
    onRegionsTextChange(formatRegionsText(next));
  };

  const draftBox = drag ? normalizeDragBox(drag.startX, drag.startY, drag.endX, drag.endY, 0.005) : null;
  const activeStyle = KIND_STYLE_MAP[activeKind];

  return (
    <div className="flex flex-col gap-2">
      {/* Kind Picker Bar */}
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <fieldset className="m-0 flex flex-wrap items-center gap-1 border-0 p-0">
          <legend className="sr-only">选择框选区域类型</legend>
          {REGION_KIND_OPTIONS.map((opt) => {
            const selected = activeKind === opt.kind;
            return (
              <button
                key={opt.kind}
                type="button"
                aria-pressed={selected}
                onClick={() => setActiveKind(opt.kind)}
                className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-md border px-2.5 font-mono text-[11px] font-medium transition-colors ${
                  selected
                    ? 'border-[var(--accent)] bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                    : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                }`}
              >
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: opt.stroke }} />
                {opt.label}
              </button>
            );
          })}
        </fieldset>
        <span className="inline-flex items-center gap-1 text-[10.5px] text-[var(--muted)]">
          <Crosshair className="h-3 w-3" />
          拖拽框选归一化区域
        </span>
      </div>

      {/* Interactive Image Canvas */}
      {imageUrl && !imgError ? (
        <div className="flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel-3)] px-2 pt-6 pb-2">
          <div
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={finishDrag}
            onPointerCancel={() => setDrag(null)}
            className="relative inline-block max-w-full cursor-crosshair touch-none rounded-lg shadow-sm select-none"
          >
            <img
              src={imageUrl}
              alt={imageAlt || '视觉基准预览图'}
              draggable={false}
              onError={() => setImgError(true)}
              className="pointer-events-none block h-auto max-h-[300px] w-auto max-w-full rounded-lg"
            />

            {/* Existing Regions */}
            {regions.map((r) => {
              const style = KIND_STYLE_MAP[r.kind] ?? REGION_KIND_OPTIONS[0];
              const [x, y, w, h] = r.bbox;
              const placeOutsideTop = y >= 0.06;
              return (
                <div
                  key={r.id}
                  style={{
                    left: `${x * 100}%`,
                    top: `${y * 100}%`,
                    width: `${w * 100}%`,
                    height: `${h * 100}%`,
                    borderColor: style.stroke,
                    backgroundColor: style.fill,
                  }}
                  className="absolute box-border border-2 transition-colors"
                >
                  <span
                    style={{ backgroundColor: style.badgeBg }}
                    className={`pointer-events-none absolute left-[-2px] max-w-[calc(100%-30px)] truncate rounded px-1.5 py-0.5 font-mono text-[10px] leading-tight font-semibold text-white shadow-sm ${
                      placeOutsideTop ? '-top-[22px]' : 'top-0.5 left-0.5 opacity-90'
                    }`}
                  >
                    {r.id} · {r.kind}
                  </span>
                  <button
                    type="button"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      handleRemoveRegion(r.id);
                    }}
                    aria-label={`删除区域 ${r.id}`}
                    title={`删除区域 ${r.id}`}
                    className="pointer-events-auto absolute top-0.5 right-0.5 flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded bg-black/80 text-white shadow-sm transition-colors hover:bg-[var(--danger)]"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })}

            {/* Active Draft Drag Box */}
            {draftBox && (
              <div
                style={{
                  left: `${draftBox[0] * 100}%`,
                  top: `${draftBox[1] * 100}%`,
                  width: `${draftBox[2] * 100}%`,
                  height: `${draftBox[3] * 100}%`,
                  borderColor: activeStyle.stroke,
                  backgroundColor: activeStyle.fill,
                }}
                className="pointer-events-none absolute box-border border-2 border-dashed"
              />
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] px-3 py-4 text-center text-[11.5px] text-[var(--muted)]">
          暂无可交互预览图，请直接在下方文本框输入或粘贴归一化区域坐标。
        </div>
      )}

      {!parsed.ok && regionsText.trim() && (
        <div className="text-[11px] text-[var(--danger)]">
          区域文本待修正（修正后将自动同步到画布）：{parsed.error}
        </div>
      )}
    </div>
  );
}
