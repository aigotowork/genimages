import {
  useAgentRunDetailQuery,
  useAgentRunsQuery,
  useAgentSseConnected,
  useAgentStatusQuery,
  useDispatchAgentMutation,
  useInterruptAgentRunMutation,
  useOpenCodeAgentsQuery,
  useReplyAgentRunMutation,
} from '@/shared/api/agentQueries';
import type { AgentRunRecord, AgentTaskKind, AgentToolCall } from '@/shared/api/agentTypes';
import { Button } from '@/shared/ui/Button';
import { renderSimpleMarkdown } from '@/shared/utils/inlineMarkdown';
import * as Dialog from '@radix-ui/react-dialog';
import {
  AlertCircle,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Code2,
  Compass,
  Loader2,
  Palette,
  RefreshCw,
  Send,
  ShieldCheck,
  Sparkles,
  Square,
  Wrench,
  X,
} from 'lucide-react';
import { type ReactNode, useEffect, useMemo, useState } from 'react';

export interface AgentDispatchDrawerProps {
  open: boolean;
  onClose: () => void;
  productId?: string;
  productTitle?: string;
  screenId?: string;
  screenTitle?: string;
  initialTaskKind?: AgentTaskKind;
  initialBriefId?: string;
  initialNote?: string;
}

interface SpecializedAgentCard {
  id: string;
  label: string;
  role: string;
  description: string;
  defaultTask: AgentTaskKind;
  icon: ReactNode;
  accentClass: string;
}

const SPECIALIZED_AGENTS: SpecializedAgentCard[] = [
  {
    id: 'product-shaper',
    label: 'product-shaper',
    role: '阶段 1 · 产品塑形',
    description: '问题塑形、JTBD、范围、领域模型、Breadboard 与 ChangeSet',
    defaultTask: 'shape-product',
    icon: <Compass className="h-4 w-4" />,
    accentClass: 'text-[var(--tone-blue-text)] bg-[var(--tone-blue-bg)] border-[var(--tone-blue-border)]',
  },
  {
    id: 'visual-director',
    label: 'visual-director',
    role: '阶段 2 · 视觉导演',
    description: '4K 风格发散、多屏套件、纹理图标生产与区域契约绑定',
    defaultTask: 'explore-visuals',
    icon: <Palette className="h-4 w-4" />,
    accentClass:
      'text-[var(--tone-violet-text)] bg-[var(--tone-violet-bg)] border-[var(--tone-violet-border)]',
  },
  {
    id: 'prototype-crafter',
    label: 'prototype-crafter',
    role: '阶段 3 · 原型工匠',
    description: '可交互 HTML 活原型与多态活体组件沙盒构建',
    defaultTask: 'craft-prototype',
    icon: <Code2 className="h-4 w-4" />,
    accentClass:
      'text-[var(--tone-emerald-text)] bg-[var(--tone-emerald-bg)] border-[var(--tone-emerald-border)]',
  },
  {
    id: 'design-reviewer',
    label: 'design-reviewer',
    role: '阶段 4 · 设计评审',
    description: '因果与方法论 Lint、影响面分析与视觉/UX 评审',
    defaultTask: 'review-audit',
    icon: <ShieldCheck className="h-4 w-4" />,
    accentClass: 'text-[var(--tone-amber-text)] bg-[var(--tone-amber-bg)] border-[var(--tone-amber-border)]',
  },
];

interface TaskPreset {
  kind: AgentTaskKind;
  label: string;
  agentId: string;
}

const TASK_PRESETS: TaskPreset[] = [
  { kind: 'shape-product', label: '塑形产品底座', agentId: 'product-shaper' },
  { kind: 'design-slice', label: '细化当前切片', agentId: 'product-shaper' },
  { kind: 'explore-visuals', label: '4K 视觉发散', agentId: 'visual-director' },
  { kind: 'generate-assets', label: '生产纹理/图标', agentId: 'visual-director' },
  { kind: 'craft-prototype', label: '构建活体原型', agentId: 'prototype-crafter' },
  { kind: 'craft-component', label: '构建多态组件', agentId: 'prototype-crafter' },
  { kind: 'review-audit', label: '全量评审与门禁', agentId: 'design-reviewer' },
];

