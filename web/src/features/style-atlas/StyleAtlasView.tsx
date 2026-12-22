import { CatalogGovernancePanel } from '@/features/style-atlas/CatalogGovernancePanel';
import { CoverageMatrixView } from '@/features/style-atlas/CoverageMatrixView';
import { FamilyTreeView, filterStyleFamilies } from '@/features/style-atlas/FamilyTreeView';
import { LIFECYCLE_META, WorldsGridView } from '@/features/style-atlas/WorldCard';
import {
  useAssetSearchQuery,
  useCatalogFamiliesQuery,
  useCatalogRecipesQuery,
  useCatalogWorldsQuery,
} from '@/shared/api/queries';
import type { CatalogFilterParams, WorldLifecycle } from '@/shared/api/types';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { Compass, GitFork, Layers, RotateCcw, Search, ShieldCheck, Table2, Tag, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';

type AtlasTab = 'families' | 'worlds' | 'coverage' | 'governance';

const DEFAULT_LIFECYCLES: WorldLifecycle[] = ['canonical', 'verified', 'candidate', 'deprecated'];

const SELECT_CLS =
  'h-8 min-w-[116px] cursor-pointer rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-2.5 text-[12px] text-[var(--text)] outline-none transition-colors hover:border-[var(--border-strong)] focus:border-[var(--accent)]';

const ATLAS_TABS: Array<{ id: AtlasTab; label: string; icon: typeof GitFork }> = [
  { id: 'families', label: '风格家族树 (Families)', icon: GitFork },
  { id: 'worlds', label: '全部场景参考 (Worlds)', icon: Layers },
  { id: 'coverage', label: '覆盖矩阵 (Coverage)', icon: Table2 },
  { id: 'governance', label: '资产治理', icon: ShieldCheck },
];

export function StyleAtlasView() {
  const atlasTab = useUiStore((s) => s.atlasTab);
  const setAtlasTab = useUiStore((s) => s.setAtlasTab);
  const [lineage, setLineage] = useState('');
  const [emotion, setEmotion] = useState('');
  const [polarity, setPolarity] = useState('');
  const [topology, setTopology] = useState('');
  const [lifecycle, setLifecycle] = useState<WorldLifecycle | ''>('');
  const [qInput, setQInput] = useState('');
  const [debouncedQ, setDebouncedQ] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(qInput.trim()), 180);
    return () => clearTimeout(timer);
  }, [qInput]);

  const filterParams: CatalogFilterParams = useMemo(
    () => ({
      lineage: lineage || undefined,
      emotion: emotion || undefined,
      polarity: polarity || undefined,
      topology: topology || undefined,
      lifecycle: lifecycle || undefined,
      q: debouncedQ || undefined,
    }),
    [lineage, emotion, polarity, topology, lifecycle, debouncedQ],
  );

  const familiesQuery = useCatalogFamiliesQuery(atlasTab === 'families');
  const worldsQuery = useCatalogWorldsQuery(filterParams, atlasTab === 'worlds' || atlasTab === 'governance');
  const recipesQuery = useCatalogRecipesQuery(undefined, atlasTab === 'families' || atlasTab === 'worlds');
  const topTagsQuery = useAssetSearchQuery({ limit: 1 });

  const allRecipes = recipesQuery.data?.recipes ?? [];
  const topTags = topTagsQuery.data?.facets?.top_tags ?? [];
  const axes = worldsQuery.data?.taxonomy?.axes ?? {};
  const lineageOptions = axes.lineage ?? [];
  const emotionOptions = axes.emotion ?? [];
  const polarityOptions = axes.polarity ?? [];
  const topologyOptions = axes.topology ?? [];
  const lifecycleOptions = (axes.lifecycle as WorldLifecycle[] | undefined) ?? DEFAULT_LIFECYCLES;

  const worlds = worldsQuery.data?.worlds ?? [];
  const rawFamilies = familiesQuery.data?.families ?? [];
  const filteredFamilies = useMemo(
    () => filterStyleFamilies(rawFamilies, debouncedQ),
    [rawFamilies, debouncedQ],
  );

  const hasActiveFilter = Boolean(lineage || emotion || polarity || topology || lifecycle || qInput.trim());
  const showFilterBar = atlasTab === 'families' || atlasTab === 'worlds';

  const worldSelects = [
    {
      label: '按谱系筛选',
      placeholder: '谱系：全部',
      value: lineage,
      onChange: setLineage,
      options: lineageOptions,
    },
    {
      label: '按情绪筛选',
      placeholder: '情绪：全部',
      value: emotion,
      onChange: setEmotion,
      options: emotionOptions,
    },
    {
      label: '按极性筛选',
      placeholder: '极性：全部',
      value: polarity,
      onChange: setPolarity,
      options: polarityOptions,
    },
    {
      label: '按拓扑筛选',
      placeholder: '拓扑：全部',
      value: topology,
      onChange: setTopology,
      options: topologyOptions,
    },
    {
      label: '按生命周期筛选',
      placeholder: '生命周期：全部',
      value: lifecycle,
      onChange: (v: string) => setLifecycle(v as WorldLifecycle | ''),
      options: lifecycleOptions,
      format: (opt: string) => LIFECYCLE_META[opt as WorldLifecycle]?.label ?? opt,
    },
  ];

  const handleReset = () => {
    setLineage('');
    setEmotion('');
    setPolarity('');
    setTopology('');
    setLifecycle('');
    setQInput('');
    setDebouncedQ('');
  };

  const handleJumpTag = (tag: string) => {
    const ui = useUiStore.getState();
    ui.setSearch(tag);
    ui.setView('all');
  };

  return (
    <div className="flex-1 overflow-y-auto px-4 py-5 sm:px-6">
      <div className="mx-auto flex max-w-[1440px] flex-col gap-5">
        {/* Editorial Header + Mode Switcher */}
        <header className="flex flex-wrap items-end justify-between gap-3 border-b border-[var(--border)] pb-4">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-[0.08em] text-[var(--accent)] uppercase">
              <Compass className="h-3.5 w-3.5" />
              Style Atlas · Family Tree &amp; 5-Axis Taxonomy
            </div>
            <h2 className="mt-1 mb-0 text-[20px] font-bold tracking-tight text-[var(--text)]">美学图谱</h2>
            <p className="mt-1 mb-0 text-[12.5px] text-[var(--muted)]">
              按风格家族谱系与场景参考浏览全局美学资产，或进行标签词表治理与图谱快照备份。
            </p>
          </div>

          <div className="flex max-w-full flex-wrap items-center gap-2.5">
            <div
              role="tablist"
              aria-label="美学图谱视图模式"
              className="flex max-w-full flex-wrap rounded-[11px] bg-[var(--panel-3)] p-1 sm:inline-flex"
            >
              {ATLAS_TABS.map(({ id, label, icon: Icon }) => {
                const active = atlasTab === id;
                return (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setAtlasTab(id)}
                    className={`inline-flex min-h-8 cursor-pointer items-center gap-1.5 rounded-[8px] px-2.5 text-[12px] font-medium whitespace-nowrap transition-colors sm:px-3 ${
                      active
                        ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                        : 'text-[var(--muted)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Icon className={`h-3.5 w-3.5 ${active ? 'text-[var(--accent)]' : ''}`} />
                    {label}
                  </button>
                );
              })}
            </div>

            {showFilterBar && (
              <span className="rounded-full border border-[var(--border)] bg-[var(--panel)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-2)] tabular-nums shadow-[var(--shadow-sm)]">
                {atlasTab === 'families'
                  ? familiesQuery.isLoading
                    ? '加载中…'
                    : `共 ${filteredFamilies.length} 个风格家族`
                  : worldsQuery.isLoading
                    ? '加载中…'
                    : `共 ${worlds.length} 个视觉世界`}
              </span>
            )}
          </div>
        </header>

        {/* High-frequency Artifact Tags Bar */}
        {topTags.length > 0 && atlasTab !== 'governance' && (
          <section
            aria-label="高频产物标签"
            className="flex flex-wrap items-center gap-1.5 rounded-[14px] border border-[var(--border)] bg-[var(--panel)] px-3.5 py-2.5 shadow-[var(--shadow-sm)]"
          >
            <span className="mr-1 inline-flex items-center gap-1 text-[11.5px] font-semibold text-[var(--text-2)]">
              <Tag className="h-3.5 w-3.5 text-[var(--accent)]" />
              高频产物标签
            </span>
            {topTags.slice(0, 14).map(({ tag, count }) => (
              <button
                key={tag}
                type="button"
                onClick={() => handleJumpTag(tag)}
                title={`点击跨任务检索含「${tag}」的素材 (${count})`}
                className="inline-flex min-h-7 cursor-pointer items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 font-mono text-[11px] text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:bg-[var(--accent-soft)] hover:text-[var(--accent)]"
              >
                <span>{tag}</span>
                <span className="text-[10px] opacity-65 tabular-nums">{count}</span>
              </button>
            ))}
          </section>
        )}

        {/* Filter Bar */}
        {showFilterBar && (
          <section
            aria-label={atlasTab === 'families' ? '风格家族搜索栏' : '五轴筛选栏'}
            className="flex flex-wrap items-center gap-2 rounded-[14px] border border-[var(--border)] bg-[var(--panel-2)] p-3"
          >
            <div className="relative min-w-[200px] flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
              <input
                type="text"
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder={
                  atlasTab === 'families'
                    ? '搜索家族名称、谱系、材质、标志元素、覆盖场景…'
                    : '搜索名称、ID、形态、标签…'
                }
                className="h-8 w-full rounded-[9px] border border-[var(--border)] bg-[var(--panel)] pr-8 pl-8 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
              />
              {qInput && (
                <button
                  type="button"
                  onClick={() => {
                    setQInput('');
                    setDebouncedQ('');
                  }}
                  aria-label="清空关键词"
                  className="absolute top-1/2 right-1 flex h-6 w-6 -translate-y-1/2 cursor-pointer items-center justify-center rounded text-[var(--muted)] hover:text-[var(--text)]"
                >
                  <X className="h-3 w-3" />
                </button>
              )}
            </div>

            {atlasTab === 'worlds' &&
              worldSelects.map((sel) => (
                <select
                  key={sel.label}
                  aria-label={sel.label}
                  value={sel.value}
                  onChange={(e) => sel.onChange(e.target.value)}
                  className={SELECT_CLS}
                >
                  <option value="">{sel.placeholder}</option>
                  {sel.options.map((opt) => (
                    <option key={opt} value={opt}>
                      {sel.format ? sel.format(opt) : opt}
                    </option>
                  ))}
                </select>
              ))}

            {hasActiveFilter && (
              <Button variant="ghost" onClick={handleReset} className="h-8 px-2.5 text-[12px]">
                <RotateCcw className="h-3.5 w-3.5" />
                重置
              </Button>
            )}
          </section>
        )}

        {/* Main Content */}
        {atlasTab === 'governance' ? (
          <CatalogGovernancePanel lineageOptions={lineageOptions} emotionOptions={emotionOptions} />
        ) : atlasTab === 'coverage' ? (
          <CoverageMatrixView
            onSelectFamily={(familyName) => {
              setQInput(familyName);
              setDebouncedQ(familyName);
              setAtlasTab('families');
            }}
          />
        ) : atlasTab === 'families' ? (
          <FamilyTreeView
            families={filteredFamilies}
            allRecipes={allRecipes}
            isLoading={familiesQuery.isLoading}
            isError={familiesQuery.isError}
            error={familiesQuery.error}
            onRetry={() => void familiesQuery.refetch()}
            hasSearch={Boolean(qInput.trim())}
            onResetSearch={handleReset}
          />
        ) : (
          <WorldsGridView
            worlds={worlds}
            allRecipes={allRecipes}
            isLoading={worldsQuery.isLoading}
            isError={worldsQuery.isError}
            error={worldsQuery.error}
            onRetry={() => void worldsQuery.refetch()}
            hasActiveFilter={hasActiveFilter}
            onReset={handleReset}
          />
        )}
      </div>
    </div>
  );
}
