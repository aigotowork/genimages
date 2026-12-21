import {
  VISUAL_ROLE_META,
  buildVisualContractDownloadJson,
  groupBindingsByRole,
} from '@/features/design-system/model';
import { copyToClipboard, fetchGroupDesignMd, fetchGroupTokens } from '@/shared/api/client';
import { useDeleteGroupBindingMutation } from '@/shared/api/queries';
import type { TokenExportFormat, VisualContract, VisualRole } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { ClipboardCopy, Code2, Download, Loader2, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';

const ROLE_ORDER: VisualRole[] = ['baseline', 'asset', 'inspiration'];
const TOKEN_EXPORT_OPTIONS: Array<{ format: TokenExportFormat; label: string }> = [
  { format: 'css', label: 'CSS Variables' },
  { format: 'tailwind', label: 'Tailwind @theme' },
  { format: 'w3c-json', label: 'W3C JSON' },
];

export function VisualContractTab({
  group,
  contract,
}: {
  group: string;
  contract: VisualContract;
}) {
  const showToast = useToastStore((s) => s.showToast);
  const deleteBinding = useDeleteGroupBindingMutation();
  const [copyingMd, setCopyingMd] = useState(false);
  const [copyingTokenFmt, setCopyingTokenFmt] = useState<TokenExportFormat | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const grouped = useMemo(() => groupBindingsByRole(contract.bindings || []), [contract.bindings]);

  const handleExportContract = () => {
    const json = buildVisualContractDownloadJson(contract);
    const blob = new Blob([json], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${group}-visual-contract.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    showToast(`已导出 ${group}-visual-contract.json`);
  };

  const handleCopyDesignMd = async () => {
    setCopyingMd(true);
    try {
      const md = await fetchGroupDesignMd(group);
      await copyToClipboard(md, '已复制 DESIGN.md 投影');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取 DESIGN.md 投影失败');
    } finally {
      setCopyingMd(false);
    }
  };

  const handleCopyTokens = async (format: TokenExportFormat, label: string) => {
    setCopyingTokenFmt(format);
    try {
      const res = await fetchGroupTokens(group, format);
      await copyToClipboard(res.content, `已复制 ${label} Token`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : `导出 ${label} Token 失败`);
    } finally {
      setCopyingTokenFmt(null);
    }
  };

  const handleDelete = async (bindingId: string) => {
    setDeletingId(bindingId);
    try {
      await deleteBinding.mutateAsync({ group, bindingId });
      showToast('已移除视觉绑定');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除绑定失败');
    } finally {
      setDeletingId(null);
    }
  };

  const total = contract.bindings?.length ?? 0;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2.5">
        <div className="text-[11.5px] text-[var(--text-2)]">
          共 <strong className="tabular-nums text-[var(--text)]">{total}</strong> 条绑定（基准{' '}
          <span className="tabular-nums">{grouped.baseline.length}</span> · 素材{' '}
          <span className="tabular-nums">{grouped.asset.length}</span> · 灵感{' '}
          <span className="tabular-nums">{grouped.inspiration.length}</span>）
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button variant="ghost" onClick={handleExportContract} className="px-2.5 py-1 text-xs">
            <Download className="h-3.5 w-3.5" />
            导出 visual-contract.json
          </Button>
          <Button
            variant="primary"
            disabled={copyingMd}
            onClick={() => void handleCopyDesignMd()}
            className="px-2.5 py-1 text-xs"
          >
            {copyingMd ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" />
            )}
            复制 DESIGN.md 投影
          </Button>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-[var(--text-2)]">
          <Code2 className="h-3.5 w-3.5 text-[var(--accent)]" />
          工程 Token 导出
        </span>
        <div className="flex flex-wrap items-center gap-1.5">
          {TOKEN_EXPORT_OPTIONS.map((opt) => {
            const busy = copyingTokenFmt === opt.format;
            return (
              <Button
                key={opt.format}
                variant="ghost"
                disabled={copyingTokenFmt !== null}
                onClick={() => void handleCopyTokens(opt.format, opt.label)}
                className="min-h-7 px-2 py-1 font-mono text-[11px]"
              >
                {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <ClipboardCopy className="h-3 w-3" />}
                {opt.label}
              </Button>
            );
          })}
        </div>
      </div>

      {total === 0 ? (
        <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-4 py-8 text-center text-[12px] text-[var(--muted)]">
          当前分组尚未绑定视觉角色。可在 Run 详情或看图器中将任意图片标记为{' '}
          <span className="text-[var(--text-2)]">风格灵感</span>、
          <span className="text-[var(--text-2)]">生产素材</span> 或{' '}
          <span className="text-[var(--text-2)]">视觉基准</span>。
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          {ROLE_ORDER.map((role) => {
            const items = grouped[role];
            if (items.length === 0) return null;
            const meta = VISUAL_ROLE_META[role];
            return (
              <section key={role} className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${meta.badgeClass}`}
                    >
                      {meta.shortLabel}
                    </span>
                    <span className="text-[11px] tabular-nums text-[var(--muted)]">{items.length}</span>
                  </div>
                  <span className="hidden text-[11px] text-[var(--muted)] sm:inline">
                    {role === 'baseline' ? '参与 Visual Diff 保真度校验' : meta.description}
                  </span>
                </div>

                <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)]">
                  {items.map((b) => {
                    const sourceLabel = b.source?.run_id
                      ? `${b.source.run_id} / ${b.source.artifact_id || ''}`
                      : b.source?.path || '';
                    return (
                      <div key={b.binding_id} className="flex items-start justify-between gap-2 px-3 py-2.5">
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate text-[12.5px] font-medium text-[var(--text)]">
                              {b.label || b.binding_id}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">
                              {b.binding_id}
                            </span>
                          </div>
                          {sourceLabel && (
                            <div className="truncate font-mono text-[11px] text-[var(--text-2)]">
                              {sourceLabel}
                            </div>
                          )}
                          {b.scope && (
                            <div className="flex flex-wrap items-center gap-1 text-[11px]">
                              <span className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                                {b.scope.scene}::{b.scope.region}::{b.scope.viewport}::{b.scope.variant}
                              </span>
                              {b.decision_ref && (
                                <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--accent)]">
                                  ref: {b.decision_ref}
                                </span>
                              )}
                            </div>
                          )}
                          {b.criteria && b.criteria.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {b.criteria.map((c) => (
                                <span
                                  key={c}
                                  className="rounded-md bg-[var(--panel-3)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-2)]"
                                >
                                  ✓ {c}
                                </span>
                              ))}
                            </div>
                          )}
                          {b.regions && b.regions.length > 0 && (
                            <div className="flex flex-wrap gap-1 pt-0.5">
                              {b.regions.map((r) => (
                                <span
                                  key={r.id}
                                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
                                >
                                  {r.id}:{r.kind}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                        <button
                          type="button"
                          disabled={deletingId === b.binding_id}
                          onClick={() => void handleDelete(b.binding_id)}
                          title="移除绑定"
                          aria-label={`移除绑定 ${b.binding_id}`}
                          className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-lg border border-transparent text-[var(--muted)] transition-colors hover:border-[var(--danger-border)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)] disabled:opacity-50"
                        >
                          {deletingId === b.binding_id ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
