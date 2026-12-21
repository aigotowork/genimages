import { useConfirmStore } from '@/shared/store/confirmStore';
import { Button } from '@/shared/ui/Button';
import { AlertTriangle } from 'lucide-react';
import { ModalShell } from './ModalShell';

export function ConfirmDialog() {
  const open = useConfirmStore((s) => s.open);
  const options = useConfirmStore((s) => s.options);
  const finish = useConfirmStore((s) => s.finish);

  if (!open || !options) return null;

  const isDanger = options.variant !== 'primary';

  return (
    <ModalShell
      open={open}
      title={options.title}
      scope="confirm"
      zIndexClass="z-[95]"
      contentClassName="w-[min(420px,92vw)] h-auto"
      onOpenChange={() => finish(false)}
    >
      <div className="flex items-start gap-3.5 p-5">
        <div
          className={`mt-0.5 flex h-10 w-10 flex-none items-center justify-center rounded-xl ${
            isDanger
              ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
              : 'bg-[var(--accent-soft)] text-[var(--accent)]'
          }`}
        >
          <AlertTriangle className="h-[18px] w-[18px]" />
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="m-0 text-[15px] font-semibold text-[var(--text)]">{options.title}</h3>
          {options.description && (
            <p className="mt-1.5 mb-0 text-[13px] leading-relaxed text-[var(--text-2)]">
              {options.description}
            </p>
          )}
        </div>
      </div>
      <div className="flex justify-end gap-2 border-t border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
        <Button data-initial-focus variant="ghost" onClick={() => finish(false)} className="text-xs">
          {options.cancelText || '取消'}
        </Button>
        <Button
          variant={isDanger ? 'danger-solid' : 'primary'}
          onClick={() => finish(true)}
          className="text-xs"
        >
          {options.confirmText || '确认'}
        </Button>
      </div>
    </ModalShell>
  );
}
