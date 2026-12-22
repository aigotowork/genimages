import { formatChangeSetOp } from '@/features/product-workbench/CollabInboxDrawer';
import {
  useApplyProductProposalMutation,
  useCreateProductExplorationMutation,
  useCreateProductFeedbackMutation,
  useDecideProductExplorationMutation,
  useDeleteProductFeedbackMutation,
  usePromoteProductFeedbackMutation,
  useRejectProductProposalMutation,
  useUpdateProductFeedbackMutation,
} from '@/shared/api/queries';
import type {
  ChangeSetOp,
  FeedbackSeverity,
  FeedbackSource,
  FeedbackStatus,
  ProductProjectSnapshot,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import {
  ArrowUpRight,
  Check,
  GitPullRequest,
  Lightbulb,
  MessageSquarePlus,
  Plus,
  Scale,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

export interface ProductDecisionsViewProps {
  project: ProductProjectSnapshot;
  onSelectSlice: (screenId: string) => void;
  onOpenLint: () => void;
}

const SEVERITY_CLS: Record<FeedbackSeverity, string> = {
  p0: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  p1: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  p2: 'bg-[var(--panel-2)] text-[var(--text-2)]',
  insight: 'bg-[var(--accent-soft)] text-[var(--accent)]',
};

const STATUS_OPTIONS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'new', label: '新录入' },
  { value: 'triaged', label: '已分诊' },
  { value: 'exploring', label: '探索中' },
  { value: 'planned', label: '已排期' },
  { value: 'resolved', label: '已修复' },
  { value: 'verified', label: '已验闭' },
  { value: 'wontfix', label: '不处理' },
];

