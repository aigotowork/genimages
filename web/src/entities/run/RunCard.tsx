import { Star } from 'lucide-react';
import { thumbUrl } from '@/shared/api/client';
import type { RunCardSummary } from '@/shared/api/types';
import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { StatusDot } from '@/entities/artifact/StatusDot';
import { artifactSummary } from '@/entities/artifact/model';
import { useUiStore } from '@/shared/store/uiStore';

interface RunCardProps {
  run: RunCardSummary;
  selected: boolean;
  onOpenGallery: (runId: string, artifactId?: string) => void;
  onOpenDetail: (runId: string) => void;
  onToggleSelect: (runId: string) => void;
  onToggleStar: (run: RunCardSummary) => void;
}

export function RunCard({
  run,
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
      onClick={() => onOpenDetail(run.run_id)}
      className={`group relative flex cursor-pointer flex-col overflow-hidden rounded-xl border bg-[var(--panel)] transition hover:-translate-y-0.5 hover:border-[#46506b] hover:shadow-[0_12px_32px_rgba(0,0,0,0.42)] ${
        selected
          ? 'border-[var(--accent)] shadow-[0_0_0_2px_rgba(99,102,241,0.35)]'
          : 'border-[var(--border)]'
      }`}
    >
      <div
        onClick={(e) => {
          e.stopPropagation();
          const imgEl = (e.target as HTMLElement).closest('img[data-art-id]') as HTMLElement | null;
          onOpenGallery(run.run_id, imgEl?.dataset.artId);
        }}
        title="点击直接进入画廊看图（←/→ 切换）"
        className={`relative flex h-[190px] cursor-zoom-in items-center justify-center overflow-hidden px-3 pt-9 pb-2.5 ${
          isChecker ? 'bg-checker' : 'bg-[#0f121a]'
        }`}
      >
        {!previews.length ? (
          <span className="text-xs text-[var(--muted)]">无预览</span>
        ) : run.mode === 'spirits-assets' && previews.length > 1 ? (
          <div className="grid h-full w-full grid-cols-3 items-center justify-items-center gap-1.5">
            {previews.slice(0, 6).map((s) => (
              <img
                key={s.id}
                src={thumbUrl(run.run_id, s.path, 220, ver, cacheBust)}
                data-art-id={s.id}
                loading="lazy"
                alt={s.label}
                className="max-h-[62px] max-w-full object-contain"
              />
            ))}
          </div>
        ) : run.mode === 'app-proto' && previews.length > 1 ? (
          <div className="flex h-full w-full items-center justify-center gap-2">
            <img
              src={thumbUrl(run.run_id, previews[0].path, 360, ver, cacheBust)}
              data-art-id={previews[0].id}
              loading="lazy"
              alt={previews[0].label}
              className="h-full w-auto rounded-md object-contain shadow-[0_4px_14px_rgba(0,0,0,0.45)]"
            />
            <div className="flex h-full flex-col justify-center gap-1.5">
              {previews.slice(1, 3).map((b) => (
                <img
                  key={b.id}
                  src={thumbUrl(run.run_id, b.path, 240, ver, cacheBust)}
                  data-art-id={b.id}
                  loading="lazy"
                  alt={b.label}
                  className="max-h-[66px] max-w-[110px] rounded-[5px] object-contain shadow-[0_2px_8px_rgba(0,0,0,0.35)]"
                />
              ))}
            </div>
          </div>
        ) : (
          <img
            src={thumbUrl(run.run_id, previews[0].path, 480, ver, cacheBust)}
            data-art-id={previews[0].id}
            loading="lazy"
            alt={run.title}
            className="block max-h-full max-w-full object-contain"
          />
        )}

        <div className="pointer-events-none absolute top-2 right-2 left-2 flex items-center justify-between gap-1.5">
          <ModeBadge mode={run.mode} />
          {run.group && <ModeBadge label={run.group} />}
        </div>
        <span className="pointer-events-none absolute right-2 bottom-2 rounded-full border border-white/15 bg-[#0c0f18]/82 px-2 py-0.5 text-[11px] font-medium text-slate-200 opacity-0 backdrop-blur-md transition group-hover:opacity-100">
          点击看图 · ←/→ 切换
        </span>
      </div>

      <div className="flex flex-1 flex-col gap-1.5 px-3.5 py-3">
        <div className="truncate text-[14px] font-semibold text-[var(--text)]" title={run.title}>
          {run.title}
        </div>
        <div className="flex items-center justify-between gap-2 whitespace-nowrap text-xs text-[var(--muted)]">
          <span className="inline-flex items-center gap-1.5 truncate">
            <StatusDot status={run.review_status} />
            <span className="truncate">{artifactSummary(run)}</span>
          </span>
          <span className="flex-none tabular-nums">{dateStr}</span>
        </div>
      </div>

      <div className="flex items-center justify-between px-3.5 pb-2.5 text-xs text-[var(--muted)]">
        <label
          className="inline-flex cursor-pointer items-center gap-1.5"
          onClick={(e) => e.stopPropagation()}
        >
          <input
            type="checkbox"
            checked={selected}
            onChange={() => onToggleSelect(run.run_id)}
          />
          <span>选择</span>
        </label>
        <span className="inline-flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            onClick={() => onOpenDetail(run.run_id)}
            title="打开 Run 详情与重处理"
            className="rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-slate-500 hover:text-[var(--text)] cursor-pointer"
          >
            详情
          </button>
          <button
            type="button"
            onClick={() => onToggleStar(run)}
            title="星标"
            className={`cursor-pointer border-0 bg-transparent p-1 transition ${
              run.starred ? 'text-amber-400' : 'text-[var(--muted)] hover:text-amber-300'
            }`}
          >
            <Star className="h-3.5 w-3.5" fill={run.starred ? 'currentColor' : 'none'} />
          </button>
        </span>
      </div>
    </article>
  );
}
