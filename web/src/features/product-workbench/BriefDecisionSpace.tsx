import { formatChangeSetOp } from '@/features/product-workbench/CollabInboxDrawer';
import { ConceptMoodboardStage } from '@/features/product-workbench/ConceptMoodboardStage';
import { WireframePreview } from '@/features/product-workbench/WireframePreview';
import { copyToClipboard, fetchProductContext } from '@/shared/api/client';
import {
  useApplyProductProposalMutation,
  useDecideProductExplorationMutation,
  usePromoteProductFeedbackMutation,
  useRejectProductProposalMutation,
} from '@/shared/api/queries';
import type { ChangeSetOp, ProductProjectSnapshot, WireframeBlock } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import {
  AlertCircle,
  ArrowRight,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Compass,
  GitPullRequest,
  Inbox,
  Layers,
  Lightbulb,
  MessageSquareWarning,
  Scale,
  Sparkles,
} from 'lucide-react';
import { useMemo, useState } from 'react';

export interface BriefDecisionSpaceProps {
  project: ProductProjectSnapshot;
  onGoSpace: (space: 'map' | 'stream', options?: { streamSection?: 'explore' | 'live' }) => void;
  onJumpToTarget: (targetRef: string, fallbackStage?: string) => void;
  onOpenLint: () => void;
}

