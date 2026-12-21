import {
  useAddBoardItemMutation,
  useCreateBoardMutation,
  useRemoveBoardItemMutation,
} from '@/shared/api/queries';
import type { BoardRecord } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { Check, Plus, X } from 'lucide-react';
import { type FormEvent, useRef, useState } from 'react';

export function BoardPickerModal({ boards }: { boards: BoardRecord[] }) {
  const target = useUiStore((s) => s.boardPickerTarget);
  const closeBoardPicker = useUiStore((s) => s.closeBoardPicker);
  const showToast = useToastStore((s) => s.showToast);

  const addBoardItem = useAddBoardItemMutation();
  const removeBoardItem = useRemoveBoardItemMutation();
  const createBoard = useCreateBoardMutation();

  const [newBoardName, setNewBoardName] = useState('');
  const [inlineError, setInlineError] = useState('');
  const [busyBoardId, setBusyBoardId] = useState<string | null>(null);

  const busy =
    Boolean(busyBoardId) || createBoard.isPending || addBoardItem.isPending || removeBoardItem.isPending;
  const isInBoard = (board: BoardRecord): boolean => {
    if (!target) return false;
    return Boolean(
      board.items?.some((i) => i.run_id === target.runId && i.artifact_id === target.artifactId),
    );
  };

  const handleToggle = async (board: BoardRecord) => {
    if (!target || busy) return;
    const currentlyIn = isInBoard(board);
    setBusyBoardId(board.id);
    try {
      if (currentlyIn) {
        await removeBoardItem.mutateAsync({
          boardId: board.id,
          runId: target.runId,
          artifactId: target.artifactId,
        });
        showToast(`已移出精选集「${board.name}」`);
      } else {
        await addBoardItem.mutateAsync({
          boardId: board.id,
          runId: target.runId,
          artifactId: target.artifactId,
        });
        showToast(`已加入精选集「${board.name}」`);
      }
    } catch (err) {
      showToast(`操作失败：${(err as Error).message}`);
    } finally {
      setBusyBoardId(null);
    }
  };

  const handleQuickCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!target || busy) return;
    const trimmed = newBoardName.trim();
    if (!trimmed) {
      setInlineError('请输入精选集名称');
      return;
    }
    setInlineError('');
    try {
      const created = await createBoard.mutateAsync({ name: trimmed });
      await addBoardItem.mutateAsync({
        boardId: created.id,
        runId: target.runId,
        artifactId: target.artifactId,
      });
      setNewBoardName('');
      showToast(`已新建并加入「${created.name}」`);
    } catch (err) {
      setInlineError(err instanceof Error ? err.message : '新建失败');
    }
  };

  const assignedCount = target ? boards.filter((b) => isInBoard(b)).length : 0;
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const discard = () => {
    setConfirmDiscard(false);
    setNewBoardName('');
    setInlineError('');
    closeBoardPicker();
  };
  const continueEditing = () => {
    setConfirmDiscard(false);
    requestAnimationFrame(() => inputRef.current?.focus());
  };
  const requestClose = () => {
    if (busy) return;
    if (confirmDiscard) return continueEditing();
    if (newBoardName.trim()) return setConfirmDiscard(true);
    discard();
  };

  return (
    <ModalShell
      open={Boolean(target)}
      onOpenChange={requestClose}
      title="选择精选集"
      contentClassName="w-[min(440px,92vw)] h-auto"
      zIndexClass="z-[65]"
    >
      {confirmDiscard ? (
        <section className="space-y-4 p-5">
          <h3 className="m-0 text-[15px] font-semibold text-[var(--text)]">放弃未保存的精选集名称？</h3>
          <p className="m-0 truncate rounded-lg bg-[var(--panel-3)] px-3 py-2 text-xs text-[var(--text-2)]">
            {newBoardName}
          </p>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              ref={(el) => {
                el?.focus();
              }}
              className="cursor-pointer rounded-[10px] px-3 py-2 text-sm text-[var(--text-2)] hover:bg-[var(--panel-3)]"
              onClick={continueEditing}
            >
              继续编辑
            </button>
            <Button variant="danger-solid" onClick={discard}>
              放弃并关闭
            </Button>
          </div>
        </section>
      ) : (
        <>
          <header className="flex flex-none items-center justify-between border-b border-[var(--border)] px-4 py-3">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-[var(--text)]">加入精选集</span>
              {assignedCount > 0 && (
                <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                  已选 {assignedCount}
                </span>
              )}
            </div>
            <Button
              variant="icon-ghost"
              onClick={requestClose}
              disabled={busy}
              title="关闭"
              aria-label="关闭"
            >
              <X className="h-4 w-4" />
            </Button>
          </header>

          <div className="flex max-h-[52vh] flex-col gap-1.5 overflow-y-auto p-3">
            {boards.length === 0 ? (
              <div className="py-6 text-center text-xs text-[var(--muted)]">
                暂无精选集，可在下方直接新建并加入
              </div>
            ) : (
              boards.map((board) => {
                const checked = isInBoard(board);
                const isBusy = busyBoardId === board.id;
                return (
                  <button
                    key={board.id}
                    type="button"
                    aria-pressed={checked}
                    disabled={busy}
                    onClick={() => void handleToggle(board)}
                    className={`flex cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2.5 text-left transition-colors disabled:opacity-60 ${
                      checked
                        ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] hover:bg-[var(--accent-soft)]/80'
                        : 'border-[var(--border)] bg-[var(--panel)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)]'
                    }`}
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <span
                        className={`flex h-[18px] w-[18px] flex-none items-center justify-center rounded-md border transition-colors ${
                          checked
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border-strong)] bg-[var(--panel)]'
                        }`}
                      >
                        {checked && <Check className="h-3 w-3" strokeWidth={3} />}
                      </span>
                      <span
                        className="h-2.5 w-2.5 flex-none rounded-full"
                        style={{ backgroundColor: board.color || '#6366f1' }}
                      />
                      <span className="truncate text-[13px] font-medium text-[var(--text)]">
                        {board.name}
                      </span>
                    </div>
                    <span className="flex-none rounded-full bg-[var(--panel-3)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                      {isBusy ? '…' : (board.items?.length ?? 0)}
                    </span>
                  </button>
                );
              })
            )}
          </div>

          <form
            noValidate
            onSubmit={(e) => void handleQuickCreate(e)}
            className="flex flex-col gap-1.5 border-t border-[var(--border)] bg-[var(--panel-2)] px-3 py-3"
          >
            <div className="flex items-center gap-2">
              <input
                ref={inputRef}
                type="text"
                value={newBoardName}
                onChange={(e) => {
                  setNewBoardName(e.target.value);
                  if (inlineError) setInlineError('');
                }}
                placeholder="新建精选集并加入（回车确认）"
                className="min-w-0 flex-1 rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-xs text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
              />
              <Button
                type="submit"
                variant="primary"
                disabled={busy}
                className="flex-none px-2.5 py-1.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>新建</span>
              </Button>
            </div>
            {inlineError && <span className="text-[11px] text-[var(--danger)]">{inlineError}</span>}
          </form>
        </>
      )}
    </ModalShell>
  );
}
