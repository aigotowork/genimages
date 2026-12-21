import { GRAMMAR_FIELDS } from '@/features/design-system/model';
import { copyToClipboard } from '@/shared/api/client';
import type { CodeRecipe, ConceptWorld, WorldLifecycle } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Compass,
  Copy,
  RotateCcw,
  Sparkles,
  Trophy,
} from 'lucide-react';
import { useMemo, useState } from 'react';

export const LIFECYCLE_META: Record<WorldLifecycle, { label: string; className: string }> = {
  canonical: {
    label: 'Canonical',
    className:
      'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]',
  },
  verified: {
    label: 'Verified',
    className: 'border-[var(--tone-blue-border)] bg-[var(--tone-blue-bg)] text-[var(--tone-blue-text)]',
  },
  candidate: {
    label: 'Candidate',
    className: 'border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]',
  },
  deprecated: {
    label: 'Deprecated',
    className: 'border-[var(--border-strong)] bg-[var(--panel-3)] text-[var(--muted)]',
  },
};

export const SOURCE_META: Record<string, { label: string; className: string }> = {
  'user-global': {
    label: 'user-global',
    className: 'border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]',
  },
  builtin: {
    label: 'builtin',
    className: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--text-2)]',
  },
  local: {
    label: 'local',
    className: 'border-[var(--tone-cyan-border)] bg-[var(--tone-cyan-bg)] text-[var(--tone-cyan-text)]',
  },
  upstream: {
    label: 'upstream',
    className: 'border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]',
  },
  synthesized: {
    label: 'synthesized',
    className: 'border-[var(--tone-pink-border)] bg-[var(--tone-pink-bg)] text-[var(--tone-pink-text)]',
  },
};

export function CodeRecipeChip({ recipe, compact = false }: { recipe: CodeRecipe; compact?: boolean }) {
  const ev = recipe.verification_evidence ?? {};
  const probeDefects = ev.probe_hard_defects ?? 0;
  const visualDiff = ev.visual_diff_overall;

  return (
    <div
      className={`flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)]/50 px-3 ${
        compact ? 'py-2' : 'py-2.5'
      }`}
    >
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 text-[12px] font-semibold text-[var(--text)]">
            <Code2 className="h-3.5 w-3.5 flex-none text-[var(--tone-emerald-text)]" />
            {recipe.title}
          </span>
          <span className="rounded-md border border-[var(--border)] bg-[var(--panel)] px-1.5 py-[1px] font-mono text-[10px] text-[var(--text-2)]">
            {recipe.framework}
          </span>
          <span className="inline-flex items-center gap-0.5 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-1.5 py-[1px] font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]">
            <CheckCircle2 className="h-2.5 w-2.5" />
            probe={probeDefects}
          </span>
          {typeof visualDiff === 'number' && (
            <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-1.5 py-[1px] font-mono text-[10px] font-semibold text-[var(--accent)] tabular-nums">
              visual_diff={visualDiff.toFixed(2)}
            </span>
          )}
        </div>
        {recipe.layout_pattern && (
          <p className="m-0 line-clamp-1 text-[11px] text-[var(--text-2)]" title={recipe.layout_pattern}>
            {recipe.layout_pattern}
          </p>
        )}
      </div>
      <Button
        variant="mini"
        disabled={!recipe.token_snippet}
        onClick={() => void copyToClipboard(recipe.token_snippet, `已复制 ${recipe.title} Token 代码`)}
        className="min-h-7 flex-none px-2 text-[11px]"
      >
        <Copy className="h-3 w-3" />
        复制 Token 代码
      </Button>
    </div>
  );
}

