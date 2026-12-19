import type { PreviewBg } from '@/shared/api/types';

const BG_OPTIONS: Array<{ value: PreviewBg; label: string }> = [
  { value: 'bg-dark', label: '暗黑底' },
  { value: 'bg-checker', label: '棋盘格' },
  { value: 'bg-light', label: '纯白底' },
  { value: 'bg-green', label: '绿幕底' },
];

export function BgSwatchPicker({
  value,
  onChange,
  title = '切换透明预览底色 (B)',
}: {
  value: PreviewBg;
  onChange: (bg: PreviewBg) => void;
  title?: string;
}) {
  return (
    <div
      className="inline-flex items-center gap-1.5 rounded-full bg-white/5 px-1.5 py-0.5"
      title={title}
    >
      {BG_OPTIONS.map((opt) => (
        <button
          key={opt.value}
          type="button"
          title={opt.label}
          onClick={() => onChange(opt.value)}
          className={`h-[15px] w-[15px] rounded-full border-[1.5px] p-0 transition cursor-pointer hover:scale-110 ${opt.value} ${
            value === opt.value
              ? 'border-indigo-400 shadow-[0_0_0_2px_rgba(99,102,241,0.45)]'
              : 'border-white/30'
          }`}
        />
      ))}
    </div>
  );
}
