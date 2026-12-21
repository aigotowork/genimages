import { copyToClipboard } from '@/shared/api/client';
import { fetchRunFeedback, useAdoptScreenRevisionMutation } from '@/shared/api/queries';
import type { HydratedRevision, RevisionStatus, WorkspaceScreen, WorkspaceSlot } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button, buttonClass } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  History,
  ImageOff,
  Loader2,
  MessageSquare,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import { useState } from 'react';

const REVISION_STATUS_META: Record<RevisionStatus, { label: string; className: string }> = {
  adopted: {
    label: '已采纳',
    className:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  candidate: {
    label: '候选',
    className: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
  },
  exploring: {
    label: '探索中',
    className: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  },
  superseded: {
    label: '已替代',
    className: 'border-[var(--border-strong)] bg-[var(--panel-3)] text-[var(--muted)]',
  },
};

const REVIEW_DECISION_META: Record<string, { label: string; className: string }> = {
  adopt: {
    label: '评阅: 采纳',
    className:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  revise: {
    label: '评阅: 需修改',
    className: 'border-[var(--danger)]/35 bg-[var(--danger-soft)] text-[var(--danger)]',
  },
  reject: {
    label: '评阅: 淘汰',
    className: 'border-[var(--border-strong)] bg-[var(--panel-3)] text-[var(--muted)]',
  },
};

function formatShortTime(iso?: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 16);
  return d.toLocaleString('zh-CN', {
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export interface SlotRevisionDrawerProps {
  group: string;
  screen: WorkspaceScreen | null;
  slot: WorkspaceSlot | null;
  designSystemHash: string;
  onClose: () => void;
}

export function SlotRevisionDrawer({
  group,
  screen,
  slot,
  designSystemHash,
  onClose,
}: SlotRevisionDrawerProps) {
  const openDetail = useUiStore((s) => s.openDetail);
  const showToast = useToastStore((s) => s.showToast);
  const adoptMutation = useAdoptScreenRevisionMutation();
  const [copyingRevId, setCopyingRevId] = useState<string | null>(null);

  const isOpen = Boolean(screen && slot);

  useKeyScope(
    'drawer',
    isOpen,
    (e) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      onClose();
    },
    { allowInInput: true },
  );

  if (!isOpen || !screen || !slot) return null;

  const sortedRevisions = [...slot.revisions].sort((a, b) => b.version - a.version);
  const cliAddHint = `genimages product add-revision --group ${group} --screen ${screen.screen_id} --platform ${slot.platform} --state ${slot.state} --run-id <run_id> --artifact-id <artifact_id> --adopt`;

  const handleAdopt = async (rev: HydratedRevision) => {
    try {
      await adoptMutation.mutateAsync({
        group,
        screenId: screen.screen_id,
        payload: {
          platform: slot.platform,
          state: slot.state,
          revision_id: rev.revision_id,
        },
      });
      showToast(`已采纳 ${screen.title} [${slot.cell_key}] v${rev.version}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '采纳版本失败');
    }
  };

  const handleCopyAgentFeedback = async (rev: HydratedRevision) => {
    setCopyingRevId(rev.revision_id);
    try {
      if (rev.run_id) {
        const packet = await fetchRunFeedback(rev.run_id, rev.artifact_id);
        await copyToClipboard(packet.markdown, `已复制 v${rev.version} 反馈给 Agent`);
      } else {
        const fallbackLines = [
          `### Slot Revision — ${screen.title} (${screen.route}) [${slot.cell_key}]`,
          `- \`group\`: \`${group}\` | \`screen_id\`: \`${screen.screen_id}\` | \`revision\`: \`v${rev.version}\` (\`${rev.revision_id}\`)`,
          rev.abs_path ? `- \`path\`: \`${rev.abs_path}\`` : '',
          rev.review_summary ? `- **Review**: ${rev.review_summary}` : '',
          rev.notes ? `- **Notes**: ${rev.notes}` : '',
        ].filter(Boolean);
        await copyToClipboard(fallbackLines.join('\n'), `已复制 v${rev.version} 上下文给 Agent`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取 Agent 反馈失败');
    } finally {
      setCopyingRevId(null);
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={`${screen.title} ${slot.cell_key} 版本历史`}
      className="fixed inset-0 z-[70] m-0 flex h-full max-h-none w-full max-w-none justify-end border-0 bg-transparent p-0"
    >
      <div onClick={onClose} className="fixed inset-0 bg-[#2a2620]/35 backdrop-blur-[2px]" />
      <aside className="relative z-10 flex h-full w-full max-w-[560px] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)]">
        <header className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <span className="flex h-8 w-8 flex-none items-center justify-center rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
              <History className="h-4 w-4" />
            </span>
            <div className="min-w-0 leading-tight">
              <div className="flex flex-wrap items-center gap-1.5">
                <h2 className="m-0 truncate text-[14px] font-semibold text-[var(--text)]">
                  {screen.title || screen.screen_id}
                </h2>
                <span className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                  {slot.cell_key}
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-[var(--muted)]">
                <span className="font-mono">{screen.route}</span>
                <span>·</span>
                <span>共 {slot.revisions.length} 个版本</span>
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            title="关闭 (Esc)"
            aria-label="关闭槽位版本抽屉"
            className={buttonClass('icon-ghost')}
          >
            <X className="h-4 w-4" aria-hidden="true" />
            <span className="sr-only">关闭槽位版本抽屉</span>
          </button>
        </header>

        <div className="flex-1 space-y-4 overflow-y-auto p-4">
          {/* Slot Hash & Stale Summary */}
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3 text-[11.5px]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10.5px] text-[var(--text-2)]">
                <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5">
                  PRD #{(screen.current_screen_hash || '').slice(0, 8) || '—'}
                </span>
                <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5">
                  DS #{(designSystemHash || '').slice(0, 8) || '—'}
                </span>
              </div>
              <span
                className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold ${
                  slot.stale
                    ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                    : slot.status === 'adopted'
                      ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                      : slot.status === 'candidate'
                        ? 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]'
                        : 'border-dashed border-[var(--border-strong)] bg-[var(--panel)] text-[var(--muted)]'
                }`}
              >
                {slot.stale ? (
                  <>
                    <AlertTriangle className="h-3 w-3" />
                    待同步 (stale)
                  </>
                ) : slot.status === 'adopted' ? (
                  <>
                    <CheckCircle2 className="h-3 w-3" />
                    已采纳
                  </>
                ) : slot.status === 'candidate' ? (
                  '候选待定'
                ) : (
                  '缺失'
                )}
              </span>
            </div>

            {slot.stale && slot.stale_reasons.length > 0 && (
              <div className="rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-2.5 py-2 text-[11px] text-[var(--tone-amber-text)]">
                <div className="font-semibold">检测到上游变更，建议重绘或同步：</div>
                <ul className="mt-1 mb-0 list-disc space-y-0.5 pl-4">
                  {slot.stale_reasons.map((reason) => (
                    <li key={reason}>{reason}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {/* Revision Chain */}
          {sortedRevisions.length === 0 ? (
            <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-4 py-8 text-center">
              <ImageOff className="h-7 w-7 text-[var(--muted)]" />
              <div className="space-y-1">
                <h3 className="m-0 text-[13px] font-semibold text-[var(--text)]">此槽位尚无版本记录</h3>
                <p className="m-0 text-[11.5px] text-[var(--muted)]">
                  通过 CLI 套件生成或绑定已有 Artifact，即可在此追踪版本链并一键采纳。
                </p>
              </div>
              <button
                type="button"
                onClick={() => void copyToClipboard(cliAddHint, '已复制 CLI 绑定命令')}
                className="inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 font-mono text-[10.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
              >
                <Terminal className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
                <span className="truncate">{cliAddHint}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-3">
              {sortedRevisions.map((rev) => {
                const statusMeta = REVISION_STATUS_META[rev.status] ?? REVISION_STATUS_META.exploring;
                const isAdopted = rev.status === 'adopted';
                const isActive = slot.active_revision?.revision_id === rev.revision_id;
                const prdFresh = !rev.prd_screen_hash || rev.prd_screen_hash === screen.current_screen_hash;
                const dsFresh = !rev.design_system_hash || rev.design_system_hash === designSystemHash;
                const reviewMeta = rev.review_decision
                  ? REVIEW_DECISION_META[rev.review_decision]
                  : undefined;
                const previewSrc = rev.thumb_url || rev.file_url || '';
                const isAdoptingThis =
                  adoptMutation.isPending && adoptMutation.variables?.payload.revision_id === rev.revision_id;
                const isCopyingThis = copyingRevId === rev.revision_id;

                return (
                  <article
                    key={rev.revision_id}
                    className={`overflow-hidden rounded-xl border bg-[var(--panel)] transition-colors ${
                      isAdopted
                        ? 'border-[var(--tone-emerald-border)] shadow-[var(--shadow-sm)]'
                        : 'border-[var(--border)]'
                    }`}
                  >
                    <div className="flex flex-col gap-3 p-3 sm:flex-row">
                      {/* Thumbnail */}
                      <button
                        type="button"
                        disabled={!rev.run_id}
                        onClick={() => {
                          if (rev.run_id) {
                            openDetail(rev.run_id, rev.artifact_id ?? null);
                          }
                        }}
                        title={rev.run_id ? '点击打开详情评阅' : '无关联 Run'}
                        aria-label={
                          rev.run_id
                            ? `打开 ${screen.title || screen.screen_id} v${rev.version} 详情评阅`
                            : `${screen.title || screen.screen_id} v${rev.version}（无关联 Run）`
                        }
                        className="group relative aspect-[16/10] w-full flex-none overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel-2)] sm:w-40 disabled:cursor-default"
                      >
                        {previewSrc ? (
                          <SmartImage
                            src={previewSrc}
                            alt={`${screen.title} v${rev.version}`}
                            className="h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center text-[var(--muted)]">
                            <ImageOff className="h-5 w-5" />
                          </div>
                        )}
                        <span className="absolute top-1.5 left-1.5 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-white backdrop-blur-sm">
                          v{rev.version}
                        </span>
                      </button>

                      {/* Metadata & Review */}
                      <div className="flex min-w-0 flex-1 flex-col justify-between gap-2">
                        <div className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <h3 className="m-0 font-mono text-[12.5px] font-semibold text-[var(--text)]">
                                v{rev.version}
                              </h3>
                              <span
                                className={`rounded-full border px-2 py-[1px] text-[10px] font-semibold ${statusMeta.className}`}
                              >
                                {statusMeta.label}
                              </span>
                              {isActive && !isAdopted && (
                                <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-[1px] text-[10px] font-medium text-[var(--accent)]">
                                  当前展示
                                </span>
                              )}
                            </div>
                            <span className="text-[10.5px] text-[var(--muted)] tabular-nums">
                              {formatShortTime(rev.created_at)}
                            </span>
                          </div>

                          {/* Hash freshness pills */}
                          <div className="flex flex-wrap items-center gap-1.5 font-mono text-[10px]">
                            <span
                              className={`rounded border px-1.5 py-[1px] ${
                                prdFresh
                                  ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                  : 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                              }`}
                              title={prdFresh ? '与当前 PRD 一致' : 'PRD 定义已更新，此版本已过期'}
                            >
                              PRD {prdFresh ? '同步' : '过期'}
                            </span>
                            <span
                              className={`rounded border px-1.5 py-[1px] ${
                                dsFresh
                                  ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                  : 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                              }`}
                              title={dsFresh ? '与当前设计规范一致' : '视觉规范/Token 已更新'}
                            >
                              DS {dsFresh ? '同步' : '过期'}
                            </span>
                            {rev.review_score != null && (
                              <span className="inline-flex items-center gap-0.5 rounded border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-1.5 py-[1px] font-sans font-semibold text-[var(--tone-amber-text)] tabular-nums">
                                <Star className="h-2.5 w-2.5 fill-current" />
                                {rev.review_score}/5
                              </span>
                            )}
                            {reviewMeta && (
                              <span
                                className={`rounded border px-1.5 py-[1px] font-sans font-medium ${reviewMeta.className}`}
                              >
                                {reviewMeta.label}
                              </span>
                            )}
                            {(rev.review_comments_count ?? 0) > 0 && (
                              <span className="inline-flex items-center gap-0.5 rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-[1px] font-sans text-[var(--text-2)]">
                                <MessageSquare className="h-2.5 w-2.5" />
                                {rev.review_comments_count}
                              </span>
                            )}
                          </div>

                          {rev.review_summary && (
                            <p className="m-0 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-2)]">
                              {rev.review_summary}
                            </p>
                          )}
                          {rev.notes && (
                            <p className="m-0 line-clamp-2 text-[11px] leading-snug text-[var(--muted)]">
                              备注：{rev.notes}
                            </p>
                          )}
                        </div>

                        {/* Actions */}
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <Button
                            variant={isAdopted ? 'ghost' : 'primary'}
                            disabled={isAdopted || adoptMutation.isPending}
                            onClick={() => void handleAdopt(rev)}
                            className="min-h-8 px-2.5 py-1 text-[11.5px]"
                          >
                            {isAdoptingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Check className="h-3.5 w-3.5" />
                            )}
                            {isAdopted ? '当前已采纳' : '采纳此版本'}
                          </Button>
                          {rev.run_id && (
                            <Button
                              variant="ghost"
                              onClick={() => openDetail(rev.run_id ?? '', rev.artifact_id ?? null)}
                              className="min-h-8 px-2.5 py-1 text-[11.5px]"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              打开详情评阅
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            disabled={isCopyingThis}
                            onClick={() => void handleCopyAgentFeedback(rev)}
                            className="min-h-8 px-2.5 py-1 text-[11.5px]"
                          >
                            {isCopyingThis ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <ClipboardCopy className="h-3.5 w-3.5" />
                            )}
                            复制给 Agent
                          </Button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </dialog>
  );
}
