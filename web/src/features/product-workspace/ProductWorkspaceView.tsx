import { SlotRevisionDrawer } from '@/features/product-workspace/SlotRevisionDrawer';
import { copyToClipboard, fetchGroupPrdMd, fetchGroupTokens } from '@/shared/api/client';
import {
  useDesignBundlesQuery,
  useProductWorkspaceQuery,
  useSaveGroupPrdMutation,
} from '@/shared/api/queries';
import type {
  OverviewResponse,
  ProductPRD,
  ProductWorkspaceSnapshot,
  ScreenRole,
  TokenExportFormat,
  WorkspaceScreen,
  WorkspaceSlot,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ClipboardCopy,
  Code2,
  ExternalLink,
  FileCode2,
  FileJson,
  FileText,
  FolderPlus,
  GitFork,
  ImageOff,
  Layers,
  LayoutGrid,
  Loader2,
  Package,
  Palette,
  Sparkles,
  Star,
  Terminal,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type WorkspaceSubView = 'matrix' | 'flow' | 'assets';
type MatrixFilter = 'all' | 'missing' | 'stale' | 'revise';

const STORAGE_GROUP_KEY = 'genimages:workspace-group';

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
        key_blocks: ['Hero 导航', '核心价值区'],
        required_assets: [],
        binding_ids: {},
      },
    ],
    ux_scene_graph_path: '',
    updated_at: new Date().toISOString(),
  };
}

function buildAgentTodosMarkdown(ws: ProductWorkspaceSnapshot): string {
  const r = ws.readiness;
  const lines: string[] = [
    `# Product Workspace Todos — ${ws.group}`,
    '',
    `- **Readiness**: ${r.readiness_pct}% (${r.adopted_slots}/${r.total_slots} slots adopted, ${r.bound_assets}/${r.total_assets} assets bound)`,
    `- **Design System Hash**: \`${ws.design_system_hash}\``,
    '',
  ];

  if (ws.todos.missing_slots.length > 0) {
    lines.push(`## Missing Slots (${ws.todos.missing_slots.length})`);
    for (const item of ws.todos.missing_slots) {
      lines.push(`- \`${item.screen_id}\` (${item.route}) — \`${item.cell_key}\``);
    }
    lines.push('');
  }

  if (ws.todos.stale_slots.length > 0) {
    lines.push(`## Stale Slots (${ws.todos.stale_slots.length})`);
    for (const item of ws.todos.stale_slots) {
      lines.push(
        `- \`${item.screen_id}\` [\`${item.cell_key}\`] — ${item.reasons.join('; ') || 'upstream changed'}`,
      );
    }
    lines.push('');
  }

  if (ws.todos.revise_requested.length > 0) {
    lines.push(`## Revise Requested (${ws.todos.revise_requested.length})`);
    for (const item of ws.todos.revise_requested) {
      const ref = item.run_id
        ? ` (run: \`${item.run_id}\`${item.artifact_id ? `, artifact: \`${item.artifact_id}\`` : ''})`
        : '';
      lines.push(
        `- \`${item.screen_id}\` [\`${item.cell_key}\`]${ref}${item.summary ? ` — ${item.summary}` : ''}`,
      );
    }
    lines.push('');
  }

  if (ws.todos.missing_assets.length > 0) {
    lines.push(`## Missing Assets (${ws.todos.missing_assets.length})`);
    for (const item of ws.todos.missing_assets) {
      lines.push(`- \`${item.asset_id}\` (used by: ${item.used_by_screens.join(', ')})`);
    }
    lines.push('');
  }

  if (ws.next_actions.length > 0) {
    lines.push('## Recommended Next Actions', '```bash', ...ws.next_actions, '```', '');
  }

  return lines.join('\n');
}

function getSlotBadge(slot: WorkspaceSlot): { label: string; className: string } {
  if (slot.needs_revise || slot.active_revision?.review_decision === 'revise') {
    return {
      label: '需修改',
      className: 'border-[var(--danger)]/35 bg-[var(--danger-soft)] text-[var(--danger)]',
    };
  }
  if (slot.stale) {
    return {
      label: '待同步',
      className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
    };
  }
  if (slot.status === 'adopted') {
    return {
      label: '已采纳',
      className:
        'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
    };
  }
  if (slot.status === 'candidate') {
    return {
      label: '候选',
      className: 'border-[var(--tone-sky-border)] bg-[var(--tone-sky-bg)] text-[var(--tone-sky-text)]',
    };
  }
  return {
    label: '缺失',
    className: 'border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] text-[var(--muted)]',
  };
}

function slotMatchesFilter(slot: WorkspaceSlot, filter: MatrixFilter): boolean {
  if (filter === 'all') return true;
  if (filter === 'missing') return slot.status === 'missing';
  if (filter === 'stale') return slot.stale;
  if (filter === 'revise')
    return Boolean(slot.needs_revise || slot.active_revision?.review_decision === 'revise');
  return true;
}

