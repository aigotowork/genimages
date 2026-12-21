import { copyToClipboard, fetchGroupTokens } from '@/shared/api/client';
import type { ProductProjectSnapshot, TokenExportFormat } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { Check, Code2, Copy, Eye, Monitor, Package, Palette, Smartphone, Sparkles } from 'lucide-react';
import { useMemo, useState } from 'react';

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

export interface SystemComponentsStageProps {
  project: ProductProjectSnapshot;
  onOpenScreen: (screenId: string, initialMode?: 'spec' | 'wireframe' | 'comp' | 'live' | 'audit') => void;
}

export function SystemComponentsStage({ project, onOpenScreen }: SystemComponentsStageProps) {
  const showToast = useToastStore((s) => s.showToast);
  const setWorkbench = useUiStore((s) => s.setWorkbench);
  const [exporting, setExporting] = useState<TokenExportFormat | null>(null);
  const [copiedToken, setCopiedToken] = useState<string | null>(null);

  const ds = project.design_system;
  const colors = useMemo(() => Object.entries(ds?.tokens?.colors ?? {}), [ds?.tokens?.colors]);
  const typography = useMemo(() => Object.entries(ds?.tokens?.fonts ?? {}), [ds?.tokens?.fonts]);
  const recipeMap = new Map(project.recipes.map((r) => [r.id, r]));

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

  const handleCopyColor = async (token: string, hex: string) => {
    await copyToClipboard(hex, `已复制色值 ${token}: ${hex}`);
    setCopiedToken(token);
    window.setTimeout(() => {
      setCopiedToken((prev) => (prev === token ? null : prev));
    }, 1400);
  };

  const handleExport = async (fmt: TokenExportFormat) => {
    if (!project.visual_group) {
      showToast('请先关联视觉工作台分组以导出 Design Tokens');
      return;
    }
    setExporting(fmt);
    try {
      const res = await fetchGroupTokens(project.visual_group, fmt);
      await copyToClipboard(res.content, `已复制 ${fmt.toUpperCase()} Design Tokens`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '导出失败');
    } finally {
      setExporting(null);
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-[1440px] flex-col gap-7 px-4 py-6 sm:px-7">
      {/* 1. Visual World & Design Tokens */}
      <section className="rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 shadow-[var(--shadow-sm)]">
        <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Palette className="h-4 w-4 text-[var(--accent)]" />
            <div>
              <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
                {ds?.world_name || '尚未锁定视觉世界观'}
              </h2>
              {ds?.notes && <p className="m-0 mt-0.5 text-[12px] text-[var(--muted)]">{ds.notes}</p>}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {project.visual_group &&
              (['css', 'tailwind', 'w3c-json'] as const).map((fmt) => (
                <Button
                  key={fmt}
                  variant="ghost"
                  disabled={exporting === fmt}
                  onClick={() => void handleExport(fmt)}
                  className="min-h-8 px-2.5 font-mono text-[11px] uppercase"
                >
                  <Copy className="h-3 w-3" />
                  {fmt}
                </Button>
              ))}
            <Button variant="ghost" onClick={() => setWorkbench('visual')} className="min-h-8 px-2.5 text-xs">
              <Sparkles className="h-3.5 w-3.5 text-[var(--accent)]" />
              前往视觉工作台
            </Button>
          </div>
        </div>

        {colors.length > 0 ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            {/* Semantic Color Swatch Groups */}
            <div className="flex flex-col gap-4 lg:col-span-7">
              <div className="text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                色板秩序 ({colors.length})
              </div>
              {groupedColors.map((grp) => (
                <div key={grp.label} className="flex flex-col gap-2">
                  {groupedColors.length > 1 && (
                    <span className="text-[11px] font-medium text-[var(--text-2)]">{grp.label}</span>
                  )}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(132px,1fr))] gap-2.5">
                    {grp.items.map(([token, hex]) => {
                      const copied = copiedToken === token;
                      return (
                        <button
                          key={token}
                          type="button"
                          onClick={() => void handleCopyColor(token, hex)}
                          className="group flex cursor-pointer flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--bg)] text-left transition-colors hover:border-[var(--accent)]"
                        >
                          <div
                            style={{ backgroundColor: hex }}
                            className="relative h-12 w-full ring-1 ring-inset ring-black/10"
                          >
                            {copied && (
                              <span className="absolute right-1.5 bottom-1.5 inline-flex items-center gap-0.5 rounded-md bg-black/75 px-1.5 py-0.5 font-mono text-[9.5px] text-white">
                                <Check className="h-2.5 w-2.5" />
                                已复制
                              </span>
                            )}
                          </div>
                          <div className="flex flex-col px-2.5 py-2">
                            <span className="truncate text-[11.5px] font-semibold text-[var(--text)]">
                              {token}
                            </span>
                            <span className="font-mono text-[10.5px] text-[var(--muted)]">{hex}</span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>

            {/* Live Typography Specimens */}
            {typography.length > 0 && (
              <div className="lg:col-span-5">
                <div className="mb-2.5 text-[11px] font-semibold tracking-wider text-[var(--muted)] uppercase">
                  字体与排版层级
                </div>
                <div className="flex flex-col divide-y divide-[var(--border)] rounded-xl border border-[var(--border)] bg-[var(--bg)]/60">
                  {typography.map(([k, val]) => (
                    <div key={k} className="flex items-center justify-between gap-3 px-4 py-3">
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          style={{ fontFamily: val }}
                          className="flex h-10 w-10 flex-none items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--panel)] text-[20px] leading-none font-semibold text-[var(--text)]"
                        >
                          Aa
                        </span>
                        <div className="min-w-0">
                          <div className="font-mono text-[10.5px] uppercase text-[var(--muted)]">{k}</div>
                          <div
                            style={{ fontFamily: val }}
                            title={val}
                            className="truncate text-[13px] font-medium text-[var(--text)]"
                          >
                            {val}
                          </div>
                        </div>
                      </div>
                      <button
                        type="button"
                        aria-label={`复制字体 ${k}`}
                        onClick={() => void copyToClipboard(val, `已复制字体 ${k}`)}
                        className="flex h-7 w-7 flex-none cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel)] hover:text-[var(--accent)]"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
            当前产品尚未绑定视觉世界观与 Design Tokens，可在「视觉与素材工作台」探索定调后自动同步。
          </div>
        )}
      </section>

      {/* 2. Multi-Device High-Fidelity Artboard Overview (Zero-Crop Darkroom Mat) */}
      {project.flow.nodes.some((n) => n.slots.length > 0) && (
        <section className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
              高保真画板总览（桌面与移动对照）
            </h2>
            <span className="text-[12px] text-[var(--muted)]">点击任意画板进入单屏五态审稿台</span>
          </div>
          <div className="flex flex-col gap-6">
            {project.flow.nodes.map((node, idx) => {
              if (node.slots.length === 0) return null;
              return (
                <div key={node.screen_id} className="flex flex-col gap-3">
                  <div className="flex items-center justify-between border-b border-[var(--border)]/70 pb-1.5">
                    <div className="flex items-baseline gap-2">
                      <span className="font-mono text-xs font-bold text-[var(--accent)]">
                        {String(idx + 1).padStart(2, '0')}
                      </span>
                      <span className="text-[14px] font-semibold text-[var(--text)]">{node.title}</span>
                      <span className="font-mono text-[11px] text-[var(--muted)]">{node.route}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => onOpenScreen(node.screen_id, 'comp')}
                      className="inline-flex min-h-7.5 cursor-pointer items-center gap-1 rounded-md px-2 text-[11.5px] font-medium text-[var(--accent)] hover:bg-[var(--accent-soft)]"
                    >
                      <Eye className="h-3.5 w-3.5" />
                      进入五态台
                    </button>
                  </div>
                  <div className="flex flex-col gap-4 sm:flex-row sm:flex-wrap sm:items-start">
                    {node.slots.map((slot) => {
                      const portrait = ['mobile', 'ios', 'android'].includes(slot.platform.toLowerCase());
                      const platformLabel = portrait ? '移动端' : '桌面端';
                      const src = slot.active_revision?.file_url || slot.active_revision?.thumb_url || '';
                      return (
                        <button
                          key={slot.cell_key}
                          type="button"
                          onClick={() => onOpenScreen(node.screen_id, 'comp')}
                          className={`group flex cursor-pointer flex-col gap-1.5 text-left ${
                            portrait
                              ? 'mx-auto w-[210px] flex-none sm:mx-0'
                              : 'w-full sm:min-w-[360px] sm:max-w-[600px] sm:flex-1'
                          }`}
                        >
                          <div
                            className={`flex items-center justify-center overflow-hidden rounded-2xl border border-[var(--border)] bg-[#161513] ring-1 ring-inset ring-black/10 shadow-[var(--shadow-sm)] transition-colors group-hover:border-[var(--accent)] ${
                              portrait ? 'aspect-[9/16]' : 'aspect-video'
                            }`}
                          >
                            {src ? (
                              <SmartImage
                                src={src}
                                alt={`${node.title} ${slot.cell_key}`}
                                className="h-full w-full object-contain transition-transform duration-300 group-hover:scale-[1.01]"
                              />
                            ) : (
                              <div className="flex h-full w-full items-center justify-center text-xs text-white/50">
                                待生成
                              </div>
                            )}
                          </div>
                          <div className="flex items-center justify-between px-1 text-[11px] text-[var(--muted)]">
                            <span className="inline-flex items-center gap-1">
                              {portrait ? (
                                <Smartphone className="h-3 w-3" />
                              ) : (
                                <Monitor className="h-3 w-3" />
                              )}
                              {platformLabel}
                              {slot.state && slot.state !== 'default' ? ` · ${slot.state}` : ''}
                            </span>
                            {slot.active_revision && (
                              <span className="font-mono">v{slot.active_revision.version}</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* 3. Product Components & Linked CodeRecipes */}
      <section className="flex flex-col gap-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="h-4 w-4 text-[var(--accent)]" />
            <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
              核心组件清单 ({project.components.length})
            </h2>
          </div>
          <Button variant="ghost" onClick={() => setWorkbench('library')} className="min-h-8 px-2.5 text-xs">
            打开组件配方库
          </Button>
        </div>

        {project.components.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
            暂未登记产品级组件规约。
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
            {project.components.map((comp) => {
              const recipe = comp.recipe_id ? recipeMap.get(comp.recipe_id) : undefined;
              return (
                <div
                  key={comp.component_id}
                  className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-4 shadow-[var(--shadow-sm)]"
                >
                  <div className="flex flex-col gap-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[13.5px] font-semibold text-[var(--text)]">{comp.name}</span>
                      {recipe && (
                        <span className="rounded-full bg-[var(--tone-emerald-bg)] px-2 py-0.5 font-mono text-[10px] text-[var(--tone-emerald-text)]">
                          已关联配方
                        </span>
                      )}
                    </div>
                    {comp.purpose && (
                      <p className="m-0 text-[12px] leading-relaxed text-[var(--text-2)]">{comp.purpose}</p>
                    )}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {comp.states.map((st) => (
                        <span
                          key={st}
                          className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]"
                        >
                          :{st}
                        </span>
                      ))}
                    </div>
                  </div>
                  {recipe?.token_snippet && (
                    <Button
                      variant="ghost"
                      onClick={() => void copyToClipboard(recipe.token_snippet, `已复制 ${comp.name} Tokens`)}
                      className="min-h-7.5 self-start px-2 text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      复制配方 Tokens
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4. Production Assets */}
      <section className="flex flex-col gap-3.5">
        <div className="flex items-center gap-2">
          <Package className="h-4 w-4 text-[var(--accent)]" />
          <h2 className="m-0 text-[15px] font-semibold tracking-tight text-[var(--text)]">
            生产素材库 ({project.assets.length})
          </h2>
        </div>

        {project.assets.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[var(--border)] py-8 text-center text-xs text-[var(--muted)]">
            暂无绑定生产素材，可在视觉工作台使用 `genimages asset texture / icons` 生成并自动绑定。
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3.5 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-5">
            {project.assets.map((asset) => (
              <div
                key={asset.asset_id}
                className="flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-[#161513] ring-1 ring-inset ring-black/10">
                  {asset.thumb_url ? (
                    <SmartImage
                      src={asset.thumb_url}
                      alt={asset.label || asset.asset_id}
                      className="h-full w-full object-contain"
                    />
                  ) : (
                    <div className="flex h-full w-full items-center justify-center text-[11px] text-white/50">
                      待生产
                    </div>
                  )}
                  {asset.status === 'bound' && (
                    <span className="absolute top-2 right-2 flex h-5 w-5 items-center justify-center rounded-full bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)] shadow-sm">
                      <Check className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <div className="flex flex-1 flex-col justify-between gap-0.5 p-2.5">
                  <span
                    title={asset.label || asset.asset_id}
                    className="truncate text-[12px] font-semibold text-[var(--text)]"
                  >
                    {asset.label || asset.asset_id}
                  </span>
                  <span className="truncate font-mono text-[10.5px] text-[var(--muted)]">
                    {asset.used_by_screens.length > 0 ? asset.used_by_screens.join(' · ') : '全局共享'}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
