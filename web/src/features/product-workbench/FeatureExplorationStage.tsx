import { ResourcePickerDrawer } from '@/features/product-workbench/ResourcePickerDrawer';
import {
  useCreateProductExplorationMutation,
  useCreateProductFeatureMutation,
  useDecideProductExplorationMutation,
  useDeleteProductExplorationMutation,
  useDeleteProductFeatureMutation,
  useProductImpactQuery,
  useUpdateProductExplorationMutation,
  useUpdateProductFeatureMutation,
} from '@/shared/api/queries';
import type {
  ExplorationOption,
  ExplorationTopic,
  ExplorationTopicStatus,
  FeaturePriority,
  FeatureScope,
  FeatureSpec,
  ProductProjectSnapshot,
  ResourceCatalogItem,
  ResourceRef,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import { safeImageUrl } from '@/shared/utils/safeHref';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  Check,
  CheckCircle2,
  GitCompare,
  ImagePlus,
  Layers,
  Lightbulb,
  Monitor,
  Network,
  Plus,
  Route,
  Scale,
  Trash2,
  X,
} from 'lucide-react';
import { useMemo, useState } from 'react';

const TOPIC_STATUS_META: Record<ExplorationTopicStatus, { label: string; cls: string }> = {
  exploring: { label: '探索中', cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]' },
  decided: { label: '已拍板', cls: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]' },
  parked: { label: '搁置', cls: 'bg-[var(--panel-2)] text-[var(--muted)]' },
};

const SCOPE_SECTIONS: Array<{ scope: FeatureScope; label: string; hint: string }> = [
  { scope: 'mvp', label: 'MVP 必做', hint: '本轮核心闭环必须落屏' },
  { scope: 'v2', label: 'V2 下期', hint: '下一阶段演进增强' },
  { scope: 'later', label: 'Later 规划', hint: '中长期方向储备' },
  { scope: 'out', label: 'Out 明确不做', hint: '克制边界，防止蔓延' },
];

const PRIORITY_CLS: Record<FeaturePriority, string> = {
  p0: 'bg-[var(--danger-soft)] text-[var(--danger)]',
  p1: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  p2: 'bg-[var(--panel-2)] text-[var(--text-2)]',
};

function parseLines(raw: string): string[] {
  return raw
    .split('\n')
    .map((s) => s.trim())
    .filter(Boolean);
}

function getImpactChipMeta(ref: string): {
  icon: typeof Layers;
  cls: string;
  kindLabel: string;
} {
  if (ref.startsWith('screen:')) {
    return {
      icon: Monitor,
      cls: 'border-[var(--accent)]/35 bg-[var(--accent-soft)]/50 text-[var(--accent)]',
      kindLabel: '页面',
    };
  }
  if (ref.startsWith('entity:')) {
    return {
      icon: Boxes,
      cls: 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/35 text-[var(--tone-emerald-text)]',
      kindLabel: '实体',
    };
  }
  if (ref.startsWith('journey:')) {
    return {
      icon: Route,
      cls: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/35 text-[var(--tone-amber-text)]',
      kindLabel: '旅程',
    };
  }
  if (ref.startsWith('topic:')) {
    return {
      icon: Lightbulb,
      cls: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/25 text-[var(--tone-amber-text)]',
      kindLabel: '探索',
    };
  }
  return {
    icon: Layers,
    cls: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)]',
    kindLabel: '功能',
  };
}

export interface FeatureExplorationStageProps {
  project: ProductProjectSnapshot;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
}