function SpecimenThumb({ world }: { world: ConceptWorld }) {
  const previewUrl = world.reference_image_url || world.hero_image_url || '';
  const colorEntries = Object.entries(world.tokens?.colors ?? {}).filter(([, hex]) => Boolean(hex));
  const c0 = colorEntries[0]?.[1] || '#1a1917';
  const c1 = colorEntries[1]?.[1] || '#2a2824';
  const c2 = colorEntries[2]?.[1] || '#818cf8';

  if (previewUrl) {
    return (
      <SmartImage
        src={previewUrl}
        alt={`${world.name} 视觉标本`}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }

  return (
    <div
      className="relative flex h-full w-full flex-col justify-between overflow-hidden px-3 pt-10 pb-2.5"
      style={{
        background: `linear-gradient(135deg, ${c0} 0%, ${c1} 58%, ${c2} 100%)`,
      }}
    >
      <div className="my-auto flex items-center justify-between gap-2">
        <span className="rounded-md border border-white/15 bg-black/55 px-1.5 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-sm">
          {world.tier}
        </span>
        <div className="flex items-center gap-1">
          {colorEntries.slice(0, 4).map(([name, hex]) => (
            <span
              key={name}
              className="h-3.5 w-3.5 rounded-full border border-white/30 shadow-sm"
              style={{ backgroundColor: hex }}
            />
          ))}
        </div>
      </div>
      <div className="flex items-end justify-end gap-2">
        <span className="flex-none rounded-full border border-white/15 bg-black/70 px-2 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-sm">
          {world.color_strategy}
        </span>
      </div>
    </div>
  );
}

export interface WorldCardProps {
  world: ConceptWorld;
  headingLevel?: 'h3' | 'h4';
  recipes?: CodeRecipe[];
}

export function WorldCard({ world, headingLevel = 'h3', recipes = [] }: WorldCardProps) {
  const [expanded, setExpanded] = useState(false);
  const lifecycle: WorldLifecycle = world.governance?.lifecycle ?? 'candidate';
  const lifecycleMeta = LIFECYCLE_META[lifecycle] ?? LIFECYCLE_META.candidate;
  const sourceKey = world.source || 'builtin';
  const sourceMeta = SOURCE_META[sourceKey] ?? {
    label: sourceKey,
    className: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)]',
  };

  const swatches = Object.entries(world.tokens?.colors ?? {});
  const useCount = world.governance?.use_count ?? 0;
  const winCount = world.governance?.win_count ?? 0;
  const derivedFrom = world.governance?.derived_from ?? [];

  const facetPills = useMemo(() => {
    const f = world.facets;
    if (!f) return [];
    const items: Array<{ key: string; label: string; prefix: string }> = [];
    if (f.lineage) items.push({ key: 'lineage', prefix: '谱系', label: f.lineage });
    if (f.polarity) items.push({ key: 'polarity', prefix: '极性', label: f.polarity });
    if (f.topology) items.push({ key: 'topology', prefix: '拓扑', label: f.topology });
    if (f.emotion?.[0]) items.push({ key: 'emotion', prefix: '情绪', label: f.emotion[0] });
    if (f.medium?.[0]) items.push({ key: 'medium', prefix: '媒介', label: f.medium[0] });
    return items;
  }, [world.facets]);

  const HeadingTag = headingLevel;

  return (
    <article className="group flex flex-col overflow-hidden rounded-[14px] border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)]">
      {/* Specimen Preview */}
      <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--panel-2)]">
        <SpecimenThumb world={world} />
        <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
          <span
            className={`rounded-full border px-2 py-[2px] text-[10px] font-semibold backdrop-blur-sm ${lifecycleMeta.className}`}
          >
            {lifecycleMeta.label}
          </span>
          <span
            className={`rounded-full border px-2 py-[2px] font-mono text-[10px] backdrop-blur-sm ${sourceMeta.className}`}
          >
            {sourceMeta.label}
          </span>
        </div>
      </div>

      {/* Card Body */}
      <div className="flex flex-1 flex-col gap-2.5 p-3.5">
        <div className="min-w-0">
          <HeadingTag
            className="m-0 line-clamp-1 text-[14px] font-semibold tracking-tight text-[var(--text)]"
            title={world.name}
          >
            {world.name}
          </HeadingTag>
          <button
            type="button"
            onClick={() => void copyToClipboard(world.id, `已复制 ${world.id}`)}
            title="复制世界 ID"
            className="mt-0.5 -ml-1.5 inline-flex min-h-7 max-w-full cursor-pointer items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
          >
            <span className="truncate">{world.id}</span>
            <Copy className="h-2.5 w-2.5 flex-none opacity-60" />
          </button>
          <p className="mt-1 mb-0 line-clamp-2 text-[12px] leading-relaxed text-[var(--text-2)]">
            {world.form}
          </p>
        </div>

        {/* 5-Axis Facet Pills */}
        {facetPills.length > 0 && (
          <div className="flex flex-wrap gap-1">
            {facetPills.map((pill) => (
              <span
                key={pill.key}
                title={`${pill.prefix}: ${pill.label}`}
                className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-[2px] font-mono text-[10.5px] text-[var(--text-2)]"
              >
                {pill.label}
              </span>
            ))}
          </div>
        )}

        {/* Color Palette Strip */}
        {swatches.length > 0 && (
          <div className="flex h-3 w-full overflow-hidden rounded-full border border-[var(--border)]">
            {swatches.slice(0, 8).map(([name, hex]) => (
              <div
                key={name}
                className="h-full flex-1"
                style={{ backgroundColor: hex }}
                title={`${name}: ${hex}`}
              />
            ))}
          </div>
        )}

        {/* Footer Meta & Toggle */}
        <div className="mt-auto flex items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
          <div className="flex items-center gap-2.5 text-[11px] text-[var(--muted)] tabular-nums">
            <span className="inline-flex items-center gap-1" title="累计使用次数">
              <Sparkles className="h-3 w-3" />
              {useCount}
            </span>
            <span className="inline-flex items-center gap-1" title="评审胜出次数">
              <Trophy className="h-3 w-3" />
              {winCount}
            </span>
            {recipes.length > 0 && (
              <span
                className="inline-flex items-center gap-0.5 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-1.5 py-[1px] font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)]"
                title={`${recipes.length} 个已验证代码配方`}
              >
                <Code2 className="h-2.5 w-2.5" />
                {recipes.length}
              </span>
            )}
          </div>
          <Button
            variant="mini"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="min-h-7"
          >
            {expanded ? (
              <>
                收起语法
                <ChevronUp className="h-3 w-3" />
              </>
            ) : (
              <>
                查看语法
                <ChevronDown className="h-3 w-3" />
              </>
            )}
          </Button>
        </div>

        {/* Expanded 5-Dimension Grammar & Code Recipes */}
        {expanded && (
          <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-[11.5px]">
            {world.spark && (
              <div className="rounded-lg border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-1.5 text-[11px] text-[var(--text)]">
                <span className="font-semibold text-[var(--accent)]">创意火花：</span>
                {world.spark}
              </div>
            )}
            <dl className="m-0 flex flex-col gap-1.5">
              {GRAMMAR_FIELDS.map((field) => {
                const val = world.grammar?.[field.key];
                if (!val) return null;
                return (
                  <div key={field.key} className="flex flex-col gap-0.5">
                    <dt className="text-[10px] font-semibold tracking-wide text-[var(--muted)] uppercase">
                      {field.label}
                    </dt>
                    <dd className="m-0 leading-snug text-[var(--text-2)]">{val}</dd>
                  </div>
                );
              })}
            </dl>
            {swatches.length > 0 && (
              <div className="flex flex-wrap gap-1 border-t border-[var(--border)] pt-2">
                {swatches.slice(0, 8).map(([name, hex]) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1 rounded border border-[var(--border)] bg-[var(--panel)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--text-2)]"
                  >
                    <span
                      className="h-2.5 w-2.5 rounded-sm border border-black/15"
                      style={{ backgroundColor: hex }}
                    />
                    {name}: {hex}
                  </span>
                ))}
              </div>
            )}
            {recipes.length > 0 && (
              <div className="flex flex-col gap-1.5 border-t border-[var(--border)] pt-2">
                {recipes.map((recipe) => (
                  <CodeRecipeChip key={recipe.id} recipe={recipe} compact />
                ))}
              </div>
            )}
            {derivedFrom.length > 0 && (
              <div className="border-t border-[var(--border)] pt-1.5 font-mono text-[10px] text-[var(--muted)]">
                派生自：{derivedFrom.join(' × ')}
              </div>
            )}
          </div>
        )}
      </div>
    </article>
  );
}

