import type { WireframeBlock } from '@/shared/api/types';

const KIND_META: Record<string, { badge: string; heightClass: string }> = {
  nav: { badge: 'NAV', heightClass: 'min-h-[34px]' },
  hero: { badge: 'HERO', heightClass: 'min-h-[96px]' },
  player: { badge: 'STAGE / PLAYER', heightClass: 'min-h-[116px]' },
  rail: { badge: 'RAIL', heightClass: 'min-h-[116px]' },
  form: { badge: 'FORM', heightClass: 'min-h-[96px]' },
  grid: { badge: 'GRID', heightClass: 'min-h-[100px]' },
  media: { badge: 'MEDIA', heightClass: 'min-h-[92px]' },
  list: { badge: 'LIST', heightClass: 'min-h-[88px]' },
  cta: { badge: 'CTA', heightClass: 'min-h-[60px]' },
  footer: { badge: 'FOOTER', heightClass: 'min-h-[36px]' },
  panel: { badge: 'PANEL', heightClass: 'min-h-[76px]' },
};

const WAVEFORM_BARS = [
  { id: 'w1', pct: 35, accent: false },
  { id: 'w2', pct: 65, accent: false },
  { id: 'w3', pct: 90, accent: false },
  { id: 'w4', pct: 50, accent: false },
  { id: 'w5', pct: 80, accent: false },
  { id: 'w6', pct: 100, accent: true },
  { id: 'w7', pct: 60, accent: false },
  { id: 'w8', pct: 40, accent: false },
  { id: 'w9', pct: 75, accent: false },
  { id: 'w10', pct: 45, accent: false },
] as const;

