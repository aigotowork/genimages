import { CodeRecipeChip, SOURCE_META, WorldCard } from '@/features/style-atlas/WorldCard';
import { copyToClipboard } from '@/shared/api/client';
import type { CodeRecipe, StyleFamilyNode } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  GitFork,
  Palette,
  RotateCcw,
  Type,
} from 'lucide-react';
import { useMemo, useState } from 'react';

const FAMILY_SKELETON_IDS = ['f1', 'f2', 'f3', 'f4'];

function FamilySpecimenThumb({ family }: { family: StyleFamilyNode }) {
  const previewUrl =
    family.hero_specimen_url ||
    family.worlds?.[0]?.reference_image_url ||
    family.worlds?.[0]?.hero_image_url ||
    '';

  const fallbackEntries = Object.entries(family.worlds?.[0]?.tokens?.colors ?? {}).filter(([, hex]) =>
    Boolean(hex),
  );
  const c0 = fallbackEntries[0]?.[1] || '#1e1d1b';
  const c1 = fallbackEntries[1]?.[1] || '#312e2a';
  const c2 = fallbackEntries[2]?.[1] || '#4f46e5';
  const c3 = fallbackEntries[3]?.[1] || '#f6f5f2';

  if (previewUrl) {
    return (
      <SmartImage
        src={previewUrl}
        alt={`${family.name} 风格家族标本`}
        className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
      />
    );
  }

  return (
    <div
      className="relative flex h-full w-full flex-col justify-between overflow-hidden px-3.5 pt-11 pb-3"
      style={{
        background: `linear-gradient(135deg, ${c0} 0%, ${c1} 55%, ${c2} 100%)`,
      }}
    >
      <div className="my-auto flex flex-col items-center justify-center gap-2 py-2 text-center">
        <span
          className="max-w-full truncate font-mono text-[11px] font-semibold tracking-[0.12em] uppercase opacity-45 select-none"
          style={{ color: c3 }}
        >
          {family.lineage || 'family'}
        </span>
        {fallbackEntries.length > 0 && (
          <div className="flex items-center gap-1.5">
            {fallbackEntries.slice(0, 4).map(([name, hex]) => (
              <span
                key={name}
                className="h-3.5 w-3.5 rounded-full border border-white/30 shadow-sm"
                style={{ backgroundColor: hex }}
              />
            ))}
          </div>
        )}
      </div>
      <div className="flex items-end justify-between gap-2">
        <span
          className="truncate text-[13.5px] font-semibold tracking-tight drop-shadow-sm"
          style={{ color: c3 }}
        >
          {family.name}
        </span>
        <span className="flex-none rounded-full border border-white/15 bg-black/70 px-2 py-0.5 font-mono text-[10px] font-medium text-white backdrop-blur-sm">
          {family.world_count} worlds
        </span>
      </div>
    </div>
  );
}

