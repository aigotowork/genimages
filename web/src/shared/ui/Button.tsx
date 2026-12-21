import type { AnchorHTMLAttributes, ButtonHTMLAttributes } from 'react';

export type ButtonVariant =
  | 'primary'
  | 'ghost'
  | 'subtle'
  | 'danger'
  | 'danger-solid'
  | 'mini'
  | 'mini-accent'
  | 'icon'
  | 'icon-ghost';

const BASE =
  'inline-flex items-center justify-center gap-1.5 font-medium whitespace-nowrap transition-colors duration-150 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50 select-none';

const VARIANT_CLS: Record<ButtonVariant, string> = {
  primary: `${BASE} rounded-[10px] border border-transparent bg-[var(--accent)] px-3.5 py-2 text-[13px] text-white shadow-[var(--shadow-sm)] hover:bg-[var(--accent-hover)]`,
  ghost: `${BASE} rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--text-2)] shadow-[var(--shadow-sm)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]`,
  subtle: `${BASE} rounded-[10px] border border-transparent bg-transparent px-2.5 py-1.5 text-[13px] text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]`,
  danger: `${BASE} rounded-[10px] border border-[var(--danger)]/35 bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--danger)] shadow-[var(--shadow-sm)] hover:border-[var(--danger)]/60 hover:bg-[var(--danger-soft)]`,
  'danger-solid': `${BASE} rounded-[10px] border border-transparent bg-[var(--danger)] px-3.5 py-2 text-[13px] text-white shadow-[var(--shadow-sm)] hover:bg-red-700`,
  mini: `${BASE} gap-1 rounded-[8px] border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]`,
  'mini-accent': `${BASE} gap-1 rounded-[8px] border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1 text-[11px] text-[var(--accent)] hover:border-[var(--accent)]`,
  icon: `${BASE} h-[32px] w-[32px] flex-none rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] shadow-[var(--shadow-sm)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]`,
  'icon-ghost': `${BASE} h-[32px] w-[32px] flex-none rounded-[10px] text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]`,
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
