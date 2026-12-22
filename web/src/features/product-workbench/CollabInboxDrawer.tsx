import { WireframePreview } from '@/features/product-workbench/WireframePreview';
import { copyToClipboard } from '@/shared/api/client';
import {
  useApplyProductProposalMutation,
  useCreateProductDecisionMutation,
  useCreateProductThreadMutation,
  useRejectProductProposalMutation,
  useReplyProductThreadMutation,
  useToggleProductThreadMutation,
} from '@/shared/api/queries';
import type {
  ChangeSetOp,
  CollabThreadKind,
  NextAction,
  ProductProjectSnapshot,
  WireframeBlock,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import {
  ArrowUpRight,
  Bot,
  Check,
  CheckCircle2,
  ClipboardCopy,
  GitPullRequest,
  ListChecks,
  MessageSquare,
  Plus,
  Scale,
  Send,
  User,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type CollabTab = 'actions' | 'proposals' | 'threads' | 'decisions';

const STAGE_LABELS: Record<string, string> = {
  brief: '底座 · 简报与范围',
  map: '切片桌 · 画布',
  stream: '决策与反馈流',
  concept: '底座 · 简报与范围',
  explore: '决策与反馈流',
  features: '底座 · 简报与范围',
  architecture: '底座 · 领域与契约',
  flow: '切片桌 · 画布',
  system: '底座 · 设计系统',
  verify: '决策与反馈流',
};

const CHANGESET_OP_LABELS: Record<string, string> = {
  set_brief: '更新产品概念',
  upsert_iteration: '更新迭代',
  upsert_feedback: '记录反馈',
  upsert_exploration: '更新探索议题',
  upsert_feature: '更新功能',
  upsert_entity: '更新领域实体',
  upsert_rule: '更新业务规则',
  upsert_journey: '更新用户旅程',
  upsert_thread: '新增协作讨论',
  upsert_screen: '更新页面',
  upsert_edge: '更新流转连线',
  link_screen: '关联页面因果',
  add_feature: '新增功能',
  update_feature: '更新功能',
  delete_feature: '删除功能',
  add_screen: '新增页面',
  add_node: '新增页面',
  update_screen: '更新页面',
  delete_screen: '删除页面',
  remove_screen: '删除页面',
  add_edge: '新增流转',
  remove_edge: '移除流转',
  update_concept: '更新概念',
  set_concept: '更新概念',
  add_entity: '新增实体',
  update_entity: '更新实体',
  delete_entity: '删除实体',
  add_rule: '新增规则',
  add_topic: '发起探索',
  add_exploration: '发起探索',
  decide_topic: '拍板探索',
  add_feedback: '记录反馈',
  add_decision: '锁定决策',
  add_link: '关联因果',
  link: '关联因果',
  update_meta: '更新元信息',
};

export function formatChangeSetOp(raw: ChangeSetOp): { badge: string; detail: string } {
  const opKey = String(raw.op ?? 'update').trim();
  const badge = CHANGESET_OP_LABELS[opKey] ?? opKey;
  const data =
    raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data)
      ? (raw.data as Record<string, unknown>)
      : (raw as Record<string, unknown>);
  const target =
    (typeof data.title === 'string' && data.title.trim()) ||
    (typeof data.name === 'string' && data.name.trim()) ||
    (typeof data.screen_id === 'string' && data.screen_id.trim()) ||
    (typeof data.feature_id === 'string' && data.feature_id.trim()) ||
    (typeof data.entity_id === 'string' && data.entity_id.trim()) ||
    (typeof data.rule_id === 'string' && data.rule_id.trim()) ||
    (typeof data.journey_id === 'string' && data.journey_id.trim()) ||
    (typeof data.topic_id === 'string' && data.topic_id.trim()) ||
    (typeof data.from_ref === 'string' && typeof data.to_ref === 'string'
      ? `${data.from_ref} → ${data.to_ref}`
      : '') ||
    (typeof data.from_screen === 'string' && typeof data.to_screen === 'string'
      ? `${data.from_screen} → ${data.to_screen}`
      : '') ||
    (typeof data.target_ref === 'string' && data.target_ref.trim()) ||
    '';
  const extra =
    (typeof data.route === 'string' && data.route.trim() ? data.route.trim() : '') ||
    (typeof data.scope === 'string' && data.scope.trim() ? data.scope.trim().toUpperCase() : '') ||
    (typeof data.relation === 'string' && data.relation.trim() ? data.relation.trim() : '') ||
    (typeof raw.trigger === 'string' && raw.trigger.trim() ? raw.trigger.trim() : '');
  const detail = [target, extra].filter(Boolean).join(' · ') || '结构变更';
  return { badge, detail };
}

const THREAD_KIND_LABELS: Record<CollabThreadKind, string> = {
  question: '疑问',
  issue: '问题',
  note: '备忘',
};

function normalizeNextActions(raw: Array<NextAction | string>): NextAction[] {
  return raw.map((item, idx) => {
    if (typeof item === 'string') {
      return {
        id: `action-${idx}`,
        stage: 'flow',
        priority: 'p1',
        title: '建议执行指令',
        reason: '可在终端直接运行以推进当前产品设计闭环',
        owner: 'agent',
        cli_command: item,
      };
    }
    return item;
  });
}

function buildAgentContextMarkdown(p: ProductProjectSnapshot, actions: NextAction[]): string {
  const lines = [
    `# 产品设计上下文 · ${p.title} (${p.id})`,
    '',
    `- 定位：${p.tagline || p.concept.vision || '—'}`,
    `- 页面数：${p.stats.screens_count} · 流转连线：${p.stats.edges_count} · 情绪板：${p.stats.moodboard_count}`,
  ];
  if (p.visual_group) lines.push(`- 视觉分组：${p.visual_group}`);
  if (p.live_base_url) lines.push(`- 活体预览：${p.live_base_url}`);
  if (actions.length > 0) {
    lines.push('', '## 当前阶段建议行动');
    for (const act of actions) {
      const cmd = act.cli_command ? ` → \`${act.cli_command}\`` : '';
      lines.push(`- [${act.owner === 'human' ? '人类' : 'Agent'}] ${act.title}${cmd}`);
    }
  }
  return lines.join('\n');
}

export interface CollabInboxDrawerProps {
  open: boolean;
  project: ProductProjectSnapshot;
  activeStage?:
    | 'brief'
    | 'map'
    | 'stream'
    | 'concept'
    | 'explore'
    | 'architecture'
    | 'flow'
    | 'system'
    | 'verify';
  onJumpToTarget?: (ref: string, stage?: string) => void;
  onClose: () => void;
}

export function CollabInboxDrawer({
  open,
  project,
  activeStage,
  onJumpToTarget,
  onClose,
}: CollabInboxDrawerProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createThread = useCreateProductThreadMutation();
  const replyThread = useReplyProductThreadMutation();
  const toggleThread = useToggleProductThreadMutation();
  const createDecision = useCreateProductDecisionMutation();
  const applyProposal = useApplyProductProposalMutation();
  const rejectProposal = useRejectProductProposalMutation();

  const actions = useMemo(() => normalizeNextActions(project.next_actions ?? []), [project.next_actions]);
  const threads = project.collab?.threads ?? [];
  const decisions = project.collab?.decisions ?? [];
  const proposals = project.collab?.proposals ?? [];

  const pendingProposals = useMemo(() => proposals.filter((p) => p.status === 'pending'), [proposals]);
  const openThreads = useMemo(() => threads.filter((t) => t.status === 'open'), [threads]);

  const [tab, setTab] = useState<CollabTab>('actions');
  const [threadFilter, setThreadFilter] = useState<'open' | 'resolved' | 'all'>('open');
  const [showNewThread, setShowNewThread] = useState(false);
  const [threadTarget, setThreadTarget] = useState('concept');
  const [threadKind, setThreadKind] = useState<CollabThreadKind>('question');
  const [threadTitle, setThreadTitle] = useState('');
  const [threadBody, setThreadBody] = useState('');
  const [replyDrafts, setReplyDrafts] = useState<Record<string, string>>({});

  const [showNewDecision, setShowNewDecision] = useState(false);
  const [decTitle, setDecTitle] = useState('');
  const [decRationale, setDecRationale] = useState('');
  const [decRefs, setDecRefs] = useState('concept');

  useEffect(() => {
    if (!open) return;
    if (pendingProposals.length > 0) setTab('proposals');
    else setTab('actions');
  }, [open, pendingProposals.length]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const targetRefOptions = useMemo(() => {
    const opts: Array<{ value: string; label: string }> = [
      { value: 'concept', label: '底座 · 简报与范围 (concept)' },
      { value: 'features', label: '底座 · 功能范围 (features)' },
      { value: 'architecture', label: '底座 · 领域与契约 (architecture)' },
      { value: 'system', label: '底座 · 设计系统与素材 (system)' },
      { value: 'flow', label: '切片桌 · 画布 (flow)' },
      { value: 'stream', label: '决策与反馈流 (stream)' },
    ];
    for (const node of project.flow.nodes) {
      opts.push({ value: `screen:${node.screen_id}#spec`, label: `切片规约 · ${node.title}` });
      opts.push({ value: `screen:${node.screen_id}#wireframe`, label: `结构线框 · ${node.title}` });
    }
    return opts;
  }, [project.flow.nodes]);

  const filteredThreads = useMemo(() => {
    if (threadFilter === 'all') return threads;
    return threads.filter((t) => t.status === threadFilter);
  }, [threads, threadFilter]);

  const sortedActions = useMemo(() => {
    if (!activeStage) return actions;
    return [...actions].sort((a, b) => {
      const aMatch = a.stage === activeStage ? 0 : 1;
      const bMatch = b.stage === activeStage ? 0 : 1;
      return aMatch - bMatch;
    });
  }, [actions, activeStage]);

  const contextMarkdown = useMemo(() => buildAgentContextMarkdown(project, actions), [project, actions]);

  if (!open) return null;

  const handleCreateThread = async () => {
    if (!threadTitle.trim()) {
      showToast('请填写讨论主题');
      return;
    }
    try {
      await createThread.mutateAsync({
        projectId: project.id,
        payload: {
          target_ref: threadTarget,
          kind: threadKind,
          title: threadTitle.trim(),
          body_md: threadBody.trim() || undefined,
          author: { kind: 'human', name: '设计师' },
        },
      });
      setThreadTitle('');
      setThreadBody('');
      setShowNewThread(false);
      showToast('已发起讨论线程');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发起讨论失败');
    }
  };

  const handleReplyThread = async (threadId: string) => {
    const text = (replyDrafts[threadId] ?? '').trim();
    if (!text) return;
    try {
      await replyThread.mutateAsync({
        projectId: project.id,
        threadId,
        payload: {
          body_md: text,
          author: { kind: 'human', name: '设计师' },
        },
      });
      setReplyDrafts((prev) => ({ ...prev, [threadId]: '' }));
      showToast('已追加回复');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '回复失败');
    }
  };

  const handleToggleThread = async (threadId: string, nextStatus: 'open' | 'resolved') => {
    try {
      await toggleThread.mutateAsync({
        projectId: project.id,
        threadId,
        payload: { status: nextStatus },
      });
      showToast(nextStatus === 'resolved' ? '已标记为解决' : '已重新打开讨论');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新状态失败');
    }
  };

  const handleCreateDecision = async () => {
    if (!decTitle.trim() || !decRationale.trim()) {
      showToast('请填写决策标题与决策理由');
      return;
    }
    try {
      await createDecision.mutateAsync({
        projectId: project.id,
        payload: {
          title: decTitle.trim(),
          rationale_md: decRationale.trim(),
          status: 'accepted',
          affected_refs: decRefs
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          created_by: { kind: 'human', name: '设计师' },
        },
      });
      setDecTitle('');
      setDecRationale('');
      setShowNewDecision(false);
      showToast('已记录设计决策');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '记录决策失败');
    }
  };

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

  const TABS: Array<{ id: CollabTab; label: string; count: number; icon: typeof ListChecks }> = [
    { id: 'actions', label: '行动清单', count: actions.length, icon: ListChecks },
    { id: 'proposals', label: 'Agent 提案', count: pendingProposals.length, icon: GitPullRequest },
    { id: 'threads', label: '讨论线程', count: openThreads.length, icon: MessageSquare },
    { id: 'decisions', label: '设计决策', count: decisions.length, icon: Scale },
  ];

  return (
    <dialog
      open
      aria-modal="true"
      aria-label="人机协作中心"
      className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none justify-end border-0 bg-transparent p-0"
    >
      <button
        type="button"
        aria-label="关闭协作中心"
        onClick={onClose}
        className="fixed inset-0 cursor-default border-0 bg-[#1a1815]/40 backdrop-blur-[2px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-[560px] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)]">
        {/* Header */}
        <header className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="m-0 truncate text-[15px] font-semibold tracking-tight text-[var(--text)]">
              人机协作中心 · {project.title}
            </h2>
            <p className="m-0 mt-0.5 text-[11.5px] text-[var(--muted)]">
              阶段建议指令、Agent 变更提案、跨节点讨论与设计决策记录
            </p>
          </div>
          <Button
            type="button"
            variant="ghost"
            aria-label="关闭协作中心"
            onClick={onClose}
            className="h-8 w-8 border border-[var(--border)] bg-[var(--panel-2)] p-0 text-[var(--text)] hover:bg-[var(--border)]"
          >
            <X className="h-4 w-4" />
          </Button>
        </header>

        {/* 4 Tabs */}
        <div className="flex flex-none items-center gap-1 overflow-x-auto border-b border-[var(--border)] bg-[var(--panel-2)]/50 px-5 py-2">
          {TABS.map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className={`inline-flex min-h-8 flex-none cursor-pointer items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12px] font-medium transition-colors ${
                  active
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-2)] hover:text-[var(--text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {t.label}
                {t.count > 0 && (
                  <span
                    className={`rounded-full px-1.5 py-0.2 font-mono text-[10px] tabular-nums ${
                      active
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'bg-[var(--panel-3)] text-[var(--muted)]'
                    }`}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {/* 1. ACTIONS TAB */}
          {tab === 'actions' && (
            <div className="flex flex-col gap-3.5">
              {sortedActions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                  当前没有待处理缺口，切片工作台进度已齐备。
                </div>
              ) : (
                sortedActions.map((act) => {
                  const cmdText = act.cli_command || act.prompt_hint || '';
                  return (
                    <div
                      key={act.id}
                      className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-1.5">
                          <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--text-2)]">
                            {STAGE_LABELS[act.stage] ?? act.stage}
                          </span>
                          <span
                            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                              act.owner === 'human'
                                ? 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                                : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                            }`}
                          >
                            {act.owner === 'human' ? (
                              <User className="h-3 w-3" />
                            ) : (
                              <Bot className="h-3 w-3" />
                            )}
                            {act.owner === 'human' ? '人类拍板' : 'Agent 可执行'}
                          </span>
                        </div>
                        {act.priority && (
                          <span className="font-mono text-[10px] uppercase text-[var(--muted)]">
                            {act.priority}
                          </span>
                        )}
                      </div>

                      <div>
                        <div className="text-[13px] font-semibold text-[var(--text)]">{act.title}</div>
                        {act.reason && (
                          <p className="m-0 mt-1 text-[12px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(act.reason)}
                          </p>
                        )}
                      </div>

                      {act.owner === 'human' && onJumpToTarget && (
                        <div className="flex items-center justify-between gap-2">
                          <Button
                            type="button"
                            variant="primary"
                            onClick={() => {
                              onJumpToTarget(act.stage, act.stage);
                              onClose();
                            }}
                            className="min-h-8 px-3 text-xs"
                          >
                            前往处理
                            <ArrowUpRight className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      )}

                      {cmdText &&
                        (act.owner === 'human' ? (
                          <details className="rounded-lg border border-[var(--border)] bg-[var(--panel)]/60">
                            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2 text-[11px] font-medium text-[var(--muted)] select-none hover:text-[var(--text)]">
                              <span>Agent CLI 指令</span>
                              <span className="font-mono text-[10px]">展开</span>
                            </summary>
                            <div className="flex flex-col gap-1.5 border-t border-[var(--border)] px-3 py-2">
                              <pre className="m-0 overflow-x-auto rounded-md bg-[var(--bg)] px-2.5 py-1.5 font-mono text-[11px] leading-relaxed text-[var(--text)] select-all">
                                {cmdText}
                              </pre>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => void copyToClipboard(cmdText, '已复制指令')}
                                className="min-h-7 self-end px-2 text-[11px]"
                              >
                                <ClipboardCopy className="h-3 w-3" />
                                复制指令
                              </Button>
                            </div>
                          </details>
                        ) : (
                          <div className="flex flex-col gap-1.5">
                            <pre className="m-0 overflow-x-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2 font-mono text-[11px] leading-relaxed text-[var(--text)] select-all">
                              {cmdText}
                            </pre>
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[10.5px] text-[var(--muted)]">
                                支持直接点击上方指令手动全选复制
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => void copyToClipboard(cmdText, '已复制指令')}
                                className="min-h-7.5 px-2.5 text-[11px]"
                              >
                                <ClipboardCopy className="h-3 w-3" />
                                复制指令
                              </Button>
                            </div>
                          </div>
                        ))}
                    </div>
                  );
                })
              )}

              {/* Always-visible Manual Selectable Context Box (LAN HTTP friendly) */}
              <details className="rounded-2xl border border-[var(--border)] bg-[var(--bg)]/60">
                <summary className="flex cursor-pointer list-none items-center justify-between px-4 py-3 text-[12px] font-medium text-[var(--text-2)] select-none hover:text-[var(--text)]">
                  <span>完整产品上下文摘要（发给协作 Agent）</span>
                  <span className="font-mono text-[10.5px] text-[var(--muted)]">展开查看</span>
                </summary>
                <div className="flex flex-col gap-2 border-t border-[var(--border)] px-4 py-3">
                  <textarea
                    readOnly
                    rows={6}
                    aria-label="完整产品上下文摘要"
                    value={contextMarkdown}
                    onFocus={(e) => e.currentTarget.select()}
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 font-mono text-[11px] leading-relaxed text-[var(--text)] outline-none select-all"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => void copyToClipboard(contextMarkdown, '已复制产品设计上下文')}
                    className="min-h-8 self-end px-3 text-xs"
                  >
                    <ClipboardCopy className="h-3.5 w-3.5" />
                    复制全部上下文
                  </Button>
                </div>
              </details>
            </div>
          )}

          {/* 2. PROPOSALS TAB */}
          {tab === 'proposals' && (
            <div className="flex flex-col gap-3.5">
              {proposals.length === 0 ? (
                <div className="flex flex-col items-center gap-2 rounded-2xl border border-dashed border-[var(--border)] py-12 text-center">
                  <GitPullRequest className="h-5 w-5 text-[var(--muted)]" />
                  <p className="m-0 text-xs text-[var(--muted)]">
                    暂无 Agent 变更提案。协作 Agent 可通过 CLI 或 REST
                    提交概念/流程/规约修改提案，在此一键审阅采纳。
                  </p>
                </div>
              ) : (
                [...proposals]
                  .sort((a, b) => (a.status === 'pending' ? -1 : b.status === 'pending' ? 1 : 0))
                  .map((prop) => {
                    const isPending = prop.status === 'pending';
                    const patchKeys = Object.keys(prop.patch_payload ?? {});
                    return (
                      <div
                        key={prop.proposal_id}
                        className={`flex flex-col gap-2.5 rounded-2xl border p-4 ${
                          isPending
                            ? 'border-[var(--accent)]/40 bg-[var(--bg)]'
                            : 'border-[var(--border)] bg-[var(--bg)]/50 opacity-80'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5">
                            <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                              {STAGE_LABELS[prop.target_stage] ?? prop.target_stage} · {prop.patch_type}
                            </span>
                            <span className="text-[11px] text-[var(--muted)]">
                              {prop.author?.name || 'Agent'}
                            </span>
                          </div>
                          <span
                            className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold ${
                              prop.status === 'applied'
                                ? 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                : prop.status === 'rejected'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                  : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                            }`}
                          >
                            {prop.status === 'applied'
                              ? '已采纳'
                              : prop.status === 'rejected'
                                ? '已驳回'
                                : '待拍板'}
                          </span>
                        </div>

                        <div className="text-[13.5px] font-semibold text-[var(--text)]">{prop.title}</div>
                        {prop.rationale_md && (
                          <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(prop.rationale_md)}
                          </p>
                        )}

                        {patchKeys.length > 0 && (
                          <div className="flex flex-col gap-2">
                            {prop.patch_type === 'changeset' && Array.isArray(prop.patch_payload?.ops) ? (
                              <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5">
                                <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                                  <span>事务性变更包（ChangeSet）</span>
                                  <span className="font-mono">
                                    {(prop.patch_payload.ops as ChangeSetOp[]).length} 步原子操作
                                  </span>
                                </div>
                                <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                                  {(prop.patch_payload.ops as ChangeSetOp[]).map((opItem, opIdx) => {
                                    const { badge, detail } = formatChangeSetOp(opItem);
                                    return (
                                      <li
                                        key={`${prop.proposal_id}-op-${opIdx}`}
                                        className="flex items-center gap-2 text-[11.5px]"
                                      >
                                        <span className="flex-none rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)]">
                                          {badge}
                                        </span>
                                        <span className="min-w-0 truncate text-[var(--text-2)]">
                                          {detail}
                                        </span>
                                      </li>
                                    );
                                  })}
                                </ul>
                              </div>
                            ) : Array.isArray(prop.patch_payload?.wireframe) ? (
                              <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5">
                                <div className="flex items-center justify-between text-[11px] text-[var(--muted)]">
                                  <span>结构线框变更预览</span>
                                  <span className="font-mono">
                                    {(prop.patch_payload.wireframe as WireframeBlock[]).length} 个区块
                                  </span>
                                </div>
                                <WireframePreview
                                  blocks={prop.patch_payload.wireframe as WireframeBlock[]}
                                  compact
                                />
                              </div>
                            ) : (
                              <div className="flex flex-col gap-1 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5 text-[11.5px]">
                                {Object.entries(prop.patch_payload ?? {}).map(([k, v]) => (
                                  <div key={k} className="flex items-baseline justify-between gap-2">
                                    <span className="font-mono text-[10.5px] text-[var(--muted)]">{k}</span>
                                    <span className="truncate text-right text-[var(--text-2)]">
                                      {Array.isArray(v)
                                        ? `${v.length} 项`
                                        : typeof v === 'object' && v !== null
                                          ? `${Object.keys(v as Record<string, unknown>).length} 字段`
                                          : String(v ?? '—')}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}
                            <details className="rounded-lg border border-[var(--border)]/70 bg-[var(--panel)]/50">
                              <summary className="cursor-pointer list-none px-2.5 py-1.5 text-[10.5px] font-medium text-[var(--muted)] select-none hover:text-[var(--text)]">
                                查看原始 JSON
                              </summary>
                              <pre className="m-0 max-h-36 overflow-auto border-t border-[var(--border)] p-2.5 font-mono text-[10.5px] text-[var(--text-2)]">
                                {JSON.stringify(prop.patch_payload, null, 2)}
                              </pre>
                            </details>
                          </div>
                        )}

                        {isPending && (
                          <div className="flex items-center justify-end gap-2 pt-1">
                            <Button
                              type="button"
                              variant="ghost"
                              disabled={rejectProposal.isPending || applyProposal.isPending}
                              onClick={() => void handleRejectProposal(prop.proposal_id)}
                              className="min-h-8 px-3 text-xs text-[var(--danger)] hover:bg-[var(--danger-soft)]"
                            >
                              驳回
                            </Button>
                            <Button
                              type="button"
                              variant="primary"
                              disabled={applyProposal.isPending || rejectProposal.isPending}
                              onClick={() => void handleApplyProposal(prop.proposal_id)}
                              className="min-h-8 px-3 text-xs"
                            >
                              <Check className="h-3.5 w-3.5" />
                              采纳并应用
                            </Button>
                          </div>
                        )}
                      </div>
                    );
                  })
              )}
            </div>
          )}

          {/* 3. THREADS TAB */}
          {tab === 'threads' && (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                  {(['open', 'resolved', 'all'] as const).map((f) => (
                    <button
                      key={f}
                      type="button"
                      onClick={() => setThreadFilter(f)}
                      className={`min-h-7 cursor-pointer rounded-md px-2.5 text-[11.5px] font-medium ${
                        threadFilter === f
                          ? 'bg-[var(--panel)] text-[var(--accent)] shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      {f === 'open' ? '进行中' : f === 'resolved' ? '已解决' : '全部'}
                    </button>
                  ))}
                </div>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => setShowNewThread((v) => !v)}
                  className="min-h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  发起讨论
                </Button>
              </div>

              {showNewThread && (
                <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg)] p-4">
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      aria-label="锚定目标"
                      value={threadTarget}
                      onChange={(e) => setThreadTarget(e.target.value)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] sm:col-span-2"
                    >
                      {targetRefOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                    <select
                      aria-label="讨论类型"
                      value={threadKind}
                      onChange={(e) => setThreadKind(e.target.value as CollabThreadKind)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                    >
                      <option value="question">疑问</option>
                      <option value="issue">问题</option>
                      <option value="note">备忘</option>
                    </select>
                  </div>
                  <input
                    aria-label="讨论主题"
                    value={threadTitle}
                    onChange={(e) => setThreadTitle(e.target.value)}
                    placeholder="讨论主题（如：主舞台播放器在移动端是否需要常驻？）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <textarea
                    aria-label="讨论内容"
                    rows={3}
                    value={threadBody}
                    onChange={(e) => setThreadBody(e.target.value)}
                    placeholder="补充背景或希望 Agent 调研的具体问题…"
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowNewThread(false)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={createThread.isPending}
                      onClick={() => void handleCreateThread()}
                      className="min-h-8 px-3 text-xs"
                    >
                      发布讨论
                    </Button>
                  </div>
                </div>
              )}

              {filteredThreads.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                  当前筛选下暂无讨论线程。
                </div>
              ) : (
                filteredThreads.map((th) => (
                  <div
                    key={th.thread_id}
                    className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                          {th.target_ref}
                        </span>
                        <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-medium text-[var(--accent)]">
                          {THREAD_KIND_LABELS[th.kind] ?? th.kind}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleToggleThread(th.thread_id, th.status === 'open' ? 'resolved' : 'open')
                        }
                        className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                      >
                        <CheckCircle2 className="h-3 w-3" />
                        {th.status === 'open' ? '标记已解决' : '重新打开'}
                      </button>
                    </div>

                    <div className="text-[13px] font-semibold text-[var(--text)]">{th.title}</div>

                    {th.messages.length > 0 && (
                      <div className="flex flex-col gap-2 border-l-2 border-[var(--border)] pl-3">
                        {th.messages.map((m) => (
                          <div key={m.message_id} className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
                              <span className="font-semibold text-[var(--text-2)]">
                                {m.author?.name || (m.author?.kind === 'agent' ? 'Agent' : '设计师')}
                              </span>
                              <span>·</span>
                              <span className="font-mono">
                                {m.created_at?.slice(0, 16).replace('T', ' ')}
                              </span>
                            </div>
                            <p className="m-0 text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-2)]">
                              {renderInlineMarkdown(m.body_md)}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}

                    {th.status === 'open' && (
                      <div className="mt-1 flex items-center gap-2">
                        <input
                          aria-label={`回复 ${th.title}`}
                          value={replyDrafts[th.thread_id] ?? ''}
                          onChange={(e) =>
                            setReplyDrafts((prev) => ({ ...prev, [th.thread_id]: e.target.value }))
                          }
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' && !e.shiftKey) {
                              e.preventDefault();
                              void handleReplyThread(th.thread_id);
                            }
                          }}
                          placeholder="写下回复…"
                          className="h-8.5 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                        />
                        <Button
                          type="button"
                          variant="ghost"
                          disabled={replyThread.isPending}
                          onClick={() => void handleReplyThread(th.thread_id)}
                          className="min-h-8 px-2.5 text-xs"
                        >
                          <Send className="h-3.5 w-3.5" />
                          回复
                        </Button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* 4. DECISIONS TAB */}
          {tab === 'decisions' && (
            <div className="flex flex-col gap-3.5">
              <div className="flex items-center justify-between">
                <span className="text-xs text-[var(--muted)]">
                  记录关键取舍与视觉基准理由，沉淀为可追溯决策
                </span>
                <Button
                  type="button"
                  variant="primary"
                  onClick={() => setShowNewDecision((v) => !v)}
                  className="min-h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  记录决策
                </Button>
              </div>

              {showNewDecision && (
                <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--accent)]/40 bg-[var(--bg)] p-4">
                  <input
                    aria-label="决策标题"
                    value={decTitle}
                    onChange={(e) => setDecTitle(e.target.value)}
                    placeholder="决策标题（如：首页采用暗房暖黑衬底突出专辑封面）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <textarea
                    aria-label="决策理由"
                    rows={3}
                    value={decRationale}
                    onChange={(e) => setDecRationale(e.target.value)}
                    placeholder="为什么做这个取舍？放弃了什么备选方案？"
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    aria-label="影响范围"
                    value={decRefs}
                    onChange={(e) => setDecRefs(e.target.value)}
                    placeholder="关联锚点（逗号分隔，如：concept, system, screen:home）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowNewDecision(false)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      type="button"
                      variant="primary"
                      disabled={createDecision.isPending}
                      onClick={() => void handleCreateDecision()}
                      className="min-h-8 px-3 text-xs"
                    >
                      保存决策
                    </Button>
                  </div>
                </div>
              )}

              {decisions.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                  尚未记录产品设计决策。
                </div>
              ) : (
                decisions.map((d) => (
                  <div
                    key={d.decision_id}
                    className="flex flex-col gap-2 rounded-2xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13px] font-semibold text-[var(--text)]">{d.title}</span>
                      <span className="flex-none rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]">
                        {d.status}
                      </span>
                    </div>
                    <p className="m-0 text-[12px] leading-relaxed whitespace-pre-wrap text-[var(--text-2)]">
                      {renderInlineMarkdown(d.rationale_md)}
                    </p>
                    {d.affected_refs.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {d.affected_refs.map((ref) => (
                          <span
                            key={ref}
                            className="rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
                          >
                            {ref}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </aside>
    </dialog>
  );
}
