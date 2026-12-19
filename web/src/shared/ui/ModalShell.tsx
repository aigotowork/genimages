import * as Dialog from '@radix-ui/react-dialog';
import type { ReactNode } from 'react';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';

interface ModalShellProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
  contentClassName?: string;
  zIndexClass?: string;
}

export function ModalShell({
  open,
  onOpenChange,
  title,
  children,
  contentClassName = 'w-[min(1280px,96vw)] h-[min(900px,92vh)]',
  zIndexClass = 'z-50',
}: ModalShellProps) {
  const viewerOpen = useViewerStore((s) => s.isOpen);

  return (
    <Dialog.Root open={open} onOpenChange={onOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay
          className={`fixed inset-0 ${zIndexClass} bg-[#06080c]/78 backdrop-blur-[4px] flex items-center justify-center p-5`}
        />
        <Dialog.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(e) => {
            // If fullscreen GalleryViewer is open above this dialog, do NOT close underlying modal
            if (viewerOpen) e.preventDefault();
          }}
          onPointerDownOutside={(e) => {
            if (viewerOpen) e.preventDefault();
          }}
          className={`fixed left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 ${zIndexClass} flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[0_12px_32px_rgba(0,0,0,0.42)] outline-none ${contentClassName}`}
        >
          <Dialog.Title className="sr-only">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
