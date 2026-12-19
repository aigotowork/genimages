import type { ButtonHTMLAttributes, AnchorHTMLAttributes } from 'react';

export type ButtonVariant = 'primary' | 'ghost' | 'danger' | 'mini' | 'mini-accent' | 'icon';

const VARIANT_CLS: Record<ButtonVariant, string> = {
  primary:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-transparent bg-[var(--accent)] px-3 py-1.5 text-[13px] font-medium text-white transition hover:bg-[var(--accent-hover)] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap',
  ghost:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5 text-[13px] font-medium text-[var(--text)] transition hover:border-[#424b63] disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap',
  danger:
    'inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/35 bg-transparent px-3 py-1.5 text-[13px] font-medium text-red-300 transition hover:bg-red-500/15 disabled:opacity-55 disabled:cursor-not-allowed cursor-pointer whitespace-nowrap',
  mini:
    'inline-flex items-center justify-center gap-1 rounded-[5px] border border-[var(--border)] bg-[var(--bg)] px-1.5 py-0.5 text-[11px] text-[var(--muted)] transition hover:border-[#4b5563] hover:text-[var(--text)] cursor-pointer whitespace-nowrap',
  'mini-accent':
    'inline-flex items-center justify-center gap-1 rounded-[5px] border border-indigo-400/55 bg-indigo-500/20 px-1.5 py-0.5 text-[11px] text-indigo-100 transition hover:bg-indigo-500/35 cursor-pointer whitespace-nowrap',
  icon:
    'inline-flex h-[26px] w-[26px] items-center justify-center rounded-[7px] border border-[var(--border)] bg-[var(--panel-2)] text-[var(--text)] transition hover:border-[var(--accent)] hover:text-white cursor-pointer flex-none',
};

export function buttonClass(variant: ButtonVariant = 'ghost', extra = ''): string {
  return `${VARIANT_CLS[variant]} ${extra}`.trim();
}

export function Button({
  variant = 'ghost',
  className = '',
  type = 'button',
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant }) {
  return <button type={type} className={buttonClass(variant, className)} {...props} />;
}

export function LinkButton({
  variant = 'ghost',
  className = '',
  ...props
}: AnchorHTMLAttributes<HTMLAnchorElement> & { variant?: ButtonVariant }) {
  return <a className={`no-underline ${buttonClass(variant, className)}`} {...props} />;
}
