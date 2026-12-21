import { type ReactNode, useEffect, useRef } from 'react';

interface MenuProps {
  trigger: ReactNode;
  title?: string;
  align?: 'left' | 'right';
  widthClass?: string;
  triggerClassName?: string;
  children: ReactNode;
}

/**
 * Lightweight dropdown built on native <details data-menu>.
 * ModalShell already knows how to dismiss `details[data-menu][open]` on Esc / outside click.
 */
export function Menu({
  trigger,
  title,
  align = 'right',
  widthClass = 'w-56',
  triggerClassName = '',
  children,
}: MenuProps) {
  const ref = useRef<HTMLDetailsElement>(null);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const el = ref.current;
      if (el?.open && !(e.target instanceof Node && el.contains(e.target))) {
        el.open = false;
      }
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    return () => document.removeEventListener('pointerdown', onPointerDown, true);
  }, []);

  return (
    <details ref={ref} data-menu className="relative flex-none">
      <summary
        title={title}
        className={`flex cursor-pointer list-none items-center justify-center gap-1 rounded-[10px] border border-[var(--border)] bg-[var(--panel)] text-[12px] text-[var(--text-2)] shadow-[var(--shadow-sm)] transition-colors select-none hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)] hover:text-[var(--text)] [&::-webkit-details-marker]:hidden ${triggerClassName}`}
      >
        {trigger}
      </summary>
      <div
        className={`ui-pop absolute top-full z-40 mt-1.5 ${align === 'right' ? 'right-0' : 'left-0'} ${widthClass} rounded-xl border border-[var(--border)] bg-[var(--panel)] p-1.5 shadow-[var(--shadow-lg)]`}
      >
        {children}
      </div>
    </details>
  );
}

export function MenuLabel({ children }: { children: ReactNode }) {
  return (
    <div className="px-2.5 pt-1.5 pb-1 text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
      {children}
    </div>
  );
}

export function MenuItem({
  children,
  onClick,
  danger = false,
  active = false,
  disabled = false,
  title,
}: {
  children: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  active?: boolean;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      title={title}
      disabled={disabled}
      onClick={(e) => {
        e.currentTarget.closest('details')?.removeAttribute('open');
        onClick?.();
      }}
      className={`flex w-full cursor-pointer items-center gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] transition-colors disabled:opacity-50 ${
        danger
          ? 'text-[var(--danger)] hover:bg-[var(--danger-soft)]'
          : active
            ? 'bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
            : 'text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
      }`}
    >
      {children}
    </button>
  );
}

export function MenuDivider() {
  return <div className="my-1 h-px bg-[var(--border)]" />;
}
