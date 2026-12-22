import { ResourcePickerDrawer } from '@/features/product-workbench/ResourcePickerDrawer';
import {
  useCreateProductIterationMutation,
  usePatchProductConceptMutation,
  useUpdateProductIterationMutation,
} from '@/shared/api/queries';
import type {
  LifecycleStatus,
  MoodboardItem,
  Persona,
  ProductProjectSnapshot,
  ResourceCatalogItem,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { renderSimpleMarkdown } from '@/shared/utils/inlineMarkdown';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import {
  Bookmark,
  Compass,
  Edit3,
  ExternalLink,
  FileText,
  Layers,
  Lightbulb,
  MessageSquareWarning,
  Plus,
  Save,
  ShieldCheck,
  Sparkles,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

interface PersonaDraft {
  persona_id: string;
  name: string;
  role: string;
  context: string;
  goalsText: string;
  painPointsText: string;
}

const STATUS_META: Record<LifecycleStatus, { label: string; cls: string }> = {
  draft: { label: '草稿 draft', cls: 'bg-[var(--panel-2)] text-[var(--text-2)]' },
  proposed: { label: '待审 proposed', cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]' },
  approved: {
    label: '已定稿 approved',
    cls: 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  archived: { label: '已归档 archived', cls: 'bg-[var(--panel-2)] text-[var(--muted)]' },
};

const POSTER_PALETTES = [
  { bg: 'linear-gradient(135deg, #1b1917 0%, #2d2620 55%, #443326 100%)', accent: '#e5b887', fg: '#f7efe6' },
  { bg: 'linear-gradient(135deg, #131c24 0%, #1d2f3e 55%, #2a4659 100%)', accent: '#93c5fd', fg: '#eef5fb' },
  { bg: 'linear-gradient(135deg, #1a211b 0%, #263428 55%, #374b38 100%)', accent: '#a7f3d0', fg: '#eff7f1' },
  { bg: 'linear-gradient(135deg, #231824 0%, #372339 55%, #513250 100%)', accent: '#f5b8d9', fg: '#faf0f6' },
  { bg: 'linear-gradient(135deg, #241d15 0%, #3a2d1d 55%, #574228 100%)', accent: '#fcd34d', fg: '#fcf7ec' },
  { bg: 'linear-gradient(135deg, #181c22 0%, #242b36 55%, #353f52 100%)', accent: '#c4b5fd', fg: '#f2f4f8' },
] as const;

function pickPosterPalette(seed: string) {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  }
  return POSTER_PALETTES[h % POSTER_PALETTES.length];
}

function toPersonaDrafts(list: Persona[] | undefined): PersonaDraft[] {
  return (list ?? []).map((p) => ({
    persona_id: p.persona_id,
    name: p.name,
    role: p.role,
    context: p.context,
    goalsText: p.goals.join('\n'),
    painPointsText: p.pain_points.join('\n'),
  }));
}

function parseMultiLineList(raw: string): string[] {
  return raw
    .split(/[\n；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export interface ConceptMoodboardStageProps {
  project: ProductProjectSnapshot;
  onNavigateStage?: (stage: 'explore' | 'architecture' | 'system' | 'verify') => void;
  onOpenLint?: () => void;
}

export function ConceptMoodboardStage({ project, onNavigateStage, onOpenLint }: ConceptMoodboardStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const saveConcept = usePatchProductConceptMutation();
  const createIteration = useCreateProductIterationMutation();
  const updateIteration = useUpdateProductIterationMutation();
  const concept = project.concept;
  const iterations = project.iterations ?? [];
  const activeIteration =
    iterations.find((it) => it.iteration_id === project.active_iteration_id) ?? iterations[0] ?? null;

  const [showNewIter, setShowNewIter] = useState(false);
  const [newIterTitle, setNewIterTitle] = useState('');
  const [newIterGoal, setNewIterGoal] = useState('');

  const pendingFeedbackCount = (project.feedbacks ?? []).filter(
    (f) => f.status === 'new' || f.status === 'triaged',
  ).length;
  const openTopicsCount = (project.feature_space?.topics ?? []).filter(
    (t) => t.status === 'exploring',
  ).length;
  const lintIssuesCount = (project.lint?.error_count ?? 0) + (project.lint?.warning_count ?? 0);
  const isEmptyGraph =
    project.flow.nodes.length <= 1 &&
    (project.feature_space?.features.length ?? 0) === 0 &&
    (project.architecture?.entities.length ?? 0) === 0;

  const handleSwitchIteration = async (iterationId: string) => {
    try {
      await updateIteration.mutateAsync({
        projectId: project.id,
        iterationId,
        payload: { set_active: true },
      });
      showToast('已切换当前迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '切换迭代失败');
    }
  };

  const handleCreateIteration = async () => {
    if (!newIterTitle.trim()) {
      showToast('请填写迭代名称');
      return;
    }
    try {
      await createIteration.mutateAsync({
        projectId: project.id,
        payload: {
          title: newIterTitle.trim(),
          goal_md: newIterGoal.trim(),
          set_active: true,
        },
      });
      setNewIterTitle('');
      setNewIterGoal('');
      setShowNewIter(false);
      showToast('已新建并激活迭代');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建迭代失败');
    }
  };

  const [editing, setEditing] = useState(false);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [bodyMd, setBodyMd] = useState(concept.body_md ?? '');
  const [status, setStatus] = useState<LifecycleStatus>(concept.status ?? 'draft');
  const [vision, setVision] = useState(concept.vision);
  const [valueProp, setValueProp] = useState(concept.value_proposition);
  const [audience, setAudience] = useState(concept.audience);
  const [principlesText, setPrinciplesText] = useState(concept.experience_principles.join('\n'));
  const [antiGoalsText, setAntiGoalsText] = useState(concept.anti_goals.join('\n'));
  const [personaDrafts, setPersonaDrafts] = useState<PersonaDraft[]>(() => toPersonaDrafts(concept.personas));

  useEffect(() => {
    if (project.id) {
      setEditing(false);
    }
  }, [project.id]);

  useEffect(() => {
    setBodyMd(concept.body_md ?? '');
    setStatus(concept.status ?? 'draft');
    setVision(concept.vision);
    setValueProp(concept.value_proposition);
    setAudience(concept.audience);
    setPrinciplesText(concept.experience_principles.join('\n'));
    setAntiGoalsText(concept.anti_goals.join('\n'));
    setPersonaDrafts(toPersonaDrafts(concept.personas));
  }, [concept]);

  const selectedMoodboardIds = useMemo(
    () => new Set(concept.moodboard.map((m) => m.resource_id).filter(Boolean)),
    [concept.moodboard],
  );

  const statusBadge = STATUS_META[concept.status ?? 'draft'] ?? STATUS_META.draft;

  const handleSaveNarrative = async () => {
    try {
      const cleanedPersonas: Persona[] = personaDrafts
        .filter((p) => p.name.trim())
        .map((p) => ({
          persona_id: p.persona_id,
          name: p.name.trim(),
          role: p.role.trim(),
          context: p.context.trim(),
          goals: parseMultiLineList(p.goalsText),
          pain_points: parseMultiLineList(p.painPointsText),
        }));
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          ...concept,
          body_md: bodyMd.trim(),
          status,
          vision: vision.trim(),
          value_proposition: valueProp.trim(),
          audience: audience.trim(),
          experience_principles: principlesText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          anti_goals: antiGoalsText
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          personas: cleanedPersonas,
        },
      });
      setEditing(false);
      showToast('已保存产品概念与叙事文档');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    }
  };

  const handleAddMoodboard = async (item: ResourceCatalogItem, note: string) => {
    const nextItem: MoodboardItem = {
      item_id: `mb-${item.resource_id || Date.now().toString(36)}`,
      provider:
        item.provider === 'references' ||
        item.provider === 'genimages' ||
        item.provider === 'catalog' ||
        item.provider === 'components'
          ? item.provider
          : 'external',
      resource_id: item.resource_id,
      title: item.title,
      url: item.url,
      image_url: item.image_url,
      note,
      tags: item.tags,
    };
    const nextList = [
      ...concept.moodboard.filter((m) => m.resource_id !== item.resource_id || !item.resource_id),
      nextItem,
    ];
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: { ...concept, moodboard: nextList },
      });
      showToast(`已贴入情绪板：${item.title}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加失败');
    }
  };

  const handleRemoveMoodboard = async (itemId: string) => {
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          ...concept,
          moodboard: concept.moodboard.filter((m) => m.item_id !== itemId),
        },
      });
      showToast('已从情绪板移除');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除失败');
    }
  };

  const addPersona = () => {
    setPersonaDrafts((prev) => [
      ...prev,
      {
        persona_id: `persona-${Date.now().toString(36)}`,
        name: '',
        role: '',
        context: '',
        goalsText: '',
        painPointsText: '',
      },
    ]);
  };

  return (
    <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-7 lg:grid-cols-12">
      {/* Iteration Pulse Strip */}
      <div className="flex flex-col gap-2.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] px-4 py-3 shadow-[var(--shadow-sm)] lg:col-span-12">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
              <Layers className="h-3.5 w-3.5 text-[var(--accent)]" />
              迭代脉络
            </span>
            {iterations.length > 0 ? (
              <select
                aria-label="切换当前迭代"
                value={activeIteration?.iteration_id ?? ''}
                onChange={(e) => void handleSwitchIteration(e.target.value)}
                className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs font-semibold text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                {iterations.map((it) => (
                  <option key={it.iteration_id} value={it.iteration_id}>
                    {it.title}
                  </option>
                ))}
              </select>
            ) : (
              <span className="text-xs text-[var(--muted)]">尚未创建迭代容器</span>
            )}
            <Button
              variant="ghost"
              onClick={() => setShowNewIter((v) => !v)}
              className="min-h-7.5 px-2 text-[11.5px]"
            >
              <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
              新建迭代
            </Button>
            {activeIteration?.goal_md && (
              <span className="hidden min-w-0 truncate border-l border-[var(--border)] pl-3 text-[12px] text-[var(--text-2)] xl:inline">
                {activeIteration.goal_md.split('\n')[0]}
              </span>
            )}
          </div>

          {/* 3 Clickable Live Counters */}
          <div className="flex min-w-0 w-full flex-wrap items-center gap-1.5 sm:w-auto">
            <button
              type="button"
              onClick={() => onNavigateStage?.('verify')}
              className="inline-flex min-h-7.5 max-w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:text-[11.5px]"
            >
              <MessageSquareWarning className="h-3.5 w-3.5 flex-none text-[var(--tone-amber-text)]" />
              待处理反馈
              <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                {pendingFeedbackCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onNavigateStage?.('explore')}
              className="inline-flex min-h-7.5 max-w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:text-[11.5px]"
            >
              <Lightbulb className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
              待拍板探索
              <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                {openTopicsCount}
              </span>
            </button>
            <button
              type="button"
              onClick={() => onOpenLint?.()}
              className="inline-flex min-h-7.5 max-w-full cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full border border-[var(--border)] bg-[var(--bg)] px-2.5 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)] sm:text-[11.5px]"
            >
              <ShieldCheck
                className={`h-3.5 w-3.5 flex-none ${
                  isEmptyGraph
                    ? 'text-[var(--muted)]'
                    : lintIssuesCount > 0
                      ? 'text-[var(--tone-amber-text)]'
                      : 'text-[var(--tone-emerald-text)]'
                }`}
              />
              一致性体检
              <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                {isEmptyGraph ? '待起步' : lintIssuesCount > 0 ? `${lintIssuesCount} 项待修` : '0 冲突'}
              </span>
            </button>
          </div>
        </div>

        {showNewIter && (
          <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border)] pt-2.5">
            <input
              aria-label="新迭代名称"
              value={newIterTitle}
              onChange={(e) => setNewIterTitle(e.target.value)}
              placeholder="迭代名称（如 V1.1 反馈打磨）"
              className="h-8.5 w-52 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <input
              aria-label="本轮迭代目标"
              value={newIterGoal}
              onChange={(e) => setNewIterGoal(e.target.value)}
              placeholder="本轮核心目标与成功标准"
              className="h-8.5 min-w-[200px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
            <Button
              variant="primary"
              disabled={createIteration.isPending}
              onClick={() => void handleCreateIteration()}
              className="min-h-8 px-3 text-xs"
            >
              创建并激活
            </Button>
            <Button variant="ghost" onClick={() => setShowNewIter(false)} className="min-h-8 px-2 text-xs">
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        )}
      </div>

      {/* Left 7 cols (58%): Hybrid Narrative Markdown + Structured Brief & Personas */}
      <div className="flex flex-col gap-6 lg:col-span-7">
        {/* 1. Narrative Document & Concept Brief */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <Compass className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                产品概念与叙事文档
              </h2>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-medium ${statusBadge.cls}`}
              >
                {statusBadge.label}
              </span>
              {concept.rev != null && concept.rev > 0 && (
                <span className="font-mono text-[10.5px] text-[var(--muted)]">rev.{concept.rev}</span>
              )}
            </div>
            {editing ? (
              <div className="flex items-center gap-2">
                <select
                  aria-label="概念生命周期状态"
                  value={status}
                  onChange={(e) => setStatus(e.target.value as LifecycleStatus)}
                  className="h-8 rounded-lg border border-[var(--border)] bg-[var(--bg)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                >
                  <option value="draft">草稿 draft</option>
                  <option value="proposed">待审 proposed</option>
                  <option value="approved">已定稿 approved</option>
                  <option value="archived">已归档 archived</option>
                </select>
                <Button variant="ghost" onClick={() => setEditing(false)} className="min-h-8 px-2.5 text-xs">
                  <X className="h-3.5 w-3.5" />
                  取消
                </Button>
                <Button
                  variant="primary"
                  disabled={saveConcept.isPending}
                  onClick={() => void handleSaveNarrative()}
                  className="min-h-8 px-3 text-xs"
                >
                  <Save className="h-3.5 w-3.5" />
                  保存
                </Button>
              </div>
            ) : (
              <Button variant="ghost" onClick={() => setEditing(true)} className="min-h-8 px-2.5 text-xs">
                <Edit3 className="h-3.5 w-3.5" />
                编辑文档与画像
              </Button>
            )}
          </div>

          {editing ? (
            <div className="flex flex-col gap-4">
              {/* Prominent Markdown Narrative Editor */}
              <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                <span className="inline-flex items-center gap-1.5">
                  <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                  产品叙事与自由草稿（Markdown）
                </span>
                <textarea
                  name="concept-body-md"
                  value={bodyMd}
                  onChange={(e) => setBodyMd(e.target.value)}
                  rows={7}
                  placeholder={
                    '像写产品备忘录一样自由表达：产品诞生的动机、关键使用时刻、气质隐喻、交互取舍与开放问题…\n\n支持 # 标题、- 列表、> 引用'
                  }
                  className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3.5 text-[13px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                />
              </label>

              {/* Structured Anchor Fields */}
              <div className="grid grid-cols-1 gap-3.5 border-t border-[var(--border)] pt-4">
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  产品愿景（Vision）
                  <textarea
                    name="concept-vision"
                    value={vision}
                    onChange={(e) => setVision(e.target.value)}
                    rows={2}
                    className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[13px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  核心价值主张（Value Proposition）
                  <textarea
                    name="concept-value-prop"
                    value={valueProp}
                    onChange={(e) => setValueProp(e.target.value)}
                    rows={2}
                    className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  目标受众（Audience）
                  <input
                    name="concept-audience"
                    value={audience}
                    onChange={(e) => setAudience(e.target.value)}
                    className="h-9 rounded-xl border border-[var(--border)] bg-[var(--bg)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                    体验原则（每行一条）
                    <textarea
                      name="concept-principles"
                      value={principlesText}
                      onChange={(e) => setPrinciplesText(e.target.value)}
                      rows={3}
                      className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                    反目标 / 不做什么（每行一条）
                    <textarea
                      name="concept-anti-goals"
                      value={antiGoalsText}
                      onChange={(e) => setAntiGoalsText(e.target.value)}
                      rows={3}
                      className="resize-none rounded-xl border border-[var(--border)] bg-[var(--bg)] p-2.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <p className="m-0 text-[16px] leading-relaxed font-semibold tracking-tight text-[var(--text)]">
                {concept.vision ||
                  project.tagline ||
                  '点击右上角「编辑文档与画像」，用自由 Markdown 写下这个产品为何而存在。'}
              </p>
              {concept.value_proposition && (
                <p className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">
                  {concept.value_proposition}
                </p>
              )}
              {concept.audience && (
                <div className="text-[12px] text-[var(--muted)]">
                  目标受众：<span className="font-medium text-[var(--text-2)]">{concept.audience}</span>
                </div>
              )}

              {/* Rendered Narrative Markdown Block */}
              {concept.body_md?.trim() ? (
                <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)]/80 bg-[var(--bg)]/55 p-4">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    <FileText className="h-3 w-3 text-[var(--accent)]" />
                    产品叙事与自由草稿
                  </div>
                  <div className="flex flex-col gap-2">{renderSimpleMarkdown(concept.body_md)}</div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setEditing(true)}
                  className="flex cursor-pointer items-center justify-between rounded-xl border border-dashed border-[var(--border)] bg-[var(--bg)]/40 px-4 py-3 text-left text-[12px] text-[var(--muted)] transition-colors hover:border-[var(--accent)] hover:text-[var(--text)]"
                >
                  <span>还没有写自由叙事草稿，点击补充你的早期直觉、场景故事与体验取舍…</span>
                  <Edit3 className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
                </button>
              )}

              {(concept.experience_principles.length > 0 || concept.anti_goals.length > 0) && (
                <div className="grid grid-cols-1 gap-4 border-t border-[var(--border)] pt-4 sm:grid-cols-2">
                  <div>
                    <div className="mb-2 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      体验原则
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px] text-[var(--text-2)]">
                      {concept.experience_principles.map((p) => (
                        <li key={p} className="flex items-start gap-2">
                          <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--accent)]" />
                          <span>{p}</span>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {concept.anti_goals.length > 0 && (
                    <div>
                      <div className="mb-2 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                        反目标（克制边界）
                      </div>
                      <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[12.5px] text-[var(--muted)]">
                        {concept.anti_goals.map((a) => (
                          <li key={a} className="flex items-start gap-2">
                            <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--border-strong)]" />
                            <span>{a}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </section>

        {/* 2. Personas */}
        <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                典型用户画像 ({concept.personas.length})
              </h2>
            </div>
            {editing && (
              <Button variant="ghost" onClick={addPersona} className="min-h-8 px-2.5 text-xs">
                <Plus className="h-3.5 w-3.5" />
                添加画像
              </Button>
            )}
          </div>

          {editing ? (
            <div className="flex flex-col gap-3.5">
              {personaDrafts.map((p, idx) => (
                <div
                  key={p.persona_id}
                  className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)] p-4"
                >
                  <div className="flex items-end gap-2.5">
                    <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                      称呼 / 姓名
                      <input
                        aria-label={`画像 ${idx + 1} 姓名`}
                        value={p.name}
                        onChange={(e) =>
                          setPersonaDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                          )
                        }
                        placeholder="如：Clara"
                        className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-1 flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                      角色
                      <input
                        aria-label={`画像 ${idx + 1} 角色`}
                        value={p.role}
                        onChange={(e) =>
                          setPersonaDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)),
                          )
                        }
                        placeholder="如：独立音乐创作者"
                        className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <button
                      type="button"
                      aria-label="删除画像"
                      onClick={() => setPersonaDrafts((prev) => prev.filter((_, i) => i !== idx))}
                      className="flex h-8.5 w-8.5 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                    场景
                    <input
                      aria-label={`画像 ${idx + 1} 使用场景`}
                      value={p.context}
                      onChange={(e) =>
                        setPersonaDrafts((prev) =>
                          prev.map((x, i) => (i === idx ? { ...x, context: e.target.value } : x)),
                        )
                      }
                      placeholder="什么时间、环境与触发下会打开产品？"
                      className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                      核心目标（每行一条）
                      <textarea
                        aria-label={`画像 ${idx + 1} 核心目标`}
                        rows={2}
                        value={p.goalsText}
                        onChange={(e) =>
                          setPersonaDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, goalsText: e.target.value } : x)),
                          )
                        }
                        placeholder="每行写一个核心目标"
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11px] font-medium text-[var(--muted)]">
                      关键痛点（每行一条）
                      <textarea
                        aria-label={`画像 ${idx + 1} 关键痛点`}
                        rows={2}
                        value={p.painPointsText}
                        onChange={(e) =>
                          setPersonaDrafts((prev) =>
                            prev.map((x, i) => (i === idx ? { ...x, painPointsText: e.target.value } : x)),
                          )
                        }
                        placeholder="每行写一个关键痛点"
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          ) : concept.personas.length === 0 ? (
            <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
              尚未录入典型用户画像，点击上方「编辑文档与画像」补充。
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {concept.personas.map((p) => (
                <div
                  key={p.persona_id}
                  className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--bg)]/70 p-4"
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-[13.5px] font-semibold text-[var(--text)]">{p.name}</span>
                    {p.role && (
                      <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 text-[10.5px] text-[var(--muted)]">
                        {p.role}
                      </span>
                    )}
                  </div>
                  {p.context && (
                    <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">{p.context}</p>
                  )}
                  {p.goals.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-[var(--border)]/60 pt-2 text-[11.5px] text-[var(--text-2)]">
                      <span className="text-[10.5px] font-semibold text-[var(--muted)]">核心目标</span>
                      {p.goals.map((g) => (
                        <span key={g}>• {g}</span>
                      ))}
                    </div>
                  )}
                  {p.pain_points.length > 0 && (
                    <div className="flex flex-col gap-1 border-t border-[var(--border)]/60 pt-2 text-[11.5px] text-[var(--muted)]">
                      <span className="text-[10.5px] font-semibold text-[var(--danger)]/80">关键痛点</span>
                      {p.pain_points.map((pt) => (
                        <span key={pt}>× {pt}</span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Right 5 cols (42%): 2-Column Visual Moodboard Pinboard */}
      <aside className="flex flex-col gap-4 lg:col-span-5">
        <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-[var(--accent)]" />
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                视觉情绪板 ({concept.moodboard.length})
              </h2>
            </div>
            <Button variant="primary" onClick={() => setPickerOpen(true)} className="min-h-8 px-3 text-xs">
              <Plus className="h-3.5 w-3.5" />
              从资源库挑选
            </Button>
          </div>
          <p className="m-0 text-[12px] leading-relaxed text-[var(--muted)]">
            从「参考资料库」「美学图谱」或「视觉工作台」挑选网站、标本与图片贴入情绪板，沉淀本产品的气质参照。
          </p>

          {concept.moodboard.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-[var(--border)] py-12 text-center">
              <Bookmark className="h-5 w-5 text-[var(--muted)]" />
              <p className="m-0 text-xs text-[var(--muted)]">
                情绪板还是空的，点右上角从跨工作台资源库挑选灵感。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2">
              {concept.moodboard.map((item) => {
                const href = safeHref(item.url);
                const imgSrc = safeImageUrl(item.image_url);
                const host = formatUrlHost(item.url);
                const palette = pickPosterPalette(host || item.tags.join(',') || item.title);
                const monogram = (host || item.title || 'R')
                  .replace(/^www\./, '')
                  .slice(0, 2)
                  .toUpperCase();

                return (
                  <div
                    key={item.item_id}
                    className="group flex flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 transition-colors hover:border-[var(--border-strong)]"
                  >
                    {/* 16:10 Visual Cover or Editorial Typographic Poster */}
                    <div className="relative aspect-[16/10] w-full overflow-hidden bg-[#161513]">
                      {imgSrc ? (
                        <>
                          <SmartImage src={imgSrc} alt={item.title} className="h-full w-full object-cover" />
                          <div className="absolute top-2 right-2 flex items-center gap-1">
                            {href && (
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                aria-label={`打开 ${item.title}`}
                                className="flex h-7 w-7 items-center justify-center rounded-lg bg-[#161513]/75 text-white/90 backdrop-blur-sm transition-colors hover:bg-[var(--accent)] hover:text-white"
                              >
                                <ExternalLink className="h-3.5 w-3.5" />
                              </a>
                            )}
                            <button
                              type="button"
                              aria-label={`移除 ${item.title}`}
                              onClick={() => void handleRemoveMoodboard(item.item_id)}
                              className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-[#161513]/75 text-white/90 backdrop-blur-sm transition-colors hover:bg-[var(--danger)] hover:text-white"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </>
                      ) : (
                        <div
                          style={{ background: palette.bg, color: palette.fg }}
                          className="relative flex h-full w-full flex-col justify-between p-3"
                        >
                          <div className="relative z-10 flex items-center justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span
                                style={{ borderColor: `${palette.accent}44`, color: palette.accent }}
                                className="flex-none rounded border px-1.5 py-0.5 font-mono text-[9px] uppercase"
                              >
                                {item.provider === 'references' ? 'REF' : item.provider}
                              </span>
                              <span
                                style={{ color: palette.accent }}
                                className="truncate font-mono text-[9.5px] font-semibold tracking-wider uppercase opacity-90"
                              >
                                {host || item.provider}
                              </span>
                            </div>
                            <div className="flex flex-none items-center gap-1">
                              {href && (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noreferrer"
                                  aria-label={`打开 ${item.title}`}
                                  className="flex h-7 w-7 items-center justify-center rounded-lg bg-black/35 text-white/90 backdrop-blur-sm transition-colors hover:bg-[var(--accent)] hover:text-white"
                                >
                                  <ExternalLink className="h-3.5 w-3.5" />
                                </a>
                              )}
                              <button
                                type="button"
                                aria-label={`移除 ${item.title}`}
                                onClick={() => void handleRemoveMoodboard(item.item_id)}
                                className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg bg-black/35 text-white/90 backdrop-blur-sm transition-colors hover:bg-[var(--danger)] hover:text-white"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                          <div className="pointer-events-none absolute right-3 bottom-2 font-serif text-[44px] leading-none font-bold tracking-tighter opacity-12 select-none">
                            {monogram}
                          </div>
                          <div className="relative z-10 flex flex-col gap-1">
                            <span
                              title={item.title}
                              className="line-clamp-2 text-[13.5px] leading-snug font-semibold tracking-tight"
                            >
                              {item.title}
                            </span>
                            {item.tags.length > 0 && (
                              <div className="flex flex-wrap gap-1">
                                {item.tags.slice(0, 2).map((t) => (
                                  <span
                                    key={t}
                                    style={{ backgroundColor: 'rgba(255,255,255,0.1)', color: palette.fg }}
                                    className="rounded px-1.5 py-0.2 font-mono text-[9px]"
                                  >
                                    #{t}
                                  </span>
                                ))}
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>

                    {/* Compact Caption & Note Footer */}
                    <div className="flex flex-1 flex-col justify-between gap-1.5 p-3">
                      <div>
                        {imgSrc && (
                          <div className="flex items-center justify-between gap-1.5">
                            <span
                              title={item.title}
                              className="truncate text-[12.5px] font-semibold text-[var(--text)]"
                            >
                              {item.title}
                            </span>
                            <span className="flex-none rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9px] text-[var(--muted)] uppercase">
                              {item.provider}
                            </span>
                          </div>
                        )}
                        {item.note && (
                          <p className="m-0 mt-0.5 line-clamp-2 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                            {item.note}
                          </p>
                        )}
                      </div>
                      {imgSrc && item.tags.length > 0 && (
                        <div className="flex flex-wrap gap-1 pt-0.5">
                          {item.tags.slice(0, 3).map((t) => (
                            <span
                              key={t}
                              className="rounded bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </aside>

      <ResourcePickerDrawer
        open={pickerOpen}
        title={`为「${project.title}」情绪板挑选灵感`}
        defaultProvider="references"
        selectedIds={selectedMoodboardIds}
        onClose={() => setPickerOpen(false)}
        onPick={handleAddMoodboard}
      />
    </div>
  );
}
