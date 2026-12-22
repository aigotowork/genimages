import {
  useDecideProductExplorationMutation,
  usePatchProductComponentMutation,
  usePatchProductScreenMutation,
  useUpdateProductExplorationMutation,
} from '@/shared/api/queries';
import type {
  ExplorationTopic,
  MoodboardItem,
  ProductProjectSnapshot,
  ResourceCatalogItem,
  ResourceRef,
  ScreenNode,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { LiveComponentSandbox } from '@/shared/ui/LiveComponentSandbox';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import {
  Box,
  Check,
  Code2,
  ExternalLink,
  Layers,
  Maximize2,
  Pin,
  Plus,
  Save,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { ResourcePickerDrawer } from './ResourcePickerDrawer';
import type { SelectedDeskObject } from './sliceTypes';

export interface SliceInspectorRailProps {
  project: ProductProjectSnapshot;
  selected: SelectedDeskObject;
  onClose: () => void;
  onOpenFullStudio: (
    screenId: string,
    initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit',
  ) => void;
}

function formatBbox(bbox: [number, number, number, number]): string {
  const [x, y, w, h] = bbox;
  const isUnit = Math.max(x, y, w, h) <= 1.001;
  const vals = isUnit ? [x * 100, y * 100, w * 100, h * 100] : [x, y, w, h];
  return vals.map((v) => `${Math.round(v)}%`).join(' · ');
}

function BreadboardInspector({
  project,
  node,
  onOpenFullStudio,
}: {
  project: ProductProjectSnapshot;
  node: ScreenNode;
  onOpenFullStudio: SliceInspectorRailProps['onOpenFullStudio'];
}) {
  const [specDraft, setSpecDraft] = useState(node.spec_md ?? '');
  const patchScreen = usePatchProductScreenMutation();
  const showToast = useToastStore((s) => s.showToast);

  useEffect(() => {
    setSpecDraft(node.spec_md ?? '');
  }, [node.spec_md]);

  const allFeatures = project.feature_space?.features ?? [];
  const allEntities = project.architecture?.entities ?? [];
  const boundFeatureIds = useMemo(() => new Set(node.implements_features ?? []), [node.implements_features]);
  const boundEntityIds = useMemo(() => new Set(node.touches_entities ?? []), [node.touches_entities]);
  const orphanFeatureIds = useMemo(
    () => (node.implements_features ?? []).filter((fid) => !allFeatures.some((f) => f.feature_id === fid)),
    [node.implements_features, allFeatures],
  );
  const orphanEntityIds = useMemo(
    () => (node.touches_entities ?? []).filter((eid) => !allEntities.some((e) => e.entity_id === eid)),
    [node.touches_entities, allEntities],
  );

  const dirty = specDraft !== (node.spec_md ?? '');

  const handleSaveSpec = async () => {
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: { spec_md: specDraft },
      });
      showToast('页面规约已保存');
    } catch {
      showToast('保存规约失败');
    }
  };

  const handleToggleFeature = async (featureId: string, label: string) => {
    const current = node.implements_features ?? [];
    const exists = current.includes(featureId);
    const next = exists ? current.filter((id) => id !== featureId) : [...current, featureId];
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: { implements_features: next },
      });
      showToast(exists ? `已取消关联功能：${label}` : `已关联功能：${label}`);
    } catch {
      showToast('更新功能关联失败');
    }
  };

  const handleToggleEntity = async (entityId: string, label: string) => {
    const current = node.touches_entities ?? [];
    const exists = current.includes(entityId);
    const next = exists ? current.filter((id) => id !== entityId) : [...current, entityId];
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: { touches_entities: next },
      });
      showToast(exists ? `已取消关联实体：${label}` : `已关联实体：${label}`);
    } catch {
      showToast('更新实体关联失败');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-1.5">
        <div className="flex items-center justify-between">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            页面规约 SPEC.MD
          </span>
          <span className="font-mono text-[10px] text-[var(--muted)]">{node.route}</span>
        </div>
        <textarea
          aria-label="页面规约 Markdown"
          value={specDraft}
          onChange={(e) => setSpecDraft(e.target.value)}
          rows={9}
          placeholder="编写本页的核心目标、交互状态、边界条件与数据契约…"
          className="w-full resize-y rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 font-mono text-[11.5px] leading-relaxed text-[var(--text)] outline-none focus:border-[var(--accent)] focus:bg-[var(--panel)]"
        />
        <div className="flex items-center justify-between gap-2">
          <Button
            variant="primary"
            disabled={!dirty || patchScreen.isPending}
            onClick={() => void handleSaveSpec()}
            className="h-8 px-3 text-[11.5px]"
          >
            <Save className="h-3.5 w-3.5" />
            {patchScreen.isPending ? '保存中…' : '保存规约'}
          </Button>
          <Button
            variant="ghost"
            onClick={() => onOpenFullStudio(node.screen_id, 'wireframe')}
            className="h-8 px-2.5 text-[11.5px]"
          >
            <Maximize2 className="h-3 w-3" />
            完整面包板编辑
          </Button>
        </div>
      </div>

      {/* Carried features */}
      <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            承载功能 FEATURES ({boundFeatureIds.size}/{allFeatures.length})
          </span>
          <span className="font-mono text-[9.5px] text-[var(--muted)]">点击切换绑定</span>
        </div>
        {allFeatures.length === 0 && orphanFeatureIds.length === 0 ? (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">项目暂无已定义功能点。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {allFeatures.map((feat) => {
              const active = boundFeatureIds.has(feat.feature_id);
              return (
                <button
                  key={feat.feature_id}
                  type="button"
                  aria-pressed={active}
                  disabled={patchScreen.isPending}
                  onClick={() => void handleToggleFeature(feat.feature_id, feat.title)}
                  title={`${feat.title} (${feat.scope}·${feat.priority})${feat.summary ? ` — ${feat.summary}` : ''}`}
                  className={`inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel-2)]/70 text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  {active ? (
                    <Check className="h-3 w-3 flex-none" />
                  ) : (
                    <Plus className="h-3 w-3 flex-none text-[var(--muted)]" />
                  )}
                  <span className="truncate">{feat.title}</span>
                  <span className="flex-none font-mono text-[9px] uppercase opacity-75">{feat.priority}</span>
                </button>
              );
            })}
            {orphanFeatureIds.map((fid) => (
              <button
                key={fid}
                type="button"
                aria-pressed
                disabled={patchScreen.isPending}
                onClick={() => void handleToggleFeature(fid, fid)}
                title={`移除未在功能库找到的关联 ${fid}`}
                className="inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[10.5px] font-medium text-[var(--accent)] transition-colors disabled:opacity-50"
              >
                <Check className="h-3 w-3 flex-none" />
                <span className="truncate">{fid}</span>
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Touched entities */}
      <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3.5">
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            触及领域实体 ENTITIES ({boundEntityIds.size}/{allEntities.length})
          </span>
          <span className="font-mono text-[9.5px] text-[var(--muted)]">点击切换绑定</span>
        </div>
        {allEntities.length === 0 && orphanEntityIds.length === 0 ? (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">项目暂无已定义领域实体。</p>
        ) : (
          <div className="flex flex-wrap gap-1.5">
            {allEntities.map((ent) => {
              const active = boundEntityIds.has(ent.entity_id);
              return (
                <button
                  key={ent.entity_id}
                  type="button"
                  aria-pressed={active}
                  disabled={patchScreen.isPending}
                  onClick={() => void handleToggleEntity(ent.entity_id, ent.name)}
                  title={ent.summary ? `${ent.name} — ${ent.summary}` : ent.name}
                  className={`inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] transition-colors disabled:opacity-50 ${
                    active
                      ? 'border-[var(--accent-border)] bg-[var(--accent-soft)] font-medium text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel-2)]/70 text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  {active ? (
                    <Check className="h-3 w-3 flex-none" />
                  ) : (
                    <Box className="h-3 w-3 flex-none text-[var(--muted)]" />
                  )}
                  <span className="truncate">{ent.name}</span>
                </button>
              );
            })}
            {orphanEntityIds.map((eid) => (
              <button
                key={eid}
                type="button"
                aria-pressed
                disabled={patchScreen.isPending}
                onClick={() => void handleToggleEntity(eid, eid)}
                title={`移除未在架构实体找到的关联 ${eid}`}
                className="inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-1 font-mono text-[10.5px] font-medium text-[var(--accent)] transition-colors disabled:opacity-50"
              >
                <Check className="h-3 w-3 flex-none" />
                <span className="truncate">{eid}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function CompInspector({
  project,
  node,
  onOpenFullStudio,
}: {
  project: ProductProjectSnapshot;
  node: ScreenNode;
  onOpenFullStudio: SliceInspectorRailProps['onOpenFullStudio'];
}) {
  const regions = node.regions ?? [];
  const rawComponents = node.effective_components ?? [];
  const components = useMemo(() => {
    const byId = new Map((project.components ?? []).map((c) => [c.component_id, c]));
    return rawComponents.map((c) => byId.get(c.component_id) ?? c);
  }, [project.components, rawComponents]);
  const assets = node.bound_assets ?? [];
  const patchComponent = usePatchProductComponentMutation();
  const showToast = useToastStore((s) => s.showToast);
  const [savingCompId, setSavingCompId] = useState<string | null>(null);

  const handleSaveComponentPreview = async (componentId: string, name: string, html: string) => {
    setSavingCompId(componentId);
    try {
      await patchComponent.mutateAsync({
        projectId: project.id,
        componentId,
        payload: { preview_html: html },
      });
      showToast(`已保存活体组件：${name}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存活体组件失败');
    } finally {
      setSavingCompId(null);
    }
  };

  return (
    <div className="flex flex-col gap-4">
      <Button
        variant="primary"
        onClick={() => onOpenFullStudio(node.screen_id, 'comp')}
        className="h-8 w-full text-[11.5px]"
      >
        <Maximize2 className="h-3.5 w-3.5" />
        打开 v1/v2 版本与全屏批注工作台
      </Button>

      {/* Regions */}
      <div className="flex flex-col gap-1.5">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
          视觉区域映射 REGIONS ({regions.length})
        </span>
        {regions.length === 0 ? (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">当前基准图尚未标注区域坐标。</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {regions.map((r) => (
              <div
                key={r.region_id}
                className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/70 px-2.5 py-2"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="truncate font-mono text-[11px] font-semibold text-[var(--text)]">
                    {r.label || r.region_id}
                  </span>
                  {r.role && (
                    <span className="flex-none rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--accent)]">
                      {r.role}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono text-[10px] text-[var(--muted)] tabular-nums">
                  bbox: {formatBbox(r.bbox)}
                </div>
                {r.notes && (
                  <p className="mt-1 mb-0 text-[11px] leading-snug text-[var(--text-2)]">{r.notes}</p>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Effective components */}
      <div className="flex flex-col gap-2 border-t border-[var(--border)] pt-3.5">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
          组件契约 COMPONENTS ({components.length})
        </span>
        {components.length === 0 ? (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">暂无绑定的组件契约。</p>
        ) : (
          <div className="flex flex-col gap-2.5">
            {components.map((comp) => (
              <div
                key={comp.component_id}
                className="flex flex-col gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/65 p-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[12px] font-semibold text-[var(--text)]">{comp.name}</span>
                  <span className="font-mono text-[9.5px] text-[var(--muted)]">{comp.component_id}</span>
                </div>
                {comp.purpose && (
                  <p className="m-0 text-[11px] leading-snug text-[var(--text-2)]">{comp.purpose}</p>
                )}
                <LiveComponentSandbox
                  component={comp}
                  compact
                  isSaving={savingCompId === comp.component_id}
                  onSavePreviewHtml={(html) => handleSaveComponentPreview(comp.component_id, comp.name, html)}
                />
                {comp.states.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {comp.states.map((st) => (
                      <span
                        key={st}
                        className="rounded border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)]"
                      >
                        {st}
                      </span>
                    ))}
                  </div>
                )}
                {comp.props_ts && (
                  <pre className="m-0 overflow-x-auto rounded-md border border-[var(--border)] bg-[#161513] p-2 font-mono text-[10px] leading-relaxed text-[#eceae4]">
                    {comp.props_ts}
                  </pre>
                )}
                {(comp.a11y_rules?.length ?? 0) > 0 && (
                  <ul className="m-0 flex list-disc flex-col gap-0.5 pl-4 text-[10.5px] text-[var(--muted)]">
                    {(comp.a11y_rules ?? []).map((rule) => (
                      <li key={rule}>{rule}</li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Bound assets */}
      <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-3.5">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
          绑定素材 BOUND ASSETS ({assets.length})
        </span>
        {assets.length === 0 ? (
          <p className="m-0 text-[11.5px] text-[var(--muted)]">暂无绑定素材。</p>
        ) : (
          <div className="flex flex-col gap-1.5">
            {assets.map((asset) => {
              const imgSrc = safeImageUrl(asset.uri ?? '');
              return (
                <div
                  key={`${asset.provider}:${asset.resource_id}`}
                  className="flex items-center gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/70 p-2"
                >
                  <div className="flex h-9 w-11 flex-none items-center justify-center overflow-hidden rounded bg-[#161513]">
                    {imgSrc ? (
                      <SmartImage
                        src={imgSrc}
                        alt={asset.title ?? asset.resource_id}
                        className="h-full w-full object-contain"
                      />
                    ) : (
                      <Layers className="h-3.5 w-3.5 text-white/45" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[11.5px] font-medium text-[var(--text)]">
                      {asset.title || asset.resource_id}
                    </div>
                    <div className="truncate font-mono text-[9.5px] text-[var(--muted)]">
                      {asset.provider} · {asset.role}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

function PrototypeInspector({
  project,
  node,
  onOpenFullStudio,
}: {
  project: ProductProjectSnapshot;
  node: ScreenNode;
  onOpenFullStudio: SliceInspectorRailProps['onOpenFullStudio'];
}) {
  const [htmlDraft, setHtmlDraft] = useState(node.prototype_html ?? '');
  const patchScreen = usePatchProductScreenMutation();
  const showToast = useToastStore((s) => s.showToast);

  useEffect(() => {
    setHtmlDraft(node.prototype_html ?? '');
  }, [node.prototype_html]);

  const dirty = htmlDraft !== (node.prototype_html ?? '');

  const handleSaveHtml = async () => {
    try {
      await patchScreen.mutateAsync({
        projectId: project.id,
        screenId: node.screen_id,
        payload: { prototype_html: htmlDraft },
      });
      showToast('活原型已保存，画布实时刷新');
    } catch {
      showToast('保存活原型失败');
    }
  };

  return (
    <div className="flex h-full flex-col gap-3">
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
          HTML 活原型源码
        </span>
        <span className="font-mono text-[10px] text-[var(--muted)] tabular-nums">
          {htmlDraft.length} chars
        </span>
      </div>

      <textarea
        aria-label="活原型 HTML 代码编辑器"
        value={htmlDraft}
        onChange={(e) => setHtmlDraft(e.target.value)}
        spellCheck={false}
        placeholder="<!doctype html><html>...</html>"
        className="min-h-[380px] flex-1 resize-none rounded-lg border border-[var(--border-strong)]/70 bg-[#161513] p-3 font-mono text-[11px] leading-relaxed text-[#eceae4] outline-none focus:border-[var(--accent)]"
      />

      <div className="flex items-center justify-between gap-2">
        <Button
          variant="primary"
          disabled={!dirty || patchScreen.isPending}
          onClick={() => void handleSaveHtml()}
          className="h-8 flex-1 text-[11.5px]"
        >
          <Save className="h-3.5 w-3.5" />
          {patchScreen.isPending ? '保存中…' : '保存活原型'}
        </Button>
        {Boolean(project.live_base_url?.trim()) && (
          <Button
            variant="ghost"
            onClick={() => onOpenFullStudio(node.screen_id, 'live')}
            className="h-8 px-2.5 text-[11.5px]"
          >
            <ExternalLink className="h-3 w-3" />
            运行态
          </Button>
        )}
      </div>
    </div>
  );
}

function ExplorationInspector({
  project,
  topic,
}: {
  project: ProductProjectSnapshot;
  topic: ExplorationTopic;
}) {
  const [chosenOptId, setChosenOptId] = useState(topic.chosen_option_id || topic.options[0]?.option_id || '');
  const [rationale, setRationale] = useState('');
  const [promoteScreenId, setPromoteScreenId] = useState('');
  const [attachTargetOptId, setAttachTargetOptId] = useState<string | null>(null);

  const updateExploration = useUpdateProductExplorationMutation();
  const decideExploration = useDecideProductExplorationMutation();
  const showToast = useToastStore((s) => s.showToast);

  useEffect(() => {
    setChosenOptId(topic.chosen_option_id || topic.options[0]?.option_id || '');
    setRationale('');
  }, [topic.chosen_option_id, topic.options]);

  const handleAttachRef = async (item: ResourceCatalogItem, note: string) => {
    if (!attachTargetOptId) return;
    const newRef: ResourceRef = {
      resource_id: item.resource_id,
      provider: item.provider,
      kind: 'external_ref',
      role: 'inspiration',
      uri: item.image_url || item.url,
      title: item.title,
      metadata: note ? { note } : undefined,
    };
    const nextOptions = topic.options.map((opt) =>
      opt.option_id === attachTargetOptId ? { ...opt, attachments: [...opt.attachments, newRef] } : opt,
    );
    try {
      await updateExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: { options: nextOptions },
      });
      showToast(`已为方案贴入参考图：${item.title}`);
      setAttachTargetOptId(null);
    } catch {
      showToast('贴入参考图失败');
    }
  };

  const handleDecide = async () => {
    if (!chosenOptId) return;
    try {
      await decideExploration.mutateAsync({
        projectId: project.id,
        topicId: topic.topic_id,
        payload: {
          option_id: chosenOptId,
          rationale_md: rationale.trim() || undefined,
          promote_to_screen_id: promoteScreenId || undefined,
        },
      });
      showToast(promoteScreenId ? '已拍板并晋升至目标页面' : '已确认拍板并写入决策记录');
    } catch {
      showToast('拍板失败，请稍后重试');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {topic.problem_md && (
        <p className="m-0 rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/70 p-2.5 text-[11.5px] leading-relaxed text-[var(--text-2)]">
          {topic.problem_md}
        </p>
      )}

      <div className="flex flex-col gap-2.5">
        {topic.options.map((opt, idx) => {
          const selected = chosenOptId === opt.option_id;
          const imgs = opt.attachments
            .map((a) => ({ a, src: safeImageUrl(a.uri ?? '') }))
            .filter((x): x is { a: ResourceRef; src: string } => Boolean(x.src));
          return (
            <div
              key={opt.option_id}
              className={`flex flex-col gap-2 rounded-xl border p-2.5 transition-colors ${
                selected
                  ? 'border-[var(--accent)] bg-[var(--accent-soft)]/30'
                  : 'border-[var(--border)] bg-[var(--panel-2)]/50'
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setChosenOptId(opt.option_id)}
                  className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
                >
                  <span
                    className={`flex h-4 w-4 flex-none items-center justify-center rounded-full border ${
                      selected
                        ? 'border-[var(--accent)] bg-[var(--accent)] text-white'
                        : 'border-[var(--border-strong)] bg-[var(--panel)]'
                    }`}
                  >
                    {selected && <Check className="h-2.5 w-2.5" />}
                  </span>
                  <span className="truncate text-[12px] font-semibold text-[var(--text)]">
                    {String.fromCharCode(65 + idx)} · {opt.title}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setAttachTargetOptId(opt.option_id)}
                  className="inline-flex flex-none cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent)] hover:text-[var(--accent)]"
                >
                  <Plus className="h-2.5 w-2.5" />
                  贴入参考图
                </button>
              </div>

              {opt.summary && (
                <p className="m-0 text-[11px] leading-snug text-[var(--text-2)]">{opt.summary}</p>
              )}

              {imgs.length > 0 && (
                <div className="grid grid-cols-2 gap-1.5">
                  {imgs.map(({ a, src }) => (
                    <div
                      key={`${a.provider}:${a.resource_id}`}
                      className="aspect-[16/10] overflow-hidden rounded-md bg-[#161513]"
                    >
                      <SmartImage
                        src={src}
                        alt={a.title || opt.title}
                        className="h-full w-full object-contain"
                      />
                    </div>
                  ))}
                </div>
              )}

              {opt.pros.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {opt.pros.map((p) => (
                    <div
                      key={p}
                      className="flex items-start gap-1.5 text-[10.5px] text-[var(--tone-emerald-text)]"
                    >
                      <ThumbsUp className="mt-0.5 h-3 w-3 flex-none" />
                      <span>{p}</span>
                    </div>
                  ))}
                </div>
              )}

              {opt.cons.length > 0 && (
                <div className="flex flex-col gap-0.5">
                  {opt.cons.map((c) => (
                    <div
                      key={c}
                      className="flex items-start gap-1.5 text-[10.5px] text-[var(--tone-amber-text)]"
                    >
                      <ThumbsDown className="mt-0.5 h-3 w-3 flex-none" />
                      <span>{c}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Decision form */}
      <div className="flex flex-col gap-2.5 border-t border-[var(--border)] pt-3.5">
        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            拍板理由 RATIONALE
          </span>
          <textarea
            value={rationale}
            onChange={(e) => setRationale(e.target.value)}
            rows={3}
            placeholder="记录采纳此方案的核心依据，将自动沉淀为 ADR 决策…"
            className="w-full resize-none rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] focus:bg-[var(--panel)]"
          />
        </label>

        <label className="flex flex-col gap-1">
          <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            晋升至目标页面 PROMOTE TO SCREEN
          </span>
          <select
            value={promoteScreenId}
            onChange={(e) => setPromoteScreenId(e.target.value)}
            className="h-8.5 w-full rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          >
            <option value="">仅记录拍板，不晋升页面</option>
            {(project.flow?.nodes ?? []).map((n) => (
              <option key={n.screen_id} value={n.screen_id}>
                {n.title} ({n.route})
              </option>
            ))}
          </select>
        </label>

        <Button
          variant="primary"
          disabled={!chosenOptId || decideExploration.isPending}
          onClick={() => void handleDecide()}
          className="h-8.5 w-full text-[12px]"
        >
          <Check className="h-3.5 w-3.5" />
          {decideExploration.isPending ? '提交拍板中…' : '确认拍板'}
        </Button>
      </div>

      <ResourcePickerDrawer
        open={Boolean(attachTargetOptId)}
        title="为发散方案贴入参考图"
        defaultProvider="all"
        onClose={() => setAttachTargetOptId(null)}
        onPick={handleAttachRef}
      />
    </div>
  );
}

function PinInspector({ item }: { item: MoodboardItem }) {
  const imgSrc = safeImageUrl(item.image_url);
  const href = safeHref(item.url);
  const host = formatUrlHost(item.url);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="aspect-[16/10] w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[#161513]">
        {imgSrc ? (
          <SmartImage src={imgSrc} alt={item.title} className="h-full w-full object-contain" />
        ) : (
          <div className="flex h-full w-full items-center justify-center font-mono text-[11px] text-white/45">
            无预览图
          </div>
        )}
      </div>

      <div className="flex flex-col gap-1">
        <h3 className="m-0 text-[13.5px] font-semibold text-[var(--text)]">{item.title}</h3>
        <div className="font-mono text-[10.5px] text-[var(--muted)]">
          {item.provider}
          {host ? ` · ${host}` : ''}
        </div>
      </div>

      {item.note && (
        <div className="flex flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)]/70 p-2.5">
          <span className="font-mono text-[9.5px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            借鉴笔记 TAKEAWAY
          </span>
          <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">{item.note}</p>
        </div>
      )}

      {item.tags.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {item.tags.map((tag) => (
            <span
              key={tag}
              className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
            >
              #{tag}
            </span>
          ))}
        </div>
      )}

      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2 text-[12px] font-medium text-[var(--text)] no-underline transition-colors hover:border-[var(--border-strong)] hover:bg-[var(--panel-3)]"
        >
          <ExternalLink className="h-3.5 w-3.5" />
          打开原始来源
        </a>
      )}
    </div>
  );
}

export function SliceInspectorRail({
  project,
  selected,
  onClose,
  onOpenFullStudio,
}: SliceInspectorRailProps) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose]);

  const screenNode =
    selected.kind === 'breadboard' || selected.kind === 'comp' || selected.kind === 'prototype'
      ? ((project.flow?.nodes ?? []).find((n) => n.screen_id === selected.screenId) ?? null)
      : null;

  const topic =
    selected.kind === 'exploration'
      ? ((project.feature_space?.topics ?? []).find((t) => t.topic_id === selected.topicId) ?? null)
      : null;

  const pinItem =
    selected.kind === 'pin'
      ? ((project.concept?.moodboard ?? []).find(
          (m) => m.item_id === selected.refId || m.resource_id === selected.refId,
        ) ?? null)
      : null;

  const headerMeta = (() => {
    switch (selected.kind) {
      case 'breadboard':
        return { badge: 'BREADBOARD', title: screenNode?.title ?? '面包板逻辑', icon: Layers };
      case 'comp':
        return { badge: '4K COMP', title: screenNode?.title ?? '视觉基准', icon: Layers };
      case 'prototype':
        return { badge: 'LIVE PROTOTYPE', title: screenNode?.title ?? '可交互活原型', icon: Code2 };
      case 'exploration':
        return { badge: 'DIVERGENCE', title: topic?.title ?? '视觉发散拍板', icon: Sparkles };
      case 'pin':
        return { badge: 'PINBOARD', title: pinItem?.title ?? '灵感切片', icon: Pin };
    }
  })();

  const HeaderIcon = headerMeta.icon;

  return (
    <>
      <button
        type="button"
        aria-label="关闭检视器遮罩"
        onClick={onClose}
        className="absolute inset-0 z-30 cursor-default border-0 bg-[#1a1815]/20 backdrop-blur-[1px] 2xl:hidden"
      />
      <aside
        aria-label="情境检视器"
        className="absolute inset-y-0 right-0 z-40 flex w-[min(380px,92vw)] flex-none flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-2xl 2xl:relative 2xl:z-auto 2xl:w-[360px] 2xl:shadow-none"
      >
        <header className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] bg-[var(--panel-2)]/70 px-4 py-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5 font-mono text-[9.5px] font-semibold tracking-[0.08em] text-[var(--accent)] uppercase">
              <HeaderIcon className="h-3 w-3" />
              {headerMeta.badge}
            </div>
            <h2 className="m-0 mt-0.5 truncate text-[13.5px] font-semibold text-[var(--text)]">
              {headerMeta.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="关闭检视器"
            title="关闭 (Esc)"
            className="inline-flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] transition-colors hover:border-[var(--border-strong)] hover:text-[var(--text)]"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </header>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3.5">
          {selected.kind === 'breadboard' && screenNode && (
            <BreadboardInspector
              key={screenNode.screen_id}
              project={project}
              node={screenNode}
              onOpenFullStudio={onOpenFullStudio}
            />
          )}
          {selected.kind === 'comp' && screenNode && (
            <CompInspector
              key={screenNode.screen_id}
              project={project}
              node={screenNode}
              onOpenFullStudio={onOpenFullStudio}
            />
          )}
          {selected.kind === 'prototype' && screenNode && (
            <PrototypeInspector
              key={screenNode.screen_id}
              project={project}
              node={screenNode}
              onOpenFullStudio={onOpenFullStudio}
            />
          )}
          {selected.kind === 'exploration' && topic && (
            <ExplorationInspector key={topic.topic_id} project={project} topic={topic} />
          )}
          {selected.kind === 'pin' && pinItem && <PinInspector key={pinItem.item_id} item={pinItem} />}

          {!screenNode && !topic && !pinItem && (
            <div className="py-10 text-center text-xs text-[var(--muted)]">未找到所选对象的最新数据。</div>
          )}
        </div>
      </aside>
    </>
  );
}