const WORLD_SKELETON_IDS = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

export interface WorldsGridViewProps {
  worlds: ConceptWorld[];
  allRecipes: CodeRecipe[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  hasActiveFilter: boolean;
  onReset: () => void;
}

export function WorldsGridView({
  worlds,
  allRecipes,
  isLoading,
  isError,
  error,
  onRetry,
  hasActiveFilter,
  onReset,
}: WorldsGridViewProps) {
  const recipesByWorld = useMemo(() => {
    const map: Record<string, CodeRecipe[]> = {};
    for (const r of allRecipes) {
      if (!r.world_id) continue;
      if (!map[r.world_id]) map[r.world_id] = [];
      map[r.world_id].push(r);
    }
    return map;
  }, [allRecipes]);
  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-6 py-12 text-center">
        <p className="m-0 text-[13px] font-medium text-[var(--danger)]">
          加载美学图谱失败：{error instanceof Error ? error.message : '未知错误'}
        </p>
        <Button variant="ghost" onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  }
  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {WORLD_SKELETON_IDS.map((id) => (
          <div
            key={id}
            className="h-72 animate-pulse rounded-[14px] border border-[var(--border)] bg-[var(--panel-2)]"
          />
        ))}
      </div>
    );
  }
  if (worlds.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] px-6 py-16 text-center">
        <Compass className="h-8 w-8 text-[var(--muted)]" />
        <div>
          <p className="m-0 text-[14px] font-semibold text-[var(--text)]">没有匹配的视觉世界</p>
          <p className="mt-1 mb-0 text-[12px] text-[var(--muted)]">尝试放宽 5 轴筛选条件或清空搜索关键词。</p>
        </div>
        {hasActiveFilter && (
          <Button variant="ghost" onClick={onReset}>
            <RotateCcw className="h-3.5 w-3.5" />
            重置全部筛选
          </Button>
        )}
      </div>
    );
  }
  return (
    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
      {worlds.map((world) => (
        <WorldCard key={world.id} world={world} recipes={recipesByWorld[world.id] ?? []} />
      ))}
    </div>
  );
}
