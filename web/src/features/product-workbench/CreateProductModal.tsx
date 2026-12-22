import { useCreateProductProjectMutation } from '@/shared/api/queries';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { ChevronDown, Plus, Sparkles, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

export interface CreateProductModalProps {
  open: boolean;
  groupOptions: string[];
  onClose: () => void;
  onCreated: (projectId: string) => void;
}

function formatFriendlyError(err: unknown): string {
  const raw = err instanceof Error ? err.message : '';
  if (!raw) return '创建产品失败，请稍后重试';
  if (/live_base_url/i.test(raw) || (/http/i.test(raw) && /url/i.test(raw))) {
    return '运行态预览地址格式不正确，请以 http:// 或 https:// 开头';
  }
  if (/ProductProject\./i.test(raw)) {
    return '输入信息格式不符合要求，请检查后重试';
  }
  if (/already exists|已存在/i.test(raw)) {
    return '同名产品已存在，请换一个产品名称';
  }
  return raw;
}

function slugifyPreview(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function CreateProductModal({ open, groupOptions, onClose, onCreated }: CreateProductModalProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createMutation = useCreateProductProjectMutation();

  const [title, setTitle] = useState('');
  const [customId, setCustomId] = useState('');
  const [tagline, setTagline] = useState('');
  const [conceptMd, setConceptMd] = useState('');
  const [visualGroup, setVisualGroup] = useState('');
  const [liveBaseUrl, setLiveBaseUrl] = useState('');
  const [formError, setFormError] = useState('');

  const autoSlug = slugifyPreview(title);

  useEffect(() => {
    if (!open) return;
    setFormError('');
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setFormError('请先填写产品名称');
      return;
    }
    const trimmedId = customId.trim();
    if (trimmedId && !/^[a-z0-9][a-z0-9_-]*$/i.test(trimmedId)) {
      setFormError('自定义项目 ID 仅支持字母、数字、连字符 (-) 和下划线 (_)');
      return;
    }
    const trimmedUrl = liveBaseUrl.trim();
    if (trimmedUrl && !/^https?:\/\//i.test(trimmedUrl)) {
      setFormError('运行态预览地址请以 http:// 或 https:// 开头');
      return;
    }
    try {
      const created = await createMutation.mutateAsync({
        id: trimmedId || undefined,
        title: trimmedTitle,
        tagline: tagline.trim() || undefined,
        concept_md: conceptMd.trim() || undefined,
        visual_group: visualGroup.trim() || undefined,
        live_base_url: trimmedUrl || undefined,
      });
      showToast(`已创建产品「${created.title}」`);
      setTitle('');
      setCustomId('');
      setTagline('');
      setConceptMd('');
      setVisualGroup('');
      setLiveBaseUrl('');
      setFormError('');
      onCreated(created.id);
    } catch (err) {
      const msg = formatFriendlyError(err);
      setFormError(msg);
      showToast(msg);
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
        className="relative z-10 flex w-full max-w-[500px] flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-lg)]"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 flex-none items-center justify-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent)]">
              <Sparkles className="h-4 w-4" />
            </span>
            <div>
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                从 0 新建产品
              </h2>
              <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
                先记下想法雏形即可起步，视觉与代码稍后再连接
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            aria-label="关闭"
            onClick={onClose}
            className="h-8 w-8 border border-[var(--border)] bg-[var(--panel-2)] p-0 text-[var(--text)] hover:bg-[var(--border)]"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="flex flex-col gap-3.5">
          <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
            产品名称 *
            <input
              name="product-title"
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="例如：Orbit Notes / 晨光播客"
              className="h-10 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
            一句话定位
            <input
              name="product-tagline"
              value={tagline}
              onChange={(e) => setTagline(e.target.value)}
              placeholder="为谁解决什么问题，带来什么核心体验？"
              className="h-10 rounded-[10px] border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
            <span>自由想法草稿（支持 Markdown）</span>
            <textarea
              name="product-concept-md"
              rows={5}
              value={conceptMd}
              onChange={(e) => setConceptMd(e.target.value)}
              placeholder={
                '不必拘束格式，把你脑海里的产品直觉、关键场景、气质关键词或参考印象先写下来…\n\n例如：\n- 目标人群：下班后想安静整理灵感的创作者\n- 气质感觉：像深夜桌灯下的手账，而不是拥挤的看板'
              }
              className="resize-none rounded-[10px] border border-[var(--border)] bg-[var(--bg)] p-3 text-[12.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </label>

          <details className="group rounded-xl border border-[var(--border)] bg-[var(--bg)]/60">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3.5 py-2.5 text-[12px] font-medium text-[var(--text-2)] select-none hover:text-[var(--text)]">
              <span>高级关联（可选）</span>
              <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)] transition-transform group-open:rotate-180" />
            </summary>
            <div className="flex flex-col gap-3 border-t border-[var(--border)]/70 px-3.5 py-3">
              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                自定义项目 ID (slug)
                <input
                  name="product-custom-id"
                  value={customId}
                  onChange={(e) => setCustomId(e.target.value)}
                  placeholder={autoSlug ? `默认自动生成：${autoSlug}` : '例如：orbit-notes（留空则自动生成）'}
                  className="h-9 rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>

              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                关联视觉分组
                <select
                  name="product-visual-group"
                  value={visualGroup}
                  onChange={(e) => setVisualGroup(e.target.value)}
                  className="h-9 rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="">暂不关联（从纯概念与线框起步）</option>
                  {groupOptions.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </label>

              <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                运行态预览地址
                <input
                  name="product-live-url"
                  value={liveBaseUrl}
                  onChange={(e) => setLiveBaseUrl(e.target.value)}
                  placeholder="例如：http://192.168.10.10:8780"
                  className="h-9 rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>
            </div>
          </details>

          {formError && (
            <p
              role="alert"
              className="m-0 rounded-lg border border-[var(--danger)]/30 bg-[var(--danger-soft)] px-3 py-2 text-[12px] text-[var(--danger)]"
            >
              {formError}
            </p>
          )}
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
