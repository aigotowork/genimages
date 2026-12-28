import { apiFetch, copyToClipboard, fetchGroupTokens } from '@/shared/api/client';
import {
  useCreateProductEntityMutation,
  useCreateProductFeatureMutation,
  useDeleteProductEntityMutation,
  useDeleteProductFeatureMutation,
  usePatchProductConceptMutation,
  usePatchProductMetaMutation,
  useUpdateProductArchitectureMutation,
  useUpdateProductEntityMutation,
  useUpdateProductFeatureMutation,
} from '@/shared/api/queries';
import type {
  BusinessRule,
  BusinessRuleSeverity,
  DomainEntity,
  EntityAttribute,
  FeatureScope,
  FeatureSpec,
  LifecycleStatus,
  Persona,
  ProductProjectSnapshot,
  TokenExportFormat,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown, renderSimpleMarkdown } from '@/shared/utils/inlineMarkdown';
import { safeImageUrl } from '@/shared/utils/safeHref';
import {
  AlertTriangle,
  ArrowUpRight,
  Boxes,
  Check,
  Code2,
  Copy,
  Edit3,
  FileText,
  Globe,
  Image as ImageIcon,
  ListChecks,
  Palette,
  Plus,
  Save,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useRef, useState } from 'react';

export interface ProductFoundationsViewProps {
  project: ProductProjectSnapshot;
  activeTab?: FoundationsTab;
  onSelectTab?: (tab: FoundationsTab) => void;
  onSelectSlice: (screenId: string) => void;
  onAddScreen?: () => void;
}

type FoundationsTab = 'brief' | 'scope' | 'domain' | 'tokens';

