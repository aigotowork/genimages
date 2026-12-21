import { MODE_LABEL } from '@/entities/artifact/model';
import { copyToClipboard } from '@/shared/api/client';
import type { RunManifestDetail, ViewerSlide } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { Copy } from 'lucide-react';

export const alignmentLabels: Record<string, string> = {
  cell: '保持轨迹',
  center: '居中对齐',
  'bottom-center': '底边对齐',
};

function CopyBlock({ label, text, mono = false }: { label: string; text?: string; mono?: boolean }) {
  if (!text) return null;
  return (
    <section>
      <div className="mb-2 flex items-center justify-between gap-2">
        <span className="text-[12px] font-medium text-[var(--text-2)]">{label}</span>
        <Button variant="mini" onClick={() => void copyToClipboard(text, `已复制 ${label}`)}>
          <Copy className="h-3 w-3" />
          复制 {label}
        </Button>
      </div>
      <pre
        className={`m-0 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3 text-[12.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-[var(--text-2)] ${
          mono ? 'font-mono text-[12px]' : 'font-sans'
        }`}
      >
        {text}
      </pre>
    </section>
  );
}

export function RunMetadata({
  run,
  activeSlide,
  activePosition = 0,
  activeTotal = 0,
}: {
  run: RunManifestDetail;
  activeSlide?: ViewerSlide | null;
  activePosition?: number;
  activeTotal?: number;
}) {
  const { mode_config: config, processing_policy: policy } = run;
  const screens = Array.isArray(config.screens)
    ? config.screens.map((s) => s.title || s.id || s).join('、')
    : '';
  const rows = [
    ['模式', MODE_LABEL[run.mode] || run.mode],
    ['模型', run.model],
    ['风格', policy.resolved_aesthetic || config.aesthetic],
    ['尺寸', run.image_size],
    ['画幅', run.aspect_ratio],
    ['容差', policy.slice_tolerance ?? policy.tolerance],
    ['网格', policy.grid && `${policy.grid.cols} × ${policy.grid.rows}`],
    ['留白', policy.padding != null && `${policy.padding} px`],
    ['素材数', config.count],
    ['总帧数', config.frames],
    ['帧延迟', config.delay_ms && `${config.delay_ms} ms`],
    ['对齐', policy.align && alignmentLabels[policy.align]],
    ['屏幕清单', screens],
  ];
  return (
    <div className="flex flex-col gap-3.5">
      {activeSlide && (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] px-3.5 py-2.5 text-[12.5px]">
          <span className="font-semibold text-[var(--accent)]">当前查看</span>
          <span className="font-medium text-[var(--text)]">{activeSlide.title}</span>
          {activeTotal > 1 && (
            <span className="tabular-nums text-[var(--text-2)]">
              包内第 {activePosition} / {activeTotal} 项
            </span>
          )}
          {activeSlide.width && activeSlide.height ? (
            <span className="tabular-nums text-[var(--text-2)]">
              {activeSlide.width}×{activeSlide.height}
            </span>
          ) : null}
        </div>
      )}

      <dl className="m-0 grid grid-cols-2 gap-x-4 gap-y-3.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3.5 sm:grid-cols-4">
        {rows.map(([label, value]) =>
          typeof value === 'number' || (typeof value === 'string' && value) ? (
            <div key={String(label)} className="min-w-0 [overflow-wrap:anywhere]">
              <dt className="mb-0.5 text-[11px] text-[var(--muted)]">{String(label)}</dt>
              <dd className="m-0 text-[13px] font-medium text-[var(--text)]">{value}</dd>
            </div>
          ) : null,
        )}
      </dl>

      <CopyBlock label="Context" text={run.context} />
      <CopyBlock label="Prompt" text={run.prompt} />
      <CopyBlock label="CLI" text={run.cli_command} mono />

      <details className="rounded-lg">
        <summary className="cursor-pointer text-[12px] font-medium text-[var(--accent)] select-none">
          查看原始 JSON
        </summary>
        <pre className="mt-2 mb-0 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3 font-mono text-[11.5px] leading-relaxed whitespace-pre-wrap [overflow-wrap:anywhere] text-[var(--text-2)]">
          {JSON.stringify({ mode_config: config, processing_policy: policy }, null, 2)}
        </pre>
      </details>
    </div>
  );
}
