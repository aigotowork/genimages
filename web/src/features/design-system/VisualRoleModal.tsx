import { RegionBoxEditor } from '@/features/design-system/RegionBoxEditor';
import {
  VISUAL_ROLE_META,
  inferDefaultViewport,
  validateVisualRoleDraft,
} from '@/features/design-system/model';
import { fileUrl } from '@/shared/api/client';
import { useUpsertGroupBindingMutation } from '@/shared/api/queries';
import type { GroupRecord, VisualRole } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { Check, Loader2, ShieldCheck, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';

const INPUT_CLS =
  'w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--panel)]';

const LABEL_CLS = 'mb-1 block text-[11px] font-medium text-[var(--muted)]';

export function VisualRoleModal({ groups }: { groups: GroupRecord[] }) {
  const target = useUiStore((s) => s.visualRoleTarget);
  const close = useUiStore((s) => s.closeVisualRoleModal);
  const showToast = useToastStore((s) => s.showToast);
  const upsertBinding = useUpsertGroupBindingMutation();

  const [group, setGroup] = useState('');
  const [role, setRole] = useState<VisualRole>('baseline');
  const [scene, setScene] = useState('');
  const [region, setRegion] = useState('');
  const [viewport, setViewport] = useState('1440x900');
  const [variant, setVariant] = useState('default');
  const [decisionRef, setDecisionRef] = useState('');
  const [criteriaText, setCriteriaText] = useState('');
  const [regionsText, setRegionsText] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    if (!target) return;
    setGroup(target.group || groups[0]?.name || '');
    setRole(target.initialRole || 'baseline');
    setScene('');
    setRegion('');
    setViewport(inferDefaultViewport(target.width, target.height));
    setVariant('default');
    setDecisionRef('');
    setCriteriaText('');
    setRegionsText('');
    setNotes('');
    setError('');
  }, [target, groups]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!target) return;
    const res = validateVisualRoleDraft({
      group,
      role,
      runId: target.runId,
      artifactId: target.artifactId,
      path: target.path,
      label: target.label,
      scene,
      region,
      viewport,
      variant,
      decisionRef,
      criteriaText,
      regionsText,
      notes,
    });
    if (!res.ok) {
      setError(res.error);
      return;
    }
    setError('');
    try {
      await upsertBinding.mutateAsync({ group: res.group, payload: res.payload });
      showToast(`已绑定为「${VISUAL_ROLE_META[role].shortLabel}」(${res.group})`);
      close();
    } catch (err) {
      setError(err instanceof Error ? err.message : '绑定失败');
    }
  };

  const previewImageUrl = target?.runId && target?.path ? fileUrl(target.runId, target.path) : undefined;

  return (
    <ModalShell
      open={Boolean(target)}
      onOpenChange={(next) => {
        if (!next) close();
      }}
      title="绑定视觉角色"
      contentClassName={
        role === 'baseline'
          ? 'w-[min(680px,95vw)] h-auto max-h-[90vh]'
          : 'w-[min(480px,94vw)] h-auto max-h-[90vh]'
      }
      zIndexClass="z-[90]"
    >
      <header className="flex flex-none items-center justify-between border-b border-[var(--border)] px-4 py-3">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-[14px] font-semibold text-[var(--text)]">
            <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
            <span>绑定视觉角色 (VisualContract)</span>
          </div>
          {target?.label && (
            <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">{target.label}</div>
          )}
        </div>
        <Button variant="icon-ghost" onClick={close} title="关闭 (Esc)" aria-label="关闭">
          <X className="h-4 w-4" />
        </Button>
      </header>

      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-3 overflow-y-auto p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="block">
            <label htmlFor="visual-role-group" className={LABEL_CLS}>
              目标分组 (group)
            </label>
            {groups.length > 0 ? (
              <select
                id="visual-role-group"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                className={INPUT_CLS}
              >
                <option value="" disabled>
                  选择项目分组
                </option>
                {groups.map((g) => (
                  <option key={g.id} value={g.name}>
                    {g.name}
                  </option>
                ))}
                {group && !groups.some((g) => g.name === group) && <option value={group}>{group}</option>}
              </select>
            ) : (
              <input
                id="visual-role-group"
                type="text"
                value={group}
                onChange={(e) => setGroup(e.target.value)}
                placeholder="输入分组名"
                className={INPUT_CLS}
              />
            )}
          </div>

          <label className="block">
            <span className={LABEL_CLS}>语义角色 (role)</span>
            <select
              value={role}
              onChange={(e) => {
                setRole(e.target.value as VisualRole);
                setError('');
              }}
              className={INPUT_CLS}
            >
              <option value="baseline">视觉基准 (baseline)</option>
              <option value="asset">生产素材 (asset)</option>
              <option value="inspiration">风格灵感 (inspiration)</option>
            </select>
          </label>
        </div>

        <div className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2 text-[11px] text-[var(--text-2)]">
          {VISUAL_ROLE_META[role].description}
        </div>

        {role === 'baseline' && (
          <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/60 p-3">
            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className={LABEL_CLS}>场景 scene *</span>
                <input
                  data-initial-focus
                  type="text"
                  value={scene}
                  onChange={(e) => setScene(e.target.value)}
                  placeholder="如：home / workspace"
                  className={INPUT_CLS}
                />
              </label>
              <label className="block">
                <span className={LABEL_CLS}>区域 region *</span>
                <input
                  type="text"
                  value={region}
                  onChange={(e) => setRegion(e.target.value)}
                  placeholder="如：hero / sidebar"
                  className={INPUT_CLS}
                />
              </label>
              <label className="block">
                <span className={LABEL_CLS}>视口 viewport (WxH) *</span>
                <input
                  type="text"
                  value={viewport}
                  onChange={(e) => setViewport(e.target.value)}
                  placeholder="1440x900"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>
              <label className="block">
                <span className={LABEL_CLS}>变体 variant</span>
                <input
                  type="text"
                  value={variant}
                  onChange={(e) => setVariant(e.target.value)}
                  placeholder="default"
                  className={`${INPUT_CLS} font-mono`}
                />
              </label>
            </div>

            <label className="block">
              <span className={LABEL_CLS}>批准决策依据 decision_ref *</span>
              <input
                type="text"
                value={decisionRef}
                onChange={(e) => setDecisionRef(e.target.value)}
                placeholder="如：ADR-07 / M6-review-2026-12-20"
                className={INPUT_CLS}
              />
            </label>

            <label className="block">
              <span className={LABEL_CLS}>验收条件 criteria *（逗号或换行分隔）</span>
              <textarea
                rows={2}
                value={criteriaText}
                onChange={(e) => setCriteriaText(e.target.value)}
                placeholder="如：主标题字重与行距对齐, 卡片边框 1px 暖灰"
                className={`${INPUT_CLS} resize-y`}
              />
            </label>

            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="visual-role-regions" className="text-[11px] font-medium text-[var(--muted)]">
                  区域契约 regions（可选，拖拽画布或每行 id:kind:x,y,w,h）
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setRegionsText(
                      'hero_title:text:0.04,0.12,0.42,0.44\nhero_plate:plate:0.50,0.08,0.46,0.58\nbottom_bar:chrome:0.04,0.70,0.92,0.24',
                    )
                  }
                  className="inline-flex min-h-7 cursor-pointer items-center rounded-md px-2 text-[11px] font-medium text-[var(--accent)] transition-colors hover:bg-[var(--accent-soft)]"
                >
                  填入首屏 3 区域模板
                </button>
              </div>
              <RegionBoxEditor
                imageUrl={previewImageUrl}
                imageAlt={target?.label}
                regionsText={regionsText}
                onRegionsTextChange={setRegionsText}
              />
              <textarea
                id="visual-role-regions"
                rows={3}
                value={regionsText}
                onChange={(e) => setRegionsText(e.target.value)}
                placeholder="hero_title:text:0.05,0.10,0.45,0.35"
                className={`${INPUT_CLS} resize-y font-mono text-[11.5px]`}
              />
            </div>
          </div>
        )}

        <label className="block">
          <span className={LABEL_CLS}>备注（可选）</span>
          <input
            type="text"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="补充说明"
            className={INPUT_CLS}
          />
        </label>

        {error && (
          <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2.5 py-1.5 text-[11.5px] text-[var(--danger)]">
            {error}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[var(--border)] pt-3">
          <Button variant="ghost" onClick={close} className="px-3 py-1.5 text-xs">
            取消
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={upsertBinding.isPending}
            className="px-3 py-1.5 text-xs"
          >
            {upsertBinding.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            确认绑定
          </Button>
        </div>
      </form>
    </ModalShell>
  );
}