function StyleFamilyCard({
  family,
  recipes = [],
}: {
  family: StyleFamilyNode;
  recipes?: CodeRecipe[];
}) {
  const [expanded, setExpanded] = useState(false);
  const sourceMeta = SOURCE_META[family.source || 'builtin'] ?? {
    label: family.source || 'builtin',
    className: 'border-[var(--border)] bg-[var(--panel-2)] text-[var(--muted)]',
  };
  const childWorlds = family.worlds ?? [];
  const worldCount = family.world_count ?? childWorlds.length;

  return (
    <article className="group flex flex-col overflow-hidden rounded-[16px] border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--border-strong)]">
      <div className="grid grid-cols-1 sm:grid-cols-[210px_1fr]">
        {/* Hero specimen thumbnail */}
        <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--panel-2)] sm:aspect-auto sm:min-h-[190px] sm:border-r sm:border-b-0">
          <FamilySpecimenThumb family={family} />
        </div>

        {/* Family Manifesto & DNA */}
        <div className="flex min-w-0 flex-col gap-2.5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-1.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {family.lineage && (
                <span className="rounded-full border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-[2px] font-mono text-[10px] font-semibold text-[var(--accent)]">
                  {family.lineage}
                </span>
              )}
              <span
                className={`rounded-full border px-2 py-[2px] font-mono text-[10px] ${sourceMeta.className}`}
              >
                {sourceMeta.label}
              </span>
              {recipes.length > 0 && (
                <span
                  className="inline-flex items-center gap-1 rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-2 py-[2px] font-mono text-[10px] font-semibold text-[var(--tone-emerald-text)] tabular-nums"
                  title={`包含 ${recipes.length} 个已验证代码配方`}
                >
                  <Code2 className="h-2.5 w-2.5" />
                  {recipes.length} recipes
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => void copyToClipboard(family.id, `已复制家族 ID: ${family.id}`)}
              title="复制家族 ID"
              className="inline-flex min-h-7 flex-none cursor-pointer items-center gap-1 rounded px-1.5 py-1 font-mono text-[10.5px] text-[var(--muted)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
            >
              <span>{family.id}</span>
              <Copy className="h-2.5 w-2.5 opacity-60" />
            </button>
          </div>

          <h3
            className="m-0 truncate text-[15px] font-bold tracking-tight text-[var(--text)]"
            title={family.name}
          >
            {family.name}
          </h3>

          {family.manifesto && (
            <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">{family.manifesto}</p>
          )}

          {/* Typography & Color DNA */}
          {(family.typography_dna || family.color_dna) && (
            <div className="grid grid-cols-1 gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-[11.5px] sm:grid-cols-2">
              {family.typography_dna && (
                <div className="flex flex-col gap-0.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--muted)]">
                    <Type className="h-3 w-3" />
                    排版 DNA
                  </span>
                  <span className="leading-snug text-[var(--text-2)]">{family.typography_dna}</span>
                </div>
              )}
              {family.color_dna && (
                <div className="flex flex-col gap-0.5">
                  <span className="inline-flex items-center gap-1 text-[10.5px] font-semibold text-[var(--muted)]">
                    <Palette className="h-3 w-3" />
                    色彩 DNA
                  </span>
                  <span className="leading-snug text-[var(--text-2)]">{family.color_dna}</span>
                </div>
              )}
            </div>
          )}

          {/* Materials & Signature Elements */}
          {((family.core_materials?.length ?? 0) > 0 || (family.signature_elements?.length ?? 0) > 0) && (
            <div className="flex flex-wrap gap-1">
              {(family.core_materials ?? []).map((mat) => (
                <span
                  key={`mat-${mat}`}
                  title={`核心材质: ${mat}`}
                  className="inline-flex items-center gap-1 rounded-md border border-[var(--tone-cyan-border)] bg-[var(--tone-cyan-bg)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--tone-cyan-text)]"
                >
                  <span className="opacity-65">材质</span>
                  {mat}
                </span>
              ))}
              {(family.signature_elements ?? [])
                .filter((el) => !(family.core_materials ?? []).includes(el))
                .map((el) => (
                  <span
                    key={`sig-${el}`}
                    title={`标志性元素: ${el}`}
                    className="inline-flex items-center gap-1 rounded-md border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--tone-emerald-text)]"
                  >
                    <span className="opacity-65">元素</span>
                    {el}
                  </span>
                ))}
            </div>
          )}

          {/* Anti-patterns */}
          {(family.anti_patterns?.length ?? 0) > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium text-[var(--danger)]">
                <AlertTriangle className="h-3 w-3" />
                禁忌：
              </span>
              {family.anti_patterns.map((anti) => (
                <span
                  key={anti}
                  className="rounded-md border border-[var(--danger-border)] bg-[var(--danger-soft)] px-1.5 py-0.5 text-[10.5px] text-[var(--danger)]"
                >
                  {anti}
                </span>
              ))}
            </div>
          )}

          {/* Verified Code Recipes */}
          {recipes.length > 0 && (
            <div className="flex flex-col gap-1.5">
              {recipes.map((recipe) => (
                <CodeRecipeChip key={recipe.id} recipe={recipe} compact />
              ))}
            </div>
          )}

          {/* Scene coverage + Expand button */}
          <div className="mt-auto flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
            <div className="flex flex-wrap items-center gap-1">
              {(family.scene_coverage ?? []).map((scene) => (
                <span
                  key={scene}
                  title="覆盖场景"
                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                >
                  {scene}
                </span>
              ))}
              {(family.emotions ?? []).slice(0, 3).map((emo) => (
                <span
                  key={emo}
                  title="情绪倾向"
                  className="rounded-md border border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] px-1.5 py-0.5 text-[10.5px] text-[var(--tone-amber-text)]"
                >
                  {emo}
                </span>
              ))}
            </div>

            <Button
              variant={expanded ? 'mini-accent' : 'mini'}
              onClick={() => setExpanded((v) => !v)}
              aria-expanded={expanded}
              disabled={childWorlds.length === 0}
              className="min-h-8 px-2.5 text-[11.5px]"
            >
              {expanded ? (
                <>
                  收起 {worldCount} 个场景参考
                  <ChevronUp className="h-3.5 w-3.5" />
                </>
              ) : (
                <>
                  展开 {worldCount} 个场景参考
                  <ChevronDown className="h-3.5 w-3.5" />
                </>
              )}
            </Button>
          </div>
        </div>
      </div>

      {/* Expandable child ConceptWorld grid */}
      {expanded && childWorlds.length > 0 && (
        <div className="border-t border-[var(--border)] bg-[var(--bg-soft)] p-3.5">
          <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-3">
            {childWorlds.map((world) => (
              <WorldCard key={world.id} world={world} headingLevel="h4" />
            ))}
          </div>
        </div>
      )}
    </article>
  );
}