function SemanticSkeleton({ kind, compact }: { kind: string; compact: boolean }) {
  if (kind === 'nav') {
    return (
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5">
          <span className="h-2 w-2 rounded-sm bg-[var(--accent)]/60" />
          <span className="h-1.5 w-8 rounded-full bg-[var(--border-strong)]/70" />
        </div>
        <div className="flex items-center gap-1.5">
          <span className="h-1 w-5 rounded-full bg-[var(--border-strong)]/45" />
          <span className="h-1 w-5 rounded-full bg-[var(--border-strong)]/45" />
          <span className="h-2.5 w-2.5 rounded-full border border-[var(--border-strong)]/70 bg-[var(--panel-2)]" />
        </div>
      </div>
    );
  }

  if (kind === 'hero' || kind === 'media' || kind === 'player') {
    return (
      <div className={`flex flex-col gap-1.5 ${compact ? 'mt-0.5' : 'mt-2'}`}>
        <div
          className={`relative flex w-full items-center justify-center overflow-hidden rounded-md border border-[var(--border)] bg-[var(--panel-2)]/80 ${
            compact ? 'h-12' : 'h-20'
          }`}
        >
          {/* Subtle waveform / media stage geometry */}
          <div className="flex items-end gap-0.5 opacity-60">
            {WAVEFORM_BARS.map((bar) => (
              <span
                key={bar.id}
                style={{ height: `${Math.round((bar.pct / 100) * (compact ? 18 : 28))}px` }}
                className={`w-1 rounded-full ${bar.accent ? 'bg-[var(--accent)]/80' : 'bg-[var(--border-strong)]/70'}`}
              />
            ))}
          </div>
          <span className="absolute right-1.5 bottom-1.5 h-3.5 w-3.5 rounded-full border border-[var(--accent)]/60 bg-[var(--accent-soft)]" />
        </div>
        {!compact && (
          <div className="flex items-center gap-2">
            <span className="h-4 w-4 flex-none rounded-full border border-[var(--border-strong)] bg-[var(--panel-2)]" />
            <div className="h-1.5 flex-1 rounded-full bg-[var(--panel-3)]">
              <div className="h-full w-2/5 rounded-full bg-[var(--accent)]/65" />
            </div>
          </div>
        )}
      </div>
    );
  }

  if (kind === 'rail' || kind === 'list') {
    return (
      <div className={`flex flex-col gap-1.5 ${compact ? 'mt-0.5' : 'mt-2'}`}>
        <div className="flex items-center justify-between gap-1">
          <span className="h-1.5 w-3/5 rounded-full bg-[var(--border-strong)]/65" />
          <span className="h-3 w-7 rounded-full bg-[var(--accent-soft)]" />
        </div>
        {[0, 1, 2].map((i) => (
          <div key={i} className="flex items-center gap-1.5">
            <span className="h-2 w-2 flex-none rounded-sm bg-[var(--border-strong)]/45" />
            <span
              className={`h-1.5 rounded-full bg-[var(--border-strong)]/35 ${
                i === 0 ? 'w-4/5' : i === 1 ? 'w-3/5' : 'w-2/3'
              }`}
            />
          </div>
        ))}
      </div>
    );
  }

  if (kind === 'grid') {
    return (
      <div className={`grid grid-cols-2 gap-1 ${compact ? 'mt-0.5' : 'mt-2 sm:grid-cols-3'}`}>
        {(compact ? [0, 1, 2, 3] : [0, 1, 2, 3, 4, 5]).map((k) => (
          <div
            key={k}
            className={`rounded border border-[var(--border)] bg-[var(--panel-2)]/80 ${
              compact ? 'h-5' : 'h-9'
            }`}
          />
        ))}
      </div>
    );
  }

  if (kind === 'form') {
    return (
      <div className={`flex flex-col gap-1.5 ${compact ? 'mt-0.5' : 'mt-2'}`}>
        <div
          className={`${compact ? 'h-3' : 'h-5'} w-full rounded border border-[var(--border)] bg-[var(--panel-2)]`}
        />
        <div
          className={`${compact ? 'h-3' : 'h-5'} w-4/5 rounded border border-[var(--border)] bg-[var(--panel-2)]`}
        />
        <div className="h-3.5 w-12 self-end rounded-full bg-[var(--accent-soft)]" />
      </div>
    );
  }

  if (kind === 'cta') {
    return (
      <div className={`flex items-center justify-between gap-2 ${compact ? 'mt-0.5' : 'mt-2'}`}>
        <span className="h-1.5 w-1/2 rounded-full bg-[var(--border-strong)]/55" />
        <span className="h-4 w-12 rounded-full bg-[var(--accent)]/60" />
      </div>
    );
  }

  if (kind === 'footer') {
    return (
      <div className="flex items-center gap-1.5">
        <span className="h-1.5 flex-1 rounded-full bg-[var(--panel-3)]">
          <span className="block h-full w-1/3 rounded-full bg-[var(--accent)]/55" />
        </span>
        <div className="flex items-center gap-0.5 opacity-60">
          {[0, 1, 2, 3].map((t) => (
            <span key={t} className="h-2 w-0.5 rounded-full bg-[var(--border-strong)]" />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className={`flex flex-col gap-1 ${compact ? 'mt-0.5' : 'mt-2'}`}>
      <span className="h-1.5 w-3/4 rounded-full bg-[var(--border-strong)]/50" />
      <span className="h-1.5 w-1/2 rounded-full bg-[var(--border-strong)]/35" />
    </div>
  );
}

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
        compact ? 'p-2' : 'p-5'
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

      <div
        className={`mx-auto grid ${compact ? 'gap-1.5' : 'gap-2.5'} ${mobile ? 'max-w-[340px] grid-cols-1' : 'grid-cols-12'}`}
      >
        {list.map((block) => {
          const meta = KIND_META[block.kind] ?? KIND_META.panel;
          const colSpan = mobile ? 12 : Math.max(3, Math.min(12, block.span || 12));
          return (
            <div
              key={block.id}
              title={block.label}
              style={mobile ? undefined : { gridColumn: `span ${colSpan} / span ${colSpan}` }}
              className={`flex flex-col justify-between rounded-lg border bg-[var(--panel)]/95 ${
                compact
                  ? 'min-h-[24px] border-[var(--border-strong)]/60 p-1.5'
                  : `${meta.heightClass} border-dashed border-[var(--border-strong)] p-3`
              }`}
            >
              {!compact && (
                <div className="flex items-center justify-between gap-1.5">
                  <span className="truncate text-[12.5px] font-medium text-[var(--text)]">{block.label}</span>
                  <span className="flex-none rounded bg-[var(--panel-3)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]">
                    {meta.badge}
                  </span>
                </div>
              )}

              {!compact && block.note && (
                <p className="mt-1.5 mb-0 text-[11px] leading-relaxed text-[var(--muted)]">{block.note}</p>
              )}

              <SemanticSkeleton kind={block.kind} compact={compact} />
            </div>
          );
        })}
      </div>
    </div>
  );
}
