import { MODE_LABEL } from '@/entities/artifact/model';

const MODE_STYLE: Record<string, string> = {
  'app-proto': 'border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue-text)]',
  'spirits-assets':
    'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  'spirits-gif': 'border-[var(--tone-pink-border)] bg-[var(--tone-pink-bg)] text-[var(--tone-pink-text)]',
  standard: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
};

export function ModeBadge({
  mode,
  label,
  className = '',
}: { mode?: string; label?: string; className?: string }) {
  const text = label ?? (mode ? MODE_LABEL[mode] || mode : '');
  const tone = mode
    ? MODE_STYLE[mode] || 'border-[var(--border)] bg-[var(--panel-3)] text-[var(--text-2)]'
    : 'border-[var(--border)] bg-[var(--panel-3)] text-[var(--text-2)]';
  return (
    <span
      className={`inline-flex flex-none items-center whitespace-nowrap rounded-full border px-2 py-[2px] text-[11px] font-semibold ${tone} ${className}`}
    >
      {text}
    </span>
  );
}
