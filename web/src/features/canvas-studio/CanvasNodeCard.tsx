import { memo, type PointerEvent } from 'react';
import { StatusDot } from '@/entities/artifact/StatusDot';
import { isTransparentMode, MODE_LABEL } from '@/entities/artifact/model';
import { fileUrl, thumbUrl } from '@/shared/api/client';
import type { CanvasNode } from '@/shared/api/types';

export function isPackNode(n: CanvasNode): boolean {
  return n.node_type === 'sprite_pack' || n.node_type === 'states_pack';
}

function resolveRoleTag(n: CanvasNode): { text: string; tone: string } {
  if (n.node_type === 'sprite_pack') {
    const count = n.item_count ?? n.items?.length ?? n.previews?.length ?? 0;
    return {
      text: `精灵包 · ${count}`,
      tone: 'border-emerald-400/45 bg-emerald-500/15 text-emerald-200',
    };
  }
  if (n.node_type === 'states_pack') {
    const count = n.item_count ?? n.items?.length ?? n.previews?.length ?? 0;
    return {
      text: `状态包 · ${count}`,
      tone: 'border-sky-400/45 bg-sky-500/15 text-sky-200',
    };
  }
  if (n.role === 'anchor') {
    return {
      text: '主锚点',
      tone: 'border-indigo-400/50 bg-indigo-500/18 text-indigo-200',
    };
  }
  if (n.role === 'design_system' || n.kind === 'design_system') {
    return {
      text: '设计系统',
      tone: 'border-pink-400/45 bg-pink-500/15 text-pink-200',
    };
  }
  if (n.role === 'style_board' || n.role === 'style_explore') {
    return {
      text: '风格板',
      tone: 'border-amber-400/45 bg-amber-500/15 text-amber-200',
    };
  }
  if (n.role === 'component_state') {
    return {
      text: '组件状态',
      tone: 'border-violet-400/45 bg-violet-500/15 text-violet-200',
    };
  }
  if (n.from_pack) {
    return {
      text: '已提取',
      tone: 'border-cyan-400/45 bg-cyan-500/15 text-cyan-200',
    };
  }
  return {
    text: MODE_LABEL[n.mode] || n.mode,
    tone: 'border-white/15 bg-white/5 text-slate-300',
  };
}

export interface CanvasNodeCardProps {
  node: CanvasNode;
  x: number;
  y: number;
  selected: boolean;
  isDragging?: boolean;
  onPointerDown: (e: PointerEvent<HTMLDivElement>, node: CanvasNode) => void;
  onDoubleClick: (node: CanvasNode) => void;
  onOpenGallery: (nodeId: string) => void;
  onOpenPack: (packId: string) => void;
  onToggleRef: (node: CanvasNode) => void;
  onOpenDetail: (runId: string) => void;
  onUnpin?: (node: CanvasNode) => void;
}

