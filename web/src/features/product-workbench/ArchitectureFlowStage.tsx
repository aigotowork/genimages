import { FlowCanvasStage } from '@/features/product-workbench/FlowCanvasStage';
import {
  useCreateProductEntityMutation,
  useDeleteProductEntityMutation,
  useUpdateProductArchitectureMutation,
} from '@/shared/api/queries';
import type {
  BusinessRule,
  BusinessRuleSeverity,
  EntityAttribute,
  ProductProjectSnapshot,
  StateTransition,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { renderInlineMarkdown } from '@/shared/utils/inlineMarkdown';
import { ArrowRight, Boxes, GitBranch, Plus, Route, Shield, Trash2 } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

export type ArchitectureSubView = 'canvas' | 'domain';

export interface ArchitectureFlowStageProps {
  project: ProductProjectSnapshot;
  initialSubView?: ArchitectureSubView;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
}

function parseAttributes(raw: string): EntityAttribute[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [namePart, typePart] = line.split(/[:：]/);
      const name = (namePart ?? '').trim();
      const type = (typePart ?? 'string').trim() || 'string';
      return { name, type, required: true, note: '' };
    })
    .filter((a) => a.name);
}

function parseTransitions(raw: string): StateTransition[] {
  return raw
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line
        .split(/\s*(?:->|→)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 3) {
        return {
          from_state: parts[0],
          trigger: parts[1],
          to_state: parts[2],
          guard: '',
        };
      }
      if (parts.length === 2) {
        return {
          from_state: parts[0],
          trigger: '流转',
          to_state: parts[1],
          guard: '',
        };
      }
      return null;
    })
    .filter((t): t is StateTransition => t !== null);
}