export function BriefDecisionSpace({
  project,
  onGoSpace,
  onJumpToTarget,
  onOpenLint,
}: BriefDecisionSpaceProps) {
  const showToast = useToastStore((s) => s.showToast);
  const applyProposal = useApplyProductProposalMutation();
  const rejectProposal = useRejectProductProposalMutation();
  const decideTopic = useDecideProductExplorationMutation();
  const promoteFeedback = usePromoteProductFeedbackMutation();

  const [selectedOptions, setSelectedOptions] = useState<Record<string, string>>({});
  const [rationaleDrafts, setRationaleDrafts] = useState<Record<string, string>>({});
  const [copyingCtx, setCopyingCtx] = useState(false);

  const pendingProposals = useMemo(
    () => (project.collab?.proposals ?? []).filter((p) => p.status === 'pending'),
    [project.collab?.proposals],
  );
  const lockedDecisions = useMemo(
    () => (project.collab?.decisions ?? []).filter((d) => d.status !== 'superseded'),
    [project.collab?.decisions],
  );
  const features = useMemo(() => project.feature_space?.features ?? [], [project.feature_space?.features]);
  const scopeCounts = useMemo(() => {
    const counts = { mvp: 0, v2: 0, later: 0, out: 0 };
    for (const f of features) {
      if (f.scope in counts) counts[f.scope] += 1;
    }
    return counts;
  }, [features]);
  const activeIteration = useMemo(() => {
    const list = project.iterations ?? [];
    if (list.length === 0) return null;
    return list.find((it) => it.iteration_id === project.active_iteration_id) ?? list[0] ?? null;
  }, [project.iterations, project.active_iteration_id]);
  const openTopics = useMemo(
    () => (project.feature_space?.topics ?? []).filter((t) => t.status === 'exploring'),
    [project.feature_space?.topics],
  );
  const highPriFeedbacks = useMemo(
    () =>
      (project.feedbacks ?? []).filter(
        (f) => (f.severity === 'p0' || f.severity === 'p1') && (f.status === 'new' || f.status === 'triaged'),
      ),
    [project.feedbacks],
  );
  const lintErrors = useMemo(
    () => (project.lint?.issues ?? []).filter((i) => i.severity === 'error'),
    [project.lint?.issues],
  );

  const totalQueueCount =
    pendingProposals.length + openTopics.length + highPriFeedbacks.length + lintErrors.length;

  const isColdStart =
    project.flow.nodes.length <= 1 &&
    (project.feature_space?.features.length ?? 0) === 0 &&
    (project.architecture?.entities.length ?? 0) === 0;

  const handleApplyProposal = async (proposalId: string) => {
    try {
      await applyProposal.mutateAsync({ projectId: project.id, proposalId });
      showToast('已采纳并应用 Agent 提案');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '应用提案失败');
    }
  };

  const handleRejectProposal = async (proposalId: string) => {
    try {
      await rejectProposal.mutateAsync({ projectId: project.id, proposalId });
      showToast('已驳回提案');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '驳回失败');
    }
  };

  const handleDecideTopic = async (topicId: string, optionId: string) => {
    if (!optionId) {
      showToast('请先选择一个备选方案');
      return;
    }
    try {
      await decideTopic.mutateAsync({
        projectId: project.id,
        topicId,
        payload: {
          option_id: optionId,
          rationale_md: (rationaleDrafts[topicId] ?? '').trim() || '在决策队列中确认采纳此方案',
          actor_name: '设计师',
        },
      });
      showToast('已拍板锁定决策（ADR）');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拍板失败');
    }
  };

  const handlePromoteFeedback = async (feedbackId: string, target: 'topic' | 'feature') => {
    try {
      const res = await promoteFeedback.mutateAsync({
        projectId: project.id,
        feedbackId,
        payload: {
          target,
          iteration_id: project.active_iteration_id || undefined,
          scope: target === 'feature' ? 'mvp' : undefined,
        },
      });
      showToast(
        target === 'topic' ? `已转为探索议题 (${res.created_ref})` : `已转为 MVP 功能 (${res.created_ref})`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '转化失败');
    }
  };

  const handleCopyBriefContext = async () => {
    setCopyingCtx(true);
    try {
      const payload = await fetchProductContext(project.id, 'brief');
      await copyToClipboard(JSON.stringify(payload, null, 2), '已复制 Agent 焦点上下文（brief）');
    } catch {
      const fallback = [
        `# ${project.title} (${project.id})`,
        project.tagline || project.concept.vision || '',
        `页面数：${project.flow.nodes.length}`,
      ]
        .filter(Boolean)
        .join('\n');
      await copyToClipboard(fallback, '已复制产品活文档摘要');
    } finally {
      setCopyingCtx(false);
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-[1520px] grid-cols-1 items-start gap-6 px-4 py-5 sm:px-7 lg:grid-cols-12">
      {/* Left 8 cols (~66%): Living Brief (Concept + Iteration Pulse + Personas + Moodboard + Compact Scope Summary) */}
      <div className="flex min-w-0 flex-col gap-5 lg:col-span-8 [&>div]:mx-0 [&>div]:max-w-none [&>div]:px-0 [&>div]:py-0">
        <ConceptMoodboardStage
          project={project}
          onNavigateStage={(legacyTarget) => {
            if (legacyTarget === 'explore') onGoSpace('stream', { streamSection: 'explore' });
            else if (legacyTarget === 'verify') onGoSpace('stream', { streamSection: 'live' });
            else onGoSpace('map');
          }}
          onOpenLint={onOpenLint}
        />

        {/* Compact Iteration & Feature Scope Summary (Single Home for Scope Overview) */}
        <section
          aria-label="当前迭代与功能范围概览"
          className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Layers className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[14.5px] font-semibold tracking-tight text-[var(--text)]">
                范围与迭代概览 ({features.length})
              </h2>
              {activeIteration && (
                <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                  {activeIteration.title}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => onJumpToTarget('feature:all', 'map')}
              className="inline-flex cursor-pointer items-center gap-1 text-[11.5px] font-medium text-[var(--accent)] hover:underline"
            >
              在画布中核对落屏
              <ArrowUpRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-4">
            {(
              [
                ['MVP 必做', scopeCounts.mvp, 'text-[var(--accent)]'],
                ['V2 下期', scopeCounts.v2, 'text-[var(--tone-amber-text)]'],
                ['Later 规划', scopeCounts.later, 'text-[var(--text-2)]'],
                ['Out 边界', scopeCounts.out, 'text-[var(--muted)]'],
              ] as const
            ).map(([label, count, tone]) => (
              <div
                key={label}
                className="flex items-baseline justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/60 px-3 py-2"
              >
                <span className="text-[11px] font-medium text-[var(--muted)]">{label}</span>
                <span className={`font-mono text-[15px] font-bold tabular-nums ${tone}`}>{count}</span>
              </div>
            ))}
          </div>

          {features.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {features.map((feat) => (
                <button
                  key={feat.feature_id}
                  type="button"
                  onClick={() => onJumpToTarget(`feature:${feat.feature_id}`)}
                  className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <span className="font-mono text-[9.5px] font-bold uppercase text-[var(--muted)]">
                    {feat.scope}
                  </span>
                  <span className="max-w-[200px] truncate font-medium text-[var(--text)]">{feat.title}</span>
                  <span className="font-mono text-[9.5px] uppercase text-[var(--muted)]">
                    {feat.priority}
                  </span>
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right 4 cols (~34%): Unified Decision Queue (sticky on desktop) */}
      <aside
        aria-label="统一决策队列"
        className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-5 lg:col-span-4"
      >
        <div className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                统一决策队列
              </h2>
            </div>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${
                totalQueueCount > 0
                  ? 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                  : 'bg-[var(--panel-2)] text-[var(--muted)]'
              }`}
            >
              {totalQueueCount > 0 ? `${totalQueueCount} 项待拍板` : isColdStart ? '0→1 起步' : '已清空'}
            </span>
          </div>

          <p className="m-0 text-[12px] leading-relaxed text-[var(--muted)]">
            汇聚待审 Agent 提案、待拍板探索、高优反馈与结构冲突，无需在多个标签间切换。
          </p>

          {/* 1. Pending Agent Proposals */}
          {pendingProposals.length > 0 && (
            <section className="flex flex-col gap-2.5 border-t border-[var(--border)]/70 pt-3">
              <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <GitPullRequest className="h-3.5 w-3.5 text-[var(--accent)]" />
                  待审 Agent 提案
                </span>
                <span className="font-mono text-[var(--muted)]">{pendingProposals.length}</span>
              </div>
              {pendingProposals.map((prop) => {
                const isChangeSet = prop.patch_type === 'changeset' && Array.isArray(prop.patch_payload?.ops);
                const hasWireframe = Array.isArray(prop.patch_payload?.wireframe);
                return (
                  <article
                    key={prop.proposal_id}
                    className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/35 bg-[var(--bg)]/80 p-3.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                        {prop.patch_type === 'changeset' ? 'ChangeSet' : prop.patch_type}
                      </span>
                      <span className="text-[10.5px] text-[var(--muted)]">
                        {prop.author?.name || 'Agent'}
                      </span>
                    </div>
                    <div className="text-[13px] font-semibold text-[var(--text)]">{prop.title}</div>
                    {prop.rationale_md && (
                      <p className="m-0 line-clamp-3 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                        {renderInlineMarkdown(prop.rationale_md)}
                      </p>
                    )}
                    {isChangeSet ? (
                      <ul className="m-0 flex list-none flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-[11px]">
                        {(prop.patch_payload.ops as ChangeSetOp[]).slice(0, 5).map((op, i) => {
                          const { badge, detail } = formatChangeSetOp(op);
                          return (
                            <li key={`${prop.proposal_id}-${i}`} className="flex items-center gap-1.5">
                              <span className="flex-none rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--accent)]">
                                {badge}
                              </span>
                              <span className="min-w-0 truncate text-[var(--text-2)]">{detail}</span>
                            </li>
                          );
                        })}
                        {(prop.patch_payload.ops as ChangeSetOp[]).length > 5 && (
                          <li className="font-mono text-[10px] text-[var(--muted)]">
                            + 其余 {(prop.patch_payload.ops as ChangeSetOp[]).length - 5} 步操作
                          </li>
                        )}
                      </ul>
                    ) : hasWireframe ? (
                      <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2">
                        <WireframePreview blocks={prop.patch_payload.wireframe as WireframeBlock[]} compact />
                      </div>
                    ) : null}
                    <div className="flex items-center justify-end gap-1.5 pt-0.5">
                      <Button
                        variant="ghost"
                        disabled={rejectProposal.isPending || applyProposal.isPending}
                        onClick={() => void handleRejectProposal(prop.proposal_id)}
                        className="min-h-7.5 px-2.5 text-[11.5px] text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                      >
                        驳回
                      </Button>
                      <Button
                        variant="primary"
                        disabled={applyProposal.isPending || rejectProposal.isPending}
                        onClick={() => void handleApplyProposal(prop.proposal_id)}
                        className="min-h-7.5 px-3 text-[11.5px]"
                      >
                        <Check className="h-3 w-3" />
                        采纳并应用
                      </Button>
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {/* 2. Open Exploration Topics */}
          {openTopics.length > 0 && (
            <section className="flex flex-col gap-2.5 border-t border-[var(--border)]/70 pt-3">
              <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <Lightbulb className="h-3.5 w-3.5 text-[var(--tone-amber-text)]" />
                  待拍板探索议题
                </span>
                <span className="font-mono text-[var(--muted)]">{openTopics.length}</span>
              </div>
              {openTopics.map((topic) => {
                const chosenId = selectedOptions[topic.topic_id] ?? topic.options[0]?.option_id ?? '';
                return (
                  <article
                    key={topic.topic_id}
                    className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/80 p-3.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="text-[13px] font-semibold text-[var(--text)]">{topic.title}</div>
                      <button
                        type="button"
                        onClick={() => onGoSpace('stream', { streamSection: 'explore' })}
                        className="inline-flex flex-none cursor-pointer items-center gap-0.5 text-[11px] font-medium text-[var(--accent)] hover:underline"
                      >
                        去对比台
                        <ArrowUpRight className="h-3 w-3" />
                      </button>
                    </div>
                    {topic.problem_md && (
                      <p className="m-0 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                        {renderInlineMarkdown(topic.problem_md)}
                      </p>
                    )}
                    {topic.options.length > 0 && (
                      <div className="flex flex-col gap-1.5">
                        <div className="flex flex-wrap gap-1.5">
                          {topic.options.map((opt) => {
                            const active = chosenId === opt.option_id;
                            return (
                              <button
                                key={opt.option_id}
                                type="button"
                                onClick={() =>
                                  setSelectedOptions((prev) => ({
                                    ...prev,
                                    [topic.topic_id]: opt.option_id,
                                  }))
                                }
                                className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                                  active
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                                }`}
                              >
                                {opt.title}
                              </button>
                            );
                          })}
                        </div>
                        <input
                          aria-label={`拍板理由 · ${topic.title}`}
                          value={rationaleDrafts[topic.topic_id] ?? ''}
                          onChange={(e) =>
                            setRationaleDrafts((prev) => ({
                              ...prev,
                              [topic.topic_id]: e.target.value,
                            }))
                          }
                          placeholder="一句拍板理由（可选，沉淀为 ADR）"
                          className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                        />
                        <div className="flex justify-end">
                          <Button
                            variant="primary"
                            disabled={decideTopic.isPending || !chosenId}
                            onClick={() => void handleDecideTopic(topic.topic_id, chosenId)}
                            className="min-h-7.5 px-3 text-[11.5px]"
                          >
                            <Check className="h-3 w-3" />
                            拍板采纳
                          </Button>
                        </div>
                      </div>
                    )}
                  </article>
                );
              })}
            </section>
          )}

          {/* 3. High-Priority Untriaged Feedbacks */}
          {highPriFeedbacks.length > 0 && (
            <section className="flex flex-col gap-2.5 border-t border-[var(--border)]/70 pt-3">
              <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[var(--text-2)] uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <MessageSquareWarning className="h-3.5 w-3.5 text-[var(--danger)]" />
                  高优未分诊反馈
                </span>
                <span className="font-mono text-[var(--muted)]">{highPriFeedbacks.length}</span>
              </div>
              {highPriFeedbacks.map((fb) => (
                <article
                  key={fb.feedback_id}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/80 p-3.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                        fb.severity === 'p0'
                          ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                          : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                      }`}
                    >
                      {fb.severity}
                    </span>
                    {fb.target_ref && (
                      <span className="truncate font-mono text-[10px] text-[var(--muted)]">
                        {fb.target_ref}
                      </span>
                    )}
                  </div>
                  <div className="text-[12.5px] font-semibold text-[var(--text)]">{fb.title}</div>
                  <div className="flex items-center justify-end gap-1.5">
                    <Button
                      variant="ghost"
                      disabled={promoteFeedback.isPending}
                      onClick={() => void handlePromoteFeedback(fb.feedback_id, 'topic')}
                      className="min-h-7.5 px-2.5 text-[11px]"
                    >
                      转探索
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={promoteFeedback.isPending}
                      onClick={() => void handlePromoteFeedback(fb.feedback_id, 'feature')}
                      className="min-h-7.5 px-2.5 text-[11px] text-[var(--accent)]"
                    >
                      转功能
                    </Button>
                  </div>
                </article>
              ))}
            </section>
          )}

          {/* 4. Structural Consistency Blockers */}
          {lintErrors.length > 0 && (
            <section className="flex flex-col gap-2 border-t border-[var(--border)]/70 pt-3">
              <div className="flex items-center justify-between text-[11px] font-semibold tracking-wider text-[var(--danger)] uppercase">
                <span className="inline-flex items-center gap-1.5">
                  <AlertCircle className="h-3.5 w-3.5" />
                  结构一致性冲突
                </span>
                <span className="font-mono">{lintErrors.length}</span>
              </div>
              {lintErrors.slice(0, 4).map((issue, idx) => (
                <button
                  key={`${issue.rule_id}-${issue.target_ref}-${idx}`}
                  type="button"
                  onClick={() => onJumpToTarget(issue.target_ref)}
                  className="flex cursor-pointer items-start justify-between gap-2 rounded-xl border border-[var(--danger)]/30 bg-[var(--danger-soft)]/30 p-3 text-left transition-colors hover:border-[var(--danger)]"
                >
                  <div className="min-w-0">
                    <div className="font-mono text-[10px] font-semibold text-[var(--danger)]">
                      {issue.rule_id} · {issue.target_ref}
                    </div>
                    <div className="mt-0.5 text-[12px] leading-snug text-[var(--text)]">{issue.message}</div>
                  </div>
                  <ArrowUpRight className="mt-0.5 h-3.5 w-3.5 flex-none text-[var(--danger)]" />
                </button>
              ))}
            </section>
          )}

          {/* 5. Calm Empty State / 0->1 Onboarding Guide */}
          {totalQueueCount === 0 && (
            <div className="flex flex-col gap-2.5 border-t border-[var(--border)]/70 pt-3">
              {isColdStart ? (
                <>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold tracking-wider text-[var(--accent)] uppercase">
                    <Sparkles className="h-3.5 w-3.5" />
                    推荐起步路径
                  </div>
                  <button
                    type="button"
                    onClick={() => onGoSpace('map')}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-left transition-colors hover:border-[var(--accent)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text)]">
                        <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
                        去产品画布勾勒核心页面流
                      </div>
                      <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
                        先摆出 2–3 个核心页面与主路径连线，让产品形态立起来。
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 flex-none text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                  </button>
                  <button
                    type="button"
                    onClick={() => onGoSpace('stream', { streamSection: 'explore' })}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-left transition-colors hover:border-[var(--accent)]"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text)]">
                        <Compass className="h-3.5 w-3.5 text-[var(--accent)]" />
                        发起第一个关键方案探索
                      </div>
                      <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
                        对比 2 种核心交互或信息架构取舍，拍板沉淀为不可推翻的决策。
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 flex-none text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                  </button>
                  <button
                    type="button"
                    disabled={copyingCtx}
                    onClick={() => void handleCopyBriefContext()}
                    className="group flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-left transition-colors hover:border-[var(--accent)] disabled:opacity-60"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text)]">
                        <ClipboardCopy className="h-3.5 w-3.5 text-[var(--accent)]" />
                        复制 Agent 焦点上下文
                      </div>
                      <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
                        让协作 Agent 直接基于活文档生成 ChangeSet 提案供你一键审阅。
                      </p>
                    </div>
                    <ArrowRight className="h-4 w-4 flex-none text-[var(--muted)] transition-transform group-hover:translate-x-0.5 group-hover:text-[var(--accent)]" />
                  </button>
                </>
              ) : (
                <div className="flex flex-col items-center gap-2 rounded-xl border border-dashed border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/15 px-4 py-6 text-center">
                  <CheckCircle2 className="h-5 w-5 text-[var(--tone-emerald-text)]" />
                  <div className="text-[13px] font-semibold text-[var(--text)]">当前无待拍板阻塞项</div>
                  <p className="m-0 text-[11.5px] text-[var(--muted)]">
                    所有提案、探索与高优反馈已收敛，可直接进入产品画布精雕页面或查看演进闭环。
                  </p>
                  <div className="mt-1 flex items-center gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => onGoSpace('map')}
                      className="min-h-7.5 px-3 text-xs"
                    >
                      进入产品画布
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={copyingCtx}
                      onClick={() => void handleCopyBriefContext()}
                      className="min-h-7.5 px-3 text-xs"
                    >
                      <Inbox className="h-3 w-3" />
                      复制上下文
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Locked ADRs (Owned by 01 规划与决策) */}
        <section
          aria-label="已锁定决策档案"
          className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-[var(--tone-emerald-text)]" />
              <h2 className="m-0 text-[14px] font-semibold tracking-tight text-[var(--text)]">
                已锁定决策（ADR · {lockedDecisions.length}）
              </h2>
            </div>
            <span className="font-mono text-[10px] text-[var(--muted)]">Agent 强制注入</span>
          </div>
          {lockedDecisions.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] px-3 py-5 text-center text-[11.5px] text-[var(--muted)]">
              尚无已锁定决策。在探索对比台或上方队列拍板后自动沉淀为 ADR。
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {lockedDecisions.map((dec) => (
                <article
                  key={dec.decision_id}
                  className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-[12.5px] font-semibold text-[var(--text)]">{dec.title}</span>
                    <span className="flex-none rounded-full bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--tone-emerald-text)]">
                      {dec.status}
                    </span>
                  </div>
                  {dec.rationale_md && (
                    <p className="m-0 line-clamp-3 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                      {renderInlineMarkdown(dec.rationale_md)}
                    </p>
                  )}
                  {dec.affected_refs.length > 0 && (
                    <div className="flex flex-wrap gap-1 pt-0.5">
                      {dec.affected_refs.map((ref) => (
                        <button
                          key={ref}
                          type="button"
                          onClick={() => onJumpToTarget(ref)}
                          className="cursor-pointer rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] hover:text-[var(--accent)]"
                        >
                          {ref}
                        </button>
                      ))}
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      </aside>
    </div>
  );
}
