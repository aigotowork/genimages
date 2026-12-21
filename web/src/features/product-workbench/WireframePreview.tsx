import type { WireframeBlock } from '@/shared/api/types';

const KIND_META: Record<string, { badge: string; heightClass: string }> = {
  nav: { badge: 'NAV', heightClass: 'min-h-[28px]' },
  hero: { badge: 'HERO', heightClass: 'min-h-[84px]' },
  player: { badge: 'STAGE / PLAYER', heightClass: 'min-h-[112px]' },
  rail: { badge: 'RAIL', heightClass: 'min-h-[112px]' },
  form: { badge: 'FORM', heightClass: 'min-h-[96px]' },
  grid: { badge: 'GRID', heightClass: 'min-h-[96px]' },
  media: { badge: 'MEDIA', heightClass: 'min-h-[84px]' },
  list: { badge: 'LIST', heightClass: 'min-h-[84px]' },
  cta: { badge: 'CTA', heightClass: 'min-h-[56px]' },
  footer: { badge: 'FOOTER', heightClass: 'min-h-[32px]' },
  panel: { badge: 'BLOCK', heightClass: 'min-h-[72px]' },
};

export interface WireframePreviewProps {
  blocks: WireframeBlock[];
  compact?: boolean;
  mobile?: boolean;
  title?: string;
}

export function WireframePreview({ blocks, compact = false, mobile = false, title }: WireframePreviewProps) {
  const list = blocks.length > 0 ? blocks : [];

  return (
    <div
      className={`relative w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)] ${
        compact ? 'p-2.5' : 'p-5'
      }`}
      style={{
        backgroundImage:
          'radial-gradient(color-mix(in srgb, var(--border-strong) 45%, transparent) 1px, transparent 1px)',
        backgroundSize: compact ? '12px 12px' : '18px 18px',
      }}
    >
      {!compact && title && (
        <div className="mb-3 flex items-center justify-between text-[11px] text-[var(--muted)]">
          <span className="font-mono uppercase tracking-wider">Wireframe Blueprint · {title}</span>
          <span className="font-mono">{mobile ? '390px 移动端单列' : '12-Col 桌面网格'}</span>
        </div>
      )}

      <div className={`mx-auto grid gap-2 ${mobile ? 'max-w-[340px] grid-cols-1' : 'grid-cols-12'}`}>
        {list.map((block) => {
          const meta = KIND_META[block.kind] ?? KIND_META.panel;
          const colSpan = mobile ? 12 : Math.max(3, Math.min(12, block.span || 12));
          return (
            <div
              key={block.id}
              style={mobile ? undefined : { gridColumn: `span ${colSpan} / span ${colSpan}` }}
              className={`flex flex-col justify-between rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--panel)]/92 ${
                compact ? 'min-h-[30px] p-1.5' : `${meta.heightClass} p-3`
              }`}
            >
              <div className="flex items-center justify-between gap-1.5">
                <span
                  className={`truncate font-medium text-[var(--text)] ${
                    compact ? 'text-[10px]' : 'text-[12.5px]'
                  }`}
                >
                  {block.label}
                </span>
                <span
                  className={`flex-none rounded bg-[var(--panel-3)] px-1.5 py-0.5 font-mono text-[var(--muted)] ${
                    compact ? 'text-[8.5px]' : 'text-[9.5px]'
                  }`}
                >
                  {meta.badge}
                </span>
              </div>

              {!compact && block.note && (
                <p className="mt-1.5 mb-0 text-[11px] leading-relaxed text-[var(--muted)]">{block.note}</p>
              )}

              {!compact && block.kind === 'player' && (
                <div className="mt-3 flex items-center gap-2">
                  <span className="h-5 w-5 flex-none rounded-full border border-[var(--border-strong)] bg-[var(--panel-2)]" />
                  <div className="h-2 flex-1 rounded-full bg-[var(--panel-3)]">
                    <div className="h-full w-2/5 rounded-full bg-[var(--accent)]/60" />
                  </div>
                </div>
              )}

              {!compact && block.kind === 'grid' && (
                <div className="mt-2.5 grid grid-cols-3 gap-1.5">
                  {['a', 'b', 'c'].map((k) => (
                    <div key={k} className="h-7 rounded border border-[var(--border)] bg-[var(--panel-2)]" />
                  ))}
                </div>
              )}

              {!compact && block.kind === 'form' && (
                <div className="mt-2.5 flex flex-col gap-1.5">
                  <div className="h-5 w-3/4 rounded border border-[var(--border)] bg-[var(--panel-2)]" />
                  <div className="h-5 w-1/2 rounded border border-[var(--border)] bg-[var(--panel-2)]" />
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