export const CanvasNodeCard = memo(function CanvasNodeCard({
  node,
  x,
  y,
  selected,
  isDragging = false,
  onPointerDown,
  onDoubleClick,
  onOpenGallery,
  onOpenPack,
  onToggleRef,
  onOpenDetail,
  onUnpin,
}: CanvasNodeCardProps) {
  const pack = isPackNode(node);
  const roleTag = resolveRoleTag(node);
  const transparent = isTransparentMode(node.mode, node.kind);
  const packPreviews = pack ? (node.previews?.length ? node.previews : node.items || []).slice(0, 4) : [];
  const isAnim = node.kind === 'animation_gif' || node.kind === 'animation_webp';
  const mediaUrl =
    !pack && node.path
      ? isAnim
        ? fileUrl(node.run_id, node.path, node.version || '')
        : thumbUrl(node.run_id, node.path, 480, node.version || '')
      : '';

  const stopDrag = (e: PointerEvent) => {
    e.stopPropagation();
  };

  return (
    <div
      data-node-id={node.id}
      onPointerDown={(e) => onPointerDown(e, node)}
      onDoubleClick={(e) => {
        e.stopPropagation();
        onDoubleClick(node);
      }}
      style={{
        transform: `translate3d(${x}px, ${y}px, 0)`,
        width: node.width,
        height: node.height,
      }}
      className={`group absolute left-0 top-0 flex select-none flex-col overflow-hidden rounded-xl border bg-[var(--panel)] transition-[border-color,box-shadow] ${
        pack ? 'cnode-pack-shadow' : 'shadow-[0_10px_28px_rgba(0,0,0,0.42)]'
      } ${
        selected
          ? 'z-20 border-indigo-400 ring-2 ring-indigo-400/75 shadow-[0_0_26px_rgba(99,102,241,0.34)]'
          : pack
            ? 'z-10 border-emerald-500/35 hover:border-emerald-400/60'
            : 'z-10 border-[var(--border)] hover:border-slate-500/70'
      } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Header */}
      <div className="flex h-8 flex-none items-center gap-1.5 border-b border-[var(--border)] bg-[var(--panel-2)]/90 px-2.5">
        <span
          className={`flex-none rounded border px-1.5 py-[1px] text-[10px] font-semibold leading-4 ${roleTag.tone}`}
        >
          {roleTag.text}
        </span>
        <span className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text)]" title={node.title}>
          {node.title}
        </span>
        <StatusDot status={node.review_status} />
      </div>

      {/* Media Area */}
      <div
        className={`relative min-h-0 flex-1 overflow-hidden ${transparent ? 'bg-checker' : 'bg-[#0b0d12]'}`}
      >
        {pack ? (
          <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-1 p-1.5">
            {packPreviews.map((item) => (
              <div
                key={item.node_id}
                className={`relative flex items-center justify-center overflow-hidden rounded-md border border-white/8 ${
                  transparent ? 'bg-checker' : 'bg-[#0e1015]'
                }`}
              >
                <img
                  src={thumbUrl(item.run_id, item.path, 220, item.version || node.version || '')}
                  alt={item.title}
                  loading="lazy"
                  draggable={false}
                  className="h-full w-full object-contain p-0.5"
                />
              </div>
            ))}
            {packPreviews.length === 0 && (
              <div className="col-span-2 row-span-2 flex items-center justify-center text-xs text-[var(--muted)]">
                空素材包
              </div>
            )}
          </div>
        ) : mediaUrl ? (
          <img
            src={mediaUrl}
            alt={node.title}
            loading="lazy"
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-[var(--muted)]">
            无预览
          </div>
        )}

        {/* Hover quickview button */}
        {!pack && (
          <button
            type="button"
            title="快速查看大图"
            onPointerDown={stopDrag}
            onClick={(e) => {
              e.stopPropagation();
              onOpenGallery(node.id);
            }}
            className="absolute right-2 top-2 flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg border border-white/20 bg-[#0b0d12]/80 text-[13px] text-white opacity-0 backdrop-blur-md transition hover:border-indigo-400 hover:bg-indigo-500/80 group-hover:opacity-100"
          >
            ⛶
          </button>
        )}
      </div>

      {/* Footer */}
      <div className="cnode-foot flex h-8 flex-none items-center justify-between gap-1.5 border-t border-[var(--border)] bg-[var(--panel)]/95 px-2">
        <span className="truncate text-[11px] text-[var(--muted)]">
          {pack
            ? '双击进入子画布'
            : node.img_width > 0 && node.img_height > 0
              ? `${node.img_width}×${node.img_height}`
              : MODE_LABEL[node.mode] || ''}
        </span>
        <div className="flex flex-none items-center gap-1" onPointerDown={stopDrag}>
          {pack ? (
            <>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenPack(node.id);
                }}
                className="cursor-pointer rounded border border-emerald-400/45 bg-emerald-500/15 px-1.5 py-0.5 text-[11px] text-emerald-200 transition hover:bg-emerald-500/30"
              >
                子画布
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleRef(node);
                }}
                className={`cursor-pointer rounded border px-1.5 py-0.5 text-[11px] transition ${
                  selected
                    ? 'border-indigo-400/60 bg-indigo-500/25 text-indigo-100'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-slate-500 hover:text-[var(--text)]'
                }`}
              >
                参考
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail(node.run_id);
                }}
                className="cursor-pointer rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-slate-500 hover:text-[var(--text)]"
              >
                详情
              </button>
            </>
          ) : (
            <>
              {node.from_pack && onUnpin && (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onUnpin(node);
                  }}
                  className="cursor-pointer rounded border border-sky-400/40 bg-sky-500/12 px-1.5 py-0.5 text-[11px] text-sky-200 transition hover:bg-sky-500/25"
                >
                  收回
                </button>
              )}
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleRef(node);
                }}
                className={`cursor-pointer rounded border px-1.5 py-0.5 text-[11px] transition ${
                  selected
                    ? 'border-indigo-400/60 bg-indigo-500/25 text-indigo-100'
                    : 'border-[var(--border)] bg-[var(--bg)] text-[var(--muted)] hover:border-slate-500 hover:text-[var(--text)]'
                }`}
              >
                参考
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenDetail(node.run_id);
                }}
                className="cursor-pointer rounded border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-slate-500 hover:text-[var(--text)]"
              >
                详情
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
});
