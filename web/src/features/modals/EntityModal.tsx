import {
  useCreateBoardMutation,
  useCreateGroupMutation,
  useUpdateBoardMutation,
  useUpdateGroupMutation,
} from '@/shared/api/queries';
import { confirmAction } from '@/shared/store/confirmStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { Check, X } from 'lucide-react';
import { type FormEvent, useEffect, useRef, useState } from 'react';

const COLOR_PRESETS = ['#4f46e5', '#059669', '#d97706', '#db2777', '#0284c7', '#7c3aed', '#dc2626'];

export function EntityModal() {
  const entityModal = useUiStore((s) => s.entityModal);
  const closeEntityModal = useUiStore((s) => s.closeEntityModal);
  const showToast = useToastStore((s) => s.showToast);

  const createGroup = useCreateGroupMutation();
  const updateGroup = useUpdateGroupMutation();
  const createBoard = useCreateBoardMutation();
  const updateBoard = useUpdateBoardMutation();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState('#4f46e5');
  const [nameError, setNameError] = useState('');
  const nameInputRef = useRef<HTMLInputElement | null>(null);

  const initName = entityModal?.mode === 'edit' ? entityModal.entity.name : '';
  const initDesc = entityModal?.mode === 'edit' ? entityModal.entity.description || '' : '';
  const initColor = entityModal?.mode === 'edit' ? entityModal.entity.color || '#4f46e5' : '#4f46e5';

  useEffect(() => {
    if (entityModal) {
      setName(initName);
      setDescription(initDesc);
      setColor(initColor);
      setNameError('');
      requestAnimationFrame(() => nameInputRef.current?.focus());
    }
  }, [entityModal, initName, initDesc, initColor]);

  const isGroup = entityModal?.kind === 'group';
  const isEdit = entityModal?.mode === 'edit';
  const title = isGroup ? (isEdit ? '编辑分组' : '新建分组') : isEdit ? '编辑精选集' : '新建精选集';
  const isSubmitting =
    createGroup.isPending || updateGroup.isPending || createBoard.isPending || updateBoard.isPending;

  const isDirty =
    name !== initName || description !== initDesc || color.toLowerCase() !== initColor.toLowerCase();

  const guardBeforeClose = async (): Promise<boolean> => {
    if (!isDirty) return true;
    return confirmAction({
      title: '放弃未保存的更改？',
      description: '当前填写的名称或备注尚未保存，关闭后将丢失。',
      confirmText: '放弃并关闭',
      cancelText: '继续编辑',
      variant: 'danger',
    });
  };

  const handleRequestClose = async () => {
    const ok = await guardBeforeClose();
    if (ok) closeEntityModal();
  };

  const submitForm = async () => {
    if (!entityModal || isSubmitting) return;
    const trimmed = name.trim();
    if (!trimmed) {
      setNameError('请输入名称');
      nameInputRef.current?.focus();
      return;
    }
    setNameError('');
    try {
      if (entityModal.kind === 'group') {
        if (entityModal.mode === 'edit') {
          await updateGroup.mutateAsync({
            groupId: entityModal.entity.id,
            oldName: entityModal.entity.name,
            payload: { name: trimmed, description: description.trim(), color },
          });
          showToast(`已更新分组「${trimmed}」`);
        } else {
          await createGroup.mutateAsync({ name: trimmed, description: description.trim(), color });
          showToast(`已创建分组「${trimmed}」`);
        }
      } else if (entityModal.mode === 'edit') {
        await updateBoard.mutateAsync({
          boardId: entityModal.entity.id,
          payload: { name: trimmed, description: description.trim(), color },
        });
        showToast(`已更新精选集「${trimmed}」`);
      } else {
        await createBoard.mutateAsync({ name: trimmed, description: description.trim(), color });
        showToast(`已创建精选集「${trimmed}」`);
      }
      closeEntityModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : '保存失败';
      setNameError(msg);
    }
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void submitForm();
  };

  return (
    <ModalShell
      open={Boolean(entityModal)}
      onOpenChange={(open) => {
        if (!open) closeEntityModal();
      }}
      beforeClose={guardBeforeClose}
      title={title}
      contentClassName="w-[min(420px,92vw)] h-auto"
      zIndexClass="z-[60]"
    >
      <header className="flex flex-none items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <span className="text-[14px] font-semibold text-[var(--text)]">{title}</span>
        <Button variant="icon-ghost" onClick={() => void handleRequestClose()} title="关闭" aria-label="关闭">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <form noValidate onSubmit={handleSubmit} className="flex flex-col gap-4 p-4">
        <label className="flex flex-col gap-1.5 text-[12px]">
          <span className="font-medium text-[var(--text-2)]">名称</span>
          <input
            ref={nameInputRef}
            type="text"
            data-initial-focus
            value={name}
            onChange={(e) => {
              setName(e.target.value);
              if (nameError) setNameError('');
            }}
            placeholder={isGroup ? '例如：项目 A / 角色设计' : '例如：最终定稿 / 首页候选'}
            className={`rounded-[10px] border bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--text)] outline-none transition-colors placeholder:text-[var(--muted)] ${
              nameError
                ? 'border-red-400 focus:border-red-500'
                : 'border-[var(--border)] focus:border-[var(--accent)]'
            }`}
          />
          {nameError && <span className="text-[11px] text-[var(--danger)]">{nameError}</span>}
        </label>

        <label className="flex flex-col gap-1.5 text-[12px]">
          <span className="font-medium text-[var(--text-2)]">描述（可选）</span>
          <textarea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                e.preventDefault();
                void submitForm();
              }
            }}
            placeholder="简要备注用途（Ctrl/Cmd + Enter 提交）"
            className="resize-none rounded-[10px] border border-[var(--border)] bg-[var(--panel)] px-3 py-2 text-[13px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
          />
        </label>

        <div className="flex flex-col gap-2 text-[12px]">
          <span className="font-medium text-[var(--text-2)]">标识颜色</span>
          <div className="flex items-center gap-2.5">
            <input
              type="color"
              aria-label="选择颜色"
              value={color}
              onChange={(e) => setColor(e.target.value)}
              className="h-8 w-10 cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0.5"
            />
            <div className="flex items-center gap-2">
              {COLOR_PRESETS.map((c) => (
                <button
                  key={c}
                  aria-label={`标识颜色 ${c}`}
                  type="button"
                  onClick={() => setColor(c)}
                  style={{ backgroundColor: c }}
                  className={`flex h-6 w-6 cursor-pointer items-center justify-center rounded-full border-2 border-white shadow-[0_0_0_1px_var(--border)] transition ${
                    color.toLowerCase() === c
                      ? 'scale-110 shadow-[0_0_0_2px_var(--accent)]'
                      : 'opacity-85 hover:opacity-100'
                  }`}
                >
                  {color.toLowerCase() === c && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="mt-1 flex justify-end gap-2 border-t border-[var(--border)] pt-3.5">
          <Button variant="ghost" onClick={() => void handleRequestClose()}>
            取消
          </Button>
          <Button type="submit" variant="primary" disabled={isSubmitting}>
            {isSubmitting ? '保存中…' : isEdit ? '保存' : '创建'}
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}
