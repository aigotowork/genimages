import { ArchitectureFlowStage } from '@/features/product-workbench/ArchitectureFlowStage';
import { FlowCanvasStage } from '@/features/product-workbench/FlowCanvasStage';
import { SystemComponentsStage } from '@/features/product-workbench/SystemComponentsStage';
import { useCreateProductFeatureMutation } from '@/shared/api/queries';
import type { FeaturePriority, FeatureScope, ProductProjectSnapshot } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { ArrowUpRight, Boxes, Layers, Palette, PanelRightClose, PanelRightOpen, Plus, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export type MapInspectorTab = 'scope' | 'domain' | 'system';

export interface ProductMapSpaceProps {
  project: ProductProjectSnapshot;
  initialInspectorTab?: MapInspectorTab | null;
  initialCausalRef?: string | null;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
  onGoExplore?: () => void;
}

const SCOPE_LABELS: Record<FeatureScope, { label: string; cls: string }> = {
  mvp: { label: 'MVP', cls: 'bg-[var(--accent-soft)] text-[var(--accent)]' },
  v2: { label: 'V2', cls: 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]' },
  later: { label: 'Later', cls: 'bg-[var(--panel-2)] text-[var(--text-2)]' },
  out: { label: 'Out', cls: 'bg-[var(--panel-2)] text-[var(--muted)]' },
};

export function ProductMapSpace({
  project,
  initialInspectorTab,
  initialCausalRef,
  onOpenScreen,
  onGoExplore,
}: ProductMapSpaceProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createFeature = useCreateProductFeatureMutation();

  const [inspectorOpen, setInspectorOpen] = useState(Boolean(initialInspectorTab));
  const [inspectorTab, setInspectorTab] = useState<MapInspectorTab>(initialInspectorTab ?? 'scope');
  const [selectedCausalRef, setSelectedCausalRef] = useState<string>(initialCausalRef ?? '');

  // Quick add feature inline form
  const [showAddFeature, setShowAddFeature] = useState(false);
  const [featTitle, setFeatTitle] = useState('');
  const [featScope, setFeatScope] = useState<FeatureScope>('mvp');
  const [featPriority, setFeatPriority] = useState<FeaturePriority>('p1');

  useEffect(() => {
    if (initialInspectorTab) {
      setInspectorTab(initialInspectorTab);
      setInspectorOpen(true);
    }
  }, [initialInspectorTab]);

  useEffect(() => {
    if (initialCausalRef !== undefined) {
      setSelectedCausalRef(initialCausalRef ?? '');
    }
  }, [initialCausalRef]);

  const features = project.feature_space?.features ?? [];
  const entities = project.architecture?.entities ?? [];
  const nodes = project.flow.nodes;

  const { highlightScreenIds, activeFilterLabel } = useMemo(() => {
    if (!selectedCausalRef) {
      return { highlightScreenIds: undefined, activeFilterLabel: undefined };
    }
    if (selectedCausalRef.startsWith('feature:')) {
      const fid = selectedCausalRef.slice(8);
      const feat = features.find((f) => f.feature_id === fid);
      const matched = nodes
        .filter((n) => (n.implements_features ?? []).includes(fid))
        .map((n) => n.screen_id);
      return {
        highlightScreenIds: matched,
        activeFilterLabel: `功能 · ${feat?.title ?? fid}`,
      };
    }
    if (selectedCausalRef.startsWith('entity:')) {
      const eid = selectedCausalRef.slice(7);
      const ent = entities.find((e) => e.entity_id === eid);
      const matched = nodes.filter((n) => (n.touches_entities ?? []).includes(eid)).map((n) => n.screen_id);
      return {
        highlightScreenIds: matched,
        activeFilterLabel: `实体 · ${ent?.name ?? eid}`,
      };
    }
    return { highlightScreenIds: undefined, activeFilterLabel: undefined };
  }, [selectedCausalRef, features, entities, nodes]);

  const toggleCausal = (ref: string) => {
    setSelectedCausalRef((prev) => (prev === ref ? '' : ref));
  };

  const handleQuickAddFeature = async () => {
    if (!featTitle.trim()) {
      showToast('请填写功能名称');
      return;
    }
    try {
      await createFeature.mutateAsync({
        projectId: project.id,
        payload: {
          title: featTitle.trim(),
          scope: featScope,
          priority: featPriority,
          iteration_id: project.active_iteration_id || undefined,
        },
      });
      setFeatTitle('');
      setShowAddFeature(false);
      showToast('已新增功能条目');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新增功能失败');
    }
  };

  const inspectorToggleBtn = (
    <button
      type="button"
      aria-expanded={inspectorOpen}
      onClick={() => setInspectorOpen((v) => !v)}
      className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-full px-3 text-[11.5px] font-semibold transition-colors ${
        inspectorOpen
          ? 'bg-[var(--accent)] text-white shadow-[var(--shadow-sm)]'
          : 'bg-[var(--accent-soft)] text-[var(--accent)] hover:bg-[var(--accent)]/15'
      }`}
    >
      {inspectorOpen ? (
        <PanelRightClose className="h-3.5 w-3.5 flex-none" />
      ) : (
        <PanelRightOpen className="h-3.5 w-3.5 flex-none" />
      )}
      <span>结构与规范</span>
    </button>
  );

  const INSPECTOR_TABS: Array<{ id: MapInspectorTab; label: string; count?: number; icon: typeof Layers }> = [
    { id: 'scope', label: '功能范围', count: features.length, icon: Layers },
    { id: 'domain', label: '领域与命令契约', count: entities.length, icon: Boxes },
    { id: 'system', label: '视觉与组件', count: project.components.length, icon: Palette },
  ];

  const entityCommands = useMemo(
    () =>
      entities.flatMap((ent) =>
        (ent.commands ?? []).map((cmd) => ({
          entityId: ent.entity_id,
          entityName: ent.name,
          ...cmd,
        })),
      ),
    [entities],
  );

  return (
    <div className="relative flex min-h-0 flex-1 flex-row overflow-hidden bg-[var(--bg)]">
      {/* Main Spatial Canvas: flex-1 min-w-0 so opening desktop inspector sits side-by-side without overlaying */}
      <div className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        <FlowCanvasStage
          project={project}
          embedded
          highlightScreenIds={highlightScreenIds}
          activeFilterLabel={activeFilterLabel}
          onClearFilter={() => setSelectedCausalRef('')}
          rightDockSlot={inspectorToggleBtn}
          onOpenScreen={onOpenScreen}
        />
      </div>

      {/* Mobile Backdrop when Inspector open */}
      {inspectorOpen && (
        <button
          type="button"
          aria-label="关闭结构与规范检视器"
          onClick={() => setInspectorOpen(false)}
          className="fixed inset-0 z-30 cursor-default border-0 bg-[#1a1815]/35 backdrop-blur-[1px] lg:hidden"
        />
      )}

      {/* Collapsible Right-Side Map Inspector (side-by-side 420px flex panel on lg+, slide-over drawer on mobile) */}
      {inspectorOpen && (
        <aside
          aria-label="结构与规范检视器"
          className="fixed inset-y-0 right-0 z-40 flex h-full w-full max-w-[420px] flex-none flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)] lg:static lg:z-auto lg:w-[420px] lg:max-w-[420px] lg:flex-none lg:shadow-none"
        >
          {/* Inspector Header */}
          <div className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-4 py-2.5">
            <div className="flex items-center gap-1 overflow-x-auto">
              {INSPECTOR_TABS.map(({ id, label, count, icon: Icon }) => {
                const active = inspectorTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setInspectorTab(id)}
                    className={`inline-flex min-h-8 flex-none cursor-pointer items-center gap-1.5 rounded-lg px-2.5 text-[11.5px] font-medium transition-colors ${
                      active
                        ? 'bg-[var(--accent-soft)] font-semibold text-[var(--accent)]'
                        : 'text-[var(--text-2)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 flex-none" />
                    <span>{label}</span>
                    {count != null && count > 0 && (
                      <span className="rounded-full bg-[var(--panel)] px-1.5 font-mono text-[10px] text-[var(--muted)] tabular-nums">
                        {count}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              aria-label="折叠检视器"
              onClick={() => setInspectorOpen(false)}
              className="flex h-7.5 w-7.5 flex-none cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--text)]"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          {/* Inspector Body */}
          <div className="min-h-0 flex-1 overflow-y-auto">
            {/* 1. Scope Tab */}
            {inspectorTab === 'scope' && (
              <div className="flex flex-col gap-3.5 p-4">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11.5px] text-[var(--muted)]">
                    点击任意功能，在画布中实时高亮承接页面
                  </span>
                  <Button
                    variant="ghost"
                    onClick={() => setShowAddFeature((v) => !v)}
                    className="min-h-7.5 flex-none px-2.5 text-[11.5px]"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                    新增
                  </Button>
                </div>

                {showAddFeature && (
                  <div className="flex flex-col gap-2 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-3">
                    <input
                      aria-label="新功能名称"
                      value={featTitle}
                      onChange={(e) => setFeatTitle(e.target.value)}
                      placeholder="功能名称（如：封存歌曲礼物）"
                      className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex items-center gap-2">
                      <select
                        aria-label="范围分层"
                        value={featScope}
                        onChange={(e) => setFeatScope(e.target.value as FeatureScope)}
                        className="h-8 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                      >
                        <option value="mvp">MVP 必做</option>
                        <option value="v2">V2 下期</option>
                        <option value="later">Later 规划</option>
                        <option value="out">Out 不做</option>
                      </select>
                      <select
                        aria-label="优先级"
                        value={featPriority}
                        onChange={(e) => setFeatPriority(e.target.value as FeaturePriority)}
                        className="h-8 w-20 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 font-mono text-xs uppercase text-[var(--text)]"
                      >
                        <option value="p0">P0</option>
                        <option value="p1">P1</option>
                        <option value="p2">P2</option>
                      </select>
                      <Button
                        variant="primary"
                        disabled={createFeature.isPending}
                        onClick={() => void handleQuickAddFeature()}
                        className="min-h-8 px-3 text-xs"
                      >
                        添加
                      </Button>
                    </div>
                  </div>
                )}

                {features.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border)] py-10 text-center text-xs text-[var(--muted)]">
                    尚未定义功能范围，点击上方「新增」或前往探索空间拆解。
                  </div>
                ) : (
                  <div className="flex flex-col gap-2">
                    {features.map((feat) => {
                      const refKey = `feature:${feat.feature_id}`;
                      const active = selectedCausalRef === refKey;
                      const screenCount = nodes.filter((n) =>
                        (n.implements_features ?? []).includes(feat.feature_id),
                      ).length;
                      const scopeMeta = SCOPE_LABELS[feat.scope] ?? SCOPE_LABELS.mvp;
                      return (
                        <button
                          key={feat.feature_id}
                          type="button"
                          onClick={() => toggleCausal(refKey)}
                          className={`flex cursor-pointer flex-col gap-1.5 rounded-xl border p-3 text-left transition-colors ${
                            active
                              ? 'border-[var(--accent)] bg-[var(--accent-soft)]/50 ring-1 ring-[var(--accent)]/30'
                              : 'border-[var(--border)] bg-[var(--bg)]/60 hover:border-[var(--border-strong)]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-[12.5px] font-semibold text-[var(--text)]">
                              {feat.title}
                            </span>
                            <div className="flex flex-none items-center gap-1">
                              <span
                                className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-semibold ${scopeMeta.cls}`}
                              >
                                {scopeMeta.label}
                              </span>
                              <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-[var(--muted)]">
                                {feat.priority}
                              </span>
                            </div>
                          </div>
                          {feat.summary && (
                            <p className="m-0 line-clamp-2 text-[11.5px] leading-snug text-[var(--text-2)]">
                              {feat.summary}
                            </p>
                          )}
                          <div className="flex items-center justify-between font-mono text-[10px] text-[var(--muted)]">
                            <span>{feat.feature_id}</span>
                            <span
                              className={
                                screenCount > 0 ? 'text-[var(--accent)]' : 'text-[var(--tone-amber-text)]'
                              }
                            >
                              {screenCount > 0 ? `${screenCount} 屏承接` : '未落屏'}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {onGoExplore && (
                  <Button
                    variant="ghost"
                    onClick={onGoExplore}
                    className="min-h-8 w-full justify-center text-xs text-[var(--accent)]"
                  >
                    前往方案探索对比台
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                )}
              </div>
            )}

            {/* 2. Domain & Command Contracts Tab */}
            {inspectorTab === 'domain' && (
              <div className="flex flex-col">
                {entities.length > 0 && (
                  <div className="flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--bg)]/60 px-4 py-3">
                    <span className="text-[11px] font-medium text-[var(--muted)]">
                      点选领域实体，在画布中实时高亮关联页面：
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {entities.map((ent) => {
                        const refKey = `entity:${ent.entity_id}`;
                        const active = selectedCausalRef === refKey;
                        return (
                          <button
                            key={ent.entity_id}
                            type="button"
                            onClick={() => toggleCausal(refKey)}
                            className={`inline-flex cursor-pointer items-center gap-1 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                              active
                                ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--accent)]'
                            }`}
                          >
                            <Boxes className="h-3 w-3" />
                            {ent.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
                {entityCommands.length > 0 && (
                  <div className="flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--bg)]/40 px-4 py-3">
                    <span className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                      命令与 API 契约 ({entityCommands.length})
                    </span>
                    <div className="flex flex-col gap-1.5">
                      {entityCommands.map((cmd, idx) => (
                        <div
                          key={`${cmd.entityId}-${cmd.name}-${idx}`}
                          className="flex flex-col gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-2"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate font-mono text-[11px] font-semibold text-[var(--text)]">
                              {cmd.entityName}.{cmd.name}
                            </span>
                            {cmd.method && (
                              <span className="flex-none rounded bg-[var(--accent-soft)] px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase text-[var(--accent)]">
                                {cmd.method}
                              </span>
                            )}
                          </div>
                          {cmd.endpoint && (
                            <code className="truncate font-mono text-[10.5px] text-[var(--text-2)]">
                              {cmd.endpoint}
                            </code>
                          )}
                          {cmd.summary && (
                            <span className="text-[11px] text-[var(--muted)]">{cmd.summary}</span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                <div className="[&>div>div:first-child]:hidden [&_.mx-auto]:px-4 [&_.mx-auto]:py-4 [&_.lg\:grid-cols-12]:grid-cols-1">
                  <ArchitectureFlowStage
                    project={project}
                    initialSubView="domain"
                    onOpenScreen={onOpenScreen}
                  />
                </div>
              </div>
            )}

            {/* 3. Visual DNA & Tokens Tab */}
            {inspectorTab === 'system' && (
              <div className="[&>div]:px-4 [&>div]:py-4 [&_.lg\:grid-cols-12]:grid-cols-1">
                <SystemComponentsStage project={project} onOpenScreen={onOpenScreen} />
              </div>
            )}
          </div>
        </aside>
      )}
    </div>
  );
}