export function ProductDecisionsView({ project, onSelectSlice, onOpenLint }: ProductDecisionsViewProps) {
  const showToast = useToastStore((s) => s.showToast);
  const applyProposal = useApplyProductProposalMutation();
  const rejectProposal = useRejectProductProposalMutation();
  const createExploration = useCreateProductExplorationMutation();
  const decideExploration = useDecideProductExplorationMutation();
  const createFeedback = useCreateProductFeedbackMutation();
  const updateFeedback = useUpdateProductFeedbackMutation();
  const deleteFeedback = useDeleteProductFeedbackMutation();
  const promoteFeedback = usePromoteProductFeedbackMutation();

  // Exploration inline decide & create state
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicProblem, setTopicProblem] = useState('');
  const [optATitle, setOptATitle] = useState('');
  const [optBTitle, setOptBTitle] = useState('');
  const [pendingDecide, setPendingDecide] = useState<{ topicId: string; optionId: string } | null>(null);
  const [decideRationale, setDecideRationale] = useState('');
  const [decidePromoteScreenId, setDecidePromoteScreenId] = useState('');

  // Feedback pool state
  const [fbFilter, setFbFilter] = useState<'open' | 'all'>('open');
  const [showNewFb, setShowNewFb] = useState(false);
  const [fbTitle, setFbTitle] = useState('');
  const [fbBody, setFbBody] = useState('');
  const [fbSeverity, setFbSeverity] = useState<FeedbackSeverity>('p1');
  const [fbSource, setFbSource] = useState<FeedbackSource>('human-review');
  const [fbTargetRef, setFbTargetRef] = useState('');

  const screenTitleMap = useMemo(
    () => new Map(project.flow.nodes.map((n) => [n.screen_id, n.title])),
    [project.flow.nodes],
  );

  const proposals = project.collab?.proposals ?? [];
  const pendingProposals = useMemo(() => proposals.filter((p) => p.status === 'pending'), [proposals]);
  const topics = project.feature_space?.topics ?? [];
  const exploringTopics = useMemo(() => topics.filter((t) => t.status === 'exploring'), [topics]);
  const decisions = project.collab?.decisions ?? [];
  const feedbacks = project.feedbacks ?? [];

  const filteredFeedbacks = useMemo(() => {
    if (fbFilter === 'all') return feedbacks;
    return feedbacks.filter((f) => !['resolved', 'verified', 'wontfix'].includes(f.status));
  }, [feedbacks, fbFilter]);

  const lintScore = project.lint?.score ?? 100;
  const lintIssuesCount = (project.lint?.error_count ?? 0) + (project.lint?.warning_count ?? 0);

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

  const handleCreateTopic = async () => {
    if (!topicTitle.trim()) {
      showToast('请填写探索议题标题');
      return;
    }
    const options = [
      optATitle.trim() ? { title: optATitle.trim() } : null,
      optBTitle.trim() ? { title: optBTitle.trim() } : null,
    ].filter((x): x is { title: string } => x !== null);
    try {
      await createExploration.mutateAsync({
        projectId: project.id,
        payload: {
          title: topicTitle.trim(),
          problem_md: topicProblem.trim(),
          options,
        },
      });
      setTopicTitle('');
      setTopicProblem('');
      setOptATitle('');
      setOptBTitle('');
      setShowNewTopic(false);
      showToast('已发起探索议题');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '创建探索议题失败');
    }
  };

  const handleConfirmDecide = async () => {
    if (!pendingDecide) return;
    try {
      await decideExploration.mutateAsync({
        projectId: project.id,
        topicId: pendingDecide.topicId,
        payload: {
          option_id: pendingDecide.optionId,
          rationale_md: decideRationale.trim() || '选定该方案并锁定为架构决策',
          promote_to_screen_id: decidePromoteScreenId || undefined,
        },
      });
      setPendingDecide(null);
      setDecideRationale('');
      setDecidePromoteScreenId('');
      showToast('已拍板并沉淀为设计决策（ADR）');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拍板失败');
    }
  };

  const handleCreateFeedback = async () => {
    if (!fbTitle.trim()) {
      showToast('请填写反馈标题');
      return;
    }
    try {
      await createFeedback.mutateAsync({
        projectId: project.id,
        payload: {
          title: fbTitle.trim(),
          body_md: fbBody.trim(),
          severity: fbSeverity,
          source: fbSource,
          target_ref: fbTargetRef.trim(),
        },
      });
      setFbTitle('');
      setFbBody('');
      setFbTargetRef('');
      setShowNewFb(false);
      showToast('已录入反馈');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '录入反馈失败');
    }
  };

  const handlePromoteFeedback = async (feedbackId: string, target: 'topic' | 'feature') => {
    try {
      await promoteFeedback.mutateAsync({
        projectId: project.id,
        feedbackId,
        payload: { target },
      });
      showToast(target === 'topic' ? '已转化为探索议题' : '已转化为产品功能');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '转化失败');
    }
  };

  const renderClickableRef = (ref: string) => {
    if (ref.startsWith('screen:')) {
      const sid = ref.slice(7).split('#')[0];
      return (
        <button
          key={ref}
          type="button"
          onClick={() => onSelectSlice(sid)}
          className="inline-flex cursor-pointer items-center gap-0.5 rounded bg-[var(--accent-soft)]/70 px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
        >
          {screenTitleMap.get(sid) ?? sid}
          <ArrowUpRight className="h-2.5 w-2.5" />
        </button>
      );
    }
    return (
      <span
        key={ref}
        className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
      >
        {ref}
      </span>
    );
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--bg)]">
      <div className="mx-auto flex w-full max-w-[1080px] flex-col divide-y divide-[var(--border)] px-6 py-7 sm:px-10">
        {/* Editorial Header */}
        <div className="flex flex-wrap items-end justify-between gap-4 pb-5">
          <div>
            <div className="font-mono text-[10.5px] tracking-widest text-[var(--muted)] uppercase">
              DECISIONS & FEEDBACK · {project.id}
            </div>
            <h2 className="m-0 mt-1 text-[20px] font-semibold tracking-tight text-[var(--text)]">
              提案、决策与反馈流
            </h2>
          </div>
          <Button variant="ghost" onClick={onOpenLint} className="min-h-8 px-2.5 text-xs">
            <ShieldCheck className="h-3.5 w-3.5 text-[var(--accent)]" />
            一致性体检
            <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
              {lintScore}
              {lintIssuesCount > 0 ? ` · ${lintIssuesCount} 项` : ''}
            </span>
          </Button>
        </div>

        {/* 1. Pending Agent Proposals */}
        <section className="flex flex-col gap-4 py-6">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitPullRequest className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">待审 Agent 提案</h3>
              <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                ({pendingProposals.length})
              </span>
            </div>
          </div>

          {pendingProposals.length === 0 ? (
            <p className="m-0 text-xs text-[var(--muted)]">当前没有待审批的 Agent 变更提案。</p>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border)]/70">
              {pendingProposals.map((prop) => {
                const ops = Array.isArray(prop.patch_payload?.ops)
                  ? (prop.patch_payload.ops as ChangeSetOp[])
                  : [];
                return (
                  <div key={prop.proposal_id} className="flex flex-col gap-3 py-4 first:pt-1">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded bg-[var(--tone-amber-bg)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-amber-text)]">
                            {prop.patch_type}
                          </span>
                          <span className="text-[14px] font-semibold text-[var(--text)]">{prop.title}</span>
                          <span className="text-[11px] text-[var(--muted)]">
                            {prop.author?.name || 'Agent'}
                          </span>
                        </div>
                        {prop.rationale_md && (
                          <p className="m-0 mt-1.5 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(prop.rationale_md)}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-none items-center gap-1.5">
                        <Button
                          variant="ghost"
                          disabled={rejectProposal.isPending || applyProposal.isPending}
                          onClick={() => void handleRejectProposal(prop.proposal_id)}
                          className="min-h-8 px-2.5 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                        >
                          驳回
                        </Button>
                        <Button
                          variant="primary"
                          disabled={applyProposal.isPending || rejectProposal.isPending}
                          onClick={() => void handleApplyProposal(prop.proposal_id)}
                          className="min-h-8 px-3 text-xs"
                        >
                          <Check className="h-3.5 w-3.5" />
                          采纳并应用
                        </Button>
                      </div>
                    </div>

                    {ops.length > 0 && (
                      <ul className="m-0 flex list-none flex-col gap-1.5 border-l-2 border-[var(--accent)]/40 pl-3.5">
                        {ops.map((opItem, idx) => {
                          const { badge, detail } = formatChangeSetOp(opItem);
                          return (
                            <li
                              key={`${prop.proposal_id}-op-${idx}`}
                              className="flex items-center gap-2 text-[12px]"
                            >
                              <span className="flex-none rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                                {badge}
                              </span>
                              <span className="min-w-0 truncate text-[var(--text-2)]">{detail}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* 2. Explorations & Locked ADRs */}
        <section className="flex flex-col gap-5 py-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Scale className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">探索与决策（ADR）</h3>
              <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                {exploringTopics.length} 探索中 · {decisions.length} 已锁定
              </span>
            </div>
            <Button
              variant="ghost"
              onClick={() => setShowNewTopic((v) => !v)}
              className="min-h-8 px-2.5 text-xs"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              发起探索
            </Button>
          </div>

          {showNewTopic && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--panel)] p-4">
              <input
                aria-label="探索议题标题"
                value={topicTitle}
                onChange={(e) => setTopicTitle(e.target.value)}
                placeholder="待决策的设计分歧（如：拆礼交互采用长按撕开还是点击旋转？）"
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <textarea
                aria-label="问题背景"
                rows={2}
                value={topicProblem}
                onChange={(e) => setTopicProblem(e.target.value)}
                placeholder="问题描述与权衡维度（可选）"
                className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <input
                  aria-label="方案 A 标题"
                  value={optATitle}
                  onChange={(e) => setOptATitle(e.target.value)}
                  placeholder="候选方案 A（可选）"
                  className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                />
                <input
                  aria-label="方案 B 标题"
                  value={optBTitle}
                  onChange={(e) => setOptBTitle(e.target.value)}
                  placeholder="候选方案 B（可选）"
                  className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                />
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setShowNewTopic(false)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={createExploration.isPending}
                  onClick={() => void handleCreateTopic()}
                  className="min-h-8 px-3 text-xs"
                >
                  创建议题
                </Button>
              </div>
            </div>
          )}

          {/* Exploring Topics */}
          {exploringTopics.length > 0 && (
            <div className="flex flex-col divide-y divide-[var(--border)]/70">
              {exploringTopics.map((topic) => (
                <div key={topic.topic_id} className="flex flex-col gap-3 py-4 first:pt-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Lightbulb className="h-3.5 w-3.5 text-[var(--tone-amber-text)]" />
                      <span className="text-[14px] font-semibold text-[var(--text)]">{topic.title}</span>
                      <span className="rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-amber-text)]">
                        探索中
                      </span>
                    </div>
                    {topic.affected_refs && topic.affected_refs.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {topic.affected_refs.map(renderClickableRef)}
                      </div>
                    )}
                  </div>
                  {topic.problem_md && (
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                      {renderInlineMarkdown(topic.problem_md)}
                    </p>
                  )}
                  {topic.options.length > 0 && (
                    <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                      {topic.options.map((opt) => {
                        const isDeciding =
                          pendingDecide?.topicId === topic.topic_id &&
                          pendingDecide.optionId === opt.option_id;
                        return (
                          <div
                            key={opt.option_id}
                            className="flex flex-col justify-between gap-2.5 border-l-2 border-[var(--border-strong)] py-1 pl-3.5"
                          >
                            <div className="flex flex-col gap-1">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[13px] font-semibold text-[var(--text)]">
                                  {opt.title}
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPendingDecide({ topicId: topic.topic_id, optionId: opt.option_id });
                                    setDecideRationale('');
                                    setDecidePromoteScreenId('');
                                  }}
                                  className="inline-flex cursor-pointer items-center gap-1 rounded px-2 py-0.5 text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                >
                                  <Check className="h-3 w-3" />
                                  拍板选定
                                </button>
                              </div>
                              {opt.summary && (
                                <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                                  {opt.summary}
                                </p>
                              )}
                              {opt.pros.length > 0 && (
                                <div className="text-[11.5px] text-[var(--tone-emerald-text)]">
                                  + {opt.pros.join(' · ')}
                                </div>
                              )}
                              {opt.cons.length > 0 && (
                                <div className="text-[11.5px] text-[var(--muted)]">
                                  - {opt.cons.join(' · ')}
                                </div>
                              )}
                            </div>

                            {isDeciding && (
                              <div className="mt-1 flex flex-col gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--panel)] p-3">
                                <textarea
                                  aria-label="拍板理由"
                                  rows={2}
                                  value={decideRationale}
                                  onChange={(e) => setDecideRationale(e.target.value)}
                                  placeholder="记录拍板理由（写入 ADR）"
                                  className="resize-none rounded border border-[var(--border)] bg-[var(--bg)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                />
                                {project.flow.nodes.length > 0 && (
                                  <select
                                    aria-label="同步晋升至页面切片"
                                    value={decidePromoteScreenId}
                                    onChange={(e) => setDecidePromoteScreenId(e.target.value)}
                                    className="h-8 rounded border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                                  >
                                    <option value="">仅锁定决策（不替换页面视觉）</option>
                                    {project.flow.nodes.map((n) => (
                                      <option key={n.screen_id} value={n.screen_id}>
                                        同步晋升至切片 · {n.title}
                                      </option>
                                    ))}
                                  </select>
                                )}
                                <div className="flex justify-end gap-1.5">
                                  <Button
                                    variant="ghost"
                                    onClick={() => setPendingDecide(null)}
                                    className="min-h-7 px-2 text-[11px]"
                                  >
                                    取消
                                  </Button>
                                  <Button
                                    variant="primary"
                                    disabled={decideExploration.isPending}
                                    onClick={() => void handleConfirmDecide()}
                                    className="min-h-7 px-2.5 text-[11px]"
                                  >
                                    确认拍板
                                  </Button>
                                </div>
                              </div>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}

          {/* Locked ADRs */}
          <div className="flex flex-col gap-2.5">
            <div className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              已锁定架构与设计决策 ({decisions.length})
            </div>
            {decisions.length === 0 ? (
              <p className="m-0 text-xs text-[var(--muted)]">尚未锁定任何设计决策（ADR）。</p>
            ) : (
              <div className="flex flex-col divide-y divide-[var(--border)]/60">
                {decisions.map((d) => (
                  <div key={d.decision_id} className="flex flex-col gap-1.5 py-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]">
                          {d.status}
                        </span>
                        <span className="text-[13.5px] font-semibold text-[var(--text)]">{d.title}</span>
                      </div>
                      <span className="font-mono text-[10.5px] text-[var(--muted)]">
                        {d.created_at?.slice(0, 10)}
                      </span>
                    </div>
                    {d.rationale_md && (
                      <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                        {renderInlineMarkdown(d.rationale_md)}
                      </p>
                    )}
                    {d.affected_refs.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {d.affected_refs.map(renderClickableRef)}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* 3. Unified Feedback Pool */}
        <section className="flex flex-col gap-4 py-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <MessageSquarePlus className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">统一反馈池</h3>
              <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                ({filteredFeedbacks.length}/{feedbacks.length})
              </span>
            </div>
            <div className="flex items-center gap-2">
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                {(
                  [
                    ['open', '待处理'],
                    ['all', '全部'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setFbFilter(val)}
                    className={`min-h-6.5 cursor-pointer rounded-md px-2.5 text-[11px] font-medium ${
                      fbFilter === val
                        ? 'bg-[var(--panel)] text-[var(--text)] shadow-sm'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <Button
                variant="ghost"
                onClick={() => setShowNewFb((v) => !v)}
                className="min-h-8 px-2.5 text-xs"
              >
                <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                记录反馈
              </Button>
            </div>
          </div>

          {showNewFb && (
            <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--panel)] p-4">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  aria-label="反馈标题"
                  value={fbTitle}
                  onChange={(e) => setFbTitle(e.target.value)}
                  placeholder="记录体验问题、走查发现或用户洞察…"
                  className="h-9 min-w-[220px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
                <select
                  aria-label="严重度"
                  value={fbSeverity}
                  onChange={(e) => setFbSeverity(e.target.value as FeedbackSeverity)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="p0">P0 阻断</option>
                  <option value="p1">P1 重要</option>
                  <option value="p2">P2 优化</option>
                  <option value="insight">洞察</option>
                </select>
                <select
                  aria-label="反馈来源"
                  value={fbSource}
                  onChange={(e) => setFbSource(e.target.value as FeedbackSource)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="human-review">人工评审</option>
                  <option value="user-interview">用户访谈</option>
                  <option value="ux-probe">实机探针</option>
                  <option value="visual-diff">视觉对比</option>
                  <option value="agent">Agent 建议</option>
                </select>
                <select
                  aria-label="关联页面"
                  value={fbTargetRef}
                  onChange={(e) => setFbTargetRef(e.target.value)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="">全局反馈</option>
                  {project.flow.nodes.map((n) => (
                    <option key={n.screen_id} value={`screen:${n.screen_id}`}>
                      页面 · {n.title}
                    </option>
                  ))}
                </select>
              </div>
              <textarea
                aria-label="反馈详情"
                rows={2}
                value={fbBody}
                onChange={(e) => setFbBody(e.target.value)}
                placeholder="补充复现路径或上下文（可选）"
                className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <div className="flex justify-end gap-2">
                <Button
                  variant="ghost"
                  onClick={() => setShowNewFb(false)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <X className="h-3.5 w-3.5" />
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={createFeedback.isPending}
                  onClick={() => void handleCreateFeedback()}
                  className="min-h-8 px-3 text-xs"
                >
                  保存反馈
                </Button>
              </div>
            </div>
          )}

          {filteredFeedbacks.length === 0 ? (
            <p className="m-0 text-xs text-[var(--muted)]">
              {fbFilter === 'open' ? '当前没有待处理的反馈。' : '尚未录入任何反馈。'}
            </p>
          ) : (
            <div className="flex flex-col divide-y divide-[var(--border)]/60">
              {filteredFeedbacks.map((fb) => (
                <div key={fb.feedback_id} className="flex flex-col gap-2 py-3.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                          SEVERITY_CLS[fb.severity] ?? SEVERITY_CLS.p2
                        }`}
                      >
                        {fb.severity}
                      </span>
                      <span className="text-[13.5px] font-medium text-[var(--text)]">{fb.title}</span>
                      {fb.target_ref && renderClickableRef(fb.target_ref)}
                    </div>

                    <div className="flex flex-none flex-wrap items-center gap-1.5">
                      <select
                        aria-label={`更新反馈状态 ${fb.title}`}
                        value={fb.status}
                        onChange={(e) =>
                          void updateFeedback.mutateAsync({
                            projectId: project.id,
                            feedbackId: fb.feedback_id,
                            payload: { status: e.target.value as FeedbackStatus },
                          })
                        }
                        className="h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] text-[var(--text-2)]"
                      >
                        {STATUS_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={promoteFeedback.isPending}
                        onClick={() => void handlePromoteFeedback(fb.feedback_id, 'topic')}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Lightbulb className="h-3 w-3" />
                        转探索
                      </button>
                      <button
                        type="button"
                        disabled={promoteFeedback.isPending}
                        onClick={() => void handlePromoteFeedback(fb.feedback_id, 'feature')}
                        className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <Sparkles className="h-3 w-3" />
                        转功能
                      </button>
                      <button
                        type="button"
                        aria-label={`删除反馈 ${fb.title}`}
                        onClick={() =>
                          void deleteFeedback.mutateAsync({
                            projectId: project.id,
                            feedbackId: fb.feedback_id,
                          })
                        }
                        className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  </div>
                  {fb.body_md && (
                    <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                      {renderInlineMarkdown(fb.body_md)}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