export function FeatureExplorationStage({ project, onOpenScreen }: FeatureExplorationStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createExploration = useCreateProductExplorationMutation();
  const updateExploration = useUpdateProductExplorationMutation();
  const deleteExploration = useDeleteProductExplorationMutation();
  const decideExploration = useDecideProductExplorationMutation();
  const createFeature = useCreateProductFeatureMutation();
  const updateFeature = useUpdateProductFeatureMutation();
  const deleteFeature = useDeleteProductFeatureMutation();

  const topics = project.feature_space?.topics ?? [];
  const features = project.feature_space?.features ?? [];
  const screens = project.flow.nodes;
  const activeIterId = project.active_iteration_id ?? '';

  // Exploration creation form
  const [showNewTopic, setShowNewTopic] = useState(false);
  const [topicTitle, setTopicTitle] = useState('');
  const [topicProblem, setTopicProblem] = useState('');
  const [optATitle, setOptATitle] = useState('');
  const [optASummary, setOptASummary] = useState('');
  const [optBTitle, setOptBTitle] = useState('');
  const [optBSummary, setOptBSummary] = useState('');

  // Inline add-option state per topic
  const [addingOptionTopicId, setAddingOptionTopicId] = useState<string | null>(null);
  const [newOptTitle, setNewOptTitle] = useState('');
  const [newOptSummary, setNewOptSummary] = useState('');
  const [newOptPros, setNewOptPros] = useState('');
  const [newOptCons, setNewOptCons] = useState('');

  // Inline decide confirmation state (prevents blind 1-click ADR)
  const [pendingDecide, setPendingDecide] = useState<{ topicId: string; optionId: string } | null>(null);
  const [decideRationale, setDecideRationale] = useState('');
  const [promoteScreenId, setPromoteScreenId] = useState('');

  // Resource picker target for attaching visual refs to an option
  const [pickerTarget, setPickerTarget] = useState<{ topicId: string; optionId: string } | null>(null);

  // Feature filters & creation
  const [iterFilter, setIterFilter] = useState<'all' | 'active'>('all');
  const [scopeFilter, setScopeFilter] = useState<'all' | FeatureScope>('all');
  const [showNewFeature, setShowNewFeature] = useState(false);
  const [featTitle, setFeatTitle] = useState('');
  const [featCategory, setFeatCategory] = useState('Core');
  const [featScope, setFeatScope] = useState<FeatureScope>('mvp');
  const [featPriority, setFeatPriority] = useState<FeaturePriority>('p1');
  const [featSummary, setFeatSummary] = useState('');
  const [featCriteria, setFeatCriteria] = useState('');

  // Impact analysis selection
  const [impactRef, setImpactRef] = useState<string | null>(null);
  const impactQuery = useProductImpactQuery(project.id, impactRef);

  const screensByFeature = useMemo(() => {
    const map = new Map<string, typeof screens>();
    for (const s of screens) {
      for (const fid of s.implements_features ?? []) {
        const list = map.get(fid) ?? [];
        list.push(s);
        map.set(fid, list);
      }
    }
    return map;
  }, [screens]);

  const filteredFeatures = useMemo(() => {
    return features.filter((f) => {
      if (iterFilter === 'active' && activeIterId && f.iteration_id && f.iteration_id !== activeIterId) {
        return false;
      }
      if (scopeFilter !== 'all' && f.scope !== scopeFilter) return false;
      return true;
    });
  }, [features, iterFilter, activeIterId, scopeFilter]);

  const featuresByScope = useMemo(() => {
    const grouped: Record<FeatureScope, FeatureSpec[]> = { mvp: [], v2: [], later: [], out: [] };
    for (const f of filteredFeatures) {
      (grouped[f.scope] ?? grouped.mvp).push(f);
    }
    return grouped;
  }, [filteredFeatures]);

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
          iteration_id: activeIterId || undefined,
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

  const resolveDefaultPromoteScreen = (topic: ExplorationTopic): string => {
    const refs = topic.affected_refs ?? [];
    for (const ref of refs) {
      if (ref.startsWith('screen:')) {
        const sid = ref.slice(7);
        if (screens.some((s) => s.screen_id === sid)) return sid;
      }
    }
    return '';
  };

  const handlePickOptionAttachment = async (item: ResourceCatalogItem, note: string) => {
    if (!pickerTarget) return;
    const topic = topics.find((t) => t.topic_id === pickerTarget.topicId);
    if (!topic) return;
    const nextRef: ResourceRef = {
      resource_id: item.resource_id,
      provider: item.provider,
      kind: item.provider === 'genimages' ? 'visual_comp' : 'external_ref',
      role: 'exploration_option',
      uri: item.image_url || item.url,
      title: item.title,
      metadata: note ? { note } : undefined,
    };
    const updatedOptions = topic.options.map((opt) => {
      if (opt.option_id !== pickerTarget.optionId) return opt;
      const existing = opt.attachments ?? [];
      const deduped = existing.filter((a) => a.resource_id !== nextRef.resource_id);
      return { ...opt, attachments: [...deduped, nextRef] };
    });
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: updatedOptions },
      });
      showToast(`已贴入视觉参考「${item.title}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '贴入参考失败');
    }
  };

  const handleRemoveOptionAttachment = async (
    topic: ExplorationTopic,
    optionId: string,
    resourceId: string,
  ) => {
    const updatedOptions = topic.options.map((opt) => {
      if (opt.option_id !== optionId) return opt;
      return {
        ...opt,
        attachments: (opt.attachments ?? []).filter((a) => a.resource_id !== resourceId),
      };
    });
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: updatedOptions },
      });
      showToast('已移除方案附件');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除附件失败');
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
      setPromoteScreenId('');
      showToast(
        promoteToScreenId?.trim() ? '已拍板采纳方案并晋升视觉至目标页面' : '已拍板采纳方案并沉淀设计决策',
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

  const handleCreateFeature = async () => {
    if (!featTitle.trim()) {
      showToast('请填写功能名称');
      return;
    }
    try {
      await createFeature.mutateAsync({
        projectId: project.id,
        payload: {
          title: featTitle.trim(),
          category: featCategory.trim() || 'Core',
          scope: featScope,
          priority: featPriority,
          iteration_id: activeIterId || undefined,
          summary: featSummary.trim(),
          acceptance_criteria: parseLines(featCriteria),
        },
      });
      setFeatTitle('');
      setFeatSummary('');
      setFeatCriteria('');
      setShowNewFeature(false);
      showToast('已新建功能规格');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建功能失败');
    }
  };

  const handleScopeChange = async (featureId: string, scope: FeatureScope) => {
    try {
      await updateFeature.mutateAsync({
        projectId: project.id,
        featureId,
        payload: { scope },
      });
      showToast(`已调整范围至 ${scope.toUpperCase()}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '调整范围失败');
    }
  };

  const handleDeleteFeature = async (featureId: string) => {
    try {
      await deleteFeature.mutateAsync({ projectId: project.id, featureId });
      if (impactRef === `feature:${featureId}`) setImpactRef(null);
      showToast('已删除功能');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-6 px-4 py-6 sm:px-7">
      {/* Section A: Multi-Option Exploration Topics */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lightbulb className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
              多态方案探索 ({topics.length})
            </h2>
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
                  placeholder="如：核心创作流程采用分步向导还是单页画布？"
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
              还没有方案探索议题。遇到关键交互取舍时，在此并排对比候选方案并拍板沉淀为设计决策。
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
                        <h3 className="m-0 text-[14px] font-semibold text-[var(--text)]">{topic.title}</h3>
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
                        const isTopicDecided = topic.status === 'decided' && Boolean(topic.chosen_option_id);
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
                              {(() => {
                                const allAtts = opt.attachments ?? [];
                                const visualAtts = allAtts
                                  .map((att) => ({ att, imgSrc: safeImageUrl(att.uri ?? '') }))
                                  .filter((x): x is { att: ResourceRef; imgSrc: string } =>
                                    Boolean(x.imgSrc),
                                  );
                                const otherAtts = allAtts.filter((att) => !safeImageUrl(att.uri ?? ''));
                                return (
                                  <div className="flex flex-col gap-2 pt-0.5">
                                    {visualAtts.length > 0 && (
                                      <div
                                        className={`grid gap-2 ${
                                          visualAtts.length === 1 ? 'grid-cols-1' : 'grid-cols-2'
                                        }`}
                                      >
                                        {visualAtts.map(({ att, imgSrc }) => (
                                          <div
                                            key={att.resource_id}
                                            className="group/att relative overflow-hidden rounded-xl border border-[var(--border)] bg-[#161513] ring-1 ring-inset ring-black/15"
                                          >
                                            <div className="flex aspect-[16/10] w-full items-center justify-center p-1.5">
                                              <SmartImage
                                                src={imgSrc}
                                                alt={att.title || att.resource_id}
                                                className="h-full w-full object-contain"
                                              />
                                            </div>
                                            <div className="flex items-center justify-between gap-1 border-t border-white/10 bg-black/50 px-2 py-1 text-[10px] text-white/80">
                                              <span className="truncate">{att.title || att.resource_id}</span>
                                              <button
                                                type="button"
                                                aria-label={`移除附件 ${att.title || att.resource_id}`}
                                                onClick={() =>
                                                  void handleRemoveOptionAttachment(
                                                    topic,
                                                    opt.option_id,
                                                    att.resource_id,
                                                  )
                                                }
                                                className="flex h-5 w-5 flex-none cursor-pointer items-center justify-center rounded text-white/60 transition-colors hover:bg-white/15 hover:text-white"
                                              >
                                                <X className="h-3 w-3" />
                                              </button>
                                            </div>
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {otherAtts.length > 0 && (
                                      <div className="flex flex-wrap gap-1.5">
                                        {otherAtts.map((att) => (
                                          <span
                                            key={att.resource_id}
                                            className="inline-flex items-center gap-1 rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                                          >
                                            {att.title || att.resource_id}
                                            <button
                                              type="button"
                                              aria-label={`移除附件 ${att.title || att.resource_id}`}
                                              onClick={() =>
                                                void handleRemoveOptionAttachment(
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
                                        ))}
                                      </div>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setPickerTarget({
                                          topicId: topic.topic_id,
                                          optionId: opt.option_id,
                                        })
                                      }
                                      className="inline-flex min-h-7 w-fit cursor-pointer items-center gap-1 rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--bg)]/60 px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                    >
                                      <ImagePlus className="h-3.5 w-3.5" />+ 贴入参考/视觉图
                                    </button>
                                  </div>
                                );
                              })()}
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
                                    placeholder="拍板理由（可选，自动写入设计决策）"
                                    className="h-8 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                  />
                                  {screens.length > 0 && (
                                    <label className="flex flex-col gap-1 text-[10.5px] font-medium text-[var(--text-2)]">
                                      晋升至目标页面（可选）
                                      <select
                                        aria-label="晋升至目标页面"
                                        value={promoteScreenId}
                                        onChange={(e) => setPromoteScreenId(e.target.value)}
                                        className="h-8 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                                      >
                                        <option value="">不晋升（仅沉淀设计决策）</option>
                                        {screens.map((s) => (
                                          <option key={s.screen_id} value={s.screen_id}>
                                            {s.title} ({s.route})
                                          </option>
                                        ))}
                                      </select>
                                    </label>
                                  )}
                                  <div className="flex items-center justify-end gap-1.5">
                                    <Button
                                      variant="ghost"
                                      onClick={() => {
                                        setPendingDecide(null);
                                        setDecideRationale('');
                                        setPromoteScreenId('');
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
                                          promoteScreenId,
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
                                      setPendingDecide({ topicId: topic.topic_id, optionId: opt.option_id });
                                      setDecideRationale('');
                                      setPromoteScreenId(resolveDefaultPromoteScreen(topic));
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
                                    setPromoteScreenId(resolveDefaultPromoteScreen(topic));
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

      {/* Section B: Feature & Scope Matrix */}
      <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <Layers className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
              功能范围矩阵 ({filteredFeatures.length})
            </h2>

            {activeIterId && (
              <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                {(
                  [
                    ['all', '全部迭代'],
                    ['active', '当前迭代'],
                  ] as const
                ).map(([val, label]) => (
                  <button
                    key={val}
                    type="button"
                    onClick={() => setIterFilter(val)}
                    className={`min-h-7 cursor-pointer rounded-md px-2.5 text-[11px] font-medium ${
                      iterFilter === val
                        ? 'bg-[var(--panel)] text-[var(--accent)] shadow-sm'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}

            <div className="inline-flex flex-wrap rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
              {(
                [
                  ['all', '全部'],
                  ['mvp', 'MVP'],
                  ['v2', 'V2'],
                  ['later', 'Later'],
                  ['out', 'Out'],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setScopeFilter(val)}
                  className={`min-h-7 cursor-pointer rounded-md px-2 text-[11px] font-medium ${
                    scopeFilter === val
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-sm'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>

          <Button
            variant="primary"
            onClick={() => setShowNewFeature((v) => !v)}
            className="min-h-8 px-3 text-xs"
          >
            <Plus className="h-3.5 w-3.5" />
            新建功能
          </Button>
        </div>

        {showNewFeature && (
          <div className="flex flex-col gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-4">
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-4">
              <input
                aria-label="功能名称"
                value={featTitle}
                onChange={(e) => setFeatTitle(e.target.value)}
                placeholder="功能名称（如：5 步情感创作向导）"
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)] sm:col-span-2"
              />
              <input
                aria-label="功能分类"
                value={featCategory}
                onChange={(e) => setFeatCategory(e.target.value)}
                placeholder="分类（如 Core）"
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <div className="grid grid-cols-2 gap-2">
                <select
                  aria-label="功能范围"
                  value={featScope}
                  onChange={(e) => setFeatScope(e.target.value as FeatureScope)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="mvp">MVP</option>
                  <option value="v2">V2</option>
                  <option value="later">Later</option>
                  <option value="out">Out</option>
                </select>
                <select
                  aria-label="功能优先级"
                  value={featPriority}
                  onChange={(e) => setFeatPriority(e.target.value as FeaturePriority)}
                  className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                >
                  <option value="p0">P0</option>
                  <option value="p1">P1</option>
                  <option value="p2">P2</option>
                </select>
              </div>
            </div>
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
              <input
                aria-label="功能概要"
                value={featSummary}
                onChange={(e) => setFeatSummary(e.target.value)}
                placeholder="一句话价值说明"
                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
              <textarea
                aria-label="验收标准"
                rows={2}
                value={featCriteria}
                onChange={(e) => setFeatCriteria(e.target.value)}
                placeholder="验收标准（每行一条）"
                className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="ghost"
                onClick={() => setShowNewFeature(false)}
                className="min-h-8 px-2.5 text-xs"
              >
                取消
              </Button>
              <Button
                variant="primary"
                disabled={createFeature.isPending}
                onClick={() => void handleCreateFeature()}
                className="min-h-8 px-3 text-xs"
              >
                保存功能
              </Button>
            </div>
          </div>
        )}

        {filteredFeatures.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
            当前筛选下暂无功能项，点击右上角「新建功能」规划 MVP 与后续版本范围。
          </div>
        ) : (
          <div className="flex flex-col gap-5">
            {SCOPE_SECTIONS.filter((sec) => scopeFilter === 'all' || scopeFilter === sec.scope).map((sec) => {
              const list = featuresByScope[sec.scope];
              if (list.length === 0) return null;
              return (
                <div key={sec.scope} className="flex flex-col gap-2.5">
                  <div className="flex items-baseline gap-2">
                    <h3 className="m-0 text-[12.5px] font-semibold tracking-wide text-[var(--text)]">
                      {sec.label} ({list.length})
                    </h3>
                    <span className="text-[11px] text-[var(--muted)]">{sec.hint}</span>
                  </div>
                  <div className="flex flex-col gap-2">
                    {list.map((feat) => {
                      const mappedScreens = screensByFeature.get(feat.feature_id) ?? [];
                      const isUnmappedMvp = feat.scope === 'mvp' && mappedScreens.length === 0;
                      const refKey = `feature:${feat.feature_id}`;
                      const isImpactOpen = impactRef === refKey;
                      return (
                        <div
                          key={feat.feature_id}
                          className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                                  PRIORITY_CLS[feat.priority] ?? PRIORITY_CLS.p1
                                }`}
                              >
                                {feat.priority}
                              </span>
                              <span className="text-[13px] font-semibold text-[var(--text)]">
                                {feat.title}
                              </span>
                              {feat.category && (
                                <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 text-[10.5px] text-[var(--muted)]">
                                  {feat.category}
                                </span>
                              )}
                              <span className="font-mono text-[10.5px] text-[var(--muted)]">
                                {feat.acceptance_criteria.length} 条验收
                              </span>
                              {isUnmappedMvp && (
                                <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--tone-amber-text)]">
                                  <AlertTriangle className="h-3 w-3" />
                                  未落屏
                                </span>
                              )}
                            </div>

                            <div className="flex flex-none flex-wrap items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setImpactRef(isImpactOpen ? null : refKey)}
                                className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md border px-2 text-[11px] font-medium transition-colors ${
                                  isImpactOpen
                                    ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]'
                                }`}
                              >
                                <Network className="h-3 w-3" />
                                影响面
                              </button>
                              <select
                                aria-label={`切换 ${feat.title} 范围`}
                                value={feat.scope}
                                onChange={(e) =>
                                  void handleScopeChange(feat.feature_id, e.target.value as FeatureScope)
                                }
                                className="h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 font-mono text-[10.5px] text-[var(--text)]"
                              >
                                <option value="mvp">MVP</option>
                                <option value="v2">V2</option>
                                <option value="later">Later</option>
                                <option value="out">Out</option>
                              </select>
                              <button
                                type="button"
                                aria-label={`删除功能 ${feat.title}`}
                                onClick={() => void handleDeleteFeature(feat.feature_id)}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>

                          {feat.summary && (
                            <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                              {renderInlineMarkdown(feat.summary)}
                            </p>
                          )}

                          {mappedScreens.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[10.5px] text-[var(--muted)]">落屏页面：</span>
                              {mappedScreens.map((sc) => (
                                <button
                                  key={sc.screen_id}
                                  type="button"
                                  onClick={() => onOpenScreen(sc.screen_id, 'spec')}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-full border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[11px] font-medium text-[var(--text-2)] hover:border-[var(--accent)] hover:text-[var(--accent)]"
                                >
                                  {sc.title}
                                  <span className="font-mono text-[9.5px] text-[var(--muted)]">
                                    {sc.route}
                                  </span>
                                </button>
                              ))}
                            </div>
                          )}

                          {isImpactOpen && (
                            <div className="flex flex-col gap-2 rounded-lg border border-[var(--accent)]/35 bg-[var(--panel)] p-3 text-[11.5px]">
                              <div className="flex items-center justify-between gap-2">
                                <span className="font-semibold text-[var(--text)]">
                                  因果影响面 · {impactQuery.data?.summary || '正在分析…'}
                                </span>
                                <button
                                  type="button"
                                  aria-label="关闭影响面"
                                  onClick={() => setImpactRef(null)}
                                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:text-[var(--text)]"
                                >
                                  <X className="h-3.5 w-3.5" />
                                </button>
                              </div>
                              {impactQuery.data && (
                                <div className="flex flex-wrap items-center gap-2">
                                  {impactQuery.data.upstream.map((u) => {
                                    const meta = getImpactChipMeta(u.ref);
                                    const Icon = meta.icon;
                                    return (
                                      <span
                                        key={u.ref}
                                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${meta.cls}`}
                                      >
                                        <Icon className="h-3 w-3 flex-none" />
                                        <span className="opacity-75">{meta.kindLabel}</span>
                                        <span>{u.label || u.ref}</span>
                                      </span>
                                    );
                                  })}
                                  {impactQuery.data.upstream.length > 0 && (
                                    <ArrowRight className="h-3 w-3 text-[var(--muted)]" />
                                  )}
                                  <span className="inline-flex items-center gap-1 rounded-md border border-[var(--accent)]/40 bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--accent)]">
                                    <Layers className="h-3 w-3 flex-none" />
                                    {feat.title}
                                  </span>
                                  {impactQuery.data.downstream.length > 0 && (
                                    <ArrowRight className="h-3 w-3 text-[var(--muted)]" />
                                  )}
                                  {impactQuery.data.downstream.map((d) => {
                                    const meta = getImpactChipMeta(d.ref);
                                    const Icon = meta.icon;
                                    return (
                                      <span
                                        key={d.ref}
                                        className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[10.5px] font-medium ${meta.cls}`}
                                      >
                                        <Icon className="h-3 w-3 flex-none" />
                                        <span className="opacity-75">{meta.kindLabel}</span>
                                        <span>{d.label || d.ref}</span>
                                      </span>
                                    );
                                  })}
                                  {impactQuery.data.upstream.length === 0 &&
                                    impactQuery.data.downstream.length === 0 && (
                                      <span className="text-[11px] text-[var(--muted)]">
                                        暂无上下游关联节点
                                      </span>
                                    )}
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <ResourcePickerDrawer
        open={Boolean(pickerTarget)}
        title="为候选方案贴入参考或视觉图"
        defaultProvider="all"
        selectedIds={
          new Set(
            (
              topics
                .find((t) => t.topic_id === pickerTarget?.topicId)
                ?.options.find((o) => o.option_id === pickerTarget?.optionId)?.attachments ?? []
            ).map((a) => a.resource_id),
          )
        }
        onClose={() => setPickerTarget(null)}
        onPick={handlePickOptionAttachment}
      />
    </div>
  );
}
