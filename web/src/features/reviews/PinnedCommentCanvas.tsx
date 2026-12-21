import { clampUnit, formatPinLocation } from '@/features/reviews/feedbackFormat';
import { fileUrl } from '@/shared/api/client';
import type { CommentSeverity, PinnedComment } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { Crosshair, MapPin, Plus, X } from 'lucide-react';
import { type PointerEvent, useRef, useState } from 'react';

const DRAG_THRESHOLD = 0.02;

interface SeverityVisual {
  value: CommentSeverity;
  label: string;
  stroke: string;
  fill: string;
  badgeBg: string;
  chipClass: string;
}

const SEVERITY_OPTIONS: SeverityVisual[] = [
  {
    value: 'issue',
    label: '问题',
    stroke: '#ef4444',
    fill: 'rgba(239, 68, 68, 0.16)',
    badgeBg: '#dc2626',
    chipClass: 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]',
  },
  {
    value: 'suggestion',
    label: '建议',
    stroke: '#f59e0b',
    fill: 'rgba(245, 158, 11, 0.16)',
    badgeBg: '#d97706',
    chipClass: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  {
    value: 'praise',
    label: '亮点',
    stroke: '#10b981',
    fill: 'rgba(16, 185, 129, 0.16)',
    badgeBg: '#059669',
    chipClass:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
];

const SEVERITY_MAP: Record<CommentSeverity, SeverityVisual> = {
  issue: SEVERITY_OPTIONS[0],
  suggestion: SEVERITY_OPTIONS[1],
  praise: SEVERITY_OPTIONS[2],
};

interface DragState {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
}

interface PendingLocation {
  point?: [number, number];
  bbox?: [number, number, number, number];
}

export interface PinnedCommentCanvasProps {
  runId: string;
  artifactPath: string;
  artifactLabel?: string;
  width?: number;
  height?: number;
  comments: PinnedComment[];
  busy?: boolean;
  activeCommentId?: string | null;
  onSelectComment?: (commentId: string) => void;
  onAddComment: (payload: {
    text: string;
    bbox?: [number, number, number, number];
    point?: [number, number];
    severity: CommentSeverity;
  }) => Promise<void> | void;
  maxImageHeightClass?: string;
}

function buildBoxFromDrag(
  startX: number,
  startY: number,
  endX: number,
  endY: number,
): [number, number, number, number] {
  const sx = clampUnit(startX);
  const sy = clampUnit(startY);
  const ex = clampUnit(endX);
  const ey = clampUnit(endY);
  const x = Math.min(sx, ex);
  const y = Math.min(sy, ey);
  const w = clampUnit(Math.max(0.02, Math.min(Math.abs(ex - sx), 1 - x)));
  const h = clampUnit(Math.max(0.02, Math.min(Math.abs(ey - sy), 1 - y)));
  return [x, y, w, h];
}

export function PinnedCommentCanvas({
  runId,
  artifactPath,
  artifactLabel,
  width = 0,
  height = 0,
  comments,
  busy = false,
  activeCommentId = null,
  onSelectComment,
  onAddComment,
  maxImageHeightClass = 'max-h-[360px]',
}: PinnedCommentCanvasProps) {
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  const [drag, setDrag] = useState<DragState | null>(null);
  const [pendingLoc, setPendingLoc] = useState<PendingLocation | null>(null);
  const [severity, setSeverity] = useState<CommentSeverity>('issue');
  const [commentText, setCommentText] = useState('');
  const [imgError, setImgError] = useState(false);

  const imageUrl = fileUrl(runId, artifactPath);

  const getNormalizedPoint = (e: PointerEvent<HTMLDivElement>): { x: number; y: number } | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: clampUnit((e.clientX - rect.left) / rect.width),
      y: clampUnit((e.clientY - rect.top) / rect.height),
    };
  };

  const handlePointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || busy) return;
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

  const handlePointerUp = (e: PointerEvent<HTMLDivElement>) => {
    if (!drag) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    const pt = getNormalizedPoint(e);
    const endX = pt ? pt.x : drag.endX;
    const endY = pt ? pt.y : drag.endY;
    const movement = Math.hypot(endX - drag.startX, endY - drag.startY);
    setDrag(null);

    if (movement >= DRAG_THRESHOLD) {
      setPendingLoc({ bbox: buildBoxFromDrag(drag.startX, drag.startY, endX, endY) });
    } else {
      setPendingLoc({ point: [drag.startX, drag.startY] });
    }
    requestAnimationFrame(() => inputRef.current?.focus());
  };

  const handleSubmit = async () => {
    const trimmed = commentText.trim();
    if (!trimmed || !pendingLoc || busy) return;
    await onAddComment({
      text: trimmed,
      bbox: pendingLoc.bbox,
      point: pendingLoc.point,
      severity,
    });
    setCommentText('');
    setPendingLoc(null);
  };

  const dragMovement = drag ? Math.hypot(drag.endX - drag.startX, drag.endY - drag.startY) : 0;
  const liveDragBox =
    drag && dragMovement >= DRAG_THRESHOLD
      ? buildBoxFromDrag(drag.startX, drag.startY, drag.endX, drag.endY)
      : null;
  const activeStyle = SEVERITY_MAP[severity];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
        <span className="inline-flex items-center gap-1.5 font-medium text-[var(--text-2)]">
          <Crosshair className="h-3.5 w-3.5 text-[var(--accent)]" />
          点击落点或拖拽框选区域添加批注
        </span>
        <span className="font-mono text-[10.5px] tabular-nums">
          {comments.length} 条批注
          {width > 0 && height > 0 ? ` · ${width}×${height}` : ''}
        </span>
      </div>

      {!imgError ? (
        <div className="flex items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--panel-3)] p-2.5">
          <div
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={() => setDrag(null)}
            className="relative inline-block max-w-full cursor-crosshair touch-none rounded-lg shadow-sm select-none"
          >
            <img
              src={imageUrl}
              alt={artifactLabel || '成图定点批注预览'}
              draggable={false}
              onError={() => setImgError(true)}
              className={`pointer-events-none block h-auto w-auto max-w-full rounded-lg ${maxImageHeightClass}`}
            />

            {/* Existing spatial comments */}
            {comments.map((c, idx) => {
              const style = SEVERITY_MAP[c.severity] ?? SEVERITY_MAP.issue;
              const isSelected = activeCommentId === c.id;
              const num = idx + 1;

              if (c.bbox && c.bbox.length === 4) {
                const [x, y, w, h] = c.bbox;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectComment?.(c.id);
                    }}
                    title={`#${num} [${style.label}] ${c.text}`}
                    aria-label={`批注 #${num}：${c.text}`}
                    style={{
                      left: `${x * 100}%`,
                      top: `${y * 100}%`,
                      width: `${w * 100}%`,
                      height: `${h * 100}%`,
                      borderColor: style.stroke,
                      backgroundColor: c.resolved ? 'transparent' : style.fill,
                    }}
                    className={`absolute box-border cursor-pointer border-2 text-left transition-all ${
                      c.resolved ? 'border-dashed opacity-55' : ''
                    } ${isSelected ? 'ring-2 ring-white/90 shadow-md' : ''}`}
                  >
                    <span
                      style={{ backgroundColor: style.badgeBg }}
                      className="pointer-events-none absolute -top-2.5 -left-2.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1 font-mono text-[10px] font-bold text-white shadow-sm ring-1 ring-white/80"
                    >
                      #{num}
                    </span>
                  </button>
                );
              }

              if (c.point && c.point.length === 2) {
                const [x, y] = c.point;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onPointerDown={(ev) => ev.stopPropagation()}
                    onClick={(ev) => {
                      ev.stopPropagation();
                      onSelectComment?.(c.id);
                    }}
                    title={`#${num} [${style.label}] ${c.text}`}
                    aria-label={`批注 #${num}：${c.text}`}
                    style={{
                      left: `${x * 100}%`,
                      top: `${y * 100}%`,
                      backgroundColor: style.badgeBg,
                    }}
                    className={`absolute flex h-7 min-w-7 -translate-x-1/2 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full px-1 font-mono text-[10.5px] font-bold text-white shadow-md ring-2 ring-white/90 transition-transform hover:scale-110 ${
                      c.resolved ? 'opacity-50 ring-dashed' : ''
                    } ${isSelected ? 'scale-115 ring-[var(--accent)]' : ''}`}
                  >
                    #{num}
                  </button>
                );
              }

              return null;
            })}

            {/* Live drag box preview */}
            {liveDragBox && (
              <div
                style={{
                  left: `${liveDragBox[0] * 100}%`,
                  top: `${liveDragBox[1] * 100}%`,
                  width: `${liveDragBox[2] * 100}%`,
                  height: `${liveDragBox[3] * 100}%`,
                  borderColor: activeStyle.stroke,
                  backgroundColor: activeStyle.fill,
                }}
                className="pointer-events-none absolute box-border border-2 border-dashed"
              />
            )}

            {/* Pending location preview before submission */}
            {pendingLoc?.bbox && (
              <div
                style={{
                  left: `${pendingLoc.bbox[0] * 100}%`,
                  top: `${pendingLoc.bbox[1] * 100}%`,
                  width: `${pendingLoc.bbox[2] * 100}%`,
                  height: `${pendingLoc.bbox[3] * 100}%`,
                  borderColor: activeStyle.stroke,
                  backgroundColor: activeStyle.fill,
                }}
                className="pointer-events-none absolute box-border border-2 border-dashed"
              >
                <span
                  style={{ backgroundColor: activeStyle.badgeBg }}
                  className="absolute -top-2.5 -left-2.5 inline-flex h-5 items-center rounded-full px-1.5 font-mono text-[10px] font-bold text-white shadow-sm ring-1 ring-white/80"
                >
                  新框
                </span>
              </div>
            )}

            {pendingLoc?.point && (
              <span
                style={{
                  left: `${pendingLoc.point[0] * 100}%`,
                  top: `${pendingLoc.point[1] * 100}%`,
                  backgroundColor: activeStyle.badgeBg,
                }}
                className="pointer-events-none absolute flex h-6 w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full text-white shadow-md ring-2 ring-white"
              >
                <MapPin className="h-3.5 w-3.5" />
              </span>
            )}
          </div>
        </div>
      ) : (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-3 py-4 text-center text-[11.5px] text-[var(--muted)]">
          预览图加载失败，可在下方直接添加整图批注。
        </div>
      )}

      {/* Compact inline composer right below image when pin or box is placed */}
      {pendingLoc && (
        <div className="ui-pop flex flex-col gap-2 rounded-xl border border-[var(--accent-border)] bg-[var(--panel)] p-2.5 shadow-[var(--shadow-sm)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
              <MapPin className="h-3 w-3 text-[var(--accent)]" />
              {formatPinLocation(pendingLoc, width, height)}
            </span>
            <fieldset className="m-0 inline-flex items-center gap-1 border-0 p-0">
              <legend className="sr-only">批注类型</legend>
              {SEVERITY_OPTIONS.map((opt) => {
                const selected = severity === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => setSeverity(opt.value)}
                    className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-lg border px-2 text-[11px] font-medium transition-colors ${
                      selected
                        ? opt.chipClass
                        : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: opt.stroke }} />
                    {opt.label}
                  </button>
                );
              })}
            </fieldset>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            <input
              ref={inputRef}
              type="text"
              aria-label="定点批注内容"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void handleSubmit();
                } else if (e.key === 'Escape') {
                  e.stopPropagation();
                  setPendingLoc(null);
                  setCommentText('');
                }
              }}
              placeholder="输入针对此位置的修改意见或反馈…"
              className="min-h-8 min-w-[160px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--panel)]"
            />
            <Button
              variant="mini-accent"
              onClick={() => void handleSubmit()}
              disabled={busy || !commentText.trim()}
              className="min-h-7 px-2.5 text-[11.5px] font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              添加批注
            </Button>
            <Button
              variant="mini"
              onClick={() => {
                setPendingLoc(null);
                setCommentText('');
              }}
              disabled={busy}
              className="min-h-7 px-2 text-[11.5px]"
            >
              <X className="h-3.5 w-3.5" />
              取消
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
