import type { ReactNode } from 'react';

export const INPUT_CLS =
  'w-full rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-[13px] text-[var(--text)] outline-none transition-colors placeholder:text-[var(--muted)] focus:border-[var(--accent)]';

export const SELECT_CLS =
  'cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-[12.5px] text-[var(--text)] outline-none transition-colors focus:border-[var(--accent)]';

export function SectionHeader({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="mb-4 flex items-center justify-between gap-3 border-b border-[var(--border)] pb-3 md:pr-9">
      <div className="min-w-0">
        <h3 className="text-[15px] font-semibold text-[var(--text)]">{title}</h3>
        <p className="mt-0.5 text-[12px] text-[var(--muted)]">{description}</p>
      </div>
      {action && <div className="flex-none">{action}</div>}
    </div>
  );
}

export function SettingRow({
  label,
  hint,
  badge,
  children,
  stacked = false,
}: {
  label: string;
  hint?: string;
  badge?: ReactNode;
  children: ReactNode;
  stacked?: boolean;
}) {
  if (stacked) {
    return (
      <div className="border-b border-[var(--border)]/70 py-3 last:border-b-0">
        <div className="mb-1.5 flex items-center gap-2">
          <span className="text-[13px] font-medium text-[var(--text)]">{label}</span>
          {badge}
        </div>
        {hint && <p className="mb-2 text-[11.5px] text-[var(--muted)]">{hint}</p>}
        {children}
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--border)]/70 py-3 last:border-b-0">
      <div className="min-w-0 flex-1 pr-2">
        <div className="flex items-center gap-2">
          <span className="text-[13px] font-medium text-[var(--text)]">{label}</span>
          {badge}
        </div>
        {hint && <p className="mt-0.5 text-[11.5px] text-[var(--muted)]">{hint}</p>}
      </div>
      <div className="flex flex-none items-center gap-2">{children}</div>
    </div>
  );
}

export function Segmented<T extends string | number>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: Array<{ value: T; label: string; icon?: ReactNode }>;
  onChange: (value: T) => void;
}) {
  return (
    <div className="inline-flex rounded-[10px] bg-[var(--panel-3)] p-0.5">
      {options.map((opt) => {
        const active = opt.value === value;
        return (
          <button
            key={String(opt.value)}
            type="button"
            onClick={() => onChange(opt.value)}
            className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 py-1 text-[12px] font-medium transition-colors ${
              active
                ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--muted)] hover:text-[var(--text)]'
            }`}
          >
            {opt.icon}
            <span>{opt.label}</span>
          </button>
        );
      })}
    </div>
  );
}

export function ToggleSwitch({
  checked,
  onChange,
  ariaLabel,
}: {
  checked: boolean;
  onChange: (next: boolean) => void;
  ariaLabel: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-[22px] w-[38px] flex-none cursor-pointer items-center rounded-full border transition-colors ${
        checked
          ? 'border-[var(--accent)] bg-[var(--accent)]'
          : 'border-[var(--border-strong)] bg-[var(--panel-3)]'
      }`}
    >
      <span
        className={`inline-block h-4 w-4 rounded-full bg-white shadow-sm transition-transform ${
          checked ? 'translate-x-[18px]' : 'translate-x-[2px]'
        }`}
      />
    </button>
  );
}

export function NumberField({
  value,
  min,
  max,
  step = 1,
  suffix,
  onChange,
  widthClass = 'w-24',
}: {
  value: number;
  min: number;
  max: number;
  step?: number;
  suffix?: string;
  onChange: (next: number) => void;
  widthClass?: string;
}) {
  return (
    <div className="inline-flex items-center gap-1.5">
      <input
        type="number"
        value={Number.isFinite(value) ? value : min}
        min={min}
        max={max}
        step={step}
        onChange={(e) => {
          const n = Number(e.target.value);
          if (Number.isFinite(n)) onChange(n);
        }}
        className={`${INPUT_CLS} ${widthClass} text-right tabular-nums`}
      />
      {suffix && <span className="shrink-0 whitespace-nowrap text-[12px] text-[var(--muted)]">{suffix}</span>}
    </div>
  );
}
