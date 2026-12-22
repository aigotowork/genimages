import { formatChangeSetOp } from '@/features/product-workbench/CollabInboxDrawer';
import { ResourcePickerDrawer } from '@/features/product-workbench/ResourcePickerDrawer';
import {
  deriveProductVerifyFromSnapshot,
  useApplyProductProposalMutation,
  useCreateProductExplorationMutation,
  useCreateProductFeedbackMutation,
  useDecideProductExplorationMutation,
  useDeleteProductExplorationMutation,
  useDeleteProductFeedbackMutation,
  usePatchProductMetaMutation,
  useProductVerifyQuery,
  usePromoteProductFeedbackMutation,
  useRejectProductProposalMutation,
  useUpdateProductExplorationMutation,
  useUpdateProductFeedbackMutation,
  useUpdateProductIterationMutation,
} from '@/shared/api/queries';
import type {
  ChangeSetOp,
  ExplorationOption,
  ExplorationTopic,
  ExplorationTopicStatus,
  FeedbackSeverity,
  FeedbackSource,
  FeedbackStatus,
  ProductProjectSnapshot,
  RepresentationKind,
  ResourceCatalogItem,
  ResourceRef,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import { safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import {
  AlertCircle,
  AlertTriangle,
  ArrowUpRight,
  Check,
  CheckCircle2,
  ExternalLink,
  GitCompare,
  GitPullRequest,
  Globe,
  ImagePlus,
  Layers,
  Lightbulb,
  MessageSquarePlus,
  Palette,
  Play,
  Plus,
  Save,
  Scale,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export type StreamSection = 'explore' | 'live';

export interface EvolutionVerifySpaceProps {
  project: ProductProjectSnapshot;
  initialSection?: StreamSection;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
  onJumpToTarget: (targetRef: string, fallbackStage?: string) => void;
  onOpenLint: () => void;
}

const TOPIC_STATUS_META: Record<ExplorationTopicStatus, { label: string; cls: string }> = {
  exploring: { label: '探索中', cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]' },
  decided: { label: '已拍板', cls: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]' },
  parked: { label: '搁置', cls: 'bg-[var(--panel-2)] text-[var(--muted)]' },
};

const STATUS_OPTIONS: Array<{ value: FeedbackStatus; label: string }> = [
  { value: 'new', label: '新录入 new' },
  { value: 'triaged', label: '已分诊 triaged' },
  { value: 'exploring', label: '探索中 exploring' },
  { value: 'planned', label: '已排期 planned' },
  { value: 'resolved', label: '已修复 resolved' },
  { value: 'verified', label: '已验闭 verified' },
  { value: 'wontfix', label: '不处理 wontfix' },
];

const SEVERITY_CLS: Record<FeedbackSeverity, string> = {
  p0: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  p1: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  p2: 'bg-[var(--panel-2)] text-[var(--text-2)]',
  insight: 'bg-[var(--accent-soft)] text-[var(--accent)]',
};

function parseLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

export function EvolutionVerifySpace({
  project,
  initialSection,
  onOpenScreen,
  onJumpToTarget,
  onOpenLint,
}: EvolutionVerifySpaceProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const updateIteration = useUpdateProductIterationMutation();
  const applyProposal = useApplyProductProposalMutation();
  const rejectProposal = useRejectProductProposalMutation();
  const createExploration = useCreateProductExplorationMutation();
  const updateExploration = useUpdateProductExplorationMutation();
  const deleteExploration = useDeleteProductExplorationMutation();
  const decideExploration = useDecideProductExplorationMutation();
  const patchMeta = usePatchProductMetaMutation();
  const createFeedback = useCreateProductFeedbackMutation();
  const updateFeedback = useUpdateProductFeedbackMutation();
  const deleteFeedback = useDeleteProductFeedbackMutation();
  const promoteFeedback = usePromoteProductFeedbackMutation();
  const verifyQuery = useProductVerifyQuery(project.id);

  const [section, setSection] = useState<StreamSection>(initialSection ?? 'explore');
  const [liveUrlInput, setLiveUrlInput] = useState(project.live_base_url);
  const [selectedLiveScreenId, setSelectedLiveScreenId] = useState(project.flow.nodes[0]?.screen_id ?? '');

  // Exploration forms
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicProblem, setTopicProblem] = useState('');
  const [optATitle, setOptATitle] = useState('');
  const [optASummary, setOptASummary] = useState('');
  const [optBTitle, setOptBTitle] = useState('');
  const [optBSummary, setOptBSummary] = useState('');
  const [addingOptionTopicId, setAddingOptionTopicId] = useState<string | null>(null);
  const [newOptTitle, setNewOptTitle] = useState('');
  const [newOptSummary, setNewOptSummary] = useState('');
  const [newOptPros, setNewOptPros] = useState('');
  const [newOptCons, setNewOptCons] = useState('');
  const [pendingDecide, setPendingDecide] = useState<{ topicId: string; optionId: string } | null>(null);
  const [decideRationale, setDecideRationale] = useState('');
  const [decidePromoteScreenId, setDecidePromoteScreenId] = useState('');
  const [attachPickerTarget, setAttachPickerTarget] = useState<{ topicId: string; optionId: string } | null>(
    null,
  );

  // Feedback pool state
  const [fbStatusFilter, setFbStatusFilter] = useState<'all' | 'open' | FeedbackStatus>('all');
  const [fbSevFilter, setFbSevFilter] = useState<'all' | FeedbackSeverity>('all');
  const [showNewFb, setShowNewFb] = useState(false);
  const [fbTitle, setFbTitle] = useState('');
  const [fbBody, setFbBody] = useState('');
  const [fbSeverity, setFbSeverity] = useState<FeedbackSeverity>('p1');
  const [fbSource, setFbSource] = useState<FeedbackSource>('human-review');
  const [fbTargetRef, setFbTargetRef] = useState('');

  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);

  useEffect(() => {
    setLiveUrlInput(project.live_base_url);
    setSelectedLiveScreenId(project.flow.nodes[0]?.screen_id ?? '');
  }, [project.live_base_url, project.flow.nodes]);

  const verify = useMemo(
    () => verifyQuery.data ?? deriveProductVerifyFromSnapshot(project),
    [verifyQuery.data, project],
  );

  const isColdStart =
    project.flow.nodes.length <= 1 &&
    (project.feature_space?.features.length ?? 0) === 0 &&
    (project.architecture?.entities.length ?? 0) === 0;

  const iterations = project.iterations ?? [];
  const topics = project.feature_space?.topics ?? [];
  const feedbacks = useMemo(() => project.feedbacks ?? [], [project.feedbacks]);
  const pendingProposals = useMemo(
    () => (project.collab?.proposals ?? []).filter((p) => p.status === 'pending'),
    [project.collab?.proposals],
  );
  const openTopicsCount = topics.filter((t) => t.status === 'exploring').length;
  const openFeedbacksCount = feedbacks.filter(
    (f) => !['resolved', 'verified', 'wontfix'].includes(f.status),
  ).length;

  const filteredFeedbacks = useMemo(() => {
    return feedbacks.filter((fb) => {
      if (fbStatusFilter === 'open') {
        if (['resolved', 'verified', 'wontfix'].includes(fb.status)) return false;
      } else if (fbStatusFilter !== 'all' && fb.status !== fbStatusFilter) {
        return false;
      }
      if (fbSevFilter !== 'all' && fb.severity !== fbSevFilter) return false;
      return true;
    });
  }, [feedbacks, fbStatusFilter, fbSevFilter]);

  const activeLiveNode =
    project.flow.nodes.find((n) => n.screen_id === selectedLiveScreenId) ?? project.flow.nodes[0] ?? null;
  const externalLiveHref = safeHref(activeLiveNode?.live_url || project.live_base_url);

  const audit = project.audit_summary;
  const latestProbe = audit?.latest_probe ?? null;
  const stress = latestProbe?.stress_summary ?? null;
  const visualDiffs = audit?.visual_diffs ?? [];
  const boundaryViolations =
    (stress?.long_text_overflows ?? 0) +
    (stress?.large_list_overflows ?? 0) +
    (stress?.reduced_motion_violations ?? 0);

  const handleSwitchIteration = async (iterationId: string) => {
    if (iterationId === project.active_iteration_id) return;
    try {
      await updateIteration.mutateAsync({
        projectId: project.id,
        iterationId,
        payload: { set_active: true },
      });
      showToast('已切换当前激活迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换迭代失败');
    }
  };

  const handleApplyProposal = async (proposalId: string) => {
    try {
      await applyProposal.mutateAsync({ projectId: project.id, proposalId });
      showToast('已采纳并应用 ChangeSet 提案');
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
    const starterOptions: Array<Partial<ExplorationOption> & { title: string }> = [];
    if (optATitle.trim()) {
      starterOptions.push({ option_id: 'opt-a', title: optATitle.trim(), summary: optASummary.trim() });
    }
    if (optBTitle.trim()) {
      starterOptions.push({ option_id: 'opt-b', title: optBTitle.trim(), summary: optBSummary.trim() });
    }
    try {
      await createExploration.mutateAsync({
        projectId: project.id,
        payload: {
          title: topicTitle.trim(),
          problem_md: topicProblem.trim(),
          iteration_id: project.active_iteration_id || undefined,
          options: starterOptions,
        },
      });
      setTopicTitle('');
      setTopicProblem('');
      setOptATitle('');
      setOptASummary('');
      setOptBTitle('');
      setOptBSummary('');
      setShowNewTopic(false);
      showToast('已发起探索议题');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发起探索失败');
    }
  };

  const handleAddOption = async (topic: ExplorationTopic) => {
    if (!newOptTitle.trim()) {
      showToast('请填写候选方案名称');
      return;
    }
    const nextOption: ExplorationOption = {
      option_id: `opt-${Date.now().toString(36)}`,
      title: newOptTitle.trim(),
      summary: newOptSummary.trim(),
      pros: parseLines(newOptPros),
      cons: parseLines(newOptCons),
      rationale_md: '',
      attachments: [],
    };
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: [...topic.options, nextOption] },
      });
      setAddingOptionTopicId(null);
      setNewOptTitle('');
      setNewOptSummary('');
      setNewOptPros('');
      setNewOptCons('');
      showToast('已添加候选方案');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加方案失败');
    }
  };

  const inferDefaultPromoteScreen = (topic: ExplorationTopic): string => {
    const screenIds = new Set(project.flow.nodes.map((n) => n.screen_id));
    for (const ref of topic.affected_refs ?? []) {
      if (ref.startsWith('screen:')) {
        const sid = ref.slice('screen:'.length).trim();
        if (screenIds.has(sid)) return sid;
      }
    }
    return '';
  };

  const handleAttachResource = async (item: ResourceCatalogItem) => {
    if (!attachPickerTarget) return;
    const topic = topics.find((t) => t.topic_id === attachPickerTarget.topicId);
    if (!topic) return;
    const validKinds: RepresentationKind[] = [
      'spec',
      'wireframe',
      'visual_comp',
      'live_component',
      'external_ref',
      'audit_report',
    ];
    const kind: RepresentationKind = validKinds.includes(item.kind as RepresentationKind)
      ? (item.kind as RepresentationKind)
      : 'external_ref';
    const nextRef: ResourceRef = {
      resource_id: item.resource_id,
      provider: item.provider,
      kind,
      role: 'option_comp',
      uri: item.image_url || item.url,
      title: item.title,
    };
    const nextOptions = topic.options.map((opt) => {
      if (opt.option_id !== attachPickerTarget.optionId) return opt;
      const deduped = (opt.attachments ?? []).filter((a) => a.resource_id !== nextRef.resource_id);
      return { ...opt, attachments: [...deduped, nextRef] };
    });
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: nextOptions },
      });
      setAttachPickerTarget(null);
      showToast(`已贴入视觉参考：${item.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '贴入参考失败');
    }
  };

  const handleRemoveAttachment = async (topic: ExplorationTopic, optionId: string, resourceId: string) => {
    const nextOptions = topic.options.map((opt) =>
      opt.option_id === optionId
        ? { ...opt, attachments: (opt.attachments ?? []).filter((a) => a.resource_id !== resourceId) }
        : opt,
    );
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: nextOptions },
      });
      showToast('已移除方案附图');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除附图失败');
    }
  };

  const handleDecide = async (
    topicId: string,
    optionId: string,
    rationaleMd?: string,
    promoteToScreenId?: string,
  ) => {
    try {
      await decideExploration.mutateAsync({
        projectId: project.id,
        topicId,
        payload: {
          option_id: optionId,
          rationale_md: rationaleMd?.trim() || undefined,
          promote_to_screen_id: promoteToScreenId?.trim() || undefined,
          actor_name: '设计师',
        },
      });
      setPendingDecide(null);
      setDecideRationale('');
      setDecidePromoteScreenId('');
      showToast(
        promoteToScreenId?.trim()
          ? `已拍板采纳方案，沉淀 ADR 并晋升至页面 ${promoteToScreenId}`
          : '已拍板采纳方案并沉淀 ADR',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '拍板失败');
    }
  };

  const handleDeleteTopic = async (topicId: string) => {
    try {
      await deleteExploration.mutateAsync({ projectId: project.id, topicId });
      showToast('已删除探索议题');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleSaveLiveUrl = async () => {
    try {
      await patchMeta.mutateAsync({
        projectId: project.id,
        payload: { live_base_url: liveUrlInput.trim() },
      });
      showToast('已更新活体原型基地址');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleCreateFeedback = async () => {
    if (!fbTitle.trim()) {
      showToast('请填写反馈标题');
      return;
    }
    const defaultTarget = activeLiveNode ? `screen:${activeLiveNode.screen_id}` : 'concept';
    try {
      await createFeedback.mutateAsync({
        projectId: project.id,
        payload: {
          title: fbTitle.trim(),
          body_md: fbBody.trim(),
          severity: fbSeverity,
          source: fbSource,
          target_ref: fbTargetRef.trim() || defaultTarget,
          iteration_id: project.active_iteration_id || undefined,
        },
      });
      setFbTitle('');
      setFbBody('');
      setShowNewFb(false);
      showToast('已记录反馈');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '记录反馈失败');
    }
  };

  const handleStatusChange = async (feedbackId: string, status: FeedbackStatus) => {
    try {
      await updateFeedback.mutateAsync({
        projectId: project.id,
        feedbackId,
        payload: { status },
      });
      showToast('已更新反馈状态');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新状态失败');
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
        target === 'topic' ? `已转为探索议题 (${res.created_ref})` : `已转为迭代功能 (${res.created_ref})`,
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '转化失败');
    }
  };

  const handleDeleteFeedback = async (feedbackId: string) => {
    try {
      await deleteFeedback.mutateAsync({ projectId: project.id, feedbackId });
      showToast('已删除反馈');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const gateMeta = isColdStart
    ? {
        label: '待起步',
        cls: 'bg-[var(--panel-2)] text-[var(--muted)]',
        icon: ShieldCheck,
      }
    : verify.gate_status === 'blocked'
      ? {
          label: `${verify.blockers.length} 项阻断`,
          cls: 'bg-[var(--danger-soft)] text-[var(--danger)]',
          icon: AlertCircle,
        }
      : verify.gate_status === 'needs_attention'
        ? {
            label: `${verify.warnings.length} 项待关注`,
            cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
            icon: AlertTriangle,
          }
        : {
            label: '门禁已就绪',
            cls: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
            icon: CheckCircle2,
          };
  const GateIcon = gateMeta.icon;

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-5 px-4 py-5 sm:px-7">
      {/* 1. Release Gate Bar (Structural + Visual + Runtime) */}
      <section
        aria-label="统一验证门禁"
        className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)] sm:px-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-[11px] font-semibold ${gateMeta.cls}`}
            >
              <GateIcon className="h-3.5 w-3.5" />
              {gateMeta.label}
            </span>
            <h2 className="m-0 text-[14px] font-semibold tracking-tight text-[var(--text)]">
              三合一验闭门禁
            </h2>
            <span className="hidden text-[11.5px] text-[var(--muted)] sm:inline">
              结构一致性 · 视觉基准就绪度 · 实机运行态探针
            </span>
          </div>

          <button
            type="button"
            onClick={onOpenLint}
            className="inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
          >
            完整体检报告
            <ArrowUpRight className="h-3.5 w-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
          {/* Structural Lint */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">结构一致性</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {isColdStart
                    ? '尚未进入校验'
                    : verify.structural.error_count > 0
                      ? `${verify.structural.error_count} 错误 · ${verify.structural.warning_count} 警告`
                      : verify.structural.warning_count > 0
                        ? `0 错误 · ${verify.structural.warning_count} 警告`
                        : '跨层图谱 0 冲突'}
                </div>
              </div>
            </div>
            {!isColdStart && (
              <span className="font-mono text-sm font-bold text-[var(--text)] tabular-nums">
                {verify.structural.score}
              </span>
            )}
          </div>

          {/* Visual Readiness */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Palette className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">视觉基准就绪度</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {verify.visual.total_slots > 0
                    ? `${verify.visual.adopted_slots}/${verify.visual.total_slots} 画板已采纳`
                    : '尚未绑定 4K 画板'}
                </div>
              </div>
            </div>
            {verify.visual.total_slots > 0 && (
              <span className="font-mono text-sm font-bold text-[var(--text)] tabular-nums">
                {verify.visual.readiness_pct}%
              </span>
            )}
          </div>

          {/* Runtime Probe Health */}
          <div className="flex items-center justify-between rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/70 px-3.5 py-2.5">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-[var(--accent)]" />
              <div>
                <div className="text-[11px] font-medium text-[var(--muted)]">实机运行态探针</div>
                <div className="text-[12.5px] font-semibold text-[var(--text)]">
                  {verify.runtime.audited_screens > 0
                    ? `${verify.runtime.audited_screens}/${verify.runtime.total_screens} 屏已测 · ${verify.runtime.hard_defect_count} 硬缺陷`
                    : verify.runtime.live_base_url
                      ? '已连活体 · 待采集探针'
                      : '尚未挂载活体地址'}
                </div>
              </div>
            </div>
            {verify.runtime.audited_screens > 0 && (
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10.5px] font-semibold tabular-nums ${
                  verify.runtime.hard_defect_count > 0
                    ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                    : 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                }`}
              >
                {verify.runtime.hard_defect_count === 0 ? 'PASS' : 'BLOCK'}
              </span>
            )}
          </div>
        </div>

        {/* Top Blockers Quick Strip */}
        {verify.blockers.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)]/60 pt-2.5">
            <span className="font-mono text-[10.5px] font-semibold text-[var(--danger)] uppercase">
              阻断项：
            </span>
            {verify.blockers.slice(0, 3).map((b, idx) => (
              <button
                key={`${b.code}-${b.target_ref}-${idx}`}
                type="button"
                onClick={() => onJumpToTarget(b.target_ref)}
                className="inline-flex cursor-pointer items-center gap-1 rounded-full border border-[var(--danger)]/35 bg-[var(--danger-soft)]/40 px-2.5 py-0.5 text-[11px] font-medium text-[var(--danger)] hover:border-[var(--danger)]"
              >
                <span>{b.message}</span>
                <ArrowUpRight className="h-3 w-3" />
              </button>
            ))}
          </div>
        )}
      </section>

      {/* 2. Pending ChangeSet Proposals */}
      {pendingProposals.length > 0 && (
        <section
          aria-label="待审 ChangeSet 提案"
          className="flex flex-col gap-3 rounded-2xl border border-[var(--accent)]/35 bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)] sm:px-5"
        >
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <GitPullRequest className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="m-0 text-[14px] font-semibold text-[var(--text)]">
                待审 ChangeSet 提案 ({pendingProposals.length})
              </h3>
            </div>
            <span className="text-[11px] text-[var(--muted)]">原子化变更，采纳后自动刷新图谱</span>
          </div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {pendingProposals.map((prop) => {
              const isChangeSet = prop.patch_type === 'changeset' && Array.isArray(prop.patch_payload?.ops);
              return (
                <article
                  key={prop.proposal_id}
                  className="flex flex-col justify-between gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5"
                >
                  <div className="flex flex-col gap-2">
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
                    {isChangeSet && (
                      <ul className="m-0 flex list-none flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-[11px]">
                        {(prop.patch_payload.ops as ChangeSetOp[]).slice(0, 4).map((op, idx) => {
                          const { badge, detail } = formatChangeSetOp(op);
                          return (
                            <li key={`${prop.proposal_id}-${idx}`} className="flex items-center gap-1.5">
                              <span className="flex-none rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] font-semibold text-[var(--accent)]">
                                {badge}
                              </span>
                              <span className="min-w-0 truncate text-[var(--text-2)]">{detail}</span>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                  <div className="flex items-center justify-end gap-1.5 pt-1">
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
          </div>
        </section>
      )}

      {/* 3. Section Switcher + Iteration Pills */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <fieldset
          aria-label="演进与验闭分区"
          className="m-0 inline-flex rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={section === 'explore'}
            onClick={() => setSection('explore')}
            className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium transition-colors ${
              section === 'explore'
                ? 'bg-[var(--panel)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Lightbulb className="h-3.5 w-3.5" />
            视觉 A/B 探索对比
            {openTopicsCount > 0 && (
              <span className="rounded-full bg-[var(--tone-amber-bg)] px-1.5 font-mono text-[10px] text-[var(--tone-amber-text)] tabular-nums">
                {openTopicsCount}
              </span>
            )}
          </button>
          <button
            type="button"
            aria-pressed={section === 'live'}
            onClick={() => setSection('live')}
            className={`inline-flex min-h-8.5 cursor-pointer items-center gap-1.5 rounded-[10px] px-3.5 text-[12.5px] font-medium transition-colors ${
              section === 'live'
                ? 'bg-[var(--panel)] font-semibold text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <MessageSquarePlus className="h-3.5 w-3.5" />
            统一反馈池与实机验闭
            {openFeedbacksCount > 0 && (
              <span className="rounded-full bg-[var(--accent-soft)] px-1.5 font-mono text-[10px] text-[var(--accent)] tabular-nums">
                {openFeedbacksCount}
              </span>
            )}
          </button>
        </fieldset>

        {iterations.length > 0 && (
          <div className="flex items-center gap-1.5 overflow-x-auto">
            <Layers className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
            {iterations.map((it) => {
              const isActive = it.iteration_id === project.active_iteration_id;
              return (
                <button
                  key={it.iteration_id}
                  type="button"
                  disabled={updateIteration.isPending}
                  onClick={() => void handleSwitchIteration(it.iteration_id)}
                  title={it.goal_md || it.title}
                  className={`inline-flex min-h-7.5 flex-none cursor-pointer items-center gap-1.5 rounded-full border px-2.5 text-[11.5px] font-medium transition-colors ${
                    isActive
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>{it.title}</span>
                  <span className="font-mono text-[9.5px] uppercase opacity-75">{it.status}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* 4. Active Section Content (Zero Feature-Matrix Duplication, Zero Live-Iframe Duplication) */}
      {section === 'explore' ? (
        <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Lightbulb className="h-4 w-4 text-[var(--accent)]" />
              <h3 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                视觉 A/B 探索对比 ({topics.length})
              </h3>
            </div>
            <Button
              variant="primary"
              onClick={() => setShowNewTopic((v) => !v)}
              className="min-h-8 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" />
              发起探索议题
            </Button>
          </div>

          {showNewTopic && (
            <div className="flex flex-col gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-4">
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  探索议题标题
                  <input
                    aria-label="探索议题标题"
                    value={topicTitle}
                    onChange={(e) => setTopicTitle(e.target.value)}
                    placeholder="如：移动端创作向导采用顶部胶片条还是底部抽屉？"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  待解问题与约束
                  <input
                    aria-label="待解问题"
                    value={topicProblem}
                    onChange={(e) => setTopicProblem(e.target.value)}
                    placeholder="简述用户场景、核心权衡点或限制条件"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
              </div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3">
                  <span className="font-mono text-[10.5px] font-semibold text-[var(--muted)]">方案 A</span>
                  <input
                    aria-label="方案 A 标题"
                    value={optATitle}
                    onChange={(e) => setOptATitle(e.target.value)}
                    placeholder="方案名称"
                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    aria-label="方案 A 概要"
                    value={optASummary}
                    onChange={(e) => setOptASummary(e.target.value)}
                    placeholder="一句话概括核心体验"
                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
                <div className="flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3">
                  <span className="font-mono text-[10.5px] font-semibold text-[var(--muted)]">方案 B</span>
                  <input
                    aria-label="方案 B 标题"
                    value={optBTitle}
                    onChange={(e) => setOptBTitle(e.target.value)}
                    placeholder="方案名称"
                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    aria-label="方案 B 概要"
                    value={optBSummary}
                    onChange={(e) => setOptBSummary(e.target.value)}
                    placeholder="一句话概括核心体验"
                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </div>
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

          {topics.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-[var(--border)] py-10 text-center">
              <GitCompare className="h-5 w-5 text-[var(--muted)]" />
              <p className="m-0 text-xs text-[var(--muted)]">
                还没有方案探索议题。遇到关键交互取舍时，在此并排对比视觉方案并拍板沉淀为 ADR。
              </p>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              {topics.map((topic) => {
                const st = TOPIC_STATUS_META[topic.status] ?? TOPIC_STATUS_META.exploring;
                const isAddingOpt = addingOptionTopicId === topic.topic_id;
                return (
                  <article
                    key={topic.topic_id}
                    className="flex flex-col gap-3.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4"
                  >
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${st.cls}`}>
                            {st.label}
                          </span>
                          <h4 className="m-0 text-[14px] font-semibold text-[var(--text)]">{topic.title}</h4>
                          {topic.decision_id && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] font-medium text-[var(--tone-emerald-text)]">
                              <Scale className="h-3 w-3" />
                              {topic.decision_id}
                            </span>
                          )}
                        </div>
                        {topic.problem_md && (
                          <p className="m-0 text-[12.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-2)]">
                            {renderInlineMarkdown(topic.problem_md)}
                          </p>
                        )}
                      </div>
                      <div className="flex flex-none items-center gap-1.5 self-end sm:self-auto">
                        <Button
                          variant="ghost"
                          onClick={() => setAddingOptionTopicId(isAddingOpt ? null : topic.topic_id)}
                          className="min-h-7.5 px-2.5 text-[11.5px]"
                        >
                          <Plus className="h-3 w-3" />
                          添加方案
                        </Button>
                        <button
                          type="button"
                          aria-label={`删除议题 ${topic.title}`}
                          onClick={() => void handleDeleteTopic(topic.topic_id)}
                          className="flex h-7.5 w-7.5 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    {isAddingOpt && (
                      <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--panel)] p-3.5">
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <input
                            aria-label="新方案标题"
                            value={newOptTitle}
                            onChange={(e) => setNewOptTitle(e.target.value)}
                            placeholder="方案名称"
                            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                          />
                          <input
                            aria-label="新方案摘要"
                            value={newOptSummary}
                            onChange={(e) => setNewOptSummary(e.target.value)}
                            placeholder="一句话摘要"
                            className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                        <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                          <textarea
                            aria-label="方案优势"
                            rows={2}
                            value={newOptPros}
                            onChange={(e) => setNewOptPros(e.target.value)}
                            placeholder="优势（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                          />
                          <textarea
                            aria-label="方案劣势"
                            rows={2}
                            value={newOptCons}
                            onChange={(e) => setNewOptCons(e.target.value)}
                            placeholder="权衡 / 风险（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--bg)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                          />
                        </div>
                        <div className="flex justify-end gap-2">
                          <Button
                            variant="ghost"
                            onClick={() => setAddingOptionTopicId(null)}
                            className="min-h-7.5 px-2.5 text-xs"
                          >
                            取消
                          </Button>
                          <Button
                            variant="primary"
                            disabled={updateExploration.isPending}
                            onClick={() => void handleAddOption(topic)}
                            className="min-h-7.5 px-3 text-xs"
                          >
                            保存方案
                          </Button>
                        </div>
                      </div>
                    )}

                    {topic.options.length > 0 && (
                      <div
                        className={`grid grid-cols-1 gap-3 md:grid-cols-2 ${
                          topic.options.length >= 3 ? 'xl:grid-cols-3' : ''
                        }`}
                      >
                        {topic.options.map((opt) => {
                          const isChosen = topic.chosen_option_id === opt.option_id;
                          const isTopicDecided =
                            topic.status === 'decided' && Boolean(topic.chosen_option_id);
                          const isConfirming =
                            pendingDecide?.topicId === topic.topic_id &&
                            pendingDecide?.optionId === opt.option_id;
                          return (
                            <div
                              key={opt.option_id}
                              className={`flex flex-col justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                                isChosen
                                  ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/15'
                                  : 'border-[var(--border)] bg-[var(--panel)]'
                              }`}
                            >
                              <div className="flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[13px] font-semibold text-[var(--text)]">
                                    {opt.title}
                                  </span>
                                  {isChosen ? (
                                    <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 text-[10px] font-semibold text-[var(--tone-emerald-text)]">
                                      <CheckCircle2 className="h-3 w-3" />
                                      已采纳
                                    </span>
                                  ) : isTopicDecided ? (
                                    <span className="flex-none rounded-full bg-[var(--panel-2)] px-2 py-0.5 text-[10px] font-medium text-[var(--muted)]">
                                      未采纳
                                    </span>
                                  ) : null}
                                </div>
                                {opt.summary && (
                                  <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                                    {renderInlineMarkdown(opt.summary)}
                                  </p>
                                )}
                                {opt.attachments && opt.attachments.length > 0 && (
                                  <div className="grid grid-cols-1 gap-2 pt-0.5 sm:grid-cols-2">
                                    {opt.attachments.map((att) => {
                                      const imgSrc = safeImageUrl(att.uri ?? '');
                                      return imgSrc ? (
                                        <div
                                          key={att.resource_id}
                                          className="group/att relative aspect-[16/10] overflow-hidden rounded-lg border border-[var(--border)] bg-[#161513]"
                                        >
                                          <SmartImage
                                            src={imgSrc}
                                            alt={att.title || att.resource_id}
                                            className="h-full w-full object-contain"
                                          />
                                          <button
                                            type="button"
                                            aria-label={`移除附图 ${att.title || att.resource_id}`}
                                            onClick={() =>
                                              void handleRemoveAttachment(
                                                topic,
                                                opt.option_id,
                                                att.resource_id,
                                              )
                                            }
                                            className="absolute top-1.5 right-1.5 flex h-5 w-5 cursor-pointer items-center justify-center rounded-md bg-black/70 text-white/85 opacity-0 transition-opacity hover:bg-[var(--danger)] group-hover/att:opacity-100"
                                          >
                                            <X className="h-3 w-3" />
                                          </button>
                                        </div>
                                      ) : (
                                        <span
                                          key={att.resource_id}
                                          className="inline-flex items-center justify-between gap-1 rounded bg-[var(--panel-2)] px-2 py-1 font-mono text-[10px] text-[var(--text-2)]"
                                        >
                                          <span className="truncate">{att.title || att.resource_id}</span>
                                          <button
                                            type="button"
                                            aria-label={`移除附件 ${att.title || att.resource_id}`}
                                            onClick={() =>
                                              void handleRemoveAttachment(
                                                topic,
                                                opt.option_id,
                                                att.resource_id,
                                              )
                                            }
                                            className="cursor-pointer text-[var(--muted)] hover:text-[var(--danger)]"
                                          >
                                            <X className="h-2.5 w-2.5" />
                                          </button>
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                                <div className="flex items-center">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setAttachPickerTarget({
                                        topicId: topic.topic_id,
                                        optionId: opt.option_id,
                                      })
                                    }
                                    className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-dashed border-[var(--border)] px-2 py-1 text-[10.5px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    <ImagePlus className="h-3 w-3" />+ 贴入参考/视觉图
                                  </button>
                                </div>
                                {opt.pros.length > 0 && (
                                  <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[11.5px] text-[var(--tone-emerald-text)]">
                                    {opt.pros.map((p) => (
                                      <li key={p}>+ {renderInlineMarkdown(p)}</li>
                                    ))}
                                  </ul>
                                )}
                                {opt.cons.length > 0 && (
                                  <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[11.5px] text-[var(--muted)]">
                                    {opt.cons.map((c) => (
                                      <li key={c}>− {renderInlineMarkdown(c)}</li>
                                    ))}
                                  </ul>
                                )}
                              </div>

                              {!isChosen &&
                                (isConfirming ? (
                                  <div className="flex flex-col gap-2 rounded-lg border border-[var(--accent)]/40 bg-[var(--bg)] p-2.5">
                                    <input
                                      aria-label="拍板理由"
                                      value={decideRationale}
                                      onChange={(e) => setDecideRationale(e.target.value)}
                                      placeholder="拍板理由（可选，自动写入 ADR）"
                                      className="h-8 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                    />
                                    {project.flow.nodes.length > 0 && (
                                      <select
                                        aria-label="晋升至目标页面"
                                        value={decidePromoteScreenId}
                                        onChange={(e) => setDecidePromoteScreenId(e.target.value)}
                                        className="h-8 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                      >
                                        <option value="">仅沉淀 ADR（不晋升附图）</option>
                                        {project.flow.nodes.map((n) => (
                                          <option key={n.screen_id} value={n.screen_id}>
                                            晋升至页面：{n.title} ({n.screen_id})
                                          </option>
                                        ))}
                                      </select>
                                    )}
                                    <div className="flex items-center justify-end gap-1.5">
                                      <Button
                                        variant="ghost"
                                        onClick={() => {
                                          setPendingDecide(null);
                                          setDecideRationale('');
                                          setDecidePromoteScreenId('');
                                        }}
                                        className="min-h-7 px-2 text-[11px]"
                                      >
                                        取消
                                      </Button>
                                      <Button
                                        variant="primary"
                                        disabled={decideExploration.isPending}
                                        onClick={() =>
                                          void handleDecide(
                                            topic.topic_id,
                                            opt.option_id,
                                            decideRationale,
                                            decidePromoteScreenId,
                                          )
                                        }
                                        className="min-h-7 px-2.5 text-[11px]"
                                      >
                                        <Check className="h-3 w-3" />
                                        确认拍板
                                      </Button>
                                    </div>
                                  </div>
                                ) : isTopicDecided ? (
                                  <div className="flex items-center justify-between border-t border-[var(--border)]/60 pt-2 text-[11px]">
                                    <span className="text-[var(--muted)]">未采纳</span>
                                    <button
                                      type="button"
                                      disabled={decideExploration.isPending}
                                      onClick={() => {
                                        setPendingDecide({
                                          topicId: topic.topic_id,
                                          optionId: opt.option_id,
                                        });
                                        setDecideRationale('');
                                        setDecidePromoteScreenId(inferDefaultPromoteScreen(topic));
                                      }}
                                      className="min-h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:bg-[var(--panel-2)] hover:text-[var(--accent)]"
                                    >
                                      改选此方案
                                    </button>
                                  </div>
                                ) : (
                                  <Button
                                    variant="ghost"
                                    disabled={decideExploration.isPending}
                                    onClick={() => {
                                      setPendingDecide({ topicId: topic.topic_id, optionId: opt.option_id });
                                      setDecideRationale('');
                                      setDecidePromoteScreenId(inferDefaultPromoteScreen(topic));
                                    }}
                                    className="min-h-8 w-full justify-center border border-[var(--border)] text-[11.5px] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                  >
                                    <Check className="h-3.5 w-3.5" />
                                    拍板采纳此方案
                                  </Button>
                                ))}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </article>
                );
              })}
            </div>
          )}
        </section>
      ) : (
        <div className="flex flex-col gap-5">
          {/* Crisp 1-Click Live Prototype Launcher (Replaces Duplicated Full-Page Live iframe) */}
          <section
            aria-label="活体原型快捷入口"
            className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-sm)]"
          >
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              <Globe className="h-4 w-4 flex-none text-[var(--accent)]" />
              <input
                aria-label="运行态活体原型基地址"
                value={liveUrlInput}
                onChange={(e) => setLiveUrlInput(e.target.value)}
                placeholder="输入运行态地址（如 http://192.168.10.10:8780）"
                className="h-8.5 min-w-[200px] max-w-[320px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 font-mono text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <Button
                variant="ghost"
                disabled={patchMeta.isPending || liveUrlInput.trim() === project.live_base_url}
                onClick={() => void handleSaveLiveUrl()}
                className="min-h-8 px-2.5 text-xs"
              >
                <Save className="h-3.5 w-3.5" />
                保存
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {project.flow.nodes.length > 0 && (
                <select
                  aria-label="选择要预览的页面"
                  value={activeLiveNode?.screen_id ?? ''}
                  onChange={(e) => setSelectedLiveScreenId(e.target.value)}
                  className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)]"
                >
                  {project.flow.nodes.map((n) => (
                    <option key={n.screen_id} value={n.screen_id}>
                      {n.title} ({n.route})
                    </option>
                  ))}
                </select>
              )}
              {activeLiveNode && (
                <Button
                  variant="primary"
                  onClick={() => onOpenScreen(activeLiveNode.screen_id, 'live')}
                  className="min-h-8 px-3 text-xs"
                >
                  <Play className="h-3.5 w-3.5" />
                  在聚焦台打开活体 Live
                </Button>
              )}
              {externalLiveHref && (
                <a
                  href={externalLiveHref}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  新窗口
                </a>
              )}
            </div>
          </section>

          {/* Main Split: 7 cols Unified Feedback Pool + 5 cols Probe & Visual Diff Health */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            {/* Unified Feedback Pool */}
            <section className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <MessageSquarePlus className="h-4 w-4 text-[var(--accent)]" />
                  <h3 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">
                    统一反馈池 ({filteredFeedbacks.length})
                  </h3>
                  <select
                    aria-label="按状态筛选反馈"
                    value={fbStatusFilter}
                    onChange={(e) => setFbStatusFilter(e.target.value as 'all' | 'open' | FeedbackStatus)}
                    className="h-7.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--text)]"
                  >
                    <option value="all">全部状态</option>
                    <option value="open">未关闭</option>
                    {STATUS_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <select
                    aria-label="按严重度筛选反馈"
                    value={fbSevFilter}
                    onChange={(e) => setFbSevFilter(e.target.value as 'all' | FeedbackSeverity)}
                    className="h-7.5 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11px] text-[var(--text)]"
                  >
                    <option value="all">全部级别</option>
                    <option value="p0">P0</option>
                    <option value="p1">P1</option>
                    <option value="p2">P2</option>
                    <option value="insight">Insight</option>
                  </select>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setShowNewFb((v) => !v)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  记录反馈
                </Button>
              </div>

              {showNewFb && (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-3.5">
                  <input
                    aria-label="反馈标题"
                    value={fbTitle}
                    onChange={(e) => setFbTitle(e.target.value)}
                    placeholder="简述发现的问题、体验断点或用户原话"
                    className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    <select
                      aria-label="反馈级别"
                      value={fbSeverity}
                      onChange={(e) => setFbSeverity(e.target.value as FeedbackSeverity)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="p0">P0 阻断</option>
                      <option value="p1">P1 重要</option>
                      <option value="p2">P2 体验</option>
                      <option value="insight">Insight 洞察</option>
                    </select>
                    <select
                      aria-label="反馈来源"
                      value={fbSource}
                      onChange={(e) => setFbSource(e.target.value as FeedbackSource)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="human-review">人工走查</option>
                      <option value="user-interview">用户访谈</option>
                      <option value="ux-probe">机器探针</option>
                      <option value="visual-diff">视觉还原</option>
                      <option value="analytics">数据分析</option>
                      <option value="agent">Agent</option>
                    </select>
                    <select
                      aria-label="反馈关联锚点"
                      value={fbTargetRef}
                      onChange={(e) => setFbTargetRef(e.target.value)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="">
                        默认关联（{activeLiveNode ? `screen:${activeLiveNode.screen_id}` : 'concept'}）
                      </option>
                      <option value="concept">概念与定位 (concept)</option>
                      <option value="system">视觉与组件 (system)</option>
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
                    placeholder="复现步骤、具体现象或建议方向…"
                    className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => setShowNewFb(false)}
                      className="min-h-7.5 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      disabled={createFeedback.isPending}
                      onClick={() => void handleCreateFeedback()}
                      className="min-h-7.5 px-3 text-xs"
                    >
                      保存反馈
                    </Button>
                  </div>
                </div>
              )}

              {filteredFeedbacks.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                  {feedbacks.length === 0
                    ? '反馈池为空。走查或访谈中发现的问题可在此沉淀，并一键转化为探索议题或迭代功能。'
                    : '当前筛选下没有反馈条目。'}
                </div>
              ) : (
                <div className="flex flex-col gap-2.5">
                  {filteredFeedbacks.map((fb) => {
                    const promotedTopic = fb.promoted_to.find((r) => r.startsWith('topic:'));
                    const promotedFeature = fb.promoted_to.find((r) => r.startsWith('feature:'));
                    return (
                      <article
                        key={fb.feedback_id}
                        className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-3.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                            <span
                              className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                SEVERITY_CLS[fb.severity] ?? SEVERITY_CLS.p1
                              }`}
                            >
                              {fb.severity}
                            </span>
                            {fb.target_ref && (
                              <button
                                type="button"
                                onClick={() => onJumpToTarget(fb.target_ref)}
                                className="cursor-pointer rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)] hover:text-[var(--accent)]"
                              >
                                {fb.target_ref}
                              </button>
                            )}
                          </div>
                          <div className="flex flex-none items-center gap-1">
                            <select
                              aria-label={`更新反馈 ${fb.title} 状态`}
                              value={fb.status}
                              onChange={(e) =>
                                void handleStatusChange(fb.feedback_id, e.target.value as FeedbackStatus)
                              }
                              className="h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 text-[10.5px] text-[var(--text)]"
                            >
                              {STATUS_OPTIONS.map((opt) => (
                                <option key={opt.value} value={opt.value}>
                                  {opt.label}
                                </option>
                              ))}
                            </select>
                            <button
                              type="button"
                              aria-label={`删除反馈 ${fb.title}`}
                              onClick={() => void handleDeleteFeedback(fb.feedback_id)}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="text-[12.5px] font-semibold text-[var(--text)]">{fb.title}</div>
                        {fb.body_md && (
                          <p className="m-0 text-[11.5px] leading-relaxed whitespace-pre-wrap text-[var(--text-2)]">
                            {renderInlineMarkdown(fb.body_md)}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 border-t border-[var(--border)]/60 pt-2">
                          {promotedTopic ? (
                            <button
                              type="button"
                              onClick={() => setSection('explore')}
                              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/30 px-2 text-[11px] font-medium text-[var(--tone-emerald-text)]"
                            >
                              <Lightbulb className="h-3 w-3" />
                              已转探索 · 查看
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={promoteFeedback.isPending}
                              onClick={() => void handlePromoteFeedback(fb.feedback_id, 'topic')}
                              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <Lightbulb className="h-3 w-3" />
                              转为探索议题
                            </button>
                          )}
                          {promotedFeature ? (
                            <button
                              type="button"
                              onClick={() => onJumpToTarget(promotedFeature)}
                              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/30 px-2 text-[11px] font-medium text-[var(--tone-emerald-text)]"
                            >
                              <Layers className="h-3 w-3" />
                              已转功能 · 查看
                              <ArrowUpRight className="h-3 w-3" />
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={promoteFeedback.isPending}
                              onClick={() => void handlePromoteFeedback(fb.feedback_id, 'feature')}
                              className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                            >
                              <Layers className="h-3 w-3" />
                              转为迭代功能
                            </button>
                          )}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right 5 cols: Probe & Visual Diff Health Summary */}
            <aside className="flex flex-col gap-4 lg:col-span-5">
              <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                <div className="mb-3 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    {(audit?.total_hard_defects ?? 0) === 0 ? (
                      <ShieldCheck className="h-4 w-4 text-[var(--tone-emerald-text)]" />
                    ) : (
                      <ShieldAlert className="h-4 w-4 text-[var(--danger)]" />
                    )}
                    <h3 className="m-0 text-[14px] font-semibold text-[var(--text)]">实机探针健康度</h3>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => setWorkbench('walkthrough')}
                    className="min-h-7.5 px-2 text-[11.5px]"
                  >
                    <ExternalLink className="h-3 w-3" />
                    走查工作台
                  </Button>
                </div>

                {latestProbe ? (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[11px] text-[var(--muted)]">阻断缺陷 (P0/P1)</div>
                      <div
                        className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                          latestProbe.hard_defect_count > 0
                            ? 'text-[var(--danger)]'
                            : 'text-[var(--tone-emerald-text)]'
                        }`}
                      >
                        {latestProbe.hard_defect_count}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[11px] text-[var(--muted)]">建议项 (P2)</div>
                      <div className="mt-1 font-mono text-xl font-bold text-[var(--tone-amber-text)] tabular-nums">
                        {latestProbe.advisory_count}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[11px] text-[var(--muted)]">布局偏移 (CLS)</div>
                      <div className="mt-1 font-mono text-xl font-bold text-[var(--text)] tabular-nums">
                        {stress?.cls_score != null ? stress.cls_score.toFixed(3) : '—'}
                      </div>
                    </div>
                    <div className="rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3">
                      <div className="text-[11px] text-[var(--muted)]">边界压力违规</div>
                      <div
                        className={`mt-1 font-mono text-xl font-bold tabular-nums ${
                          boundaryViolations > 0 ? 'text-[var(--danger)]' : 'text-[var(--tone-emerald-text)]'
                        }`}
                      >
                        {boundaryViolations}
                      </div>
                    </div>
                  </div>
                ) : (
                  <p className="m-0 text-xs text-[var(--muted)]">
                    暂无实测探针记录。运行 `ux.py probe &lt;url&gt; --live --stress` 后将自动聚合。
                  </p>
                )}
              </div>

              {visualDiffs.length > 0 && (
                <div className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                  <h3 className="m-0 mb-2.5 text-[13px] font-semibold text-[var(--text)]">
                    视觉基准还原对比
                  </h3>
                  <div className="flex flex-col gap-2">
                    {visualDiffs.flatMap((vd) =>
                      vd.comparisons.map((c) => (
                        <div
                          key={`${vd.file}-${c.binding_id}`}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 py-2 text-xs"
                        >
                          <span className="inline-flex min-w-0 items-center gap-1.5 font-medium text-[var(--text)]">
                            <CheckCircle2 className="h-3.5 w-3.5 flex-none text-[var(--tone-emerald-text)]" />
                            <span className="truncate">{c.label || c.binding_id}</span>
                          </span>
                          <span className="flex-none font-mono text-[11px] text-[var(--text-2)]">
                            综合{' '}
                            {c.overall_similarity != null
                              ? `${Math.round(c.overall_similarity * 100)}%`
                              : '—'}
                          </span>
                        </div>
                      )),
                    )}
                  </div>
                </div>
              )}
            </aside>
          </div>
        </div>
      )}

      <ResourcePickerDrawer
        open={Boolean(attachPickerTarget)}
        title="为探索方案贴入参考切片或视觉稿"
        onClose={() => setAttachPickerTarget(null)}
        onPick={(item) => void handleAttachResource(item)}
      />
    </div>
  );
}
