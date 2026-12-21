import {
  COLOR_STRATEGY_OPTIONS,
  CREATIVE_REGISTER_OPTIONS,
  GRAMMAR_FIELDS,
  SURFACE_MODE_OPTIONS,
  formatTokenMapText,
  parseTokenMapText,
  worldToDesignSystemSpec,
} from '@/features/design-system/model';
import {
  useCatalogRollMutation,
  useCatalogSynthesizeMutation,
  usePatchGroupDesignSystemMutation,
  useSaveCatalogWorldMutation,
  useTriggerDesignExploreMutation,
} from '@/shared/api/queries';
import type {
  CatalogRollResult,
  CatalogRollSource,
  CatalogSynthesizeResult,
  ColorStrategy,
  ConceptWorld,
  CreativeRegister,
  DesignSystemSpec,
  SurfaceMode,
  VisualGrammar,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { BookmarkPlus, Check, Dices, FlaskConical, Loader2, Sparkles } from 'lucide-react';
import { type FormEvent, useEffect, useMemo, useState } from 'react';

const INPUT_CLS =
  'w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-1.5 text-[12.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)] focus:bg-[var(--panel)]';

const LABEL_CLS = 'mb-1 block text-[11px] font-medium text-[var(--muted)]';

function WorldRollCard({
  badge,
  badgeTone,
  world,
  applying,
  savingGlobal,
  allowSaveGlobal,
  onApply,
  onSaveGlobal,
}: {
  badge: string;
  badgeTone: string;
  world: ConceptWorld;
  applying: boolean;
  savingGlobal?: boolean;
  allowSaveGlobal?: boolean;
  onApply: (world: ConceptWorld) => void;
  onSaveGlobal?: (world: ConceptWorld) => void;
}) {
  const swatches = Object.entries(world.tokens?.colors ?? {}).slice(0, 6);
  const previewUrl = world.reference_image_url || world.hero_image_url || '';
  const facetPills = [
    world.facets?.lineage ? { key: 'lineage', label: world.facets.lineage } : null,
    world.facets?.polarity ? { key: 'polarity', label: world.facets.polarity } : null,
    world.facets?.topology ? { key: 'topology', label: world.facets.topology } : null,
    world.facets?.emotion?.[0] ? { key: 'emotion', label: world.facets.emotion[0] } : null,
  ].filter((item): item is { key: string; label: string } => Boolean(item));

  const showSaveGlobal = Boolean(
    onSaveGlobal && (allowSaveGlobal || world.source === 'upstream' || world.source === 'synthesized'),
  );

  return (
    <div className="flex flex-col gap-2 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5">
      <div className="flex items-start justify-between gap-2.5">
        {previewUrl && (
          <img
            src={previewUrl}
            alt={`${world.name} 参考卡`}
            loading="lazy"
            className="h-16 w-24 flex-none rounded-lg border border-[var(--border)] bg-[var(--panel-2)] object-cover"
          />
        )}
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full border px-1.5 py-[1px] text-[10px] font-semibold ${badgeTone}`}>
              {badge}
            </span>
            <span className="truncate text-[12.5px] font-semibold text-[var(--text)]">{world.name}</span>
            <span className="font-mono text-[10.5px] text-[var(--muted)]">{world.id}</span>
          </div>
          <p className="mt-1 mb-0 text-[11.5px] leading-snug text-[var(--text-2)]">{world.form}</p>
          {world.spark && (
            <p className="mt-1 mb-0 text-[11px] leading-snug text-[var(--muted)]">创意火花：{world.spark}</p>
          )}
          {facetPills.length > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center gap-1">
              {facetPills.map((pill) => (
                <span
                  key={pill.key}
                  className="rounded-md border border-[var(--border)] bg-[var(--panel-3)] px-1.5 py-[1px] font-mono text-[10px] text-[var(--text-2)]"
                >
                  {pill.label}
                </span>
              ))}
            </div>
          )}
        </div>
        <div className="flex flex-none flex-col items-end gap-1">
          <Button variant="mini-accent" disabled={applying} onClick={() => onApply(world)}>
            <Sparkles className="h-3 w-3" />
            应用
          </Button>
          {showSaveGlobal && onSaveGlobal && (
            <Button
              variant="mini"
              disabled={savingGlobal}
              onClick={() => onSaveGlobal(world)}
              title="将此视觉世界沉淀到全局美学图谱（跨项目复用）"
            >
              <BookmarkPlus className="h-3 w-3" />
              沉淀全局图谱
            </Button>
          )}
        </div>
      </div>
      {swatches.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {swatches.map(([name, hex]) => (
            <span
              key={name}
              className="inline-flex items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-1.5 py-0.5 text-[10.5px] text-[var(--text-2)]"
            >
              <span
                className="h-2.5 w-2.5 rounded-sm border border-black/15"
                style={{ backgroundColor: hex }}
              />
              <span className="font-mono">{name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export function DesignSystemTab({
  group,
  defaultSurfaceMode,
  designSystem,
}: {
  group: string;
  defaultSurfaceMode: SurfaceMode;
  designSystem: DesignSystemSpec;
}) {
  const showToast = useToastStore((s) => s.showToast);
  const saveSystem = usePatchGroupDesignSystemMutation();
  const catalogRoll = useCatalogRollMutation();
  const catalogSynthesize = useCatalogSynthesizeMutation();
  const saveGlobalWorld = useSaveCatalogWorldMutation();
  const triggerExplore = useTriggerDesignExploreMutation();

  const [worldId, setWorldId] = useState(designSystem.world_id || '');
  const [worldName, setWorldName] = useState(designSystem.world_name || '');
  const [colorStrategy, setColorStrategy] = useState<ColorStrategy>(
    designSystem.color_strategy || 'restrained',
  );
  const [grammar, setGrammar] = useState<VisualGrammar>(designSystem.grammar);
  const [colorsText, setColorsText] = useState(formatTokenMapText(designSystem.tokens?.colors));
  const [fontsText, setFontsText] = useState(formatTokenMapText(designSystem.tokens?.fonts));
  const [fontSizesText, setFontSizesText] = useState(formatTokenMapText(designSystem.tokens?.font_sizes));
  const [radiiText, setRadiiText] = useState(formatTokenMapText(designSystem.tokens?.radii));
  const [spacingText, setSpacingText] = useState(formatTokenMapText(designSystem.tokens?.spacing));
  const [notes, setNotes] = useState(designSystem.notes || '');

  const [rollMode, setRollMode] = useState<SurfaceMode>(defaultSurfaceMode);
  const [rollSource, setRollSource] = useState<CatalogRollSource>('hybrid');
  const [rollRegister, setRollRegister] = useState<CreativeRegister>('wide-spectrum');
  const [rollSeed, setRollSeed] = useState('');
  const [rollResult, setRollResult] = useState<CatalogRollResult | null>(null);
  const [synthResult, setSynthResult] = useState<CatalogSynthesizeResult | null>(null);

  useEffect(() => {
    setWorldId(designSystem.world_id || '');
    setWorldName(designSystem.world_name || '');
    setColorStrategy(designSystem.color_strategy || 'restrained');
    setGrammar(designSystem.grammar);
    setColorsText(formatTokenMapText(designSystem.tokens?.colors));
    setFontsText(formatTokenMapText(designSystem.tokens?.fonts));
    setFontSizesText(formatTokenMapText(designSystem.tokens?.font_sizes));
    setRadiiText(formatTokenMapText(designSystem.tokens?.radii));
    setSpacingText(formatTokenMapText(designSystem.tokens?.spacing));
    setNotes(designSystem.notes || '');
  }, [designSystem]);

  useEffect(() => {
    setRollMode(defaultSurfaceMode);
  }, [defaultSurfaceMode]);

  const colorEntries = useMemo(() => Object.entries(parseTokenMapText(colorsText)), [colorsText]);

  const handleRoll = async () => {
    try {
      const res = await catalogRoll.mutateAsync({
        mode: rollMode,
        source: rollSource,
        register: rollRegister,
        group,
        seed: rollSeed.trim() || undefined,
        challengers: 1,
      });
      setRollResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '防收敛抽签失败');
    }
  };

  const handleSynthesize = async () => {
    try {
      const res = await catalogSynthesize.mutateAsync({
        mode: rollMode,
        register: rollRegister,
        count: 3,
        seed: rollSeed.trim() || undefined,
      });
      setSynthResult(res);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '跨轴杂交生成失败');
    }
  };

  const handleSaveGlobalWorld = async (world: ConceptWorld) => {
    try {
      await saveGlobalWorld.mutateAsync({ world, scope: 'global' });
      showToast(`已将「${world.name}」沉淀到全局美学图谱`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '沉淀到全局图谱失败');
    }
  };

  const handleExploreDirections = async () => {
    if (!rollResult) return;
    const worlds = [
      rollResult.lead,
      ...(rollResult.upstream_challengers ?? []).slice(0, 1),
      ...rollResult.challengers.slice(0, 1),
    ];
    try {
      const task = await triggerExplore.mutateAsync({
        group,
        payload: { worlds, aspect_ratio: '16:9' },
      });
      showToast(`已提交 ${worlds.length} 个方向并发探索生图任务 (${task.task_id})，可在画廊/任务栏查看进度`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '发起多方向探索失败');
    }
  };

  const handleApplyWorld = async (world: ConceptWorld) => {
    const nextSpec = worldToDesignSystemSpec(group, world, designSystem);
    setWorldId(nextSpec.world_id);
    setWorldName(nextSpec.world_name);
    setColorStrategy(nextSpec.color_strategy);
    setGrammar(nextSpec.grammar);
    setColorsText(formatTokenMapText(nextSpec.tokens.colors));
    setFontsText(formatTokenMapText(nextSpec.tokens.fonts));
    setFontSizesText(formatTokenMapText(nextSpec.tokens.font_sizes));
    setRadiiText(formatTokenMapText(nextSpec.tokens.radii));
    setSpacingText(formatTokenMapText(nextSpec.tokens.spacing));
    setNotes(nextSpec.notes);
    try {
      await saveSystem.mutateAsync({ group, payload: nextSpec });
      showToast(`已应用并保存视觉世界「${world.name}」`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '应用视觉世界失败');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    try {
      await saveSystem.mutateAsync({
        group,
        payload: {
          group,
          world_id: worldId.trim(),
          world_name: worldName.trim(),
          color_strategy: colorStrategy,
          grammar,
          tokens: {
            colors: parseTokenMapText(colorsText),
            fonts: parseTokenMapText(fontsText),
            font_sizes: parseTokenMapText(fontSizesText),
            radii: parseTokenMapText(radiiText),
            spacing: parseTokenMapText(spacingText),
          },
          anchor_refs: designSystem.anchor_refs,
          notes: notes.trim(),
        },
      });
      showToast('已保存视觉世界规范');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存视觉世界失败');
    }
  };

  return (
    <div className="flex flex-col gap-4">
      {/* Anti-convergence Roll bar */}
      <section className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="text-[12px] font-semibold text-[var(--text)]">防收敛抽签 (StyleCatalog Roll)</div>
            <div className="text-[11px] text-[var(--muted)]">
              按页面主用途抽取主推、挑战者与保底视觉世界，避免陷入默认模板。
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <select
              aria-label="抽签模式"
              value={rollMode}
              onChange={(e) => setRollMode(e.target.value as SurfaceMode)}
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              {SURFACE_MODE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value}
                </option>
              ))}
            </select>
            <select
              aria-label="抽签来源"
              value={rollSource}
              onChange={(e) => setRollSource(e.target.value as CatalogRollSource)}
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            >
              <option value="hybrid">混合创意 (上游+本地)</option>
              <option value="local">仅本地库</option>
              <option value="upstream">仅上游创意</option>
            </select>
            <select
              aria-label="创意寄存器"
              value={rollRegister}
              onChange={(e) => setRollRegister(e.target.value as CreativeRegister)}
              className="rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              title="创意寄存器：控制探索尺度（稳健 / 跨界 / 破界 10x）"
            >
              {CREATIVE_REGISTER_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <input
              type="text"
              value={rollSeed}
              onChange={(e) => setRollSeed(e.target.value)}
              placeholder="可选 seed"
              className="w-24 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11.5px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
            />
            <Button
              variant="primary"
              onClick={() => void handleRoll()}
              disabled={catalogRoll.isPending}
              className="px-2.5 py-1 text-xs"
            >
              {catalogRoll.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Dices className="h-3.5 w-3.5" />
              )}
              防收敛抽签 (Roll)
            </Button>
            <Button
              variant="ghost"
              onClick={() => void handleSynthesize()}
              disabled={catalogSynthesize.isPending}
              className="px-2.5 py-1 text-xs"
              title="跨轴杂交生成新的候选视觉世界"
            >
              {catalogSynthesize.isPending ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FlaskConical className="h-3.5 w-3.5 text-[var(--accent)]" />
              )}
              跨轴杂交 (Synthesize)
            </Button>
          </div>
        </div>

        {rollResult && (
          <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
              <span>
                模式 <strong className="text-[var(--text-2)]">{rollResult.mode}</strong> · 路径{' '}
                <strong className="text-[var(--text-2)]">{rollResult.build_path}</strong> · 寄存器{' '}
                <strong className="text-[var(--text-2)]">{rollResult.register ?? rollRegister}</strong> ·{' '}
                <span className="font-mono">{rollResult.seed_ref}</span>
              </span>
              <Button
                variant="mini-accent"
                disabled={triggerExplore.isPending}
                onClick={() => void handleExploreDirections()}
              >
                <Sparkles className="h-3 w-3" />
                {triggerExplore.isPending ? '提交中…' : '一键多方向生图探索'}
              </Button>
            </div>
            <WorldRollCard
              badge="主推 Lead"
              badgeTone="border-[var(--accent-border)] bg-[var(--accent-soft)] text-[var(--accent)]"
              world={rollResult.lead}
              applying={saveSystem.isPending}
              savingGlobal={saveGlobalWorld.isPending}
              onApply={(w) => void handleApplyWorld(w)}
              onSaveGlobal={(w) => void handleSaveGlobalWorld(w)}
            />
            {rollResult.challengers.map((ch) => (
              <WorldRollCard
                key={ch.id}
                badge="挑战者 Challenger"
                badgeTone="border-[var(--tone-amber-border)] bg-[var(--tone-amber-bg)] text-[var(--tone-amber-text)]"
                world={ch}
                applying={saveSystem.isPending}
                savingGlobal={saveGlobalWorld.isPending}
                onApply={(w) => void handleApplyWorld(w)}
                onSaveGlobal={(w) => void handleSaveGlobalWorld(w)}
              />
            ))}
            {(rollResult.upstream_challengers ?? []).map((up) => (
              <WorldRollCard
                key={up.id}
                badge="上游创意卡 Upstream"
                badgeTone="border-[var(--accent-border)] bg-[var(--panel-3)] text-[var(--accent)]"
                world={up}
                applying={saveSystem.isPending}
                savingGlobal={saveGlobalWorld.isPending}
                allowSaveGlobal
                onApply={(w) => void handleApplyWorld(w)}
                onSaveGlobal={(w) => void handleSaveGlobalWorld(w)}
              />
            ))}
            {rollResult.standing_exit && (
              <WorldRollCard
                badge="保底 Exit"
                badgeTone="border-[var(--border-strong)] bg-[var(--panel-3)] text-[var(--text-2)]"
                world={rollResult.standing_exit}
                applying={saveSystem.isPending}
                onApply={(w) => void handleApplyWorld(w)}
              />
            )}
            {rollResult.composition && (
              <div className="rounded-lg border border-dashed border-[var(--border-strong)] bg-[var(--panel)] px-2.5 py-2 text-[11px] text-[var(--text-2)]">
                <span className="font-semibold text-[var(--text)]">
                  建议构图：{rollResult.composition.name}
                </span>{' '}
                — {rollResult.composition.form}
              </div>
            )}
          </div>
        )}

        {synthResult && synthResult.worlds.length > 0 && (
          <div className="mt-3 flex flex-col gap-2 border-t border-[var(--border)] pt-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[var(--muted)]">
              <span className="inline-flex items-center gap-1.5">
                <FlaskConical className="h-3.5 w-3.5 text-[var(--accent)]" />
                跨轴杂交候选 ({synthResult.worlds.length}) · 模式{' '}
                <strong className="text-[var(--text-2)]">{synthResult.mode}</strong> · 寄存器{' '}
                <strong className="text-[var(--text-2)]">{synthResult.register}</strong>
              </span>
            </div>
            {synthResult.worlds.map((w) => (
              <WorldRollCard
                key={w.id}
                badge="跨轴杂交 Synthesized"
                badgeTone="border-[var(--tone-violet-border)] bg-[var(--tone-violet-bg)] text-[var(--tone-violet-text)]"
                world={w}
                applying={saveSystem.isPending}
                savingGlobal={saveGlobalWorld.isPending}
                allowSaveGlobal
                onApply={(world) => void handleApplyWorld(world)}
                onSaveGlobal={(world) => void handleSaveGlobalWorld(world)}
              />
            ))}
          </div>
        )}
      </section>

      {/* DesignSystemSpec form */}
      <form onSubmit={(e) => void handleSubmit(e)} className="flex flex-col gap-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <label className="block">
            <span className={LABEL_CLS}>世界 ID (world_id, slug)</span>
            <input
              type="text"
              value={worldId}
              onChange={(e) => setWorldId(e.target.value)}
              placeholder="warm-obsidian"
              className={`${INPUT_CLS} font-mono`}
            />
          </label>
          <label className="block">
            <span className={LABEL_CLS}>世界名称 (world_name)</span>
            <input
              type="text"
              value={worldName}
              onChange={(e) => setWorldName(e.target.value)}
              placeholder="Warm Obsidian"
              className={INPUT_CLS}
            />
          </label>
          <label className="block">
            <span className={LABEL_CLS}>色彩策略 (color_strategy)</span>
            <select
              value={colorStrategy}
              onChange={(e) => setColorStrategy(e.target.value as ColorStrategy)}
              className={INPUT_CLS}
            >
              {COLOR_STRATEGY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
        </div>

        {/* Color Swatches Preview */}
        {colorEntries.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 rounded-xl border border-[var(--border)] bg-[var(--panel-2)] px-2.5 py-2">
            {colorEntries.map(([k, v]) => (
              <span
                key={k}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[11px]"
                title={`${k}: ${v}`}
              >
                <span
                  className="h-3.5 w-3.5 rounded-[4px] border border-black/15"
                  style={{ backgroundColor: v }}
                />
                <span className="font-mono text-[var(--text)]">{k}</span>
                <span className="font-mono text-[10px] text-[var(--muted)]">{v}</span>
              </span>
            ))}
          </div>
        )}

        {/* 5-Dimension Grammar */}
        <div className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            5 维视觉语法 (Visual Grammar)
          </div>
          {GRAMMAR_FIELDS.map((field) => (
            <label key={field.key} className="block">
              <span className={LABEL_CLS}>{field.label}</span>
              <input
                type="text"
                value={grammar[field.key] || ''}
                onChange={(e) => setGrammar((prev) => ({ ...prev, [field.key]: e.target.value }))}
                placeholder={field.placeholder}
                className={INPUT_CLS}
              />
            </label>
          ))}
        </div>

        {/* Structured Tokens */}
        <div className="flex flex-col gap-2.5">
          <div className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
            设计 Token（每行 key: value）
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block">
              <span className={LABEL_CLS}>色板 (tokens.colors)</span>
              <textarea
                rows={4}
                value={colorsText}
                onChange={(e) => setColorsText(e.target.value)}
                placeholder={'bg: #121210\npanel: #1a1917\naccent: #818cf8'}
                className={`${INPUT_CLS} resize-y font-mono text-[11.5px]`}
              />
            </label>
            <label className="block">
              <span className={LABEL_CLS}>字体 (tokens.fonts)</span>
              <textarea
                rows={4}
                value={fontsText}
                onChange={(e) => setFontsText(e.target.value)}
                placeholder={'sans: Inter, PingFang SC\nmono: JetBrains Mono'}
                className={`${INPUT_CLS} resize-y font-mono text-[11.5px]`}
              />
            </label>
            <label className="block">
              <span className={LABEL_CLS}>字号 (tokens.font_sizes)</span>
              <textarea
                rows={2}
                value={fontSizesText}
                onChange={(e) => setFontSizesText(e.target.value)}
                placeholder={'base: 14px\ntitle: 18px'}
                className={`${INPUT_CLS} resize-y font-mono text-[11.5px]`}
              />
            </label>
            <label className="block">
              <span className={LABEL_CLS}>圆角 / 间距 (tokens.radii)</span>
              <textarea
                rows={2}
                value={radiiText}
                onChange={(e) => setRadiiText(e.target.value)}
                placeholder={'sm: 8px\nmd: 12px'}
                className={`${INPUT_CLS} resize-y font-mono text-[11.5px]`}
              />
            </label>
          </div>
          <label className="block">
            <span className={LABEL_CLS}>间距 (tokens.spacing)</span>
            <input
              type="text"
              value={spacingText.replace(/\n/g, ' | ')}
              onChange={(e) => setSpacingText(e.target.value.replace(/\s*\|\s*/g, '\n'))}
              placeholder="xs: 4px | sm: 8px | md: 16px"
              className={`${INPUT_CLS} font-mono text-[11.5px]`}
            />
          </label>
        </div>

        <label className="block">
          <span className={LABEL_CLS}>备注 (notes)</span>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="补充风格边界、避坑提示等"
            className={`${INPUT_CLS} resize-y`}
          />
        </label>

        <div className="flex items-center justify-between border-t border-[var(--border)] pt-3">
          <span className="text-[11px] text-[var(--muted)]">
            {designSystem.updated_at
              ? `上次更新：${designSystem.updated_at.slice(0, 19).replace('T', ' ')}`
              : '尚未保存'}
          </span>
          <Button
            type="submit"
            variant="primary"
            disabled={saveSystem.isPending}
            className="px-3 py-1.5 text-xs"
          >
            {saveSystem.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Check className="h-3.5 w-3.5" />
            )}
            保存视觉世界
          </Button>
        </div>
      </form>
    </div>
  );
}
