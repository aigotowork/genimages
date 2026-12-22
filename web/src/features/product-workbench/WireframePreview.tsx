import type { WireframeBlock } from '@/shared/api/types';
import { ArrowRight, Play } from 'lucide-react';

const KIND_META: Record<string, { badge: string; badgeCls: string }> = {
  nav: {
    badge: 'NAV',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
  hero: {
    badge: 'STAGE',
    badgeCls: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/25',
  },
  player: {
    badge: 'STAGE',
    badgeCls: 'bg-[var(--accent-soft)] text-[var(--accent)] border-[var(--accent)]/25',
  },
  media: {
    badge: 'MEDIA',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
  form: {
    badge: 'CONTROL',
    badgeCls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)] border-[var(--tone-amber-border)]',
  },
  list: {
    badge: 'LIST',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
  grid: {
    badge: 'GRID',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
  rail: {
    badge: 'RAIL',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
  cta: {
    badge: 'CTA',
    badgeCls:
      'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)] border-[var(--tone-emerald-border)]',
  },
  footer: {
    badge: 'FOOTER',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--muted)] border-[var(--border)]',
  },
  panel: {
    badge: 'PANEL',
    badgeCls: 'bg-[var(--panel-2)] text-[var(--text-2)] border-[var(--border)]',
  },
};

const CONN_DOT_CLS: Record<string, string> = {
  primary: 'bg-[var(--accent)]',
  branch: 'bg-[var(--text-2)]',
  modal: 'bg-[#d97706]',
  error: 'bg-[var(--danger)]',
};

function parseBlockNote(rawNote?: string): { componentBadge: string | null; cleanNote: string } {
  if (!rawNote?.trim()) return { componentBadge: null, cleanNote: '' };
  let text = rawNote.trim();
  let componentBadge: string | null = null;

  const compMatch = text.match(/(?:^|[\s·•—–|:;,-])(?:component|comp|组件)\s*[:=：]\s*([A-Za-z0-9_./-]+)/i);
  if (compMatch) {
    componentBadge = compMatch[1];
    text = text.replace(compMatch[0], ' ');
  }

  // Strip machine-generated Region + normalized bbox coordinates, e.g. "Region top_nav [0.18,0.12,0.64,0.76]"
  text = text.replace(/\bRegion\s+[A-Za-z0-9_.-]+\s*\[\s*[\d.,\s]+\s*\]/gi, ' ');
  text = text.replace(/\bbbox\s*[:=]?\s*\[\s*[\d.,\s]+\s*\]/gi, ' ');
  text = text.replace(/\[\s*\d+(?:\.\d+)?(?:\s*,\s*\d+(?:\.\d+)?){3}\s*\]/g, ' ');
  text = text
    .replace(/^[\s·•—–|:;,-]+|[\s·•—–|:;,-]+$/g, '')
    .replace(/\s*[·•—–|]\s*[·•—–|]+\s*/g, ' · ')
    .replace(/\s{2,}/g, ' ')
    .trim();

  return { componentBadge, cleanNote: text };
}

export interface BreadboardConnection {
  trigger: string;
  toTitle: string;
  kind: string;
}

export interface WireframePreviewProps {
  blocks: WireframeBlock[];
  compact?: boolean;
  mobile?: boolean;
  title?: string;
  connections?: BreadboardConnection[];
  hasPrototype?: boolean;
}

export function WireframePreview({
  blocks,
  compact = false,
  mobile = false,
  title,
  connections,
  hasPrototype = false,
}: WireframePreviewProps) {
  const list = blocks.length > 0 ? blocks : [];
  const conns = connections ?? [];

  if (compact) {
    const visibleBlocks = list.slice(0, 4);
    const hiddenBlockCount = Math.max(0, list.length - visibleBlocks.length);
    const visibleConns = conns.slice(0, 2);
    const hiddenConnCount = Math.max(0, conns.length - visibleConns.length);

    return (
      <div className="flex w-full flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/65 p-2">
        {hasPrototype && (
          <div className="flex items-center justify-between gap-1.5 border-b border-[var(--border)]/60 pb-1">
            <span className="font-mono text-[9px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              Breadboard
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 font-mono text-[9px] font-semibold text-[var(--tone-emerald-text)]">
              <Play className="h-2.5 w-2.5 fill-current" />
              活原型就绪
            </span>
          </div>
        )}

        {visibleBlocks.length === 0 ? (
          <div className="py-2 text-center text-[10.5px] text-[var(--muted)]">未定义交互载体</div>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {visibleBlocks.map((block) => {
              const meta = KIND_META[block.kind] ?? KIND_META.panel;
              const { cleanNote } = parseBlockNote(block.note);
              return (
                <li
                  key={block.id}
                  title={cleanNote ? `${block.label} — ${cleanNote}` : block.label}
                  className="flex items-center gap-1.5 rounded-md border border-[var(--border)]/75 bg-[var(--panel)] px-2 py-1"
                >
                  <span
                    className={`w-[54px] flex-none rounded border px-1 py-0.5 text-center font-mono text-[8.5px] leading-none font-semibold ${meta.badgeCls}`}
                  >
                    {meta.badge}
                  </span>
                  <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-[var(--text)]">
                    {block.label}
                  </span>
                </li>
              );
            })}
            {hiddenBlockCount > 0 && (
              <li className="px-1 font-mono text-[9.5px] text-[var(--muted)]">+{hiddenBlockCount} 项载体</li>
            )}
          </ul>
        )}

        {visibleConns.length > 0 && (
          <div className="flex flex-wrap items-center gap-1 border-t border-dashed border-[var(--border-strong)]/60 pt-1.5">
            {visibleConns.map((c, i) => (
              <span
                key={`${c.trigger}-${c.toTitle}-${i}`}
                className="inline-flex max-w-full items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 text-[9.5px] text-[var(--text-2)]"
              >
                <span
                  className={`h-1.5 w-1.5 flex-none rounded-full ${CONN_DOT_CLS[c.kind] ?? CONN_DOT_CLS.primary}`}
                />
                <span className="truncate">{c.trigger}</span>
                <ArrowRight className="h-2.5 w-2.5 flex-none text-[var(--muted)]" />
                <span className="truncate font-medium text-[var(--text)]">{c.toTitle}</span>
              </span>
            ))}
            {hiddenConnCount > 0 && (
              <span className="font-mono text-[9px] text-[var(--muted)]">+{hiddenConnCount}</span>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex w-full flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel-2)]/55 p-5">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border)] pb-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] font-semibold tracking-wider text-[var(--accent)] uppercase">
            PLACE
          </span>
          <span className="truncate text-[13px] font-semibold text-[var(--text)]">
            {title || 'Shape Up Breadboard'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {hasPrototype && (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-2.5 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-emerald-text)]">
              <Play className="h-3 w-3 fill-current" />
              活原型就绪
            </span>
          )}
          <span className="font-mono text-[11px] text-[var(--muted)]">
            {list.length} 项 Affordances · {mobile ? '390px 移动栈' : '12-Col 空间编排'}
          </span>
        </div>
      </div>

      {list.length === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel)]/60 py-10 text-center text-xs text-[var(--muted)]">
          暂无面包板交互载体（Affordances），点击「编辑区块」定义本页核心控件与信息项。
        </div>
      ) : (
        <div
          className={`mx-auto grid w-full gap-2.5 ${mobile ? 'max-w-[360px] grid-cols-1' : 'grid-cols-12'}`}
        >
          {list.map((block) => {
            const meta = KIND_META[block.kind] ?? KIND_META.panel;
            const colSpan = mobile ? 12 : Math.max(3, Math.min(12, block.span || 12));
            const { componentBadge, cleanNote } = parseBlockNote(block.note);
            return (
              <div
                key={block.id}
                style={mobile ? undefined : { gridColumn: `span ${colSpan} / span ${colSpan}` }}
                className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-3.5 shadow-[var(--shadow-sm)]"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <span
                      className={`mt-0.5 flex-none rounded border px-1.5 py-0.5 font-mono text-[9.5px] leading-none font-semibold ${meta.badgeCls}`}
                    >
                      {meta.badge}
                    </span>
                    <span className="line-clamp-2 text-[13px] leading-snug font-semibold text-[var(--text)]">
                      {block.label}
                    </span>
                  </div>
                  {!mobile && (
                    <span className="mt-0.5 flex-none font-mono text-[10px] text-[var(--muted)] tabular-nums">
                      {colSpan}/12
                    </span>
                  )}
                </div>
                {componentBadge && (
                  <div className="flex items-center">
                    <span className="inline-flex max-w-full truncate rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]">
                      {componentBadge}
                    </span>
                  </div>
                )}
                {cleanNote && (
                  <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-2)]">{cleanNote}</p>
                )}
              </div>
            );
          })}
        </div>
      )}

      {conns.length > 0 && (
        <div className="flex flex-col gap-2 border-t border-dashed border-[var(--border-strong)]/70 pt-3">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            Connections · 交互流转 ({conns.length})
          </span>
          <div className="flex flex-wrap gap-2">
            {conns.map((c, i) => (
              <div
                key={`${c.trigger}-${c.toTitle}-${i}`}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-[11.5px]"
              >
                <span
                  className={`h-2 w-2 flex-none rounded-full ${CONN_DOT_CLS[c.kind] ?? CONN_DOT_CLS.primary}`}
                />
                <span className="text-[var(--text-2)]">{c.trigger}</span>
                <ArrowRight className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
                <span className="font-semibold text-[var(--text)]">{c.toTitle}</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