export function ArchitectureFlowStage({ project, initialSubView, onOpenScreen }: ArchitectureFlowStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const createEntity = useCreateProductEntityMutation();
  const deleteEntity = useDeleteProductEntityMutation();
  const updateArch = useUpdateProductArchitectureMutation();

  const defaultSubView: ArchitectureSubView =
    initialSubView ?? (project.flow.nodes.length > 0 ? 'canvas' : 'domain');
  const [subView, setSubView] = useState<ArchitectureSubView>(defaultSubView);

  useEffect(() => {
    if (initialSubView) {
      setSubView(initialSubView);
    } else if (project.id) {
      setSubView(project.flow.nodes.length > 0 ? 'canvas' : 'domain');
    }
  }, [project.id, initialSubView, project.flow.nodes.length]);

  const arch = project.architecture;
  const entities = arch?.entities ?? [];
  const rules = arch?.rules ?? [];
  const journeys = arch?.journeys ?? [];
  const screenMap = useMemo(
    () => new Map(project.flow.nodes.map((n) => [n.screen_id, n])),
    [project.flow.nodes],
  );

  // Inline add entity state
  const [showAddEntity, setShowAddEntity] = useState(false);
  const [entityName, setEntityName] = useState('');
  const [entitySummary, setEntitySummary] = useState('');
  const [entityAttrs, setEntityAttrs] = useState('');
  const [entityStates, setEntityStates] = useState('');
  const [entityTransitions, setEntityTransitions] = useState('');
  const [entityInvariants, setEntityInvariants] = useState('');

  // Inline add rule state
  const [showAddRule, setShowAddRule] = useState(false);
  const [ruleTitle, setRuleTitle] = useState('');
  const [ruleSeverity, setRuleSeverity] = useState<BusinessRuleSeverity>('must');
  const [ruleScope, setRuleScope] = useState('global');
  const [ruleMd, setRuleMd] = useState('');

  const handleCreateEntity = async () => {
    if (!entityName.trim()) {
      showToast('请填写领域实体名称');
      return;
    }
    const parsedStates = entityStates
      .split(/[,，\s]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    const authoredTransitions = parseTransitions(entityTransitions);
    const derivedStates = [...parsedStates];
    for (const tr of authoredTransitions) {
      if (!derivedStates.includes(tr.from_state)) derivedStates.push(tr.from_state);
      if (!derivedStates.includes(tr.to_state)) derivedStates.push(tr.to_state);
    }
    const transitions =
      authoredTransitions.length > 0
        ? authoredTransitions
        : derivedStates.length >= 2
          ? derivedStates.slice(0, -1).map((from, idx) => ({
              from_state: from,
              to_state: derivedStates[idx + 1],
              trigger: '流转',
              guard: '',
            }))
          : [];
    try {
      await createEntity.mutateAsync({
        projectId: project.id,
        payload: {
          name: entityName.trim(),
          summary: entitySummary.trim(),
          attributes: parseAttributes(entityAttrs),
          invariants: entityInvariants
            .split('\n')
            .map((s) => s.trim())
            .filter(Boolean),
          state_machine:
            derivedStates.length > 0
              ? { initial: derivedStates[0], states: derivedStates, transitions }
              : null,
        },
      });
      setEntityName('');
      setEntitySummary('');
      setEntityAttrs('');
      setEntityStates('');
      setEntityTransitions('');
      setEntityInvariants('');
      setShowAddEntity(false);
      showToast('已新建领域实体');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '新建实体失败');
    }
  };

  const handleDeleteEntity = async (entityId: string) => {
    try {
      await deleteEntity.mutateAsync({ projectId: project.id, entityId });
      showToast('已删除领域实体');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除失败');
    }
  };

  const handleAddRule = async () => {
    if (!ruleTitle.trim()) {
      showToast('请填写业务规则标题');
      return;
    }
    const nextRule: BusinessRule = {
      rule_id: `rule-${Date.now().toString(36)}`,
      title: ruleTitle.trim(),
      scope: ruleScope.trim() || 'global',
      severity: ruleSeverity,
      rule_md: ruleMd.trim(),
      linked_refs: [],
    };
    try {
      await updateArch.mutateAsync({
        projectId: project.id,
        payload: { rules: [...rules, nextRule] },
      });
      setRuleTitle('');
      setRuleMd('');
      setShowAddRule(false);
      showToast('已添加业务规则');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '添加规则失败');
    }
  };

  const handleDeleteRule = async (ruleId: string) => {
    try {
      await updateArch.mutateAsync({
        projectId: project.id,
        payload: { rules: rules.filter((r) => r.rule_id !== ruleId) },
      });
      showToast('已移除业务规则');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '移除失败');
    }
  };

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Sub-view Segmented Switcher Bar */}
      <div className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)]/90 px-4 py-2 sm:px-7">
        <fieldset
          aria-label="架构与画布子视图"
          className="m-0 inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
        >
          <button
            type="button"
            aria-pressed={subView === 'canvas'}
            onClick={() => setSubView('canvas')}
            className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[12px] font-medium transition-colors ${
              subView === 'canvas'
                ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <GitBranch className="h-3.5 w-3.5" />
            页面流与线框画布 ({project.flow.nodes.length})
          </button>
          <button
            type="button"
            aria-pressed={subView === 'domain'}
            onClick={() => setSubView('domain')}
            className={`inline-flex min-h-7.5 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-[12px] font-medium transition-colors ${
              subView === 'domain'
                ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                : 'text-[var(--text-2)] hover:text-[var(--text)]'
            }`}
          >
            <Boxes className="h-3.5 w-3.5" />
            领域模型与状态机 ({entities.length})
          </button>
        </fieldset>
      </div>

      {subView === 'canvas' ? (
        <FlowCanvasStage project={project} onOpenScreen={onOpenScreen} />
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto grid w-full max-w-[1440px] grid-cols-1 gap-6 px-4 py-6 sm:px-7 lg:grid-cols-12">
            {/* Left 7 cols: Domain Entities & Visual State Machines */}
            <section className="flex flex-col gap-4 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] sm:p-6 lg:col-span-7">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Boxes className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                    领域实体与状态机 ({entities.length})
                  </h2>
                </div>
                <Button
                  variant="primary"
                  onClick={() => setShowAddEntity((v) => !v)}
                  className="min-h-8 px-3 text-xs"
                >
                  <Plus className="h-3.5 w-3.5" />
                  新建实体
                </Button>
              </div>

              {showAddEntity && (
                <div className="flex flex-col gap-3 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-4">
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <input
                      aria-label="实体名称"
                      value={entityName}
                      onChange={(e) => setEntityName(e.target.value)}
                      placeholder="实体名称（如 SongGift）"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <input
                      aria-label="实体一句话说明"
                      value={entitySummary}
                      onChange={(e) => setEntitySummary(e.target.value)}
                      placeholder="核心职责与领域含义"
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                  </div>
                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                    <textarea
                      aria-label="实体属性列表"
                      rows={3}
                      value={entityAttrs}
                      onChange={(e) => setEntityAttrs(e.target.value)}
                      placeholder={'属性（每行一条 name: type）\nid: string\ntitle: string'}
                      className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2.5 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex flex-col gap-2">
                      <input
                        aria-label="状态机状态列表"
                        value={entityStates}
                        onChange={(e) => setEntityStates(e.target.value)}
                        placeholder="状态机（逗号分隔，如 draft, sealed, opened）"
                        className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-3 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                      <textarea
                        aria-label="状态流转定义"
                        rows={2}
                        value={entityTransitions}
                        onChange={(e) => setEntityTransitions(e.target.value)}
                        placeholder={
                          '状态流转（可选，每行: 起点 -> 触发动作 -> 终点）\ndraft -> 封存 -> sealed'
                        }
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                      <textarea
                        aria-label="实体不变量"
                        rows={2}
                        value={entityInvariants}
                        onChange={(e) => setEntityInvariants(e.target.value)}
                        placeholder="核心不变量（每行一条）"
                        className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end gap-2">
                    <Button
                      variant="ghost"
                      onClick={() => setShowAddEntity(false)}
                      className="min-h-8 px-2.5 text-xs"
                    >
                      取消
                    </Button>
                    <Button
                      variant="primary"
                      disabled={createEntity.isPending}
                      onClick={() => void handleCreateEntity()}
                      className="min-h-8 px-3 text-xs"
                    >
                      保存实体
                    </Button>
                  </div>
                </div>
              )}

              {entities.length === 0 ? (
                <div className="rounded-xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
                  尚未建模领域实体。先定义核心对象、属性、关系与生命周期状态机，再映射到页面流。
                </div>
              ) : (
                <div className="flex flex-col gap-4">
                  {entities.map((ent) => {
                    const sm = ent.state_machine;
                    const touchingScreens = project.flow.nodes.filter((n) =>
                      (n.touches_entities ?? []).includes(ent.entity_id),
                    );
                    return (
                      <article
                        key={ent.entity_id}
                        className="flex flex-col gap-3 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <h3 className="m-0 text-[14px] font-semibold text-[var(--text)]">{ent.name}</h3>
                              <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                                {ent.entity_id}
                              </span>
                              <span className="font-mono text-[10.5px] text-[var(--muted)]">
                                {touchingScreens.length} 屏使用
                              </span>
                            </div>
                            {ent.summary && (
                              <p className="m-0 mt-1 text-[12px] leading-relaxed text-[var(--text-2)]">
                                {ent.summary}
                              </p>
                            )}
                          </div>
                          <button
                            type="button"
                            aria-label={`删除实体 ${ent.name}`}
                            onClick={() => void handleDeleteEntity(ent.entity_id)}
                            className="flex h-7.5 w-7.5 flex-none cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {/* Attributes */}
                        {ent.attributes.length > 0 && (
                          <div className="flex flex-wrap gap-1.5">
                            {ent.attributes.map((attr) => (
                              <span
                                key={attr.name}
                                title={attr.note || undefined}
                                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[11px]"
                              >
                                <span className="font-medium text-[var(--text)]">{attr.name}</span>
                                <span className="text-[var(--muted)]">: {attr.type}</span>
                                {attr.required && <span className="text-[var(--accent)]">*</span>}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Relations */}
                        {ent.relations.length > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                            {ent.relations.map((rel, i) => (
                              <span
                                key={`${rel.target_entity}-${rel.kind}-${i}`}
                                className="inline-flex items-center gap-1 rounded-full bg-[var(--accent-soft)] px-2.5 py-0.5 font-mono text-[10.5px] font-medium text-[var(--accent)]"
                              >
                                {ent.name} {rel.kind} {rel.target_entity}
                                {rel.label ? ` (${rel.label})` : ''}
                              </span>
                            ))}
                          </div>
                        )}

                        {/* Invariants */}
                        {ent.invariants.length > 0 && (
                          <ul className="m-0 flex list-none flex-col gap-1 border-t border-[var(--border)]/60 pt-2 p-0 text-[11.5px] text-[var(--text-2)]">
                            {ent.invariants.map((inv) => (
                              <li key={inv} className="flex items-start gap-1.5">
                                <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-[var(--accent)]" />
                                <span>{inv}</span>
                              </li>
                            ))}
                          </ul>
                        )}

                        {/* Visual Horizontal State Machine Flow Strip */}
                        {sm && sm.states.length > 0 && (
                          <div className="flex flex-col gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] p-3">
                            <span className="font-mono text-[10px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                              状态机流转
                            </span>
                            <div className="flex flex-wrap items-center gap-1.5">
                              {sm.states.map((st) => {
                                const isInitial = sm.initial === st;
                                return (
                                  <span
                                    key={st}
                                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[11px] font-medium ${
                                      isInitial
                                        ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/30 text-[var(--tone-emerald-text)]'
                                        : 'border-[var(--border)] bg-[var(--bg)] text-[var(--text)]'
                                    }`}
                                  >
                                    {isInitial && (
                                      <span
                                        className="h-1.5 w-1.5 rounded-full bg-[var(--tone-emerald-text)]"
                                        title="初始状态"
                                      />
                                    )}
                                    {st}
                                  </span>
                                );
                              })}
                            </div>
                            {sm.transitions.length > 0 && (
                              <div className="flex flex-wrap gap-2 pt-1">
                                {sm.transitions.map((tr, idx) => (
                                  <div
                                    key={`${tr.from_state}-${tr.to_state}-${tr.trigger}-${idx}`}
                                    className="inline-flex items-center gap-1 rounded-md bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                                  >
                                    <span>{tr.from_state}</span>
                                    <ArrowRight className="h-3 w-3 text-[var(--accent)]" />
                                    <span className="font-semibold text-[var(--accent)]">{tr.trigger}</span>
                                    <ArrowRight className="h-3 w-3 text-[var(--accent)]" />
                                    <span>{tr.to_state}</span>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            {/* Right 5 cols: Business Rules + User Journeys */}
            <aside className="flex flex-col gap-5 lg:col-span-5">
              {/* Business Rules */}
              <section className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Shield className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">
                      业务规则 ({rules.length})
                    </h2>
                  </div>
                  <Button
                    variant="ghost"
                    onClick={() => setShowAddRule((v) => !v)}
                    className="min-h-8 px-2.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--accent)]" />
                    添加规则
                  </Button>
                </div>

                {showAddRule && (
                  <div className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent)]/40 bg-[var(--bg)] p-3.5">
                    <input
                      aria-label="规则标题"
                      value={ruleTitle}
                      onChange={(e) => setRuleTitle(e.target.value)}
                      placeholder="规则标题（如：封存后不可再编辑歌词）"
                      className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="grid grid-cols-2 gap-2">
                      <select
                        aria-label="规则级别"
                        value={ruleSeverity}
                        onChange={(e) => setRuleSeverity(e.target.value as BusinessRuleSeverity)}
                        className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 text-xs text-[var(--text)]"
                      >
                        <option value="must">必须遵守 (must)</option>
                        <option value="should">建议遵守 (should)</option>
                      </select>
                      <input
                        aria-label="规则作用域"
                        value={ruleScope}
                        onChange={(e) => setRuleScope(e.target.value)}
                        placeholder="global 或 entity:<id>"
                        className="h-8.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 font-mono text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                      />
                    </div>
                    <textarea
                      aria-label="规则说明"
                      rows={2}
                      value={ruleMd}
                      onChange={(e) => setRuleMd(e.target.value)}
                      placeholder="详细规则与边界条件…"
                      className="resize-none rounded-lg border border-[var(--border)] bg-[var(--panel)] p-2 text-xs text-[var(--text)] outline-none focus:border-[var(--accent)]"
                    />
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="ghost"
                        onClick={() => setShowAddRule(false)}
                        className="min-h-7.5 px-2.5 text-xs"
                      >
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        disabled={updateArch.isPending}
                        onClick={() => void handleAddRule()}
                        className="min-h-7.5 px-3 text-xs"
                      >
                        保存规则
                      </Button>
                    </div>
                  </div>
                )}

                {rules.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
                    暂无业务规则约束。
                  </div>
                ) : (
                  <div className="flex flex-col gap-2.5">
                    {rules.map((r) => (
                      <div
                        key={r.rule_id}
                        className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="flex min-w-0 items-center gap-1.5">
                            <span
                              className={`flex-none rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                                r.severity === 'must'
                                  ? 'bg-[var(--danger-soft)] text-[var(--danger)]'
                                  : 'bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                              }`}
                            >
                              {r.severity}
                            </span>
                            <span className="truncate text-[12.5px] font-semibold text-[var(--text)]">
                              {r.title}
                            </span>
                          </div>
                          <button
                            type="button"
                            aria-label={`删除规则 ${r.title}`}
                            onClick={() => void handleDeleteRule(r.rule_id)}
                            className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-md text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                          >
                            <Trash2 className="h-3 w-3" />
                          </button>
                        </div>
                        {r.rule_md && (
                          <p className="m-0 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                            {renderInlineMarkdown(r.rule_md)}
                          </p>
                        )}
                        <span className="font-mono text-[10px] text-[var(--muted)]">scope: {r.scope}</span>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              {/* User Journeys */}
              <section className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]">
                <div className="flex items-center gap-2">
                  <Route className="h-4 w-4 text-[var(--accent)]" />
                  <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">
                    核心用户旅程 ({journeys.length})
                  </h2>
                </div>
                {journeys.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
                    暂无结构化用户旅程。
                  </div>
                ) : (
                  <div className="flex flex-col gap-3">
                    {journeys.map((j) => (
                      <div
                        key={j.journey_id}
                        className="flex flex-col gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--bg)]/60 p-3.5"
                      >
                        <div>
                          <div className="text-[13px] font-semibold text-[var(--text)]">{j.title}</div>
                          {j.goal && (
                            <p className="m-0 mt-0.5 text-[11.5px] text-[var(--text-2)]">{j.goal}</p>
                          )}
                        </div>
                        {j.steps.length > 0 && (
                          <ol className="m-0 flex list-none flex-col gap-1.5 p-0">
                            {j.steps.map((step, idx) => {
                              const sc = screenMap.get(step.screen_id);
                              return (
                                <li
                                  key={`${j.journey_id}-${step.screen_id}-${idx}`}
                                  className="flex items-center justify-between gap-2 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-[11.5px]"
                                >
                                  <div className="flex min-w-0 items-center gap-2">
                                    <span className="font-mono text-[10px] font-bold text-[var(--accent)]">
                                      {String(idx + 1).padStart(2, '0')}
                                    </span>
                                    <span className="truncate text-[var(--text)]">
                                      {step.action || step.outcome || step.screen_id}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    disabled={!sc}
                                    onClick={() => sc && onOpenScreen(sc.screen_id, 'wireframe')}
                                    className="min-h-7 flex-none cursor-pointer rounded-md bg-[var(--panel-2)] px-2 font-mono text-[10px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)] disabled:cursor-default disabled:text-[var(--muted)]"
                                  >
                                    {sc ? sc.title : step.screen_id}
                                  </button>
                                </li>
                              );
                            })}
                          </ol>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </section>
            </aside>
          </div>
        </div>
      )}
    </div>
  );
}
