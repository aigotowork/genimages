import { useEffect, useState, type FormEvent } from 'react';
import { useCreateBoardMutation, useCreateGroupMutation } from '@/shared/api/queries';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';

const COLOR_PRESETS = ['#6366f1', '#10b981', '#f59e0b', '#ec4899', '#38bdf8', '#a855f7', '#ef4444'];

export function EntityModal() {
  const kind = useUiStore((s) => s.entityModalKind);
  const closeEntityModal = useUiStore((s) => s.closeEntityModal);
  const showToast = useToastStore((s) => s.showToast);

  const createGroup = useCreateGroupMutation();
  const createBoard = useCreateBoardMutation();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#6366f1');

  useEffect(() => {
    if (kind) {
      setName('');
      setDescription('');
      setColor('#6366f1');
    }
  }, [kind]);

  const isGroup = kind === 'group';
  const title = isGroup ? '新建分组' : '新建精选集';
  const isSubmitting = createGroup.isPending || createBoard.isPending;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      showToast('请输入名称');
      return;
    }
    try {
      if (isGroup) {
        await createGroup.mutateAsync({ name: trimmed, description: description.trim(), color });
        showToast(`已创建分组「${trimmed}」`);
      } else {
        await createBoard.mutateAsync({ name: trimmed, description: description.trim(), color });
        showToast(`已创建精选集「${trimmed}」`);
      }
      closeEntityModal();
    } catch (err) {
      showToast(`创建失败：${(err as Error).message}`);
    }
  };

  return (
    <ModalShell
      open={Boolean(kind)}
      onOpenChange={(open) => {
        if (!open) closeEntityModal();
      }}
      title={title}
      contentClassName="w-[min(400px,92vw)] h-auto"
      zIndexClass="z-[60]"
    >
      <header className="flex items-center justify-between border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
        <span className="text-sm font-semibold text-[var(--text)]">{title}</span>
        <Button variant="icon" onClick={closeEntityModal} title="关闭" aria-label="关闭">
          ✕
        </Button>
      </header>

      <form onSubmit={handleSubmit} className="flex flex-col gap-3.5 p-4">
        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted)]">名称</span>
          <input
            type="text"
            autoFocus
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder={isGroup ? '例如：项目 A / 角色设计' : '例如：最终定稿 / 首页候选'}
            className="rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-sm text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </label>

        <label className="flex flex-col gap-1 text-xs">
          <span className="text-[var(--muted)]">描述（可选）</span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="简要备注用途"
            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </label>

        <div className="flex flex-col gap-1.5 text-xs">
          <span className="text-[var(--muted)]">标识颜色</span>
          <div className="flex items-center gap-2">
            <input
              type="color"
              aria-label="选择颜色"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-7 w-9 cursor-pointer rounded border border-[var(--border)] bg-[var(--bg)] p-0.5"
            />
            <div className="flex items-center gap-1.5">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{ backgroundColor: c }}
                  className={`h-5 w-5 rounded-full border-2 transition cursor-pointer ${
                    color.toLowerCase() === c ? 'border-white scale-110' : 'border-transparent opacity-80 hover:opacity-100'
                  }`}
                />
              ))}
            </div>
          </div>
        </div>

        <div className="mt-1 flex justify-end gap-2">
          <Button variant="ghost" onClick={closeEntityModal}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? '创建中…' : '创建'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}
