import { type KeyScopeName, useKeyScope } from '@/shared/hooks/useKeyScope';
import * as Dialog from '@radix-ui/react-dialog';
import { type ReactNode, useRef } from 'react';

interface ModalShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  contentClassName?: string;
  zIndexClass?: string;
  beforeClose?: () => boolean | Promise<boolean>;
  scope?: KeyScopeName;
  fullscreen?: boolean;
  fullscreenBgClass?: string;
}

function isFormInputFocused(): HTMLElement | null {
  if (typeof document === 'undefined') return null;
  const el = document.activeElement;
  if (!el || !(el instanceof HTMLElement)) return null;
  const tag = el.tagName.toLowerCase();
  if (tag === 'input' || tag === 'textarea' || tag === 'select' || el.isContentEditable) {
    return el;
  }
  return null;
}

export function ModalShell({
  open,
  onOpenChange,
  title,
  children,
  contentClassName = 'w-[min(1320px,96vw)] h-[min(920px,92vh)]',
  zIndexClass = 'z-50',
  beforeClose,
  scope = 'dialog',
  fullscreen = false,
  fullscreenBgClass = 'bg-[var(--bg)]',
}: ModalShellProps) {
  useKeyScope(scope, open && scope !== 'viewer' && scope !== 'detail', () => {});
  const panelRef = useRef<HTMLDivElement>(null);
  const dismissMenu = (target?: EventTarget | null) => {
    const menu = panelRef.current?.querySelector<HTMLDetailsElement>('details[data-menu][open]');
    if (!menu || (target instanceof Node && menu.contains(target))) return false;
    menu.open = false;
    if (!target) menu.querySelector('summary')?.focus();
    return true;
  };
  const requestClose = async () => {
    if (beforeClose) {
      const ok = await beforeClose();
      if (!ok) return;
    }
    onOpenChange(false);
  };

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(nextOpen) => {
        if (!nextOpen) {
          void requestClose();
        } else {
          onOpenChange(true);
        }
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay
          className={`fixed inset-0 ${zIndexClass} flex items-center justify-center bg-[#2a2620]/32 p-3 backdrop-blur-[3px] sm:p-5`}
        />
        <Dialog.Content
          ref={panelRef}
          aria-describedby={undefined}
          data-studio-layer={scope}
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            const panel = e.target as HTMLElement;
            (panel.querySelector<HTMLElement>('[data-initial-focus]') ?? panel).focus();
          }}
          onEscapeKeyDown={(e) => {
            e.preventDefault();
            if (e.isComposing || e.repeat) return;
            const focused = isFormInputFocused();
            if (focused) {
              focused.closest<HTMLElement>('[data-studio-layer]')?.focus();
              return;
            }
            if (!dismissMenu()) void requestClose();
          }}
          onPointerDownOutside={(e) => {
            if (dismissMenu()) e.preventDefault();
          }}
          onPointerDown={(e) => {
            dismissMenu(e.target);
            e.stopPropagation();
          }}
          className={
            fullscreen
              ? `fixed inset-0 ${zIndexClass} flex h-dvh flex-col overscroll-none ${fullscreenBgClass} outline-none`
              : `fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${zIndexClass} flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)] outline-none ${contentClassName}`
          }
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