export function ProductWorkspaceView({ overview }: { overview?: OverviewResponse }) {
  const openDesignDrawer = useUiStore((s) => s.openDesignDrawer);
  const openEntityModal = useUiStore((s) => s.openEntityModal);
  const openDetail = useUiStore((s) => s.openDetail);
  const showToast = useToastStore((s) => s.showToast);

  const { data: designBundles, isLoading: isDesignBundlesLoading } = useDesignBundlesQuery();
  const savePrd = useSaveGroupPrdMutation();

  const prdGroupSet = useMemo(() => {
    const set = new Set<string>();
    for (const b of designBundles?.groups ?? []) {
      if (b.group?.trim() && b.prd) set.add(b.group.trim());
    }
    return set;
  }, [designBundles]);

  const groupNames = useMemo(() => {
    const set = new Set<string>();
    for (const g of overview?.groups ?? []) {
      if (g.name?.trim()) set.add(g.name.trim());
    }
    for (const name of Object.keys(overview?.stats?.by_group ?? {})) {
      if (name && name !== '未分组') set.add(name);
    }
    for (const b of designBundles?.groups ?? []) {
      if (b.group?.trim()) set.add(b.group.trim());
    }
    return Array.from(set).sort((a, b) => {
      const aHas = prdGroupSet.has(a) ? 0 : 1;
      const bHas = prdGroupSet.has(b) ? 0 : 1;
      if (aHas !== bHas) return aHas - bHas;
      return a.localeCompare(b);
    });
  }, [overview, designBundles, prdGroupSet]);

  const [selectedGroup, setSelectedGroup] = useState<string>(() => {
    if (typeof window === 'undefined') return '';
    try {
      return window.localStorage.getItem(STORAGE_GROUP_KEY) ?? '';
    } catch {
      return '';
    }
  });

  useEffect(() => {
    if (groupNames.length === 0) return;
    if (!selectedGroup && isDesignBundlesLoading) return;
    if (!selectedGroup || !groupNames.includes(selectedGroup)) {
      setSelectedGroup(groupNames[0]);
    }
  }, [groupNames, selectedGroup, isDesignBundlesLoading]);

  useEffect(() => {
    if (!selectedGroup || typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(STORAGE_GROUP_KEY, selectedGroup);
    } catch {
      /* ignore storage errors */
    }
  }, [selectedGroup]);

  const activeGroup = selectedGroup || groupNames[0] || '';
  const { data: workspace, isLoading, isError, error } = useProductWorkspaceQuery(activeGroup || null);

  const [subView, setSubView] = useState<WorkspaceSubView>('matrix');
  const [matrixFilter, setMatrixFilter] = useState<MatrixFilter>('all');
  const [onlyMissingAssets, setOnlyMissingAssets] = useState(false);
  const [drawerTarget, setDrawerTarget] = useState<{ screenId: string; cellKey: string } | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);

  const handleSelectGroup = (nextGroup: string) => {
    setSelectedGroup(nextGroup);
    setDrawerTarget(null);
    setMatrixFilter('all');
    setOnlyMissingAssets(false);
  };

  const screenById = useMemo(() => {
    const map = new Map<string, WorkspaceScreen>();
    for (const s of workspace?.screens ?? []) {
      map.set(s.screen_id, s);
    }
    return map;
  }, [workspace]);

  const assetById = useMemo(() => {
    const map = new Map<string, ProductWorkspaceSnapshot['assets'][number]>();
    for (const a of workspace?.assets ?? []) {
      map.set(a.asset_id, a);
    }
    return map;
  }, [workspace]);

  const activeDrawerScreen = drawerTarget ? (screenById.get(drawerTarget.screenId) ?? null) : null;
  const activeDrawerSlot = activeDrawerScreen
    ? (activeDrawerScreen.slots.find((s) => s.cell_key === drawerTarget?.cellKey) ?? null)
    : null;

  const filteredScreens = useMemo(() => {
    if (!workspace) return [];
    if (matrixFilter === 'all') return workspace.screens;
    return workspace.screens.filter((screen) =>
      screen.slots.some((slot) => slotMatchesFilter(slot, matrixFilter)),
    );
  }, [workspace, matrixFilter]);

  const filteredAssets = useMemo(() => {
    if (!workspace) return [];
    if (!onlyMissingAssets) return workspace.assets;
    return workspace.assets.filter((a) => a.status === 'missing');
  }, [workspace, onlyMissingAssets]);

  const handleInitPrd = async () => {
    if (!activeGroup) return;
    try {
      await savePrd.mutateAsync({ group: activeGroup, payload: buildStarterPrd(activeGroup) });
      showToast(`已为「${activeGroup}」初始化产品蓝图`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '初始化产品蓝图失败');
    }
  };

  const handleCopyAgentTodos = async () => {
    if (!workspace) return;
    await copyToClipboard(buildAgentTodosMarkdown(workspace), '已复制 Agent 待办清单');
  };

  const handleCopyPrdMd = async () => {
    if (!activeGroup) return;
    setExportingKey('prd');
    try {
      const md = await fetchGroupPrdMd(activeGroup);
      await copyToClipboard(md, '已复制 PRD.md');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '获取 PRD.md 失败');
    } finally {
      setExportingKey(null);
    }
  };

  const handleCopyTokens = async (format: TokenExportFormat, label: string) => {
    if (!activeGroup) return;
    setExportingKey(format);
    try {
      const res = await fetchGroupTokens(activeGroup, format);
      await copyToClipboard(res.content, `已复制 ${label}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : `导出 ${label} 失败`);
    } finally {
      setExportingKey(null);
    }
  };

  if (groupNames.length === 0) {
    return (
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="flex max-w-md flex-col items-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] p-8 text-center shadow-[var(--shadow-sm)]">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
            <Boxes className="h-6 w-6" />
          </span>
          <h2 className="m-0 text-[16px] font-semibold text-[var(--text)]">尚未创建产品分组</h2>
          <p className="m-0 text-[12.5px] leading-relaxed text-[var(--muted)]">
            产品工作台以项目分组为边界，统一管理 PRD 页面矩阵、槽位版本链、跳转流与必产素材。
          </p>
          <Button
            variant="primary"
            onClick={() => openEntityModal({ kind: 'group', mode: 'create' })}
            className="mt-1 min-h-9"
          >
            <FolderPlus className="h-4 w-4" />
            新建项目分组
          </Button>
        </div>
      </div>
    );
  }

  const readiness = workspace?.readiness;
  const readinessPct = Math.max(0, Math.min(100, Math.round(readiness?.readiness_pct ?? 0)));
  const missingSlotsCount = workspace?.todos.missing_slots.length ?? 0;
  const staleSlotsCount = workspace?.todos.stale_slots.length ?? 0;
  const reviseCount = workspace?.todos.revise_requested.length ?? 0;
  const missingAssetsCount = workspace?.todos.missing_assets.length ?? 0;
  const cliPrdHint = `genimages prd set --group ${activeGroup} --json @prd.json`;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      {/* Workspace Header Bar */}
      <div className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/90 px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-3">
          {/* Row 1: Product selector + Readiness + Quick Actions */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex min-w-0 flex-wrap items-center gap-3">
              <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)]">
                <span className="font-medium text-[var(--text-2)]">产品</span>
                <select
                  aria-label="选择产品分组"
                  value={activeGroup}
                  onChange={(e) => handleSelectGroup(e.target.value)}
                  className="h-8 min-w-[148px] max-w-[240px] cursor-pointer rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12.5px] font-semibold text-[var(--text)] shadow-[var(--shadow-sm)] outline-none transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)]"
                >
                  {groupNames.map((name) => (
                    <option key={name} value={name}>
                      {prdGroupSet.has(name) ? `${name} · 已建蓝图` : name}
                    </option>
                  ))}
                </select>
              </label>

              {workspace?.product?.surface_mode && (
                <span className="rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                  {workspace.product.surface_mode}
                </span>
              )}

              {workspace?.has_prd && readiness && (
                <div className="flex items-center gap-2.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5">
                  <div className="flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-3 text-[11px]">
                      <span className="font-medium text-[var(--text-2)]">交付就绪度</span>
                      <span className="font-mono font-semibold text-[var(--text)] tabular-nums">
                        {readinessPct}%
                      </span>
                    </div>
                    <div className="h-1.5 w-28 overflow-hidden rounded-full bg-[var(--panel-3)] sm:w-36">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          readinessPct >= 80
                            ? 'bg-[var(--tone-emerald-text)]'
                            : readinessPct >= 40
                              ? 'bg-[var(--accent)]'
                              : 'bg-[var(--tone-amber-text)]'
                        }`}
                        style={{ width: `${readinessPct}%` }}
                      />
                    </div>
                  </div>
                  <span className="border-l border-[var(--border)] pl-2.5 font-mono text-[10.5px] text-[var(--muted)] tabular-nums">
                    {readiness.adopted_slots}/{readiness.total_slots} 槽位 · {readiness.bound_assets}/
                    {readiness.total_assets} 素材
                  </span>
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <Button
                variant="ghost"
                onClick={() => openDesignDrawer(activeGroup, 'prd')}
                className="min-h-8 px-2.5 py-1.5 text-xs"
              >
                <Palette className="h-3.5 w-3.5 text-[var(--accent)]" />
                设计规范
              </Button>
              <Button
                variant={workspace?.has_prd ? 'primary' : 'ghost'}
                disabled={!workspace?.has_prd}
                onClick={() => void handleCopyAgentTodos()}
                className="min-h-8 px-3 py-1.5 text-xs"
              >
                <ClipboardCopy className="h-3.5 w-3.5" />
                复制 Agent 待办
              </Button>
            </div>
          </div>

          {/* Row 2: Clickable Todo Pills + 3 Segmented Sub-View Tabs */}
          {workspace?.has_prd && (
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <fieldset
                className="m-0 flex flex-wrap items-center gap-1.5 border-0 p-0"
                aria-label="待办筛选"
              >
                <button
                  type="button"
                  onClick={() => {
                    setSubView('matrix');
                    setMatrixFilter((prev) => (prev === 'missing' ? 'all' : 'missing'));
                  }}
                  aria-pressed={subView === 'matrix' && matrixFilter === 'missing'}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    subView === 'matrix' && matrixFilter === 'missing'
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>缺失槽位</span>
                  <span className="rounded-full bg-[var(--panel)] px-1.5 py-[0.5px] font-mono text-[10.5px] font-semibold tabular-nums">
                    {missingSlotsCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSubView('matrix');
                    setMatrixFilter((prev) => (prev === 'stale' ? 'all' : 'stale'));
                  }}
                  aria-pressed={subView === 'matrix' && matrixFilter === 'stale'}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    subView === 'matrix' && matrixFilter === 'stale'
                      ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)] ring-1 ring-[var(--tone-amber-border)]'
                      : staleSlotsCount > 0
                        ? 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/60 text-[var(--tone-amber-text)] hover:bg-[var(--tone-amber-bg)]'
                        : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>待同步 stale</span>
                  <span className="rounded-full bg-[var(--panel)] px-1.5 py-[0.5px] font-mono text-[10.5px] font-semibold tabular-nums">
                    {staleSlotsCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSubView('matrix');
                    setMatrixFilter((prev) => (prev === 'revise' ? 'all' : 'revise'));
                  }}
                  aria-pressed={subView === 'matrix' && matrixFilter === 'revise'}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    subView === 'matrix' && matrixFilter === 'revise'
                      ? 'border-[var(--danger)] bg-[var(--danger-soft)] text-[var(--danger)] ring-1 ring-[var(--danger)]/40'
                      : reviseCount > 0
                        ? 'border-[var(--danger)]/35 bg-[var(--danger-soft)]/70 text-[var(--danger)] hover:bg-[var(--danger-soft)]'
                        : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)]'
                  }`}
                >
                  <span>需修改</span>
                  <span className="rounded-full bg-[var(--panel)] px-1.5 py-[0.5px] font-mono text-[10.5px] font-semibold tabular-nums">
                    {reviseCount}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    if (subView === 'assets' && onlyMissingAssets) {
                      setOnlyMissingAssets(false);
                    } else {
                      setSubView('assets');
                      setOnlyMissingAssets(true);
                    }
                  }}
                  aria-pressed={subView === 'assets' && onlyMissingAssets}
                  className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                    subView === 'assets' && onlyMissingAssets
                      ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                      : 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
                  }`}
                >
                  <span>缺素材</span>
                  <span className="rounded-full bg-[var(--panel)] px-1.5 py-[0.5px] font-mono text-[10.5px] font-semibold tabular-nums">
                    {missingAssetsCount}
                  </span>
                </button>

                {((subView === 'matrix' && matrixFilter !== 'all') ||
                  (subView === 'assets' && onlyMissingAssets)) && (
                  <button
                    type="button"
                    onClick={() => {
                      setMatrixFilter('all');
                      setOnlyMissingAssets(false);
                    }}
                    className="inline-flex min-h-8 cursor-pointer items-center gap-1 rounded-full px-2 text-[11px] font-medium text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
                  >
                    <X className="h-3 w-3" />
                    清除筛选
                  </button>
                )}
              </fieldset>

              {/* 3 Segmented Sub-view Tab Pills (>=32px height) */}
              <div
                role="tablist"
                aria-label="工作台子视图"
                className="inline-flex flex-none items-center rounded-[11px] bg-[var(--panel-3)] p-1"
              >
                {(
                  [
                    { id: 'matrix', label: '页面矩阵', icon: <LayoutGrid className="h-3.5 w-3.5" /> },
                    { id: 'flow', label: '流程与依赖', icon: <GitFork className="h-3.5 w-3.5" /> },
                    { id: 'assets', label: '素材与交付', icon: <Package className="h-3.5 w-3.5" /> },
                  ] as const
                ).map((tab) => {
                  const active = subView === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setSubView(tab.id)}
                      className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1 text-xs font-medium whitespace-nowrap transition-colors ${
                        active
                          ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      <span className={active ? 'text-[var(--accent)]' : ''}>{tab.icon}</span>
                      <span>{tab.label}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Main Scrollable Content */}
      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-6">
        <div className="mx-auto max-w-[1440px]">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-20 text-sm text-[var(--muted)]">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--accent)]" />
              正在加载「{activeGroup}」产品工作台…
            </div>
          ) : isError ? (
            <div className="mx-auto max-w-lg rounded-2xl border border-[var(--danger)]/35 bg-[var(--danger-soft)] p-6 text-center">
              <h2 className="m-0 text-[15px] font-semibold text-[var(--danger)]">加载产品工作台失败</h2>
              <p className="mt-1.5 mb-0 text-xs text-[var(--text-2)]">
                {error instanceof Error ? error.message : '请确认后端服务已启动并支持 /workspace 接口'}
              </p>
            </div>
          ) : !workspace || !workspace.has_prd ? (
            /* Empty PRD Onboarding Card */
            <div className="mx-auto my-8 flex max-w-xl flex-col items-center gap-4 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-6 py-10 text-center shadow-[var(--shadow-sm)]">
              <span className="flex h-12 w-12 items-center justify-center rounded-2xl border border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]">
                <Sparkles className="h-6 w-6" />
              </span>
              <div className="space-y-1.5">
                <h2 className="m-0 text-[17px] font-semibold tracking-tight text-[var(--text)]">
                  为「{activeGroup}」初始化产品蓝图
                </h2>
                <p className="m-0 text-[12.5px] leading-relaxed text-[var(--muted)]">
                  当前分组尚未定义
                  ProductPRD。一键创建包含首页锚点屏（/）的起始蓝图，即可开启多屏矩阵、版本链采纳、脏状态追踪与工程交付。
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="primary"
                  disabled={savePrd.isPending}
                  onClick={() => void handleInitPrd()}
                  className="min-h-9 px-4"
                >
                  {savePrd.isPending ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Sparkles className="h-4 w-4" />
                  )}
                  初始化产品蓝图
                </Button>
                <Button
                  variant="ghost"
                  onClick={() => openDesignDrawer(activeGroup, 'prd')}
                  className="min-h-9 px-3.5"
                >
                  <Palette className="h-4 w-4 text-[var(--accent)]" />
                  打开设计规范
                </Button>
              </div>
              <button
                type="button"
                onClick={() => void copyToClipboard(cliPrdHint, '已复制 CLI 命令')}
                title="点击复制 CLI 命令"
                className="mt-1 inline-flex min-h-8 max-w-full cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 py-1.5 font-mono text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)]"
              >
                <Terminal className="h-3.5 w-3.5 flex-none text-[var(--muted)]" />
                <span className="truncate">{cliPrdHint}</span>
              </button>
            </div>
          ) : subView === 'matrix' ? (
            /* Sub-view 1: Screen Matrix */
            <section className="space-y-4" aria-label="页面矩阵">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                  页面矩阵
                  <span className="ml-2 font-mono text-xs font-normal text-[var(--muted)]">
                    {filteredScreens.length} / {workspace.screens.length} 页
                  </span>
                </h2>
                {matrixFilter !== 'all' && (
                  <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--accent)]">
                    当前筛选：
                    {matrixFilter === 'missing'
                      ? '缺失槽位'
                      : matrixFilter === 'stale'
                        ? '待同步 stale'
                        : '需修改'}
                  </span>
                )}
              </div>

              {filteredScreens.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-6 py-12 text-center">
                  <p className="m-0 text-sm font-medium text-[var(--text)]">
                    当前筛选条件下没有匹配的页面槽位
                  </p>
                  <Button
                    variant="ghost"
                    onClick={() => setMatrixFilter('all')}
                    className="mt-3 min-h-8 text-xs"
                  >
                    显示全部页面
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  {filteredScreens.map((screen) => {
                    const roleMeta = ROLE_META[screen.role] ?? ROLE_META.companion;
                    const visibleSlots =
                      matrixFilter === 'all'
                        ? screen.slots
                        : screen.slots.filter((s) => slotMatchesFilter(s, matrixFilter));

                    return (
                      <article
                        key={screen.screen_id}
                        className="overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
                      >
                        {/* Screen Header */}
                        <div className="flex flex-col gap-2 border-b border-[var(--border)] bg-[var(--panel-2)]/65 px-4 py-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex min-w-0 flex-wrap items-center gap-2">
                              <h3 className="m-0 truncate text-[14.5px] font-semibold text-[var(--text)]">
                                {screen.title || screen.screen_id}
                              </h3>
                              <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 font-mono text-[11px] text-[var(--text-2)]">
                                {screen.route}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-[1px] text-[10.5px] font-semibold ${roleMeta.className}`}
                              >
                                {roleMeta.label}
                              </span>
                              {screen.ux_scene_id && (
                                <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                                  scene:{screen.ux_scene_id}
                                </span>
                              )}
                            </div>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">
                              #{(screen.current_screen_hash || '').slice(0, 8) || '—'}
                            </span>
                          </div>

                          {screen.summary && (
                            <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">
                              {screen.summary}
                            </p>
                          )}

                          {screen.key_blocks.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {screen.key_blocks.map((block) => (
                                <span
                                  key={block}
                                  className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[11px] text-[var(--text-2)]"
                                >
                                  {block}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>

                        {/* Slots Grid */}
                        <div className="grid grid-cols-1 gap-3 p-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                          {visibleSlots.map((slot) => {
                            const badge = getSlotBadge(slot);
                            const rev = slot.active_revision;
                            const thumbSrc = rev?.thumb_url || rev?.file_url || '';

                            return (
                              <button
                                key={slot.cell_key}
                                type="button"
                                onClick={() =>
                                  setDrawerTarget({ screenId: screen.screen_id, cellKey: slot.cell_key })
                                }
                                className={`group flex cursor-pointer flex-col overflow-hidden rounded-xl border text-left transition-all hover:border-[var(--accent)] hover:shadow-[var(--shadow-sm)] focus-visible:outline-2 focus-visible:outline-[var(--accent)] ${
                                  slot.status === 'missing'
                                    ? 'border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/50'
                                    : slot.stale
                                      ? 'border-[var(--tone-amber-border)] bg-[var(--panel)]'
                                      : 'border-[var(--border)] bg-[var(--panel)]'
                                }`}
                              >
                                <div
                                  className={`relative aspect-[16/10] w-full overflow-hidden ${
                                    ['mobile', 'ios', 'android'].includes(slot.platform)
                                      ? 'bg-[var(--panel-3)] p-1.5'
                                      : 'bg-[var(--panel-2)]'
                                  }`}
                                >
                                  {thumbSrc ? (
                                    <SmartImage
                                      src={thumbSrc}
                                      alt={`${screen.title} ${slot.cell_key}`}
                                      className={`h-full w-full transition-transform duration-300 group-hover:scale-[1.03] ${
                                        ['mobile', 'ios', 'android'].includes(slot.platform)
                                          ? 'object-contain'
                                          : 'object-cover'
                                      }`}
                                    />
                                  ) : (
                                    <div className="flex h-full w-full flex-col items-center justify-center gap-1.5 text-[var(--muted)]">
                                      <ImageOff className="h-5 w-5 opacity-70" />
                                      <span className="text-[11px]">待生成 / 未绑定</span>
                                    </div>
                                  )}

                                  {rev && (
                                    <span className="absolute top-2 left-2 rounded-md bg-black/70 px-1.5 py-0.5 font-mono text-[10.5px] font-semibold text-white backdrop-blur-sm">
                                      v{rev.version}
                                    </span>
                                  )}
                                  <span
                                    className={`absolute top-2 right-2 rounded-full border px-2 py-[1px] text-[10.5px] font-semibold shadow-sm ${badge.className}`}
                                  >
                                    {badge.label}
                                  </span>
                                </div>

                                <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                                  <div className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate font-mono text-[12px] font-semibold text-[var(--text)]">
                                      {slot.cell_key}
                                    </span>
                                    <span className="flex-none text-[10.5px] text-[var(--muted)] tabular-nums">
                                      ({slot.revisions.length} 版)
                                    </span>
                                  </div>
                                  <div className="flex flex-none items-center gap-1.5">
                                    {rev?.review_score != null && (
                                      <span className="inline-flex items-center gap-0.5 rounded border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-1.5 py-[1px] text-[10.5px] font-semibold text-[var(--tone-amber-text)] tabular-nums">
                                        <Star className="h-2.5 w-2.5 fill-current" />
                                        {rev.review_score}
                                      </span>
                                    )}
                                    {slot.stale && (
                                      <AlertTriangle
                                        className="h-3.5 w-3.5 text-[var(--tone-amber-text)]"
                                        aria-label="待同步"
                                      />
                                    )}
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          ) : subView === 'flow' ? (
            /* Sub-view 2: Flow & Dependencies */
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
              {/* Screen-to-Screen Transitions */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 flex items-center gap-2 text-[14.5px] font-semibold text-[var(--text)]">
                    <GitFork className="h-4 w-4 text-[var(--accent)]" />
                    页面跳转流（transitions_to）
                  </h2>
                  <span className="font-mono text-xs text-[var(--muted)] tabular-nums">
                    {workspace.flow_edges.length} 条边
                  </span>
                </div>

                {workspace.flow_edges.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-4 py-8 text-center text-xs text-[var(--muted)]">
                    尚未在 PRD 页面定义中声明 <code className="font-mono">transitions_to</code> 跳转边。
                  </div>
                ) : (
                  <div className="space-y-2">
                    {workspace.flow_edges.map((edge) => {
                      const fromScreen = screenById.get(edge.from);
                      const toScreen = screenById.get(edge.to);
                      return (
                        <div
                          key={`${edge.from}->${edge.to}`}
                          className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2.5 ${
                            edge.target_exists
                              ? 'border-[var(--border)] bg-[var(--panel-2)]/60'
                              : 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/50'
                          }`}
                        >
                          <div className="flex min-w-0 flex-wrap items-center gap-2 text-xs">
                            <span className="font-semibold text-[var(--text)]">
                              {fromScreen?.title || edge.from}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">
                              {fromScreen?.route || edge.from}
                            </span>
                            <ArrowRight className="h-3.5 w-3.5 flex-none text-[var(--accent)]" />
                            <span className="font-semibold text-[var(--text)]">
                              {toScreen?.title || edge.to}
                            </span>
                            {toScreen?.route && (
                              <span className="font-mono text-[10.5px] text-[var(--muted)]">
                                {toScreen.route}
                              </span>
                            )}
                          </div>
                          {!edge.target_exists ? (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-2 py-0.5 text-[10.5px] font-semibold text-[var(--tone-amber-text)]">
                              <AlertTriangle className="h-3 w-3" />
                              目标页面缺失
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--tone-emerald-text)]">
                              <CheckCircle2 className="h-3 w-3" />
                              已连通
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Screen-to-Asset Dependencies (uses) */}
              <section className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="m-0 flex items-center gap-2 text-[14.5px] font-semibold text-[var(--text)]">
                    <Layers className="h-4 w-4 text-[var(--accent)]" />
                    页面 ↔ 素材依赖（uses）
                  </h2>
                  <span className="font-mono text-xs text-[var(--muted)] tabular-nums">
                    {workspace.assets.length} 项素材
                  </span>
                </div>

                {workspace.screens.every((s) => s.required_assets.length === 0) ? (
                  <div className="rounded-xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)]/60 px-4 py-8 text-center text-xs text-[var(--muted)]">
                    暂无页面声明 <code className="font-mono">required_assets</code> 依赖。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {workspace.screens
                      .filter((s) => s.required_assets.length > 0)
                      .map((screen) => (
                        <div
                          key={screen.screen_id}
                          className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/60 p-3"
                        >
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <h3 className="m-0 text-[13px] font-semibold text-[var(--text)]">
                              {screen.title || screen.screen_id}
                            </h3>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">
                              {screen.route}
                            </span>
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {screen.required_assets.map((assetId) => {
                              const asset = assetById.get(assetId);
                              const isBound = asset?.status === 'bound';
                              return (
                                <button
                                  key={assetId}
                                  type="button"
                                  onClick={() => {
                                    setSubView('assets');
                                    setOnlyMissingAssets(!isBound);
                                  }}
                                  className={`inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border px-2 py-0.5 font-mono text-[11px] transition-colors ${
                                    isBound
                                      ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                      : 'border-dashed border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)]/70 text-[var(--tone-amber-text)]'
                                  }`}
                                >
                                  <span>{assetId}</span>
                                  <span className="font-sans text-[10px]">{isBound ? '已绑定' : '待产'}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </section>
            </div>
          ) : (
            /* Sub-view 3: Assets & Handoff */
            <div className="space-y-5">
              {/* Engineering Handoff Bar */}
              <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="m-0 text-[14.5px] font-semibold text-[var(--text)]">工程交付一键复制</h2>
                    <p className="mt-0.5 mb-0 text-[11.5px] text-[var(--muted)]">
                      直接导出当前产品的 PRD 投影、Design Tokens 与 Agent 待办清单。
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      variant="ghost"
                      disabled={exportingKey === 'prd'}
                      onClick={() => void handleCopyPrdMd()}
                      className="min-h-8 px-2.5 py-1.5 text-xs"
                    >
                      {exportingKey === 'prd' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileText className="h-3.5 w-3.5 text-[var(--accent)]" />
                      )}
                      复制 PRD.md
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={exportingKey === 'css'}
                      onClick={() => void handleCopyTokens('css', 'CSS Variables')}
                      className="min-h-8 px-2.5 py-1.5 text-xs"
                    >
                      {exportingKey === 'css' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Code2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      )}
                      CSS Variables
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={exportingKey === 'tailwind'}
                      onClick={() => void handleCopyTokens('tailwind', 'Tailwind @theme')}
                      className="min-h-8 px-2.5 py-1.5 text-xs"
                    >
                      {exportingKey === 'tailwind' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileCode2 className="h-3.5 w-3.5 text-[var(--accent)]" />
                      )}
                      Tailwind @theme
                    </Button>
                    <Button
                      variant="ghost"
                      disabled={exportingKey === 'w3c-json'}
                      onClick={() => void handleCopyTokens('w3c-json', 'W3C JSON')}
                      className="min-h-8 px-2.5 py-1.5 text-xs"
                    >
                      {exportingKey === 'w3c-json' ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FileJson className="h-3.5 w-3.5 text-[var(--accent)]" />
                      )}
                      W3C JSON
                    </Button>
                    <Button
                      variant="primary"
                      onClick={() => void handleCopyAgentTodos()}
                      className="min-h-8 px-3 py-1.5 text-xs"
                    >
                      <ClipboardCopy className="h-3.5 w-3.5" />
                      复制 Agent 待办
                    </Button>
                  </div>
                </div>
              </section>

              {/* Assets Grid */}
              <section className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="m-0 text-[15px] font-semibold text-[var(--text)]">
                    必产与共享素材
                    <span className="ml-2 font-mono text-xs font-normal text-[var(--muted)]">
                      {filteredAssets.length} / {workspace.assets.length}
                    </span>
                  </h2>
                  <div className="inline-flex rounded-[9px] bg-[var(--panel-3)] p-0.5">
                    <button
                      type="button"
                      onClick={() => setOnlyMissingAssets(false)}
                      className={`min-h-7 cursor-pointer rounded-[7px] px-2.5 text-xs font-medium transition-colors ${
                        !onlyMissingAssets
                          ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      全部
                    </button>
                    <button
                      type="button"
                      onClick={() => setOnlyMissingAssets(true)}
                      className={`min-h-7 cursor-pointer rounded-[7px] px-2.5 text-xs font-medium transition-colors ${
                        onlyMissingAssets
                          ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                          : 'text-[var(--muted)] hover:text-[var(--text)]'
                      }`}
                    >
                      仅看待产 ({missingAssetsCount})
                    </button>
                  </div>
                </div>

                {filteredAssets.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-6 py-12 text-center text-xs text-[var(--muted)]">
                    {onlyMissingAssets ? '所有必产素材均已绑定。' : '当前产品蓝图尚未声明共享素材。'}
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                    {filteredAssets.map((asset) => {
                      const isBound = asset.status === 'bound';
                      const runId = asset.binding?.source?.run_id;
                      const artifactId = asset.binding?.source?.artifact_id;
                      return (
                        <article
                          key={asset.asset_id}
                          className={`flex flex-col overflow-hidden rounded-xl border bg-[var(--panel)] shadow-[var(--shadow-sm)] ${
                            isBound
                              ? 'border-[var(--border)]'
                              : 'border-dashed border-[var(--tone-amber-border)]'
                          }`}
                        >
                          <div className="relative aspect-[16/10] w-full overflow-hidden bg-[var(--panel-2)]">
                            {asset.thumb_url ? (
                              <SmartImage
                                src={asset.thumb_url}
                                alt={asset.label || asset.asset_id}
                                className="h-full w-full object-cover"
                              />
                            ) : (
                              <div className="flex h-full w-full flex-col items-center justify-center gap-1 text-[var(--muted)]">
                                <Package className="h-5 w-5 opacity-70" />
                                <span className="text-[11px]">待产素材</span>
                              </div>
                            )}
                            <span
                              className={`absolute top-2 right-2 rounded-full border px-2 py-[1px] text-[10.5px] font-semibold ${
                                isBound
                                  ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]'
                                  : 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]'
                              }`}
                            >
                              {isBound ? '已绑定' : '待产'}
                            </span>
                          </div>

                          <div className="flex flex-1 flex-col justify-between gap-2.5 p-3">
                            <div className="space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <h3 className="m-0 truncate text-[13px] font-semibold text-[var(--text)]">
                                    {asset.label || asset.asset_id}
                                  </h3>
                                  <div className="truncate font-mono text-[10.5px] text-[var(--muted)]">
                                    {asset.asset_id}
                                  </div>
                                </div>
                                {runId && (
                                  <Button
                                    variant="icon-ghost"
                                    onClick={() => openDetail(runId, artifactId ?? null)}
                                    title="打开素材详情"
                                    aria-label={`打开 ${asset.asset_id} 详情`}
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </Button>
                                )}
                              </div>

                              {asset.used_by_screens.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  <span className="text-[10.5px] text-[var(--muted)]">引用：</span>
                                  {asset.used_by_screens.map((sid) => (
                                    <span
                                      key={sid}
                                      className="rounded border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-[1px] font-mono text-[10px] text-[var(--text-2)]"
                                    >
                                      {sid}
                                    </span>
                                  ))}
                                </div>
                              )}
                            </div>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>
            </div>
          )}
        </div>
      </div>

      {/* Slot Revision History Drawer */}
      <SlotRevisionDrawer
        group={activeGroup}
        screen={activeDrawerScreen}
        slot={activeDrawerSlot}
        designSystemHash={workspace?.design_system_hash ?? ''}
        onClose={() => setDrawerTarget(null)}
      />
    </div>
  );
}
