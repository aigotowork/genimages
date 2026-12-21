import type { PreviewBg } from '@/shared/api/types';

const BG_OPTIONS: Array<{ value: PreviewBg; label: string }> = [
  { value: 'bg-checker', label: '棋盘格' },
  { value: 'bg-light', label: '纯白底' },
  { value: 'bg-dark', label: '暗黑底' },
  { value: 'bg-green', label: '绿幕底' },
];

export function BgSwatchPicker({
  value,
  onChange,
  title = '切换预览底色 (B)',
}: {
  value: PreviewBg;
  onChange: (bg: PreviewBg) => void;
  title?: string;
}) {
  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2 py-1"
      title={title}
    >
      {BG_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          title={opt.label}
          aria-label={opt.label}
          onClick={() => onChange(opt.value)}
          className={`h-[16px] w-[16px] rounded-full border-2 p-0 transition cursor-pointer hover:scale-110 ${opt.value} ${
            value === opt.value
              ? 'border-[var(--accent)] shadow-[0_0_0_2px_rgba(79,70,229,0.16)]'
              : 'border-[var(--border-strong)]'
          }`}
        />
      ))}
    </div>
  );
}
