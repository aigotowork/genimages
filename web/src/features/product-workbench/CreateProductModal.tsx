import { useCreateProductProjectMutation } from '@/shared/api/queries';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { Plus, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

export interface CreateProductModalProps {
  open: boolean;
  groupOptions: string[];
  onClose: () => void;
  onCreated: (projectId: string) => void;
}

export function CreateProductModal({ open, groupOptions, onClose, onCreated }: CreateProductModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createMutation = useCreateProductProjectMutation();

  const [title, setTitle] = useState('');
  const [tagline, setTagline] = useState('');
  const [visualGroup, setVisualGroup] = useState('');
  const [liveBaseUrl, setLiveBaseUrl] = useState('');

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast('请填写产品名称');
      return;
    }
    try {
      const created = await createMutation.mutateAsync({
        title: title.trim(),
        tagline: tagline.trim(),
        visual_group: visualGroup.trim(),
        live_base_url: liveBaseUrl.trim(),
      });
      showToast(`已创建产品「${created.title}」`);
      setTitle('');
      setTagline('');
      setVisualGroup('');
      setLiveBaseUrl('');
      onCreated(created.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '创建产品失败');
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label="新建产品设计项目"
      className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none items-center justify-center border-0 bg-transparent p-4"
    >
      <button
        type="button"
        aria-label="关闭新建产品弹窗"
        onClick={onClose}
        className="fixed inset-0 cursor-default border-0 bg-[#1a1815]/45 backdrop-blur-[2px]"
      />
      <form
        onSubmit={(e) => void handleSubmit(e)}
        className="relative z-10 flex w-full max-w-[460px] flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="m-0 text-[15px] font-semibold text-[var(--text)]">从 0 新建产品</h2>
              <p className="m-0 text-[11.5px] text-[var(--muted)]">
                无需先出图，直接从概念画像、情绪板与流程画布开始
              </p>
            </div>
          </div>
          <Button variant="ghost" aria-label="关闭" onClick={onClose} className="h-8 w-8 p-0">
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
            产品名称 *
            <input
              name="product-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Orbit Notes / 晨光播客"
              className="h-9.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
            一句话产品定位
            <input
              name="product-tagline"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="为谁解决什么问题，带来什么核心体验？"
              className="h-9.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
            关联视觉工作台分组（可选）
            <select
              name="product-visual-group"
              value={visualGroup}
              onChange={(e) => setVisualGroup(e.target.value)}
              className="h-9.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="">暂不关联（纯概念与线框阶段）</option>
              {groupOptions.map((g) => (
                <option key={g} value={g}>
                  {g}
                </option>
              ))}
            </select>
          </label>

          <label className="flex flex-col gap-1 text-[12px] font-medium text-[var(--text-2)]">
            运行态预览地址（可选）
            <input
              name="product-live-url"
              value={liveBaseUrl}
              onChange={(e) => setLiveBaseUrl(e.target.value)}
              placeholder="例如：http://192.168.10.10:8780"
              className="h-9.5 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
          <Button type="button" variant="ghost" onClick={onClose} className="min-h-8.5 px-3 text-xs">
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={createMutation.isPending}
            className="min-h-8.5 px-4 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            创建并进入概念阶段
          </Button>
        </div>
      </form>
    </dialog>
  );
}