export function filterStyleFamilies(families: StyleFamilyNode[], query: string): StyleFamilyNode[] {
  const q = query.trim().toLowerCase();
  if (!q) return families;
  return families.filter((f) => {
    const haystack = [
      f.id,
      f.name,
      f.lineage,
      f.manifesto,
      f.typography_dna,
      f.color_dna,
      ...(f.core_materials ?? []),
      ...(f.signature_elements ?? []),
      ...(f.scene_coverage ?? []),
      ...(f.emotions ?? []),
      ...(f.worlds ?? []).map((w) => `${w.id} ${w.name} ${w.form}`),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(q);
  });
}

export interface FamilyTreeViewProps {
  families: StyleFamilyNode[];
  allRecipes: CodeRecipe[];
  isLoading: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
  hasSearch: boolean;
  onResetSearch: () => void;
}

export function FamilyTreeView({
  families,
  allRecipes,
  isLoading,
  isError,
  error,
  onRetry,
  hasSearch,
  onResetSearch,
}: FamilyTreeViewProps) {
  const recipesByFamily = useMemo(() => {
    const map: Record<string, CodeRecipe[]> = {};
    for (const r of allRecipes) {
      if (!map[r.family_id]) map[r.family_id] = [];
      map[r.family_id].push(r);
    }
    return map;
  }, [allRecipes]);
  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-[var(--danger-border)] bg-[var(--danger-soft)] px-6 py-12 text-center">
        <p className="m-0 text-[13px] font-medium text-[var(--danger)]">
          加载风格家族失败：{error instanceof Error ? error.message : '未知错误'}
        </p>
        <Button variant="ghost" onClick={onRetry}>
          重试
        </Button>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {FAMILY_SKELETON_IDS.map((id) => (
          <div
            key={id}
            className="h-56 animate-pulse rounded-[16px] border border-[var(--border)] bg-[var(--panel-2)]"
          />
        ))}
      </div>
    );
  }

  if (families.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-[var(--border-strong)] bg-[var(--panel-2)] px-6 py-16 text-center">
        <GitFork className="h-8 w-8 text-[var(--muted)]" />
        <div>
          <p className="m-0 text-[14px] font-semibold text-[var(--text)]">没有匹配的风格家族</p>
          <p className="mt-1 mb-0 text-[12px] text-[var(--muted)]">
            尝试清空搜索关键词或切换到「全部场景参考 (Worlds)」浏览。
          </p>
        </div>
        {hasSearch && (
          <Button variant="ghost" onClick={onResetSearch}>
            <RotateCcw className="h-3.5 w-3.5" />
            清空搜索
          </Button>
        )}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {allRecipes.length > 0 && (
        <section
          aria-label="已验证代码配方"
          className="flex flex-col gap-2 rounded-[14px] border border-[var(--tone-emerald-border)] bg-[var(--panel)] p-3.5 shadow-[var(--shadow-sm)]"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="m-0 inline-flex items-center gap-1.5 text-[12px] font-semibold text-[var(--text)]">
              <CheckCircle2 className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
              已验证代码配方（Verified Code Recipes）
            </h3>
            <span className="rounded-full border border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10.5px] font-semibold text-[var(--tone-emerald-text)] tabular-nums">
              {allRecipes.length}
            </span>
          </div>
          <div className="grid grid-cols-1 gap-2 lg:grid-cols-2">
            {allRecipes.map((recipe) => (
              <CodeRecipeChip key={recipe.id} recipe={recipe} compact />
            ))}
          </div>
        </section>
      )}
      {families.map((family) => (
        <StyleFamilyCard key={family.id} family={family} recipes={recipesByFamily[family.id] ?? []} />
      ))}
    </div>
  );
}
