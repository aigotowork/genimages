import { StatusDot } from '@/entities/artifact/StatusDot';
import { MODE_LABEL, isTransparentMode } from '@/entities/artifact/model';
import { fileUrl, thumbUrl } from '@/shared/api/client';
import type { CanvasNode } from '@/shared/api/types';
import { SmartImage } from '@/shared/ui/SmartImage';
import { type PointerEvent, memo } from 'react';

export function isPackNode(n: CanvasNode): boolean {
  return n.node_type === 'sprite_pack' || n.node_type === 'states_pack';
}

function resolveRoleTag(n: CanvasNode): { text: string; tone: string } {
  if (n.node_type === 'sprite_pack') {
    const count = n.item_count ?? n.items?.length ?? n.previews?.length ?? 0;
    return {
      text: `精灵包 · ${count}`,
      tone: 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
    };
  }
  if (n.node_type === 'states_pack') {
    const count = n.item_count ?? n.items?.length ?? n.previews?.length ?? 0;
    return {
      text: `状态包 · ${count}`,
      tone: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
    };
  }
  if (n.role === 'anchor') {
    return {
      text: '主锚点',
      tone: 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]',
    };
  }
  if (n.role === 'design_system' || n.kind === 'design_system') {
    return {
      text: '设计系统',
      tone: 'border-[var(--tone-pink-border)] bg-[var(--tone-pink-bg)] text-[var(--tone-pink-text)]',
    };
  }
  if (n.role === 'style_board' || n.role === 'style_explore') {
    return {
      text: '风格板',
      tone: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
    };
  }
  if (n.role === 'component_state') {
    return {
      text: '组件状态',
      tone: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
    };
  }
  if (n.from_pack) {
    return {
      text: '已提取',
      tone: 'border-[var(--tone-cyan-border)] bg-[var(--tone-cyan-bg)] text-[var(--tone-cyan-text)]',
    };
  }
  return {
    text: MODE_LABEL[n.mode] || n.mode,
    tone: 'border-[var(--border)] bg-[var(--panel-3)] text-[var(--text-2)]',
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

  const footBtn =
    'cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]';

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
      className={`group absolute top-0 left-0 flex flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] transition-[border-color,box-shadow] select-none ${
        pack ? 'cnode-pack-shadow border-emerald-300' : 'shadow-[0_10px_28px_-12px_rgba(28,25,23,0.28)]'
      } ${
        selected
          ? 'z-20 border-[var(--accent)] ring-2 ring-[var(--accent)]/30'
          : pack
            ? 'z-10 hover:border-emerald-400'
            : 'z-10 border-[var(--border)] hover:border-[var(--border-strong)]'
      } ${isDragging ? 'cursor-grabbing' : 'cursor-grab'}`}
    >
      {/* Header */}
      <div className="cnode-head flex h-8 flex-none items-center gap-1.5 border-b border-[var(--border)] bg-[var(--panel)] px-2.5">
        <span
          className={`flex-none rounded-md border px-1.5 py-[1px] text-[10px] leading-4 font-semibold ${roleTag.tone}`}
        >
          {roleTag.text}
        </span>
        <span
          className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text)]"
          title={node.title}
        >
          {node.title}
        </span>
        <StatusDot status={node.review_status} />
      </div>

      {/* Media Area */}
      <div
        className={`relative min-h-0 flex-1 overflow-hidden ${transparent ? 'bg-checker' : 'bg-[var(--panel-3)]'}`}
      >
        {pack ? (
          <div className="grid h-full w-full grid-cols-2 grid-rows-2 gap-1 p-1.5">
            {packPreviews.map((item) => (
              <div
                key={item.node_id}
                className={`relative flex items-center justify-center overflow-hidden rounded-lg border border-black/5 ${
                  transparent ? 'bg-checker' : 'bg-[var(--panel-2)]'
                }`}
              >
                <SmartImage
                  src={thumbUrl(item.run_id, item.path, 220, item.version || node.version || '')}
                  alt={item.title}
                  draggable={false}
                  retryable={false}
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
          <SmartImage
            src={mediaUrl}
            alt={node.title}
            draggable={false}
            className="h-full w-full object-contain"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center text-xs text-[var(--muted)]">
            无预览
          </div>
        )}
      </div>

      {/* Footer */}
      <div className="cnode-foot flex h-8 flex-none items-center justify-between gap-1.5 border-t border-[var(--border)] bg-[var(--panel)] px-2">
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
                className="cursor-pointer rounded-lg border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 text-[11px] text-[var(--tone-emerald-text)] transition-colors hover:brightness-110"
              >
                子画布
              </button>
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onToggleRef(node);
                }}
                className={`cursor-pointer rounded-lg border px-1.5 py-0.5 text-[11px] transition-colors ${
                  selected
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : footBtn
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
                className={footBtn}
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
                  className="cursor-pointer rounded-lg border border-sky-200 bg-sky-50 px-1.5 py-0.5 text-[11px] text-sky-700 transition-colors hover:bg-sky-100"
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
                className={`cursor-pointer rounded-lg border px-1.5 py-0.5 text-[11px] transition-colors ${
                  selected
                    ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]'
                    : footBtn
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
                className={footBtn}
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
