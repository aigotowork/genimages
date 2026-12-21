import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { StatusDot } from '@/entities/artifact/StatusDot';
import { artifactSummary } from '@/entities/artifact/model';
import { thumbUrl } from '@/shared/api/client';
import type { RunCardSummary } from '@/shared/api/types';
import type { GridDensity } from '@/shared/store/prefsStore';
import { useUiStore } from '@/shared/store/uiStore';
import { SmartImage } from '@/shared/ui/SmartImage';
import { Maximize2, Star } from 'lucide-react';

const PREVIEW_H_CLASS: Record<GridDensity, string> = {
  compact: 'h-[136px] px-2.5 pt-8 pb-2.5',
  standard: 'h-[188px] px-3.5 pt-10 pb-3.5',
  large: 'h-[268px] px-4 pt-11 pb-4',
};

interface RunCardProps {
  run: RunCardSummary;
  density?: GridDensity;
  selected: boolean;
  onOpenGallery: (runId: string, artifactId?: string) => void;
  onOpenDetail: (runId: string, artifactId?: string | null) => void;
  onToggleSelect: (runId: string) => void;
  onToggleStar: (run: RunCardSummary) => void;
}

export function RunCard({
  run,
  density = 'standard',
  selected,
  onOpenGallery,
  onOpenDetail,
  onToggleSelect,
  onToggleStar,
}: RunCardProps) {
  const cacheBust = useUiStore((s) => s.cacheBust);
  const isChecker = run.mode === 'spirits-assets' || run.mode === 'spirits-gif';
  const previews = run.previews || [];
  const ver = run.version || '';
  const dateStr = (run.created_at || '').slice(0, 16).replace('T', ' ');

  return (
    <article
      onClick={() => onOpenDetail(run.run_id, run.matched_artifact_id)}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)] ${
        selected
          ? 'border-[var(--accent)] shadow-[0_0_0_3px_rgba(79,70,229,0.14)]'
          : 'border-[var(--border)] shadow-[var(--shadow-sm)]'
      }`}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          const imgEl = (e.target as HTMLElement).closest('img[data-art-id]') as HTMLElement | null;
          onOpenGallery(run.run_id, imgEl?.dataset.artId ?? run.matched_artifact_id);
        }}
        title="点击直接进入看图器（←/→ 切换）"
        className={`relative flex cursor-zoom-in items-center justify-center overflow-hidden ${PREVIEW_H_CLASS[density]} ${
          isChecker ? 'bg-checker' : 'bg-[var(--panel-3)]'
        }`}
      >
        {!previews.length ? (
          <span className="text-xs text-[var(--muted)]">无预览</span>
        ) : run.mode === 'spirits-assets' && previews.length > 1 ? (
          <div className="grid h-full w-full grid-cols-3 items-center justify-items-center gap-1.5">
            {previews.slice(0, 6).map((s) => (
              <SmartImage
                key={s.id}
                src={thumbUrl(run.run_id, s.path, 220, ver, cacheBust)}
                data-art-id={s.id}
                alt={s.label}
                retryable={false}
                wrapperClassName="h-[60px] w-full rounded-md"
                className="max-h-[60px] max-w-full object-contain"
              />
            ))}
          </div>
        ) : run.mode === 'app-proto' && previews.length > 1 ? (
          <div className="flex h-full w-full items-center justify-center gap-2.5">
            <SmartImage
              src={thumbUrl(run.run_id, previews[0].path, 360, ver, cacheBust)}
              data-art-id={previews[0].id}
              alt={previews[0].label}
              fill={false}
              retryable={false}
              wrapperClassName="h-full rounded-lg"
              className="h-full w-auto rounded-lg object-contain shadow-[0_6px_18px_rgba(28,25,23,0.16)] ring-1 ring-black/5"
            />
            <div className="flex h-full flex-col justify-center gap-1.5">
              {previews.slice(1, 3).map((b) => (
                <SmartImage
                  key={b.id}
                  src={thumbUrl(run.run_id, b.path, 240, ver, cacheBust)}
                  data-art-id={b.id}
                  alt={b.label}
                  fill={false}
                  retryable={false}
                  wrapperClassName="max-h-[64px] max-w-[108px] rounded-md"
                  className="max-h-[64px] max-w-[108px] rounded-md object-contain shadow-[0_3px_10px_rgba(28,25,23,0.12)] ring-1 ring-black/5"
                />
              ))}
            </div>
          </div>
        ) : (
          <SmartImage
            src={thumbUrl(run.run_id, previews[0].path, 480, ver, cacheBust)}
            data-art-id={previews[0].id}
            alt={run.title}
            wrapperClassName="rounded-md"
            className="block max-h-full max-w-full rounded-md object-contain shadow-[0_4px_16px_rgba(28,25,23,0.1)]"
          />
        )}

        <div className="pointer-events-none absolute top-2.5 right-2.5 left-2.5 flex items-center justify-between gap-1.5">
          <ModeBadge mode={run.mode} />
          {run.group && (
            <span className="inline-flex max-w-[60%] flex-none items-center truncate rounded-full border border-[var(--border)] bg-[var(--panel)]/90 px-2 py-[2px] text-[11px] font-medium text-[var(--text-2)] backdrop-blur-sm">
              {run.group}
            </span>
          )}
        </div>
        <span className="pointer-events-none absolute bottom-2.5 left-1/2 inline-flex -translate-x-1/2 items-center gap-1.5 rounded-full bg-[#1f1e1c]/88 px-2.5 py-1 text-[11px] font-medium text-white opacity-0 shadow-md backdrop-blur-sm transition group-hover:opacity-100">
          <Maximize2 className="h-3 w-3" />
          查看大图
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-1 px-3.5 pt-3 pb-1">
        <div className="flex items-start justify-between gap-1.5">
          <h2
            className="m-0 line-clamp-1 min-w-0 flex-1 text-[13.5px] leading-5 font-semibold text-[var(--text)]"
            title={run.title}
          >
            {run.title}
          </h2>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleStar(run);
            }}
            title={run.starred ? '取消星标' : '星标'}
            aria-label={run.starred ? '取消星标' : '星标'}
            aria-pressed={run.starred}
            className={`-mt-0.5 -mr-1 flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-md transition ${
              run.starred
                ? 'text-amber-500 hover:bg-amber-50'
                : 'text-[#c3bdb1] hover:bg-[var(--panel-3)] hover:text-amber-500'
            }`}
          >
            <Star className="h-3.5 w-3.5" fill={run.starred ? 'currentColor' : 'none'} />
          </button>
        </div>
        <div className="flex items-center justify-between gap-2 text-[12px] text-[var(--muted)]">
          <span className="inline-flex min-w-0 items-center gap-1.5">
            <StatusDot status={run.review_status} />
            <span className="truncate">{artifactSummary(run)}</span>
            {run.run_id && (
              <span
                title={run.run_id}
                className="flex-none rounded bg-[var(--panel-3)] px-1 py-[1px] font-mono text-[10px] text-[var(--muted)]"
              >
                #{run.run_id.slice(-6)}
              </span>
            )}
          </span>
          <span className="flex-none tabular-nums">{dateStr}</span>
        </div>
      </div>

      <div className="mt-1 flex items-center justify-between px-3.5 pt-2 pb-2.5 text-[12px] text-[var(--muted)]">
        <label
          className="inline-flex cursor-pointer items-center gap-1.5 select-none hover:text-[var(--text-2)]"
          onClick={(e) => e.stopPropagation()}
        >
          <input type="checkbox" checked={selected} onChange={() => onToggleSelect(run.run_id)} />
          <span>选择</span>
        </label>
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onOpenDetail(run.run_id, run.matched_artifact_id);
          }}
          title="打开 Run 详情与重处理"
          className="inline-flex min-h-7 cursor-pointer items-center rounded-md px-2 py-1 text-[12px] font-medium text-[var(--text-2)] transition hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
        >
          详情
        </button>
      </div>
    </article>
  );
}
