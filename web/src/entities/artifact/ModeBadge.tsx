import { MODE_LABEL } from '@/entities/artifact/model';

const MODE_STYLE: Record<string, string> = {
  'app-proto': 'text-blue-300 border-blue-500/45',
  'spirits-assets': 'text-emerald-300 border-emerald-500/45',
  'spirits-gif': 'text-pink-300 border-pink-500/45',
  standard: 'text-amber-200 border-amber-500/45',
};

export function ModeBadge({ mode, label, className = '' }: { mode?: string; label?: string; className?: string }) {
  const text = label ?? (mode ? MODE_LABEL[mode] || mode : '');
  const tone = mode ? MODE_STYLE[mode] || 'text-slate-200 border-white/15' : 'text-slate-200 border-white/15';
  return (
    <span
      className={`inline-flex flex-none items-center whitespace-nowrap rounded-full border bg-[#0e1015]/82 px-2 py-0.5 text-[11px] font-semibold backdrop-blur-md ${tone} ${className}`}
    >
      {text}
    </span>
  );
}
