import { useAddBoardItemMutation } from '@/shared/api/queries';
import type { BoardRecord } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';

export function BoardPickerModal({ boards }: { boards: BoardRecord[] }) {
  const target = useUiStore((s) => s.boardPickerTarget);
  const closeBoardPicker = useUiStore((s) => s.closeBoardPicker);
  const showToast = useToastStore((s) => s.showToast);
  const addBoardItem = useAddBoardItemMutation();

  const handlePick = async (board: BoardRecord) => {
    if (!target) return;
    try {
      await addBoardItem.mutateAsync({
        boardId: board.id,
        runId: target.runId,
        artifactId: target.artifactId,
      });
      showToast(`已加入精选集「${board.name}」`);
      closeBoardPicker();
    } catch (err) {
      showToast(`加入失败：${(err as Error).message}`);
    }
  };

  return (
    <ModalShell
      open={Boolean(target)}
      onOpenChange={(open) => {
        if (!open) closeBoardPicker();
      }}
      title="选择精选集"
      contentClassName="w-[min(400px,92vw)] h-auto"
      zIndexClass="z-[65]"
    >
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
        <span className="text-sm font-semibold text-[var(--text)]">加入精选集</span>
        <Button variant="icon" onClick={closeBoardPicker} title="关闭" aria-label="关闭">
          ✕
        </Button>
      </header>

      <div className="flex max-h-[60vh] flex-col gap-1.5 overflow-y-auto p-3">
        {boards.length === 0 ? (
          <div className="py-8 text-center text-xs text-[var(--muted)]">暂无可用精选集</div>
        ) : (
          boards.map((board) => (
            <button
              key={board.id}
              type="button"
              disabled={addBoardItem.isPending}
              onClick={() => handlePick(board)}
              className="flex items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2.5 text-left transition hover:border-indigo-400/50 hover:bg-white/5 disabled:opacity-55 cursor-pointer"
            >
              <div className="flex min-w-0 items-center gap-2.5">
                <span
                  className="h-2.5 w-2.5 flex-none rounded-full"
                  style={{ backgroundColor: board.color || '#6366f1' }}
                />
                <span className="truncate text-sm font-medium text-[var(--text)]">{board.name}</span>
              </div>
              <span className="flex-none rounded-full bg-[var(--bg)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                {board.items?.length ?? 0}
              </span>
            </button>
          ))
        )}
      </div>
    </ModalShell>
  );
}