const FEATURE_SCOPE_META: Array<{ id: FeatureScope; label: string; tone: string }> = [
  { id: 'mvp', label: 'MVP', tone: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
  { id: 'v2', label: 'V2', tone: 'bg-[var(--panel-2)] text-[var(--text)]' },
  { id: 'later', label: '后续', tone: 'bg-[var(--panel-2)] text-[var(--muted)]' },
  { id: 'out', label: '不做', tone: 'bg-[var(--danger-soft)]/70 text-[var(--danger)]' },
];

function parseAttributesInput(raw: string): EntityAttribute[] {
  return raw
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .map((part) => {
      const colonIdx = part.indexOf(':');
      if (colonIdx > 0) {
        const name = part.slice(0, colonIdx).trim();
        const type = part.slice(colonIdx + 1).trim() || 'string';
        return { name, type, required: !name.endsWith('?'), note: '' };
      }
      return { name: part, type: 'string', required: !part.endsWith('?'), note: '' };
    })
    .map((attr) => ({
      ...attr,
      name: attr.name.replace(/\?$/, '').trim(),
    }))
    .filter((attr) => Boolean(attr.name));
}

function parseCommaList(raw: string): string[] {
  return raw
    .split(/[,，\n]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

interface PersonaDraft {
  persona_id: string;
  name: string;
  role: string;
  context: string;
  goalsText: string;
  painPointsText: string;
}

const COLOR_GROUP_ORDER = ['背景与表面', '文字与层级', '强调与状态', '其他色值'] as const;

function classifyColorToken(key: string): (typeof COLOR_GROUP_ORDER)[number] {
  const k = key.toLowerCase();
  if (/(bg|surface|canvas|panel|paper|card|mat|ground|base)/.test(k)) return '背景与表面';
  if (/(text|ink|fg|foreground|muted|label|body|heading|border|line)/.test(k)) return '文字与层级';
  if (/(accent|primary|secondary|brand|warn|error|danger|success|ok|amber|emerald|gold|highlight)/.test(k)) {
    return '强调与状态';
  }
  return '其他色值';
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

function parseLines(raw: string): string[] {
  return raw
    .split(/[\n；;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function clampPreviewFontSize(raw: string): string {
  const match = raw.match(/([0-9.]+)\s*(px|rem|em)/i);
  if (!match) return '16px';
  const num = Number.parseFloat(match[1]);
  const unit = match[2].toLowerCase();
  const px = unit === 'px' ? num : num * 16;
  const clamped = Math.max(11, Math.min(36, Math.round(px)));
  return `${clamped}px`;
}

export function ProductFoundationsView({
  project,
  activeTab,
  onSelectTab,
  onSelectSlice,
  onAddScreen,
}: ProductFoundationsViewProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const setView = useUiStore((s) => s.setView);
  const saveConcept = usePatchProductConceptMutation();
  const patchMeta = usePatchProductMetaMutation();
  const createFeature = useCreateProductFeatureMutation();
  const updateFeature = useUpdateProductFeatureMutation();
  const deleteFeature = useDeleteProductFeatureMutation();
  const createEntity = useCreateProductEntityMutation();
  const updateEntity = useUpdateProductEntityMutation();
  const deleteEntity = useDeleteProductEntityMutation();
  const updateArchitecture = useUpdateProductArchitectureMutation();

  const [localTab, setLocalTab] = useState<FoundationsTab>('brief');
  const tab = activeTab ?? localTab;
  const setTab = (next: FoundationsTab) => {
    if (onSelectTab) onSelectTab(next);
    else setLocalTab(next);
  };

  // Brief inline editor state
  const concept = project.concept;
  const [editingBrief, setEditingBrief] = useState(false);
  const [vision, setVision] = useState(concept.vision);
  const [valueProp, setValueProp] = useState(concept.value_proposition);
  const [audience, setAudience] = useState(concept.audience);
  const [bodyMd, setBodyMd] = useState(concept.body_md ?? '');
  const [status, setStatus] = useState<LifecycleStatus>(concept.status ?? 'draft');
  const [principlesText, setPrinciplesText] = useState(concept.experience_principles.join('\n'));
  const [antiGoalsText, setAntiGoalsText] = useState(concept.anti_goals.join('\n'));
  const [personaDrafts, setPersonaDrafts] = useState<PersonaDraft[]>(() => toPersonaDrafts(concept.personas));
  const [liveBaseUrlDraft, setLiveBaseUrlDraft] = useState(project.live_base_url ?? '');
  const [editingLiveUrl, setEditingLiveUrl] = useState(false);
  const personasEditorRef = useRef<HTMLDivElement | null>(null);
  const pendingFocusPersonaRef = useRef(false);

  // Scope (features) state
  const [scopeFilter, setScopeFilter] = useState<FeatureScope | 'all'>('all');
  const [showAddFeature, setShowAddFeature] = useState(false);
  const [newFeatTitle, setNewFeatTitle] = useState('');
  const [newFeatScope, setNewFeatScope] = useState<FeatureScope>('mvp');
  const [newFeatIterationId, setNewFeatIterationId] = useState(project.active_iteration_id ?? '');
  const [newFeatUserValue, setNewFeatUserValue] = useState('');

  // Domain entity create/edit state
  const [showAddEntity, setShowAddEntity] = useState(false);
  const [newEntityName, setNewEntityName] = useState('');
  const [newEntityDesc, setNewEntityDesc] = useState('');
  const [newEntityAttrs, setNewEntityAttrs] = useState('');
  const [newEntityInvariants, setNewEntityInvariants] = useState('');
  const [editingEntityId, setEditingEntityId] = useState<string | null>(null);
  const [editEntityName, setEditEntityName] = useState('');
  const [editEntityDesc, setEditEntityDesc] = useState('');
  const [editEntityAttrs, setEditEntityAttrs] = useState('');
  const [editEntityInvariants, setEditEntityInvariants] = useState('');

  // Business rule create state
  const [showAddRule, setShowAddRule] = useState(false);
  const [newRuleTitle, setNewRuleTitle] = useState('');
  const [newRuleCondition, setNewRuleCondition] = useState('');
  const [newRuleSeverity, setNewRuleSeverity] = useState<BusinessRuleSeverity>('must');

  // Token export state
  const [exportingFmt, setExportingFmt] = useState<TokenExportFormat | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  // TypeScript contract export state
  const [tsLoading, setTsLoading] = useState(false);
  const [tsExport, setTsExport] = useState<{ filename: string; typescript: string } | null>(null);

  useEffect(() => {
    if (project.id) {
      setEditingBrief(false);
      setEditingLiveUrl(false);
      setTsExport(null);
      setShowAddFeature(false);
      setShowAddEntity(false);
      setEditingEntityId(null);
      setShowAddRule(false);
      setNewFeatIterationId(project.active_iteration_id ?? '');
    }
  }, [project.id, project.active_iteration_id]);

  useEffect(() => {
    setLiveBaseUrlDraft(project.live_base_url ?? '');
  }, [project.live_base_url]);

  useEffect(() => {
    setVision(concept.vision);
    setValueProp(concept.value_proposition);
    setAudience(concept.audience);
    setBodyMd(concept.body_md ?? '');
    setStatus(concept.status ?? 'draft');
    setPrinciplesText(concept.experience_principles.join('\n'));
    setAntiGoalsText(concept.anti_goals.join('\n'));
    setPersonaDrafts(toPersonaDrafts(concept.personas));
  }, [concept]);

  useEffect(() => {
    if (!editingBrief || personaDrafts.length === 0 || !pendingFocusPersonaRef.current) return;
    pendingFocusPersonaRef.current = false;
    const container = personasEditorRef.current;
    if (!container) return;
    container.scrollIntoView({ behavior: 'smooth', block: 'center' });
    const inputs = container.querySelectorAll<HTMLInputElement>('input[placeholder="角色名称"]');
    const target = inputs[inputs.length - 1];
    target?.focus();
  }, [editingBrief, personaDrafts.length]);

  const handleOpenAddPersona = () => {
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
    pendingFocusPersonaRef.current = true;
    setEditingBrief(true);
  };

  const screenTitleMap = useMemo(
    () => new Map(project.flow.nodes.map((n) => [n.screen_id, n.title])),
    [project.flow.nodes],
  );

  // Design System tokens
  const ds = project.design_system;
  const colors = useMemo(() => Object.entries(ds?.tokens?.colors ?? {}), [ds?.tokens?.colors]);
  const fonts = useMemo(() => Object.entries(ds?.tokens?.fonts ?? {}), [ds?.tokens?.fonts]);
  const fontSizes = useMemo(() => Object.entries(ds?.tokens?.font_sizes ?? {}), [ds?.tokens?.font_sizes]);
  const spacing = useMemo(() => Object.entries(ds?.tokens?.spacing ?? {}), [ds?.tokens?.spacing]);
  const radii = useMemo(() => Object.entries(ds?.tokens?.radii ?? {}), [ds?.tokens?.radii]);
  const motionRule = ds?.grammar?.responsive_motion?.trim() || '';
  const primaryFontFamily = fonts[0]?.[1] || 'inherit';

  const groupedColors = useMemo(() => {
    const map = new Map<string, Array<[string, string]>>();
    for (const pair of colors) {
      const grp = classifyColorToken(pair[0]);
      const arr = map.get(grp) ?? [];
      arr.push(pair);
      map.set(grp, arr);
    }
    return COLOR_GROUP_ORDER.map((label) => ({ label, items: map.get(label) ?? [] })).filter(
      (g) => g.items.length > 0,
    );
  }, [colors]);

  const features = project.feature_space?.features ?? [];
  const iterations = project.iterations ?? [];
  const iterationTitleMap = useMemo(
    () => new Map(iterations.map((it) => [it.iteration_id, it.title])),
    [iterations],
  );
  const featureScreensMap = useMemo(() => {
    const map = new Map<string, Array<{ screen_id: string; title: string }>>();
    for (const node of project.flow.nodes) {
      for (const fid of node.implements_features ?? []) {
        const arr = map.get(fid) ?? [];
        arr.push({ screen_id: node.screen_id, title: node.title });
        map.set(fid, arr);
      }
    }
    return map;
  }, [project.flow.nodes]);

  const unmappedMvpCount = useMemo(
    () =>
      features.filter((f) => f.scope === 'mvp' && (featureScreensMap.get(f.feature_id)?.length ?? 0) === 0)
        .length,
    [features, featureScreensMap],
  );

  const groupedFeatures = useMemo(() => {
    const targetScopes =
      scopeFilter === 'all' ? FEATURE_SCOPE_META : FEATURE_SCOPE_META.filter((s) => s.id === scopeFilter);
    return targetScopes.map((meta) => ({
      ...meta,
      items: features.filter((f) => f.scope === meta.id),
    }));
  }, [features, scopeFilter]);

  const workspaceAssets = project.assets ?? [];
  const entities = project.architecture?.entities ?? [];
  const rules = project.architecture?.rules ?? [];
  const journeys = project.architecture?.journeys ?? [];
  const nodes = project.flow?.nodes ?? [];

  const isColdStart = features.length === 0 || nodes.length <= 1 || concept.personas.length === 0;
  const step1Done = Boolean(concept.vision?.trim()) && concept.personas.length > 0;
  const step2Done = features.length > 0;
  const step3Done = nodes.length > 0;
  const step4Done = nodes.some(
    (n) =>
      Boolean(n.has_prototype || n.prototype_html?.trim()) ||
      Boolean(n.representation_flags?.visual_comp) ||
      (n.slots ?? []).some((s) => Boolean(s.active_revision?.file_url || s.active_revision?.thumb_url)),
  );
  const coldStartSteps = [
    {
      num: '1',
      label: '完善概念与角色',
      done: step1Done,
      onClick: () => setEditingBrief(true),
    },
    {
      num: '2',
      label: '定义 MVP 功能',
      done: step2Done,
      onClick: () => {
        setTab('scope');
        if (features.length === 0) setShowAddFeature(true);
      },
    },
    {
      num: '3',
      label: '塑造首个页面切片',
      done: step3Done,
      onClick: () => {
        if (nodes[0]) onSelectSlice(nodes[0].screen_id);
        else onAddScreen?.();
      },
    },
    {
      num: '4',
      label: '编写活原型/绑定视觉',
      done: step4Done,
      onClick: () => {
        if (nodes[0]) onSelectSlice(nodes[0].screen_id);
        else onAddScreen?.();
      },
    },
  ];

  const handleCreateFeature = async (e: FormEvent) => {
    e.preventDefault();
    if (!newFeatTitle.trim()) {
      showToast('请填写功能名称');
      return;
    }
    try {
      await createFeature.mutateAsync({
        projectId: project.id,
        payload: {
          title: newFeatTitle.trim(),
          scope: newFeatScope,
          iteration_id: newFeatIterationId || undefined,
          summary: newFeatUserValue.trim() || undefined,
        },
      });
      setNewFeatTitle('');
      setNewFeatUserValue('');
      setShowAddFeature(false);
      showToast('已新增功能条目');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增功能失败');
    }
  };

  const handleUpdateFeatureField = async (
    feat: FeatureSpec,
    patch: { scope?: FeatureScope; status?: LifecycleStatus },
  ) => {
    try {
      await updateFeature.mutateAsync({
        projectId: project.id,
        featureId: feat.feature_id,
        payload: patch,
      });
      showToast('已更新功能状态');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新功能失败');
    }
  };

  const handleDeleteFeature = async (featureId: string) => {
    try {
      await deleteFeature.mutateAsync({ projectId: project.id, featureId });
      showToast('已删除功能');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除功能失败');
    }
  };

  const handleCreateEntity = async (e: FormEvent) => {
    e.preventDefault();
    if (!newEntityName.trim()) {
      showToast('请填写实体名称');
      return;
    }
    try {
      await createEntity.mutateAsync({
        projectId: project.id,
        payload: {
          name: newEntityName.trim(),
          summary: newEntityDesc.trim() || undefined,
          attributes: parseAttributesInput(newEntityAttrs),
          invariants: parseCommaList(newEntityInvariants),
        },
      });
      setNewEntityName('');
      setNewEntityDesc('');
      setNewEntityAttrs('');
      setNewEntityInvariants('');
      setShowAddEntity(false);
      showToast('已新增领域实体');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增实体失败');
    }
  };

  const startEditEntity = (ent: DomainEntity) => {
    setEditingEntityId(ent.entity_id);
    setEditEntityName(ent.name);
    setEditEntityDesc(ent.summary ?? '');
    setEditEntityAttrs(ent.attributes.map((a) => `${a.name}${a.required ? '' : '?'}: ${a.type}`).join(', '));
    setEditEntityInvariants((ent.invariants ?? []).join(', '));
  };

  const handleSaveEntityEdit = async (entityId: string) => {
    if (!editEntityName.trim()) {
      showToast('实体名称不能为空');
      return;
    }
    try {
      await updateEntity.mutateAsync({
        projectId: project.id,
        entityId,
        payload: {
          name: editEntityName.trim(),
          summary: editEntityDesc.trim(),
          attributes: parseAttributesInput(editEntityAttrs),
          invariants: parseCommaList(editEntityInvariants),
        },
      });
      setEditingEntityId(null);
      showToast('已更新领域实体');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '更新实体失败');
    }
  };

  const handleDeleteEntity = async (entityId: string) => {
    try {
      await deleteEntity.mutateAsync({ projectId: project.id, entityId });
      if (editingEntityId === entityId) setEditingEntityId(null);
      showToast('已删除领域实体');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除实体失败');
    }
  };

  const handleCreateRule = async (e: FormEvent) => {
    e.preventDefault();
    if (!newRuleTitle.trim()) {
      showToast('请填写业务规则标题');
      return;
    }
    const nextRule: BusinessRule = {
      rule_id: `rule-${Date.now().toString(36)}`,
      title: newRuleTitle.trim(),
      scope: 'domain',
      severity: newRuleSeverity,
      rule_md: newRuleCondition.trim(),
      linked_refs: [],
    };
    try {
      await updateArchitecture.mutateAsync({
        projectId: project.id,
        payload: { rules: [...rules, nextRule] },
      });
      setNewRuleTitle('');
      setNewRuleCondition('');
      setNewRuleSeverity('must');
      setShowAddRule(false);
      showToast('已新增业务规则');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增业务规则失败');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      await updateArchitecture.mutateAsync({
        projectId: project.id,
        payload: { rules: rules.filter((r) => r.rule_id !== ruleId) },
      });
      showToast('已删除业务规则');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除业务规则失败');
    }
  };

  const handleSaveLiveBaseUrl = async (e?: FormEvent) => {
    e?.preventDefault();
    const trimmed = liveBaseUrlDraft.trim();
    try {
      await patchMeta.mutateAsync({
        projectId: project.id,
        payload: { live_base_url: trimmed },
      });
      setEditingLiveUrl(false);
      showToast(trimmed ? '已保存运行态服务地址' : '已清除运行态服务地址');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存运行态服务地址失败');
    }
  };

  const handleSaveBrief = async () => {
    const cleanedPersonas: Persona[] = personaDrafts
      .filter((p) => p.name.trim())
      .map((p) => ({
        persona_id: p.persona_id,
        name: p.name.trim(),
        role: p.role.trim(),
        context: p.context.trim(),
        goals: parseLines(p.goalsText),
        pain_points: parseLines(p.painPointsText),
      }));
    try {
      await saveConcept.mutateAsync({
        projectId: project.id,
        payload: {
          vision: vision.trim(),
          value_proposition: valueProp.trim(),
          audience: audience.trim(),
          body_md: bodyMd,
          status,
          experience_principles: parseLines(principlesText),
          anti_goals: parseLines(antiGoalsText),
          personas: cleanedPersonas,
        },
      });
      setEditingBrief(false);
      showToast('已保存产品简报');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存简报失败');
    }
  };

  const handleCopyColor = async (token: string, hex: string) => {
    await copyToClipboard(hex, `已复制 ${token}: ${hex}`);
    setCopiedToken(token);
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? null : prev));
    }, 1200);
  };

  const handleExportTokens = async (fmt: TokenExportFormat) => {
    if (!project.visual_group) {
      showToast('尚未关联视觉分组，无法导出 Design Tokens');
      return;
    }
    setExportingFmt(fmt);
    try {
      const res = await fetchGroupTokens(project.visual_group, fmt);
      await copyToClipboard(res.content, `已复制 ${fmt.toUpperCase()} Design Tokens`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 Token 失败');
    } finally {
      setExportingFmt(null);
    }
  };

  const handleExportTypeScript = async () => {
    setTsLoading(true);
    try {
      const res = await apiFetch<{ project_id: string; filename: string; typescript: string }>(
        `/api/products/${encodeURIComponent(project.id)}/export/types`,
      );
      setTsExport({
        filename: res.filename || `${project.id}.contracts.ts`,
        typescript: res.typescript || '',
      });
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出 TypeScript 契约失败');
    } finally {
      setTsLoading(false);
    }
  };

  const SUBTABS: Array<{ id: FoundationsTab; label: string; icon: typeof FileText; count?: number }> = [
    { id: 'brief', label: '产品简报', icon: FileText },
    { id: 'scope', label: '功能范围', icon: ListChecks, count: features.length },
    { id: 'domain', label: '领域与契约', icon: Boxes, count: entities.length + rules.length },
    {
      id: 'tokens',
      label: '设计系统与素材',
      icon: Palette,
      count: colors.length + project.components.length + workspaceAssets.length,
    },
  ];

  return (
    <div className="h-full w-full overflow-y-auto bg-[var(--bg)]">
      <div className="mx-auto flex w-full max-w-[1120px] flex-col px-6 py-7 sm:px-10">
        {/* Editorial Top Header + Sub-tabs */}
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-[var(--border)] pb-4">
          <div className="min-w-0">
            <div className="font-mono text-[10.5px] tracking-widest text-[var(--muted)] uppercase">
              FOUNDATIONS · {project.id}
            </div>
            <h2 className="m-0 mt-1 text-[20px] font-semibold tracking-tight text-[var(--text)]">
              {project.title} · 产品底座
            </h2>
          </div>
          <nav aria-label="产品底座子视图" className="flex items-center gap-1">
            {SUBTABS.map(({ id, label, icon: Icon, count }) => {
              const active = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTab(id)}
                  aria-current={active ? 'page' : undefined}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-lg px-3 py-1.5 text-[12.5px] font-medium transition-colors ${
                    active
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)] ring-1 ring-[var(--border)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Icon className={`h-3.5 w-3.5 ${active ? 'text-[var(--accent)]' : ''}`} />
                  {label}
                  {count != null && count > 0 && (
                    <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums">{count}</span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        {/* TAB 1: 产品简报 */}
        {tab === 'brief' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Cold-start 0->1 Guided Progression Strip */}
            {isColdStart && (
              <section aria-label="0到1起步引导" className="flex flex-col gap-2.5 py-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--accent)] uppercase">
                    0→1 起步引导
                  </span>
                  <span className="font-mono text-[10px] text-[var(--muted)] tabular-nums">
                    已完成 {coldStartSteps.filter((s) => s.done).length}/{coldStartSteps.length}
                  </span>
                </div>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  {coldStartSteps.map((step) => (
                    <button
                      key={step.num}
                      type="button"
                      onClick={step.onClick}
                      className={`group flex min-h-9 cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left transition-colors ${
                        step.done
                          ? 'border-[var(--border)] bg-[var(--panel-2)]/50 text-[var(--text-2)] hover:border-[var(--border-strong)]'
                          : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text)] hover:border-[var(--accent)] hover:bg-[var(--accent-soft)]/35'
                      }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`flex h-4.5 w-4.5 flex-none items-center justify-center rounded-full font-mono text-[10px] font-semibold ${
                            step.done
                              ? 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                              : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                          }`}
                        >
                          {step.done ? <Check className="h-2.5 w-2.5" /> : step.num}
                        </span>
                        <span className="truncate text-[12px] font-medium">{step.label}</span>
                      </span>
                      <ArrowUpRight className="h-3.5 w-3.5 flex-none text-[var(--muted)] transition-colors group-hover:text-[var(--accent)]" />
                    </button>
                  ))}
                </div>
              </section>
            )}

            {/* Vision & Edit Toggle */}
            <section className="flex flex-col gap-4 py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    愿景与产品叙事
                  </span>
                  <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                    {concept.status ?? 'draft'}
                  </span>
                </div>
                {editingBrief ? (
                  <div className="flex items-center gap-2">
                    <select
                      aria-label="简报状态"
                      value={status}
                      onChange={(e) => setStatus(e.target.value as LifecycleStatus)}
                      className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="draft">draft</option>
                      <option value="proposed">proposed</option>
                      <option value="approved">approved</option>
                      <option value="archived">archived</option>
                    </select>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setVision(concept.vision);
                        setValueProp(concept.value_proposition);
                        setAudience(concept.audience);
                        setBodyMd(concept.body_md ?? '');
                        setStatus(concept.status ?? 'draft');
                        setPrinciplesText(concept.experience_principles.join('\n'));
                        setAntiGoalsText(concept.anti_goals.join('\n'));
                        setPersonaDrafts(toPersonaDrafts(concept.personas));
                        setEditingBrief(false);
                      }}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      disabled={saveConcept.isPending}
                      onClick={() => void handleSaveBrief()}
                      className="min-h-8 px-3 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      保存简报
                    </Button>
                  </div>
                ) : (
                  <Button
                    variant="ghost"
                    onClick={() => setEditingBrief(true)}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    编辑简报
                  </Button>
                )}
              </div>

              {editingBrief ? (
                <div className="flex flex-col gap-4">
                  <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                    核心愿景 (Vision)
                    <input
                      aria-label="核心愿景"
                      value={vision}
                      onChange={(e) => setVision(e.target.value)}
                      placeholder="一句话定义这个产品的长期愿景与气质"
                      className="h-10 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-[14px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      核心价值主张
                      <input
                        aria-label="核心价值主张"
                        value={valueProp}
                        onChange={(e) => setValueProp(e.target.value)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      目标受众
                      <input
                        aria-label="目标受众"
                        value={audience}
                        onChange={(e) => setAudience(e.target.value)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                    产品简报正文 (Markdown)
                    <textarea
                      aria-label="产品简报正文"
                      rows={8}
                      value={bodyMd}
                      onChange={(e) => setBodyMd(e.target.value)}
                      placeholder="记录产品背景、核心场景、设计哲学与体验边界…"
                      className="resize-y rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 text-[13px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      体验原则（每行一条）
                      <textarea
                        aria-label="体验原则"
                        rows={4}
                        value={principlesText}
                        onChange={(e) => setPrinciplesText(e.target.value)}
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1.5 text-[12px] font-medium text-[var(--text-2)]">
                      反目标 / 明确不做（每行一条）
                      <textarea
                        aria-label="反目标"
                        rows={4}
                        value={antiGoalsText}
                        onChange={(e) => setAntiGoalsText(e.target.value)}
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>

                  {/* Editable Personas */}
                  <div ref={personasEditorRef} className="flex flex-col gap-3 pt-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[12px] font-medium text-[var(--text-2)]">
                        目标角色 (Personas)
                      </span>
                      <Button
                        variant="ghost"
                        onClick={() =>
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
                          ])
                        }
                        className="min-h-7 px-2 text-xs"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        添加角色
                      </Button>
                    </div>
                    {personaDrafts.map((p, idx) => (
                      <div
                        key={p.persona_id}
                        className="flex flex-col gap-2.5 border-l-2 border-[var(--border-strong)] pl-4"
                      >
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            aria-label={`角色 ${idx + 1} 名称`}
                            value={p.name}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, name: e.target.value } : x)),
                              )
                            }
                            placeholder="角色名称"
                            className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <input
                            aria-label={`角色 ${idx + 1} 身份`}
                            value={p.role}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, role: e.target.value } : x)),
                              )
                            }
                            placeholder="身份 / 场景标签"
                            className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                          />
                          <button
                            type="button"
                            aria-label="删除角色"
                            onClick={() => setPersonaDrafts((prev) => prev.filter((_, i) => i !== idx))}
                            className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <input
                          aria-label={`角色 ${idx + 1} 情境`}
                          value={p.context}
                          onChange={(e) =>
                            setPersonaDrafts((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, context: e.target.value } : x)),
                            )
                          }
                          placeholder="使用情境描述"
                          className="h-8 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)]"
                        />
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <textarea
                            aria-label={`角色 ${idx + 1} 目标`}
                            rows={2}
                            value={p.goalsText}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) => (i === idx ? { ...x, goalsText: e.target.value } : x)),
                              )
                            }
                            placeholder="核心目标（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)]"
                          />
                          <textarea
                            aria-label={`角色 ${idx + 1} 痛点`}
                            rows={2}
                            value={p.painPointsText}
                            onChange={(e) =>
                              setPersonaDrafts((prev) =>
                                prev.map((x, i) =>
                                  i === idx ? { ...x, painPointsText: e.target.value } : x,
                                ),
                              )
                            }
                            placeholder="核心痛点（每行一条）"
                            className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)]"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  <p className="m-0 text-[18px] leading-snug font-medium tracking-tight text-[var(--text)]">
                    {concept.vision ? (
                      renderInlineMarkdown(concept.vision)
                    ) : (
                      <span className="text-[var(--muted)]">尚未填写核心愿景</span>
                    )}
                  </p>
                  {(concept.value_proposition || concept.audience) && (
                    <div className="flex flex-wrap gap-x-8 gap-y-2 text-[12.5px] text-[var(--text-2)]">
                      {concept.value_proposition && (
                        <div>
                          <span className="mr-2 font-mono text-[10.5px] text-[var(--muted)] uppercase">
                            价值
                          </span>
                          {renderInlineMarkdown(concept.value_proposition)}
                        </div>
                      )}
                      {concept.audience && (
                        <div>
                          <span className="mr-2 font-mono text-[10.5px] text-[var(--muted)] uppercase">
                            受众
                          </span>
                          {renderInlineMarkdown(concept.audience)}
                        </div>
                      )}
                    </div>
                  )}
                  {concept.body_md?.trim() ? (
                    <div className="mt-1 flex max-w-[78ch] flex-col gap-2">
                      {renderSimpleMarkdown(concept.body_md)}
                    </div>
                  ) : (
                    <p className="m-0 text-xs text-[var(--muted)]">
                      尚未撰写产品简报正文，点击右上角「编辑简报」补充。
                    </p>
                  )}
                </div>
              )}
            </section>

            {/* Runtime Service Base URL (live_base_url) */}
            <section className="flex flex-col gap-2.5 py-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Globe className="h-3.5 w-3.5 text-[var(--accent)]" />
                  <span className="font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    运行态预览服务地址 (live_base_url)
                  </span>
                </div>
                {!editingLiveUrl && (
                  <Button
                    variant="ghost"
                    onClick={() => setEditingLiveUrl(true)}
                    className="min-h-7.5 px-2.5 text-xs"
                  >
                    <Edit3 className="h-3.5 w-3.5 text-[var(--accent)]" />
                    {project.live_base_url ? '修改地址' : '配置地址'}
                  </Button>
                )}
              </div>
              {editingLiveUrl ? (
                <form
                  onSubmit={(e) => void handleSaveLiveBaseUrl(e)}
                  className="flex flex-wrap items-center gap-2"
                >
                  <input
                    type="url"
                    aria-label="运行态预览服务地址"
                    value={liveBaseUrlDraft}
                    onChange={(e) => setLiveBaseUrlDraft(e.target.value)}
                    placeholder="例如：http://192.168.10.10:3000"
                    className="h-9 min-w-[240px] flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => {
                      setLiveBaseUrlDraft(project.live_base_url ?? '');
                      setEditingLiveUrl(false);
                    }}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    取消
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={patchMeta.isPending}
                    className="min-h-8 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存地址
                  </Button>
                </form>
              ) : project.live_base_url ? (
                <div className="flex items-center gap-2 text-[12.5px]">
                  <code className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[12px] text-[var(--text)]">
                    {project.live_base_url}
                  </code>
                  <span className="text-[11.5px] text-[var(--muted)]">
                    用于单屏「活体 Live」预览与实机探针路由拼接
                  </span>
                </div>
              ) : (
                <p className="m-0 text-xs text-[var(--muted)]">
                  尚未配置运行态服务 URL。配置后可在各页面切片的「活体
                  Live」视图实时嵌入预览并作为探针基准地址。
                </p>
              )}
            </section>

            {/* Experience Principles & Anti-Goals */}
            {!editingBrief && (concept.experience_principles.length > 0 || concept.anti_goals.length > 0) && (
              <section className="grid grid-cols-1 gap-8 py-6 md:grid-cols-2">
                <div className="flex flex-col gap-3">
                  <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    体验原则 ({concept.experience_principles.length})
                  </h3>
                  {concept.experience_principles.length === 0 ? (
                    <p className="m-0 text-xs text-[var(--muted)]">暂未定义</p>
                  ) : (
                    <ol className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {concept.experience_principles.map((item, idx) => (
                        <li
                          key={item}
                          className="flex items-baseline gap-2.5 text-[13px] leading-relaxed text-[var(--text)]"
                        >
                          <span className="font-mono text-[10.5px] text-[var(--accent)] tabular-nums">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <span>{renderInlineMarkdown(item)}</span>
                        </li>
                      ))}
                    </ol>
                  )}
                </div>
                <div className="flex flex-col gap-3">
                  <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    反目标 · 明确不做 ({concept.anti_goals.length})
                  </h3>
                  {concept.anti_goals.length === 0 ? (
                    <p className="m-0 text-xs text-[var(--muted)]">暂未定义</p>
                  ) : (
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                      {concept.anti_goals.map((item) => (
                        <li
                          key={item}
                          className="flex items-baseline gap-2.5 text-[13px] leading-relaxed text-[var(--text-2)]"
                        >
                          <span className="font-mono text-[11px] text-[var(--danger)]">×</span>
                          <span>{renderInlineMarkdown(item)}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {/* Personas */}
            {!editingBrief && (
              <section className="flex flex-col gap-4 py-6">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                    目标角色 ({concept.personas.length})
                  </h3>
                  <Button variant="ghost" onClick={handleOpenAddPersona} className="min-h-7.5 px-2.5 text-xs">
                    <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                    新增角色
                  </Button>
                </div>
                {concept.personas.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-dashed border-[var(--border)] bg-[var(--panel-2)]/40 px-3.5 py-3">
                    <p className="m-0 text-xs text-[var(--muted)]">
                      尚未定义用户角色，补充目标用户有助于后续功能取舍与页面切片设计。
                    </p>
                    <Button
                      variant="ghost"
                      onClick={handleOpenAddPersona}
                      className="min-h-7 px-2 text-xs text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    >
                      <Plus className="h-3 w-3" />
                      新增角色
                    </Button>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-x-10 gap-y-6 md:grid-cols-2">
                    {concept.personas.map((p) => (
                      <div
                        key={p.persona_id}
                        className="flex flex-col gap-2 border-l-2 border-[var(--border-strong)] pl-4"
                      >
                        <div className="flex items-baseline gap-2">
                          <span className="text-[14px] font-semibold text-[var(--text)]">{p.name}</span>
                          {p.role && <span className="text-[12px] text-[var(--muted)]">{p.role}</span>}
                        </div>
                        {p.context && (
                          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(p.context)}
                          </p>
                        )}
                        {p.goals.length > 0 && (
                          <div className="text-[12px] text-[var(--text-2)]">
                            <span className="mr-1.5 font-mono text-[10px] text-[var(--tone-emerald-text)] uppercase">
                              目标
                            </span>
                            {p.goals.join(' · ')}
                          </div>
                        )}
                        {p.pain_points.length > 0 && (
                          <div className="text-[12px] text-[var(--muted)]">
                            <span className="mr-1.5 font-mono text-[10px] text-[var(--danger)] uppercase">
                              痛点
                            </span>
                            {p.pain_points.join(' · ')}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            )}
          </div>
        )}

        {/* TAB 2: 功能范围 */}
        {tab === 'scope' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            <section className="flex flex-wrap items-center justify-between gap-3 py-6">
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-[15px] font-semibold text-[var(--text)]">功能范围与落屏矩阵</span>
                  {unmappedMvpCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-amber-text)]">
                      <AlertTriangle className="h-3 w-3" />
                      {unmappedMvpCount} 项 MVP 未落屏
                    </span>
                  )}
                </div>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--muted)]">
                  共 {features.length} 项功能 · 按 MVP / V2 / 后续 / 不做分层，追踪每个功能的承载切片
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="inline-flex rounded-lg border border-[var(--border)] bg-[var(--panel)] p-0.5">
                  {(['all', 'mvp', 'v2', 'later', 'out'] as const).map((sc) => {
                    const active = scopeFilter === sc;
                    const label =
                      sc === 'all'
                        ? '全部'
                        : (FEATURE_SCOPE_META.find((m) => m.id === sc)?.label ?? sc.toUpperCase());
                    return (
                      <button
                        key={sc}
                        type="button"
                        onClick={() => setScopeFilter(sc)}
                        className={`min-h-7 cursor-pointer rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
                          active
                            ? 'bg-[var(--bg)] text-[var(--accent)] shadow-xs'
                            : 'text-[var(--muted)] hover:text-[var(--text)]'
                        }`}
                      >
                        {label}
                      </button>
                    );
                  })}
                </div>
                <Button
                  variant="primary"
                  onClick={() => setShowAddFeature((v) => !v)}
                  className="min-h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新增功能
                </Button>
              </div>
            </section>

            {showAddFeature && (
              <form
                onSubmit={(e) => void handleCreateFeature(e)}
                className="flex flex-col gap-3 border-l-2 border-[var(--accent)] py-5 pl-4"
              >
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-6">
                    功能标题 *
                    <input
                      required
                      aria-label="功能标题"
                      value={newFeatTitle}
                      onChange={(e) => setNewFeatTitle(e.target.value)}
                      placeholder="例如：项目工作区快捷创建与模板复用"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-3">
                    范围层级
                    <select
                      aria-label="新功能范围"
                      value={newFeatScope}
                      onChange={(e) => setNewFeatScope(e.target.value as FeatureScope)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      {FEATURE_SCOPE_META.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label} ({m.id})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-3">
                    所属迭代
                    <select
                      aria-label="新功能所属迭代"
                      value={newFeatIterationId}
                      onChange={(e) => setNewFeatIterationId(e.target.value)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                    >
                      <option value="">未指定迭代</option>
                      {iterations.map((it) => (
                        <option key={it.iteration_id} value={it.iteration_id}>
                          {it.title}
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                  用户价值 (User Value)
                  <input
                    aria-label="用户价值"
                    value={newFeatUserValue}
                    onChange={(e) => setNewFeatUserValue(e.target.value)}
                    placeholder="一句话说明该功能为用户解决什么痛点或带来什么情绪价值"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <div className="flex justify-end gap-2">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowAddFeature(false)}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    取消
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={createFeature.isPending}
                    className="min-h-8 px-3 text-xs"
                  >
                    <Save className="h-3.5 w-3.5" />
                    保存功能
                  </Button>
                </div>
              </form>
            )}

            {features.length === 0 ? (
              <section className="py-10 text-center text-xs text-[var(--muted)]">
                尚未定义功能范围，点击右上角「新增功能」开始规划 MVP 与后续版本。
              </section>
            ) : (
              groupedFeatures.map((group) => {
                if (scopeFilter === 'all' && group.items.length === 0) return null;
                return (
                  <section key={group.id} className="flex flex-col gap-3 py-6">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold uppercase ${group.tone}`}
                      >
                        {group.label}
                      </span>
                      <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums">
                        {group.items.length} 项
                      </span>
                    </div>
                    {group.items.length === 0 ? (
                      <p className="m-0 text-xs text-[var(--muted)]">该范围下暂无功能条目。</p>
                    ) : (
                      <div className="flex flex-col divide-y divide-[var(--border)]/60">
                        {group.items.map((feat) => {
                          const screens = featureScreensMap.get(feat.feature_id) ?? [];
                          const isUnmappedMvp = feat.scope === 'mvp' && screens.length === 0;
                          const iterTitle = feat.iteration_id
                            ? iterationTitleMap.get(feat.iteration_id)
                            : null;
                          return (
                            <div
                              key={feat.feature_id}
                              className="flex flex-col gap-2 py-3.5 sm:flex-row sm:items-start sm:justify-between"
                            >
                              <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                                <div className="flex flex-wrap items-center gap-2">
                                  <span className="text-[13.5px] font-semibold text-[var(--text)]">
                                    {feat.title}
                                  </span>
                                  <span className="font-mono text-[10.5px] text-[var(--muted)]">
                                    {feat.feature_id}
                                  </span>
                                  {iterTitle && (
                                    <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                                      {iterTitle}
                                    </span>
                                  )}
                                  {isUnmappedMvp && (
                                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-amber-bg)] px-2 py-0.5 font-mono text-[10px] font-semibold text-[var(--tone-amber-text)]">
                                      未落屏
                                    </span>
                                  )}
                                </div>
                                {feat.summary && (
                                  <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                                    {renderInlineMarkdown(feat.summary)}
                                  </p>
                                )}
                                {screens.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="font-mono text-[10px] text-[var(--muted)] uppercase">
                                      承载切片
                                    </span>
                                    {screens.map((sc) => (
                                      <button
                                        key={sc.screen_id}
                                        type="button"
                                        onClick={() => onSelectSlice(sc.screen_id)}
                                        className="inline-flex min-h-7 cursor-pointer items-center gap-0.5 rounded px-1.5 font-mono text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                      >
                                        {sc.title}
                                        <ArrowUpRight className="h-3 w-3" />
                                      </button>
                                    ))}
                                  </div>
                                )}
                              </div>

                              <div className="flex flex-none items-center gap-1.5">
                                <select
                                  aria-label={`${feat.title} 范围`}
                                  value={feat.scope}
                                  disabled={updateFeature.isPending}
                                  onChange={(e) =>
                                    void handleUpdateFeatureField(feat, {
                                      scope: e.target.value as FeatureScope,
                                    })
                                  }
                                  className="h-7.5 min-h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 font-mono text-[11px] text-[var(--text)]"
                                >
                                  <option value="mvp">mvp</option>
                                  <option value="v2">v2</option>
                                  <option value="later">later</option>
                                  <option value="out">out</option>
                                </select>
                                <select
                                  aria-label={`${feat.title} 状态`}
                                  value={feat.status}
                                  disabled={updateFeature.isPending}
                                  onChange={(e) =>
                                    void handleUpdateFeatureField(feat, {
                                      status: e.target.value as LifecycleStatus,
                                    })
                                  }
                                  className="h-7.5 min-h-7 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 font-mono text-[11px] text-[var(--text-2)]"
                                >
                                  <option value="draft">draft</option>
                                  <option value="proposed">proposed</option>
                                  <option value="approved">approved</option>
                                  <option value="archived">archived</option>
                                </select>
                                <button
                                  type="button"
                                  aria-label={`删除功能 ${feat.title}`}
                                  disabled={deleteFeature.isPending}
                                  onClick={() => void handleDeleteFeature(feat.feature_id)}
                                  className="flex h-7.5 w-7.5 min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </section>
                );
              })
            )}
          </div>
        )}

        {/* TAB 4: 设计系统与素材 */}
        {tab === 'tokens' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Header & 1-click Copy Tokens */}
            <section className="flex flex-wrap items-center justify-between gap-3 py-6">
              <div>
                <div className="text-[15px] font-semibold text-[var(--text)]">
                  {ds?.world_name || '尚未锁定视觉世界观'}
                </div>
                {ds?.notes && <p className="m-0 mt-1 text-[12.5px] text-[var(--text-2)]">{ds.notes}</p>}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {project.visual_group && (
                  <>
                    <Button
                      variant="ghost"
                      disabled={exportingFmt === 'css'}
                      onClick={() => void handleExportTokens('css')}
                      className="min-h-8 px-2.5 font-mono text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      复制 CSS
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={exportingFmt === 'w3c-json'}
                      onClick={() => void handleExportTokens('w3c-json')}
                      className="min-h-8 px-2.5 font-mono text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      复制 JSON
                    </Button>
                  </>
                )}
                <Button
                  variant="ghost"
                  onClick={() => {
                    if (project.visual_group) setView(`group:${project.visual_group}`);
                    else setWorkbench('visual');
                  }}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
                  视觉工作台
                </Button>
              </div>
            </section>

            {/* Color Swatches */}
            <section className="flex flex-col gap-5 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                色板秩序 ({colors.length})
              </h3>
              {colors.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义 Color Tokens。</p>
              ) : (
                <div className="flex flex-col gap-5">
                  {groupedColors.map((grp) => (
                    <div key={grp.label} className="flex flex-col gap-2">
                      {groupedColors.length > 1 && (
                        <span className="text-[11.5px] font-medium text-[var(--text-2)]">{grp.label}</span>
                      )}
                      <div className="grid grid-cols-[repeat(auto-fill,minmax(148px,1fr))] gap-3">
                        {grp.items.map(([token, hex]) => {
                          const copied = copiedToken === token;
                          return (
                            <button
                              key={token}
                              type="button"
                              onClick={() => void handleCopyColor(token, hex)}
                              className="group flex cursor-pointer items-center gap-2.5 rounded-lg border border-transparent py-1.5 pr-2 pl-1 text-left transition-colors hover:border-[var(--border)] hover:bg-[var(--panel)]"
                            >
                              <span
                                style={{ backgroundColor: hex }}
                                className="relative flex h-9 w-9 flex-none items-center justify-center rounded-md ring-1 ring-inset ring-black/15"
                              >
                                {copied && <Check className="h-3.5 w-3.5 text-white drop-shadow" />}
                              </span>
                              <span className="flex min-w-0 flex-col">
                                <span className="truncate text-[12px] font-medium text-[var(--text)]">
                                  {token}
                                </span>
                                <span className="font-mono text-[10.5px] text-[var(--muted)]">{hex}</span>
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* Typography Scale (Real-font Aa) */}
            <section className="grid grid-cols-1 gap-8 py-6 lg:grid-cols-12">
              <div className="flex flex-col gap-3 lg:col-span-5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  字体家族 ({fonts.length})
                </h3>
                {fonts.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">未配置字体 Token</p>
                ) : (
                  <div className="flex flex-col divide-y divide-[var(--border)]/60">
                    {fonts.map(([k, val]) => (
                      <div key={k} className="flex items-center justify-between gap-3 py-2.5">
                        <div className="flex min-w-0 items-center gap-3">
                          <span
                            style={{ fontFamily: val }}
                            className="flex h-9 w-9 flex-none items-center justify-center rounded-md border border-[var(--border)] bg-[var(--panel)] text-[18px] font-semibold text-[var(--text)]"
                          >
                            Aa
                          </span>
                          <div className="min-w-0">
                            <div className="font-mono text-[10.5px] text-[var(--muted)] uppercase">{k}</div>
                            <div
                              style={{ fontFamily: val }}
                              title={val}
                              className="truncate text-[12.5px] text-[var(--text)]"
                            >
                              {val}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          aria-label={`复制字体 ${k}`}
                          onClick={() => void copyToClipboard(val, `已复制字体 ${k}`)}
                          className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--accent)]"
                        >
                          <Copy className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-3 lg:col-span-7">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  字阶尺度 ({fontSizes.length})
                </h3>
                {fontSizes.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">未配置字号尺度 Token</p>
                ) : (
                  <div className="flex flex-col divide-y divide-[var(--border)]/60">
                    {fontSizes.map(([scaleKey, sizeVal]) => (
                      <div key={scaleKey} className="flex items-baseline justify-between gap-4 py-2.5">
                        <div className="flex min-w-0 items-baseline gap-3">
                          <span
                            style={{ fontFamily: primaryFontFamily, fontSize: clampPreviewFontSize(sizeVal) }}
                            className="leading-none font-semibold text-[var(--text)]"
                          >
                            Aa
                          </span>
                          <span className="font-mono text-[11.5px] font-medium text-[var(--text-2)]">
                            {scaleKey}
                          </span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">
                          {sizeVal}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </section>

            {/* Spacing / Radii / Motion Tokens */}
            <section className="grid grid-cols-1 gap-8 py-6 md:grid-cols-3">
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  间距 Spacing ({spacing.length})
                </h3>
                {spacing.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">—</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {spacing.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 text-[12px]">
                        <span className="font-mono text-[var(--text-2)]">{k}</span>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  圆角 Radii ({radii.length})
                </h3>
                {radii.length === 0 ? (
                  <p className="m-0 text-xs text-[var(--muted)]">—</p>
                ) : (
                  <div className="flex flex-col gap-1.5">
                    {radii.map(([k, v]) => (
                      <div key={k} className="flex items-center justify-between gap-2 text-[12px]">
                        <div className="flex items-center gap-2">
                          <span
                            style={{ borderRadius: v }}
                            className="h-4 w-4 border border-[var(--accent)]/60 bg-[var(--accent-soft)]"
                          />
                          <span className="font-mono text-[var(--text-2)]">{k}</span>
                        </div>
                        <span className="font-mono text-[11px] text-[var(--muted)] tabular-nums">{v}</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
              <div className="flex flex-col gap-2.5">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  动效与响应 Motion
                </h3>
                <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                  {motionRule || '尚未定义动效节奏与响应式规范。'}
                </p>
              </div>
            </section>

            {/* Product Components Spec */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                产品组件规约 ({project.components.length})
              </h3>
              {project.components.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未登记产品组件规约。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/70">
                  {project.components.map((comp) => (
                    <div key={comp.component_id} className="flex flex-col gap-2.5 py-4">
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2.5">
                          <span className="text-[14px] font-semibold text-[var(--text)]">{comp.name}</span>
                          <span className="font-mono text-[11px] text-[var(--muted)]">
                            {comp.component_id}
                          </span>
                        </div>
                        {comp.used_by_screens.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {comp.used_by_screens.map((sid) => (
                              <button
                                key={sid}
                                type="button"
                                onClick={() => onSelectSlice(sid)}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                              >
                                {screenTitleMap.get(sid) ?? sid}
                                <ArrowUpRight className="h-2.5 w-2.5" />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                      {comp.purpose && (
                        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                          {comp.purpose}
                        </p>
                      )}
                      <div className="flex flex-wrap items-center gap-3 text-[11px]">
                        {comp.states.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-[var(--muted)] uppercase">状态</span>
                            {comp.states.map((st) => (
                              <span
                                key={st}
                                className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                              >
                                {st}
                              </span>
                            ))}
                          </div>
                        )}
                        {comp.region_bindings && comp.region_bindings.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1">
                            <span className="font-mono text-[10px] text-[var(--muted)] uppercase">
                              区域绑定
                            </span>
                            {comp.region_bindings.map((rb) => (
                              <code
                                key={rb}
                                className="rounded bg-[var(--accent-soft)]/70 px-1.5 py-0.5 font-mono text-[10px] text-[var(--accent)]"
                              >
                                {rb}
                              </code>
                            ))}
                          </div>
                        )}
                      </div>
                      {comp.props_ts && (
                        <pre className="m-0 max-h-36 overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3 font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                          {comp.props_ts}
                        </pre>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
            {/* Production Assets */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                生产素材库 · Production Assets ({workspaceAssets.length})
              </h3>
              {workspaceAssets.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未登记项目生产素材。</p>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                  {workspaceAssets.map((asset) => {
                    const thumbSrc = safeImageUrl(asset.thumb_url);
                    const isBound = asset.status === 'bound';
                    const kindLabel = asset.binding?.role || 'asset';
                    return (
                      <div
                        key={asset.asset_id}
                        className="flex items-start gap-3 border-b border-[var(--border)]/70 pb-4"
                      >
                        <div className="flex h-16 w-16 flex-none items-center justify-center overflow-hidden rounded-lg border border-[var(--border)] bg-[var(--panel)]">
                          {thumbSrc ? (
                            <img
                              src={thumbSrc}
                              alt={asset.label || asset.asset_id}
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <ImageIcon className="h-5 w-5 text-[var(--muted)]" />
                          )}
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span className="truncate font-mono text-[12px] font-semibold text-[var(--text)]">
                              {asset.asset_id}
                            </span>
                            <span
                              className={`rounded-full px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                isBound
                                  ? 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                  : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                              }`}
                            >
                              {isBound ? 'bound' : 'missing'}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5 text-[11px] text-[var(--muted)]">
                            <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]">
                              {kindLabel}
                            </span>
                            {asset.label && <span className="truncate">{asset.label}</span>}
                          </div>
                          {asset.used_by_screens.length > 0 && (
                            <div className="mt-0.5 flex flex-wrap items-center gap-1">
                              {asset.used_by_screens.map((sid) => (
                                <button
                                  key={sid}
                                  type="button"
                                  onClick={() => onSelectSlice(sid)}
                                  className="inline-flex min-h-7 cursor-pointer items-center gap-0.5 rounded px-1.5 font-mono text-[10.5px] text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                                >
                                  {screenTitleMap.get(sid) ?? sid}
                                  <ArrowUpRight className="h-2.5 w-2.5" />
                                </button>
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
          </div>
        )}

        {/* TAB 3: 领域模型与契约 */}
        {tab === 'domain' && (
          <div className="flex flex-col divide-y divide-[var(--border)]">
            {/* Top Action Bar */}
            <section className="flex flex-wrap items-center justify-between gap-3 py-6">
              <div>
                <div className="text-[15px] font-semibold text-[var(--text)]">
                  领域实体、状态机与 API 契约
                </div>
                <p className="m-0 mt-0.5 text-[12px] text-[var(--muted)]">
                  {entities.length} 实体 · {rules.length} 业务规则 · {journeys.length} 核心旅程
                </p>
              </div>
              <Button
                variant="primary"
                disabled={tsLoading}
                onClick={() => void handleExportTypeScript()}
                className="min-h-8.5 px-3 text-xs"
              >
                <Code2 className="h-3.5 w-3.5" />
                {tsLoading ? '正在生成…' : '导出 TypeScript 契约'}
              </Button>
            </section>

            {/* Inline Copyable TypeScript Contract Box */}
            {tsExport && (
              <section className="flex flex-col gap-2.5 py-5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[12px] font-semibold text-[var(--text)]">
                    {tsExport.filename}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <Button
                      variant="ghost"
                      onClick={() => void copyToClipboard(tsExport.typescript, '已复制 TypeScript 契约')}
                      className="min-h-7.5 px-2.5 text-xs"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      复制全部
                    </Button>
                    <Button
                      variant="ghost"
                      aria-label="关闭契约预览"
                      onClick={() => setTsExport(null)}
                      className="h-7.5 w-7.5 p-0"
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
                <pre className="m-0 max-h-[380px] overflow-auto rounded-lg border border-[var(--border)] bg-[var(--panel)] p-4 font-mono text-[11.5px] leading-relaxed text-[var(--text)] select-all">
                  {tsExport.typescript}
                </pre>
              </section>
            )}

            {/* Entities */}
            <section className="flex flex-col gap-4 py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  领域实体 ({entities.length})
                </h3>
                <Button
                  variant="ghost"
                  onClick={() => setShowAddEntity((v) => !v)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                  新增实体
                </Button>
              </div>

              {showAddEntity && (
                <form
                  onSubmit={(e) => void handleCreateEntity(e)}
                  className="flex flex-col gap-3 border-l-2 border-[var(--accent)] py-2 pl-4"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                      实体名称 *
                      <input
                        required
                        aria-label="实体名称"
                        value={newEntityName}
                        onChange={(e) => setNewEntityName(e.target.value)}
                        placeholder="例如：WorkspaceItem"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                      实体说明
                      <input
                        aria-label="实体说明"
                        value={newEntityDesc}
                        onChange={(e) => setNewEntityDesc(e.target.value)}
                        placeholder="职责与业务边界"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                      字段属性（逗号分隔，支持 name: type）
                      <input
                        aria-label="实体属性"
                        value={newEntityAttrs}
                        onChange={(e) => setNewEntityAttrs(e.target.value)}
                        placeholder="id: string, status: string, amount: number"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                      不变量（逗号分隔）
                      <input
                        aria-label="实体不变量"
                        value={newEntityInvariants}
                        onChange={(e) => setNewEntityInvariants(e.target.value)}
                        placeholder="已发布后不可修改主键, 数量必须大于 0"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowAddEntity(false)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={createEntity.isPending}
                      className="min-h-8 px-3 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      保存实体
                    </Button>
                  </div>
                </form>
              )}

              {entities.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未建模领域实体。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/70">
                  {entities.map((ent) => {
                    const isEditing = editingEntityId === ent.entity_id;
                    return (
                      <div key={ent.entity_id} className="flex flex-col gap-3 py-5 first:pt-1">
                        {isEditing ? (
                          <div className="flex flex-col gap-3 border-l-2 border-[var(--accent)] pl-4">
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <input
                                aria-label="编辑实体名称"
                                value={editEntityName}
                                onChange={(e) => setEditEntityName(e.target.value)}
                                placeholder="实体名称"
                                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                              />
                              <input
                                aria-label="编辑实体说明"
                                value={editEntityDesc}
                                onChange={(e) => setEditEntityDesc(e.target.value)}
                                placeholder="实体说明"
                                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                              />
                            </div>
                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                              <input
                                aria-label="编辑实体属性"
                                value={editEntityAttrs}
                                onChange={(e) => setEditEntityAttrs(e.target.value)}
                                placeholder="字段属性（逗号分隔）"
                                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                              />
                              <input
                                aria-label="编辑实体不变量"
                                value={editEntityInvariants}
                                onChange={(e) => setEditEntityInvariants(e.target.value)}
                                placeholder="不变量（逗号分隔）"
                                className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                              />
                            </div>
                            <div className="flex justify-end gap-2">
                              <Button
                                type="button"
                                variant="ghost"
                                onClick={() => setEditingEntityId(null)}
                                className="min-h-8 px-2.5 text-xs"
                              >
                                取消
                              </Button>
                              <Button
                                type="button"
                                variant="primary"
                                disabled={updateEntity.isPending}
                                onClick={() => void handleSaveEntityEdit(ent.entity_id)}
                                className="min-h-8 px-3 text-xs"
                              >
                                <Save className="h-3.5 w-3.5" />
                                保存修改
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex flex-wrap items-baseline gap-2.5">
                                <span className="text-[15px] font-semibold text-[var(--text)]">
                                  {ent.name}
                                </span>
                                <span className="font-mono text-[11px] text-[var(--muted)]">
                                  {ent.entity_id}
                                </span>
                              </div>
                              <div className="flex items-center gap-2">
                                {ent.state_machine && ent.state_machine.states.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1">
                                    {ent.state_machine.states.map((st) => {
                                      const isInit = st === ent.state_machine?.initial;
                                      return (
                                        <span
                                          key={st}
                                          className={`rounded-full px-2 py-0.5 font-mono text-[10px] ${
                                            isInit
                                              ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                                              : 'bg-[var(--panel-2)] text-[var(--text-2)]'
                                          }`}
                                        >
                                          {st}
                                          {isInit ? ' · init' : ''}
                                        </span>
                                      );
                                    })}
                                  </div>
                                )}
                                <button
                                  type="button"
                                  aria-label={`编辑实体 ${ent.name}`}
                                  onClick={() => startEditEntity(ent)}
                                  className="flex h-7.5 w-7.5 min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--accent)]"
                                >
                                  <Edit3 className="h-3.5 w-3.5" />
                                </button>
                                <button
                                  type="button"
                                  aria-label={`删除实体 ${ent.name}`}
                                  disabled={deleteEntity.isPending}
                                  onClick={() => void handleDeleteEntity(ent.entity_id)}
                                  className="flex h-7.5 w-7.5 min-h-7 min-w-7 cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {ent.summary && (
                              <p className="m-0 text-[13px] leading-relaxed text-[var(--text-2)]">
                                {renderInlineMarkdown(ent.summary)}
                              </p>
                            )}

                            {/* Attributes */}
                            {ent.attributes.length > 0 && (
                              <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 border-l-2 border-[var(--border)] pl-3.5 sm:grid-cols-2">
                                {ent.attributes.map((attr) => (
                                  <div
                                    key={attr.name}
                                    className="flex items-baseline justify-between gap-2 text-[12px]"
                                  >
                                    <span className="font-mono text-[var(--text)]">
                                      {attr.name}
                                      {attr.required ? '' : '?'}
                                    </span>
                                    <span className="truncate font-mono text-[11px] text-[var(--muted)]">
                                      {attr.type}
                                      {attr.note ? ` · ${attr.note}` : ''}
                                    </span>
                                  </div>
                                ))}
                              </div>
                            )}

                            {/* Invariants */}
                            {ent.invariants && ent.invariants.length > 0 && (
                              <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-[var(--text-2)]">
                                <span className="font-mono text-[10px] text-[var(--muted)] uppercase">
                                  不变量
                                </span>
                                {ent.invariants.map((inv) => (
                                  <span
                                    key={inv}
                                    className="rounded bg-[var(--panel-2)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                                  >
                                    {inv}
                                  </span>
                                ))}
                              </div>
                            )}

                            {/* Commands (API Contracts) */}
                            {ent.commands && ent.commands.length > 0 && (
                              <div className="flex flex-col gap-1.5 pt-1">
                                <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                                  API Commands
                                </span>
                                <div className="flex flex-col gap-1">
                                  {ent.commands.map((cmd) => (
                                    <div
                                      key={`${ent.entity_id}-${cmd.name}`}
                                      className="flex flex-wrap items-baseline gap-2 text-[12px]"
                                    >
                                      {cmd.method && (
                                        <span className="rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[10px] font-semibold text-[var(--accent)] uppercase">
                                          {cmd.method}
                                        </span>
                                      )}
                                      <span className="font-mono font-medium text-[var(--text)]">
                                        {cmd.name}
                                      </span>
                                      {cmd.endpoint && (
                                        <span className="font-mono text-[11px] text-[var(--muted)]">
                                          {cmd.endpoint}
                                        </span>
                                      )}
                                      {cmd.summary && (
                                        <span className="text-[var(--text-2)]">— {cmd.summary}</span>
                                      )}
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Business Rules */}
            <section className="flex flex-col gap-3 py-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  业务规则与不变量 ({rules.length})
                </h3>
                <Button
                  variant="ghost"
                  onClick={() => setShowAddRule((v) => !v)}
                  className="min-h-8 px-2.5 text-xs"
                >
                  <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                  新增业务规则
                </Button>
              </div>

              {showAddRule && (
                <form
                  onSubmit={(e) => void handleCreateRule(e)}
                  className="flex flex-col gap-3 border-l-2 border-[var(--accent)] py-2 pl-4"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-12">
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-9">
                      规则标题 *
                      <input
                        required
                        aria-label="业务规则标题"
                        value={newRuleTitle}
                        onChange={(e) => setNewRuleTitle(e.target.value)}
                        placeholder="例如：已归档记录禁止直接覆盖正文"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </label>
                    <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)] sm:col-span-3">
                      约束级别
                      <select
                        aria-label="业务规则级别"
                        value={newRuleSeverity}
                        onChange={(e) => setNewRuleSeverity(e.target.value as BusinessRuleSeverity)}
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                      >
                        <option value="must">must</option>
                        <option value="should">should</option>
                      </select>
                    </label>
                  </div>
                  <label className="flex flex-col gap-1 text-[11.5px] font-medium text-[var(--text-2)]">
                    规则条件 / 约束描述 (Markdown)
                    <textarea
                      aria-label="规则条件"
                      rows={2}
                      value={newRuleCondition}
                      onChange={(e) => setNewRuleCondition(e.target.value)}
                      placeholder="描述触发条件、前置不变量与违规行为处理…"
                      className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </label>
                  <div className="flex justify-end gap-2">
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setShowAddRule(false)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      type="submit"
                      variant="primary"
                      disabled={updateArchitecture.isPending}
                      className="min-h-8 px-3 text-xs"
                    >
                      <Save className="h-3.5 w-3.5" />
                      保存规则
                    </Button>
                  </div>
                </form>
              )}

              {rules.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义业务规则。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/60">
                  {rules.map((r) => (
                    <div key={r.rule_id} className="flex items-start justify-between gap-3 py-3">
                      <div className="flex min-w-0 flex-1 flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                              r.severity === 'must'
                                ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                : 'bg-[var(--panel-2)] text-[var(--text-2)]'
                            }`}
                          >
                            {r.severity}
                          </span>
                          <span className="text-[13px] font-medium text-[var(--text)]">{r.title}</span>
                          <span className="font-mono text-[10.5px] text-[var(--muted)]">{r.scope}</span>
                        </div>
                        {r.rule_md && (
                          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(r.rule_md)}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        aria-label={`删除业务规则 ${r.title}`}
                        disabled={updateArchitecture.isPending}
                        onClick={() => void handleDeleteRule(r.rule_id)}
                        className="flex h-7.5 w-7.5 min-h-7 min-w-7 flex-none cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </section>

            {/* User Journeys */}
            <section className="flex flex-col gap-4 py-6">
              <h3 className="m-0 font-mono text-[10.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                核心用户旅程 ({journeys.length})
              </h3>
              {journeys.length === 0 ? (
                <p className="m-0 text-xs text-[var(--muted)]">尚未定义用户旅程。</p>
              ) : (
                <div className="flex flex-col divide-y divide-[var(--border)]/60">
                  {journeys.map((j) => (
                    <div key={j.journey_id} className="flex flex-col gap-2.5 py-4">
                      <div>
                        <div className="text-[14px] font-semibold text-[var(--text)]">{j.title}</div>
                        {j.goal && <div className="mt-0.5 text-[12.5px] text-[var(--text-2)]">{j.goal}</div>}
                      </div>
                      {j.steps.length > 0 && (
                        <ol className="m-0 flex list-none flex-col gap-1.5 border-l-2 border-[var(--border)] pl-3.5">
                          {j.steps.map((st, idx) => (
                            <li
                              key={`${j.journey_id}-st-${idx}`}
                              className="flex flex-wrap items-baseline gap-2 text-[12.5px]"
                            >
                              <span className="font-mono text-[10.5px] text-[var(--muted)] tabular-nums">
                                {String(idx + 1).padStart(2, '0')}
                              </span>
                              <button
                                type="button"
                                onClick={() => onSelectSlice(st.screen_id)}
                                className="inline-flex cursor-pointer items-center gap-0.5 rounded px-1.5 py-0.5 font-mono text-[11px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                              >
                                {screenTitleMap.get(st.screen_id) ?? st.screen_id}
                                <ArrowUpRight className="h-3 w-3" />
                              </button>
                              <span className="text-[var(--text)]">{st.action}</span>
                              {st.outcome && <span className="text-[var(--muted)]">→ {st.outcome}</span>}
                            </li>
                          ))}
                        </ol>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}
      </div>
    </div>
  );
}