function agentIdForTask(task: AgentTaskKind): string {
  return TASK_PRESETS.find((t) => t.kind === task)?.agentId ?? 'product-shaper';
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

function renderStatusBadge(status: string) {
  if (status === 'running' || status === 'queued') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
        <Loader2 className="h-3 w-3 animate-spin" />
        {status === 'queued' ? '排队中' : '执行中'}
      </span>
    );
  }
  if (status === 'completed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--success-border)] bg-[var(--success-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--success)]">
        <CheckCircle2 className="h-3 w-3" />
        已完成
      </span>
    );
  }
  if (status === 'interrupted') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-amber-text)]">
        <Square className="h-2.5 w-2.5" />
        已中断
      </span>
    );
  }
  if (status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--danger-border)] bg-[var(--danger-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--danger)]">
        <AlertCircle className="h-3 w-3" />
        失败
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--muted)]">
      <Clock className="h-3 w-3" />
      {status}
    </span>
  );
}

function formatToolBadge(tool: AgentToolCall | string): { label: string; status?: string } {
  if (typeof tool === 'string') return { label: tool };
  return {
    label: tool.title ? `${tool.name}: ${tool.title}` : tool.name,
    status: tool.status,
  };
}

export function AgentDispatchDrawer({
  open,
  onClose,
  productId,
  productTitle,
  screenId,
  screenTitle,
  initialTaskKind,
  initialBriefId,
  initialNote,
}: AgentDispatchDrawerProps) {
  const [taskKind, setTaskKind] = useState<AgentTaskKind>(initialTaskKind ?? 'shape-product');
  const [selectedAgentId, setSelectedAgentId] = useState<string>(
    agentIdForTask(initialTaskKind ?? 'shape-product'),
  );
  const [note, setNote] = useState(initialNote ?? '');
  const [readOnly, setReadOnly] = useState(false);
  const [expandedRunId, setExpandedRunId] = useState<string | null>(null);
  const [replyDraft, setReplyDraft] = useState('');

  const targetContextKey = `${productId ?? ''}:${screenId ?? ''}:${initialBriefId ?? ''}`;
  useEffect(() => {
    if (!open) {
      setExpandedRunId(null);
      setReplyDraft('');
      setReadOnly(false);
      return;
    }
    if (targetContextKey !== undefined) {
      const nextTask = initialTaskKind ?? 'shape-product';
      setTaskKind(nextTask);
      setSelectedAgentId(agentIdForTask(nextTask));
      setNote(initialNote ?? '');
      setReadOnly(false);
      setExpandedRunId(null);
      setReplyDraft('');
    }
  }, [open, targetContextKey, initialTaskKind, initialNote]);

  useEffect(() => {
    if (taskKind !== 'review-audit') {
      setReadOnly(false);
    }
  }, [taskKind]);

  const statusQuery = useAgentStatusQuery();
  const agentsQuery = useOpenCodeAgentsQuery();
  const runsQuery = useAgentRunsQuery(productId, screenId);
  const runDetailQuery = useAgentRunDetailQuery(expandedRunId);
  const sseConnected = useAgentSseConnected();
  const dispatchMutation = useDispatchAgentMutation();
  const replyMutation = useReplyAgentRunMutation();
  const interruptMutation = useInterruptAgentRunMutation();

  const availableAgentIds = useMemo(() => {
    const set = new Set<string>();
    for (const a of agentsQuery.data ?? []) {
      set.add(a.id);
    }
    return set;
  }, [agentsQuery.data]);

  const runs = runsQuery.data ?? [];
  const status = statusQuery.data;
  const isConnected = Boolean(status?.connected);

  const handleSelectAgent = (agent: SpecializedAgentCard) => {
    setSelectedAgentId(agent.id);
    setTaskKind(agent.defaultTask);
  };

  const handleSelectTaskPreset = (preset: TaskPreset) => {
    setTaskKind(preset.kind);
    setSelectedAgentId(preset.agentId);
  };

  const handleDispatch = () => {
    if (!productId) return;
    dispatchMutation.mutate(
      {
        agent_id: selectedAgentId,
        task_kind: taskKind,
        product_id: productId,
        screen_id: screenId,
        brief_id: initialBriefId,
        note: note.trim() || undefined,
        read_only: taskKind === 'review-audit' ? readOnly : undefined,
      },
      {
        onSuccess: (run) => {
          setExpandedRunId(run.run_id);
          setNote('');
        },
      },
    );
  };

  const handleSendReply = (runId: string) => {
    const trimmed = replyDraft.trim();
    if (!trimmed) return;
    replyMutation.mutate(
      { runId, payload: { text: trimmed } },
      {
        onSuccess: () => {
          setReplyDraft('');
        },
      },
    );
  };

  const activeDetail: AgentRunRecord | undefined =
    expandedRunId && runDetailQuery.data?.run_id === expandedRunId
      ? runDetailQuery.data
      : runs.find((r) => r.run_id === expandedRunId);

  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-[#2a2620]/30 backdrop-blur-[2px]" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-0 right-0 bottom-0 z-50 flex h-dvh w-[min(640px,96vw)] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)] outline-none"
        >
          {/* Drawer Header */}
          <div className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel-2)]/70 px-5 py-3.5">
            <div className="flex min-w-0 items-center gap-2.5">
              <div className="flex h-8 w-8 flex-none items-center justify-center rounded-[10px] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <Dialog.Title className="m-0 truncate text-[14px] font-semibold text-[var(--text)]">
                  OpenCode 专用 Agent 调度台
                </Dialog.Title>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-[var(--muted)]">
                  <span className="inline-flex items-center gap-1.5">
                    <span
                      className={`h-2 w-2 rounded-full ${
                        statusQuery.isLoading
                          ? 'animate-pulse bg-[var(--muted)]'
                          : isConnected
                            ? 'bg-[var(--success)]'
                            : 'bg-[var(--danger)]'
                      }`}
                    />
                    {statusQuery.isLoading
                      ? '检测 OpenCode 服务…'
                      : isConnected
                        ? `OpenCode 已连接${status?.version ? ` · v${status.version}` : ''}${sseConnected ? ' · SSE 实时' : ''}`
                        : 'OpenCode 未连接'}
                  </span>
                  {productTitle && (
                    <span className="truncate rounded bg-[var(--panel-3)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-2)]">
                      {productTitle}
                      {screenTitle ? ` / ${screenTitle}` : ''}
                    </span>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-none items-center gap-1.5">
              <Button
                variant="icon-ghost"
                title="刷新 OpenCode 状态与任务列表"
                aria-label="刷新"
                onClick={() => {
                  void statusQuery.refetch();
                  void runsQuery.refetch();
                }}
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${statusQuery.isFetching || runsQuery.isFetching ? 'animate-spin' : ''}`}
                />
              </Button>
              <Button variant="icon-ghost" aria-label="关闭" onClick={onClose}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Scrollable Body */}
          <div className="flex-1 space-y-5 overflow-y-auto px-5 py-4">
            {!statusQuery.isLoading && !isConnected && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3.5 py-2.5 text-[12px] text-[var(--danger)]">
                <AlertCircle className="mt-0.5 h-4 w-4 flex-none" />
                <div className="min-w-0 leading-relaxed">
                  <div className="font-medium">本机 OpenCode 服务暂未连接</div>
                  <div className="mt-0.5 opacity-85">
                    {status?.error || '请确认 `opencode service status` 处于运行状态后点击右上角刷新。'}
                  </div>
                </div>
              </div>
            )}

            {/* Section 1: Agent & Task Selector */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-[12px] font-semibold tracking-wide text-[var(--muted)] uppercase">
                  选择项目级专用 Agent
                </h3>
                {initialBriefId && (
                  <span className="rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--accent)]">
                    Brief: {initialBriefId}
                  </span>
                )}
              </div>

              {isConnected &&
                !agentsQuery.isLoading &&
                !agentsQuery.isError &&
                availableAgentIds.size === 0 && (
                  <div className="flex items-start gap-2 rounded-xl border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/35 px-3 py-2 text-[11.5px] text-[var(--tone-amber-text)]">
                    <AlertCircle className="mt-0.5 h-3.5 w-3.5 flex-none" />
                    <span>
                      OpenCode 当前返回 0 个已注册专用 Agent，请检查项目 `.opencode/agents` 配置后再派发。
                    </span>
                  </div>
                )}

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {SPECIALIZED_AGENTS.map((agent) => {
                  const selected = selectedAgentId === agent.id;
                  const hasAgentList = isConnected && !agentsQuery.isLoading && !agentsQuery.isError;
                  const registered = hasAgentList && availableAgentIds.has(agent.id);
                  const statusLabel = agentsQuery.isLoading
                    ? '检测中…'
                    : !isConnected || agentsQuery.isError
                      ? '未连接'
                      : registered
                        ? agent.role
                        : '未注册';
                  return (
                    <button
                      key={agent.id}
                      type="button"
                      onClick={() => handleSelectAgent(agent)}
                      className={`group flex cursor-pointer flex-col items-start gap-1.5 rounded-xl border p-3 text-left transition-all ${
                        selected
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)]/60 shadow-[var(--shadow-sm)]'
                          : 'border-[var(--border)] bg-[var(--panel-2)]/50 hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)]'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-semibold ${agent.accentClass}`}
                        >
                          {agent.icon}
                          {agent.label}
                        </span>
                        <span
                          className={`text-[10.5px] font-medium ${
                            hasAgentList && !registered
                              ? 'text-[var(--tone-amber-text)]'
                              : 'text-[var(--muted)]'
                          }`}
                        >
                          {statusLabel}
                        </span>
                      </div>
                      <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                        {agent.description}
                      </p>
                    </button>
                  );
                })}
              </div>

              {/* Stage task preset chips */}
              <div className="space-y-1.5">
                <div className="text-[11px] font-medium text-[var(--muted)]">任务预设</div>
                <div className="flex flex-wrap gap-1.5">
                  {TASK_PRESETS.map((preset) => {
                    const active = taskKind === preset.kind;
                    return (
                      <button
                        key={preset.kind}
                        type="button"
                        onClick={() => handleSelectTaskPreset(preset)}
                        className={`cursor-pointer rounded-lg border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                          active
                            ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                            : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Read-only audit toggle when taskKind === 'review-audit' */}
              {taskKind === 'review-audit' && (
                <label className="flex cursor-pointer items-start gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/50 px-3 py-2 text-[11.5px] text-[var(--text-2)]">
                  <input
                    type="checkbox"
                    checked={readOnly}
                    onChange={(e) => setReadOnly(e.target.checked)}
                    className="mt-0.5 h-3.5 w-3.5 cursor-pointer accent-[var(--accent)]"
                  />
                  <span className="leading-relaxed">
                    <span className="font-medium text-[var(--text)]">只读审查模式 (read_only)</span>
                    <span className="ml-1 text-[var(--muted)]">
                      仅输出评审结论与门禁检查，不写入产品数据或修改需求单状态
                    </span>
                  </span>
                </label>
              )}

              {/* Extra Instruction */}
              <div className="space-y-1.5">
                <label
                  htmlFor="agent-dispatch-note"
                  className="block text-[11px] font-medium text-[var(--muted)]"
                >
                  补充指令（可选 · 自动附带当前产品/切片上下文与已钉灵感）
                </label>
                <textarea
                  id="agent-dispatch-note"
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="例如：重点优化首屏信息层级，并生成可点击的空态/加载态原型…"
                  className="w-full resize-y rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-[12.5px] leading-relaxed text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                />
              </div>

              <div className="flex items-center justify-between gap-2 pt-0.5">
                <span className="text-[11px] text-[var(--muted)]">
                  {productId
                    ? `目标：${selectedAgentId} · ${taskKind}`
                    : '请先选择或打开一个产品项目后再派发'}
                </span>
                <Button
                  variant="primary"
                  disabled={!productId || dispatchMutation.isPending}
                  onClick={handleDispatch}
                >
                  {dispatchMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" />
                  )}
                  派发 OpenCode Agent
                </Button>
              </div>
            </section>

            <div className="h-px bg-[var(--border)]" />

            {/* Section 2: Recent Runs & Live Transcript */}
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="m-0 text-[12px] font-semibold tracking-wide text-[var(--muted)] uppercase">
                  近期 Agent 会话（{runs.length}）
                </h3>
                {runsQuery.isFetching && (
                  <span className="inline-flex items-center gap-1 text-[11px] text-[var(--muted)]">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    同步中
                  </span>
                )}
              </div>

              {runs.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] bg-[var(--panel-2)]/40 px-4 py-6 text-center text-[12px] text-[var(--muted)]">
                  当前上下文还没有 Agent 执行记录。选择一个专用 Agent 发起首次派发吧。
                </div>
              ) : (
                <div className="space-y-2">
                  {runs.map((run) => {
                    const expanded = expandedRunId === run.run_id;
                    const detail = expanded ? (activeDetail ?? run) : run;
                    const isActive = detail.status === 'running' || detail.status === 'queued';
                    const messages = detail.messages ?? [];

                    return (
                      <div
                        key={run.run_id}
                        className={`overflow-hidden rounded-xl border transition-colors ${
                          expanded
                            ? 'border-[var(--accent-border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]'
                            : 'border-[var(--border)] bg-[var(--panel-2)]/45 hover:border-[var(--border-strong)]'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => setExpandedRunId(expanded ? null : run.run_id)}
                          className="flex w-full cursor-pointer items-center justify-between gap-2 px-3.5 py-2.5 text-left"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {expanded ? (
                              <ChevronDown className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
                            ) : (
                              <ChevronRight className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
                            )}
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="truncate text-[12.5px] font-semibold text-[var(--text)]">
                                  {run.title || run.task_kind}
                                </span>
                                <span className="rounded bg-[var(--panel-3)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                                  {run.agent_id}
                                </span>
                              </div>
                              <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                                {run.latest_reply || run.prompt_preview || run.run_id}
                              </div>
                            </div>
                          </div>
                          <div className="flex flex-none flex-col items-end gap-1">
                            {renderStatusBadge(detail.status)}
                            <span className="text-[10px] text-[var(--muted)]">
                              {formatShortTime(detail.updated_at || detail.created_at)}
                            </span>
                          </div>
                        </button>

                        {expanded && (
                          <div className="space-y-3 border-t border-[var(--border)] bg-[var(--bg)]/60 px-3.5 py-3">
                            {detail.error && (
                              <div className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-soft)] px-3 py-2 text-[11.5px] text-[var(--danger)]">
                                {detail.error}
                              </div>
                            )}

                            {/* Transcript Messages */}
                            <div className="max-h-[300px] space-y-2.5 overflow-y-auto pr-1">
                              {messages.length > 0 ? (
                                messages.map((msg) => {
                                  const isUser = msg.role === 'user';
                                  return (
                                    <div
                                      key={msg.id}
                                      className={`rounded-lg border px-3 py-2 text-[12px] ${
                                        isUser
                                          ? 'border-[var(--border)] bg-[var(--panel-2)]'
                                          : 'border-[var(--border)] bg-[var(--panel)]'
                                      }`}
                                    >
                                      <div className="mb-1 flex items-center justify-between gap-2 text-[10.5px] text-[var(--muted)]">
                                        <span className="font-semibold uppercase">
                                          {isUser ? '指令' : detail.agent_id}
                                        </span>
                                        <span>{formatShortTime(msg.created_at)}</span>
                                      </div>
                                      {msg.tools && msg.tools.length > 0 && (
                                        <div className="mb-1.5 flex flex-wrap gap-1">
                                          {msg.tools.map((t, idx) => {
                                            const info = formatToolBadge(t);
                                            return (
                                              <span
                                                key={`${msg.id}-t-${idx}`}
                                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                                              >
                                                <Wrench className="h-2.5 w-2.5 text-[var(--accent)]" />
                                                {info.label}
                                              </span>
                                            );
                                          })}
                                        </div>
                                      )}
                                      {msg.text && renderSimpleMarkdown(msg.text)}
                                    </div>
                                  );
                                })
                              ) : detail.latest_reply ? (
                                <div className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-2">
                                  {renderSimpleMarkdown(detail.latest_reply)}
                                </div>
                              ) : (
                                <div className="py-3 text-center text-[11.5px] text-[var(--muted)]">
                                  {isActive ? 'Agent 正在思考并调用工具，每 2.5 秒自动刷新…' : '暂无回复记录'}
                                </div>
                              )}
                            </div>

                            {/* Follow-up Reply & Interrupt Controls */}
                            <div className="flex items-center gap-2 pt-1">
                              <input
                                type="text"
                                value={replyDraft}
                                onChange={(e) => setReplyDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter' && !e.shiftKey) {
                                    e.preventDefault();
                                    handleSendReply(run.run_id);
                                  }
                                }}
                                placeholder="继续追问或补充修正要求…"
                                className="min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[12px] text-[var(--text)] placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:outline-none"
                              />
                              <Button
                                variant="primary"
                                className="px-2.5 py-1.5 text-[12px]"
                                disabled={!replyDraft.trim() || replyMutation.isPending}
                                onClick={() => handleSendReply(run.run_id)}
                              >
                                {replyMutation.isPending ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Send className="h-3.5 w-3.5" />
                                )}
                                发送
                              </Button>
                              {isActive && (
                                <Button
                                  variant="danger"
                                  className="px-2.5 py-1.5 text-[12px]"
                                  disabled={interruptMutation.isPending}
                                  onClick={() => interruptMutation.mutate(run.run_id)}
                                >
                                  <Square className="h-3 w-3" />
                                  中断
                                </Button>
                              )}
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
