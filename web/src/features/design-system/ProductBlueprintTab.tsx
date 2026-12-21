import { copyToClipboard, fetchGroupPrdMd, planGroupSuite } from '@/shared/api/client';
import { useSaveGroupPrdMutation, useSuiteAuditQuery } from '@/shared/api/queries';
import type {
  PrdScreenSpec,
  ProductPRD,
  ScreenRole,
  SuiteConsistencyItem,
  SuitePlan,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import {
  AlertTriangle,
  Check,
  ChevronDown,
  ChevronUp,
  ClipboardCopy,
  LayoutGrid,
  ListChecks,
  Loader2,
  Plus,
  ShieldCheck,
  Sparkles,
  Terminal,
} from 'lucide-react';
import { useMemo, useState } from 'react';

const ROLE_META: Record<ScreenRole, { label: string; className: string }> = {
  anchor: {
    label: 'Anchor',
    className: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  },
  companion: {
    label: 'Companion',
    className: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
  },
  modal: {
    label: 'Modal',
    className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  'edge-state': {
    label: 'Edge',
    className: 'border-[var(--border-strong)] bg-[var(--panel-3)] text-[var(--muted)]',
  },
};

const PLATFORM_OPTIONS = ['web', 'mobile'] as const;
const STATE_OPTIONS = ['default', 'empty', 'error'] as const;
const ROLE_OPTIONS: ScreenRole[] = ['anchor', 'companion', 'modal', 'edge-state'];

const INPUT_CLS =
  'h-8 w-full rounded-[8px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]';

function buildStarterPrd(group: string): ProductPRD {
  return {
    group,
    version: '1.0',
    summary: `${group} 产品页面蓝图与多屏套件规划`,
    entities: [],
    journeys: [],
    screens: [
      {
        screen_id: 'home',
        title: '首页锚点屏',
        route: '/',
        role: 'anchor',
        ux_scene_id: 'home',
        platforms: ['web', 'mobile'],
        states: ['default'],
        summary: '核心首页与视觉锚点屏',
        key_blocks: [],
        required_assets: [],
        binding_ids: {},
      },
    ],
    ux_scene_graph_path: '',
    updated_at: new Date().toISOString(),
  };
}

export function ProductBlueprintTab({
  group,
  prd,
}: {
  group: string;
  prd: ProductPRD | null;
}) {
  const showToast = useToastStore((s) => s.showToast);
  const savePrd = useSaveGroupPrdMutation();
  const auditQuery = useSuiteAuditQuery(group, false);

  const [copyingMd, setCopyingMd] = useState(false);
  const [planning, setPlanning] = useState(false);
  const [suitePlan, setSuitePlan] = useState<SuitePlan | null>(null);
  const [planExpanded, setPlanExpanded] = useState(true);

  const [showAddForm, setShowAddForm] = useState(false);
  const [screenId, setScreenId] = useState('');
  const [title, setTitle] = useState('');
  const [route, setRoute] = useState('/');
  const [role, setRole] = useState<ScreenRole>('companion');
  const [platforms, setPlatforms] = useState<string[]>(['web', 'mobile']);
  const [states, setStates] = useState<string[]>(['default']);

  const auditByCell = useMemo(() => {
    const map = new Map<string, SuiteConsistencyItem>();
    for (const item of auditQuery.data?.items ?? []) {
      map.set(`${item.screen_id}::${item.cell_key}`, item);
    }
    return map;
  }, [auditQuery.data]);

  const handleCopyPrdMd = async () => {
    setCopyingMd(true);
    try {
      const md = await fetchGroupPrdMd(group);
      await copyToClipboard(md, '已复制 PRD.md 投影');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取 PRD.md 失败');
    } finally {
      setCopyingMd(false);
    }
  };

  const handleRunAudit = async () => {
    const res = await auditQuery.refetch();
    if (res.isError) {
      showToast(res.error instanceof Error ? res.error.message : '一致性体检失败');
      return;
    }
    if (res.data) {
      showToast(
        res.data.drift_count > 0
          ? `体检完成：已检 ${res.data.checked_count} 格，发现 ${res.data.drift_count} 处漂移`
          : `体检通过：已检 ${res.data.checked_count} 格，0 漂移`,
      );
    }
  };

  const handlePreviewPlan = async () => {
    setPlanning(true);
    try {
      const plan = await planGroupSuite(group, { only_missing: true });
      setSuitePlan(plan);
      setPlanExpanded(true);
      showToast(`已生成套件计划：${plan.total_jobs} 项待生成`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '预览套件计划失败');
    } finally {
      setPlanning(false);
    }
  };

  const handleInitTemplate = async () => {
    try {
      await savePrd.mutateAsync({ group, payload: buildStarterPrd(group) });
      showToast('已初始化产品蓝图模板');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '初始化模板失败');
    }
  };

  const toggleSelection = (list: string[], value: string, setter: (next: string[]) => void) => {
    if (list.includes(value)) {
      if (list.length <= 1) return;
      setter(list.filter((item) => item !== value));
    } else {
      setter([...list, value]);
    }
  };

  const handleAddScreen = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prd) return;
    const cleanId = screenId
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-');
    const cleanTitle = title.trim();
    const cleanRoute = route.trim() || '/';
    if (!cleanId || !cleanTitle) {
      showToast('请填写页面 ID 与名称');
      return;
    }
    if (prd.screens.some((s) => s.screen_id === cleanId)) {
      showToast(`页面 ID「${cleanId}」已存在`);
      return;
    }
    const nextScreen: PrdScreenSpec = {
      screen_id: cleanId,
      title: cleanTitle,
      route: cleanRoute,
      role,
      ux_scene_id: cleanId,
      platforms,
      states,
      summary: '',
      key_blocks: [],
      required_assets: [],
      binding_ids: {},
    };
    const nextPrd: ProductPRD = {
      ...prd,
      screens: [...prd.screens, nextScreen],
      updated_at: new Date().toISOString(),
    };
    try {
      await savePrd.mutateAsync({ group, payload: nextPrd });
      showToast(`已添加页面 ${cleanTitle}`);
      setScreenId('');
      setTitle('');
      setRoute('/');
      setRole('companion');
      setPlatforms(['web', 'mobile']);
      setStates(['default']);
      setShowAddForm(false);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存页面失败');
    }
  };

  const cliHint = `genimages prd set --group ${group} --json @prd.json`;

  return (
    <div className="flex flex-col gap-4">
      {/* Top Action Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-2.5">
        <div className="text-[11.5px] text-[var(--text-2)]">
          {prd ? (
            <>
              共 <strong className="tabular-nums text-[var(--text)]">{prd.screens.length}</strong> 个页面
              {prd.version ? ` · v${prd.version}` : ''}
            </>
          ) : (
            '尚未配置产品蓝图'
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Button
            variant="ghost"
            disabled={!prd || copyingMd}
            onClick={() => void handleCopyPrdMd()}
            className="min-h-7 px-2.5 py-1 text-xs"
          >
            {copyingMd ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ClipboardCopy className="h-3.5 w-3.5" />
            )}
            复制 PRD.md
          </Button>
          <Button
            variant="ghost"
            disabled={!prd || auditQuery.isFetching}
            onClick={() => void handleRunAudit()}
            className="min-h-7 px-2.5 py-1 text-xs"
          >
            {auditQuery.isFetching ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ShieldCheck className="h-3.5 w-3.5" />
            )}
            一致性体检
          </Button>
          <Button
            variant="primary"
            disabled={!prd || planning}
            onClick={() => void handlePreviewPlan()}
            className="min-h-7 px-2.5 py-1 text-xs"
          >
            {planning ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <ListChecks className="h-3.5 w-3.5" />
            )}
            预览套件计划
          </Button>
        </div>
      </div>

      {!prd ? (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-4 py-8 text-center">
          <LayoutGrid className="h-7 w-7 text-[var(--muted)]" />
          <div className="space-y-1">
            <p className="m-0 text-[13px] font-semibold text-[var(--text)]">尚未定义多屏产品蓝图</p>
            <p className="m-0 text-[11.5px] text-[var(--muted)]">
              初始化首页锚点屏模板，或通过 CLI 导入结构化 ProductPRD 以启用页面矩阵与多屏套件编排。
            </p>
          </div>
          <Button
            variant="primary"
            disabled={savePrd.isPending}
            onClick={() => void handleInitTemplate()}
            className="min-h-8 px-3 text-xs"
          >
            {savePrd.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Sparkles className="h-3.5 w-3.5" />
            )}
            初始化产品蓝图模板
          </Button>
          <button
            type="button"
            onClick={() => void copyToClipboard(cliHint, '已复制 CLI 命令')}
            title="点击复制 CLI 命令"
            className="inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1 font-mono text-[10.5px] text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
          >
            <Terminal className="h-3 w-3 flex-none text-[var(--muted)]" />
            <span className="truncate">{cliHint}</span>
          </button>
        </div>
      ) : (
        <>
          {/* PRD Summary Strip */}
          {(prd.summary || prd.ux_scene_graph_path || prd.entities.length > 0) && (
            <div className="flex flex-col gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel)] px-3 py-2.5 text-[11.5px]">
              {prd.summary && <p className="m-0 leading-relaxed text-[var(--text-2)]">{prd.summary}</p>}
              <div className="flex flex-wrap items-center gap-1.5 text-[10.5px] text-[var(--muted)]">
                {prd.entities.length > 0 && (
                  <span className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono">
                    实体 {prd.entities.length}
                  </span>
                )}
                {prd.journeys.length > 0 && (
                  <span className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono">
                    主链路 {prd.journeys.length}
                  </span>
                )}
                {prd.ux_scene_graph_path && (
                  <span className="truncate rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono">
                    graph: {prd.ux_scene_graph_path}
                  </span>
                )}
              </div>
            </div>
          )}

          {/* Consistency Audit Banner */}
          {auditQuery.data && (
            <div
              className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2 text-[11.5px] ${
                auditQuery.data.drift_count > 0
                  ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                  : 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
              }`}
            >
              <div className="flex items-center gap-1.5 font-medium">
                {auditQuery.data.drift_count > 0 ? (
                  <AlertTriangle className="h-3.5 w-3.5 flex-none" />
                ) : (
                  <ShieldCheck className="h-3.5 w-3.5 flex-none" />
                )}
                <span>
                  一致性体检：极性 {auditQuery.data.anchor_polarity || '—'} · 已检{' '}
                  {auditQuery.data.checked_count} · 漂移 {auditQuery.data.drift_count} · 缺失{' '}
                  {auditQuery.data.missing_cells.length}
                </span>
              </div>
            </div>
          )}

          {/* Screen x Platform x State Matrix */}
          <section className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-[12px] font-semibold text-[var(--text)]">
                页面矩阵（Screen × Platform × State）
              </h3>
              <Button
                variant={showAddForm ? 'mini-accent' : 'mini'}
                onClick={() => setShowAddForm((v) => !v)}
                className="min-h-7 px-2 text-[11px]"
              >
                <Plus className="h-3 w-3" />
                添加页面
              </Button>
            </div>

            {showAddForm && (
              <form
                onSubmit={(e) => void handleAddScreen(e)}
                className="flex flex-col gap-2.5 rounded-xl border border-[var(--accent-border)] bg-[var(--panel-2)] p-3"
              >
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[11px] text-[var(--text-2)]">
                    <span>页面 ID (slug)</span>
                    <input
                      type="text"
                      value={screenId}
                      onChange={(e) => setScreenId(e.target.value)}
                      placeholder="如 create-studio"
                      className={INPUT_CLS}
                      required
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-[var(--text-2)]">
                    <span>页面名称</span>
                    <input
                      type="text"
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                      placeholder="如 创作工坊"
                      className={INPUT_CLS}
                      required
                    />
                  </label>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <label className="flex flex-col gap-1 text-[11px] text-[var(--text-2)]">
                    <span>路由</span>
                    <input
                      type="text"
                      value={route}
                      onChange={(e) => setRoute(e.target.value)}
                      placeholder="/create"
                      className={INPUT_CLS}
                    />
                  </label>
                  <label className="flex flex-col gap-1 text-[11px] text-[var(--text-2)]">
                    <span>角色</span>
                    <select
                      value={role}
                      onChange={(e) => setRole(e.target.value as ScreenRole)}
                      className={INPUT_CLS}
                    >
                      {ROLE_OPTIONS.map((opt) => (
                        <option key={opt} value={opt}>
                          {ROLE_META[opt].label} ({opt})
                        </option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--muted)]">平台:</span>
                    {PLATFORM_OPTIONS.map((p) => (
                      <label
                        key={p}
                        className="inline-flex cursor-pointer items-center gap-1 text-[var(--text-2)]"
                      >
                        <input
                          type="checkbox"
                          checked={platforms.includes(p)}
                          onChange={() => toggleSelection(platforms, p, setPlatforms)}
                        />
                        <span className="font-mono">{p}</span>
                      </label>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-medium text-[var(--muted)]">状态:</span>
                    {STATE_OPTIONS.map((st) => (
                      <label
                        key={st}
                        className="inline-flex cursor-pointer items-center gap-1 text-[var(--text-2)]"
                      >
                        <input
                          type="checkbox"
                          checked={states.includes(st)}
                          onChange={() => toggleSelection(states, st, setStates)}
                        />
                        <span className="font-mono">{st}</span>
                      </label>
                    ))}
                  </div>
                </div>
                <div className="flex items-center justify-end gap-1.5 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    onClick={() => setShowAddForm(false)}
                    className="min-h-7 px-2.5 py-1 text-xs"
                  >
                    取消
                  </Button>
                  <Button
                    type="submit"
                    variant="primary"
                    disabled={savePrd.isPending}
                    className="min-h-7 px-2.5 py-1 text-xs"
                  >
                    {savePrd.isPending && <Loader2 className="h-3 w-3 animate-spin" />}
                    保存页面
                  </Button>
                </div>
              </form>
            )}

            <div className="divide-y divide-[var(--border)] overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)]">
              {prd.screens.length === 0 ? (
                <div className="px-3 py-6 text-center text-[11.5px] text-[var(--muted)]">
                  暂无页面定义，点击右上角「+ 添加页面」开始规划。
                </div>
              ) : (
                prd.screens.map((screen) => {
                  const roleMeta = ROLE_META[screen.role] ?? ROLE_META.companion;
                  const screenPlatforms = screen.platforms.length > 0 ? screen.platforms : ['web'];
                  const screenStates = screen.states.length > 0 ? screen.states : ['default'];
                  const cells: Array<{ key: string; boundId?: string; audit?: SuiteConsistencyItem }> = [];
                  for (const plat of screenPlatforms) {
                    for (const st of screenStates) {
                      const cellKey = `${plat}:${st}`;
                      cells.push({
                        key: cellKey,
                        boundId: screen.binding_ids?.[cellKey],
                        audit: auditByCell.get(`${screen.screen_id}::${cellKey}`),
                      });
                    }
                  }

                  return (
                    <div key={screen.screen_id} className="flex flex-col gap-2 px-3 py-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                          <span className="truncate text-[12.5px] font-semibold text-[var(--text)]">
                            {screen.title || screen.screen_id}
                          </span>
                          <span className="font-mono text-[10.5px] text-[var(--muted)]">
                            {screen.screen_id}
                          </span>
                          <span className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-[1px] font-mono text-[10.5px] text-[var(--text-2)]">
                            {screen.route}
                          </span>
                        </div>
                        <div className="flex flex-none items-center gap-1.5">
                          {screen.ux_scene_id && (
                            <span
                              title="关联 ux-scene-graph Scene ID"
                              className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-[1px] font-mono text-[10px] text-[var(--muted)]"
                            >
                              scene:{screen.ux_scene_id}
                            </span>
                          )}
                          <span
                            className={`rounded-full border px-2 py-[1px] text-[10px] font-semibold ${roleMeta.className}`}
                          >
                            {roleMeta.label}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {cells.map((cell) => {
                          const isBound = Boolean(cell.boundId);
                          const hasDrift = Boolean(cell.audit?.drift_warning);
                          return (
                            <span
                              key={cell.key}
                              title={
                                hasDrift
                                  ? `漂移警告: ${cell.audit?.reason || '色板/明暗偏离锚点'}`
                                  : isBound
                                    ? `已绑定: ${cell.boundId}`
                                    : '待生成 / 未绑定'
                              }
                              className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-mono text-[10.5px] ${
                                hasDrift
                                  ? 'border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                                  : isBound
                                    ? 'border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                    : 'border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] text-[var(--muted)]'
                              }`}
                            >
                              {hasDrift ? (
                                <AlertTriangle className="h-3 w-3 flex-none" />
                              ) : isBound ? (
                                <Check className="h-3 w-3 flex-none" />
                              ) : null}
                              <span>{cell.key}</span>
                              {hasDrift && <span className="font-sans text-[10px] font-semibold">漂移</span>}
                            </span>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </section>

          {/* Expandable Suite Plan Preview */}
          {suitePlan && (
            <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel)]">
              <button
                type="button"
                onClick={() => setPlanExpanded((v) => !v)}
                aria-expanded={planExpanded}
                className="flex min-h-9 w-full cursor-pointer items-center justify-between gap-2 bg-[var(--panel-2)] px-3 py-2 text-left text-[12px] font-semibold text-[var(--text)]"
              >
                <span className="flex items-center gap-1.5">
                  <ListChecks className="h-3.5 w-3.5 text-[var(--accent)]" />
                  套件计划预览（{suitePlan.total_jobs} 项待生成 · 跳过 {suitePlan.skipped_bound} 项已绑定）
                </span>
                {planExpanded ? (
                  <ChevronUp className="h-3.5 w-3.5 text-[var(--muted)]" />
                ) : (
                  <ChevronDown className="h-3.5 w-3.5 text-[var(--muted)]" />
                )}
              </button>

              {planExpanded && (
                <div className="flex flex-col gap-2 border-t border-[var(--border)] p-3">
                  {suitePlan.warnings.length > 0 && (
                    <div className="rounded-lg border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-2.5 py-2 text-[11px] text-[var(--tone-amber-text)]">
                      {suitePlan.warnings.map((w) => (
                        <div key={w}>• {w}</div>
                      ))}
                    </div>
                  )}
                  {suitePlan.jobs.length === 0 ? (
                    <div className="py-2 text-center text-[11.5px] text-[var(--muted)]">
                      所有页面×平台×状态单元格均已绑定，无需补生成。
                    </div>
                  ) : (
                    <div className="divide-y divide-[var(--border)] overflow-hidden rounded-lg border border-[var(--border)]">
                      {suitePlan.jobs.map((job) => (
                        <div
                          key={`${job.screen_id}-${job.platform}-${job.state}`}
                          className="flex flex-col gap-1 bg-[var(--panel)] px-2.5 py-2 text-[11px]"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="flex items-center gap-1.5">
                              <span className="font-semibold text-[var(--text)]">{job.title}</span>
                              <span className="font-mono text-[10px] text-[var(--muted)]">{job.route}</span>
                            </div>
                            <div className="flex items-center gap-1 font-mono text-[10px]">
                              <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 text-[var(--text-2)]">
                                {job.platform}:{job.state}
                              </span>
                              <span className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 text-[var(--muted)]">
                                {job.aspect_ratio}
                              </span>
                            </div>
                          </div>
                          {job.prompt && (
                            <p
                              title={job.prompt}
                              className="m-0 line-clamp-2 text-[10.5px] leading-snug text-[var(--muted)]"
                            >
                              {job.prompt}
                            </p>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </section>
          )}
        </>
      )}
    </div>
  );
}
