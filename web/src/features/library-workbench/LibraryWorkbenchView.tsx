import { apiFetch, copyToClipboard } from '@/shared/api/client';
import {
  queryKeys,
  useCatalogRecipesQuery,
  useDeleteExternalReferenceMutation,
  useDesignBundlesQuery,
  useExternalReferencesQuery,
  useProductProjectQuery,
  useProductProjectsQuery,
} from '@/shared/api/queries';
import type {
  ComponentSpec,
  ExternalReference,
  ExternalReferenceKind,
  OverviewResponse,
} from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import { useQueryClient } from '@tanstack/react-query';
import {
  Bookmark,
  Camera,
  CheckCircle2,
  Code2,
  Component,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Layers,
  Loader2,
  MapPin,
  Plus,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

type LibraryTab = 'references' | 'components';
type LibraryScope = 'product' | 'all';

interface RichComponentSpec extends ComponentSpec {
  status?: string;
  props_ts?: string;
  a11y_rules?: string[];
  visual_crop_url?: string;
  region_bindings?: string[];
  code_snippet?: string;
}

export interface LibraryWorkbenchViewProps {
  overview?: OverviewResponse;
  activeProductId?: string;
  activeProductTitle?: string;
}

const REFERENCE_ASSET_PREFIX = '/api/references/assets/';

function resolveReferenceImageUrl(raw?: string | null, cacheBust?: number): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const base = trimmed.startsWith(REFERENCE_ASSET_PREFIX) ? trimmed : safeImageUrl(trimmed);
  if (!base) return null;
  if (!cacheBust) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}t=${cacheBust}`;
}

function kindLabel(kind: string): string {
  if (kind === 'image') return '参考图片';
  if (kind === 'snippet') return '交互切片';
  return '参考网站';
}

function statusBadgeStyle(status?: string): string {
  const s = (status ?? '').toLowerCase();
  if (s === 'approved' || s === 'verified' || s === 'locked') {
    return 'bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)]';
  }
  if (s === 'review' || s === 'in_review') {
    return 'bg-[var(--accent-soft)] text-[var(--accent)]';
  }
  return 'bg-[var(--panel-2)] text-[var(--muted)]';
}

export function LibraryWorkbenchView({
  overview,
  activeProductId,
  activeProductTitle,
}: LibraryWorkbenchViewProps) {
  const qc = useQueryClient();
  const showToast = useToastStore((s) => s.showToast);

  const [tab, setTab] = useState<LibraryTab>('references');
  const [scope, setScope] = useState<LibraryScope>(activeProductId ? 'product' : 'all');
  const [kindFilter, setKindFilter] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ExternalReferenceKind>('website');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [autoCapture, setAutoCapture] = useState(true);
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [bindGroup, setBindGroup] = useState('');
  const [isCreating, setIsCreating] = useState(false);
  const [capturingIds, setCapturingIds] = useState<Record<string, boolean>>({});
  const [captureBust, setCaptureBust] = useState<Record<string, number>>({});

  const { data: designBundles } = useDesignBundlesQuery();
  const { data: productsData } = useProductProjectsQuery();

  const resolvedProductId = useMemo(() => {
    if (activeProductId) return activeProductId;
    return productsData?.products?.[0]?.id ?? null;
  }, [activeProductId, productsData]);

  const { data: productSnapshot, isLoading: isProductLoading } = useProductProjectQuery(resolvedProductId);

  const effectiveProductTitle =
    activeProductTitle ||
    productSnapshot?.title ||
    productsData?.products?.find((p) => p.id === resolvedProductId)?.title ||
    resolvedProductId ||
    '当前产品';

  const productVisualGroup = productSnapshot?.visual_group?.trim() || '';

  const refsQuery = useExternalReferencesQuery(
    {
      kind: kindFilter || undefined,
      group: scope === 'product' && productVisualGroup ? productVisualGroup : undefined,
    },
    tab === 'references',
  );
  const recipesQuery = useCatalogRecipesQuery(undefined, true);
  const deleteRef = useDeleteExternalReferenceMutation();

  const groupNames = useMemo(() => {
    const set = new Set<string>();
    if (productVisualGroup) set.add(productVisualGroup);
    for (const b of designBundles?.groups ?? []) {
      if (b.group) set.add(b.group);
    }
    for (const g of overview?.groups ?? []) {
      if (g.name) set.add(g.name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [designBundles, overview, productVisualGroup]);

  const references = useMemo(() => {
    const list = refsQuery.data?.references ?? [];
    if (scope !== 'product' || !resolvedProductId || productVisualGroup) {
      return list;
    }
    return list.filter((r) => r.product_groups.includes(resolvedProductId) || r.product_groups.length === 0);
  }, [refsQuery.data, scope, resolvedProductId, productVisualGroup]);

  const productComponents = useMemo<RichComponentSpec[]>(() => {
    const raw = productSnapshot?.components ?? [];
    return raw as RichComponentSpec[];
  }, [productSnapshot]);

  const styleRecipes = useMemo(() => {
    const all = recipesQuery.data?.recipes ?? [];
    if (scope !== 'product' || !productSnapshot) return all;
    const productRecipeIds = new Set<string>();
    for (const r of productSnapshot.recipes ?? []) {
      if (r.id) productRecipeIds.add(r.id);
    }
    for (const c of productComponents) {
      if (c.recipe_id) productRecipeIds.add(c.recipe_id);
    }
    if (productRecipeIds.size === 0) return all;
    const scoped = all.filter((r) => productRecipeIds.has(r.id));
    return scoped.length > 0 ? scoped : all;
  }, [recipesQuery.data, scope, productSnapshot, productComponents]);

  const handleOpenAddForm = () => {
    setShowAddForm((prev) => {
      const next = !prev;
      if (next && !bindGroup && scope === 'product' && productVisualGroup) {
        setBindGroup(productVisualGroup);
      }
      return next;
    });
  };

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!url.trim() && !imageUrl.trim())) {
      showToast('请填写标题，并至少提供参考网址或图片地址');
      return;
    }
    setIsCreating(true);
    try {
      const shouldAutoCapture = autoCapture && Boolean(url.trim()) && !imageUrl.trim();
      const saved = await apiFetch<ExternalReference>('/api/references', {
        method: 'POST',
        body: JSON.stringify({
          title: title.trim(),
          kind,
          url: url.trim(),
          image_url: imageUrl.trim(),
          auto_capture: shouldAutoCapture,
          notes: notes.trim(),
          tags: tagsInput
            .split(/[,，\s]+/)
            .map((s) => s.trim())
            .filter(Boolean),
          product_groups: bindGroup ? [bindGroup] : [],
        }),
      });
      await qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      if (saved.image_url) {
        setCaptureBust((prev) => ({ ...prev, [saved.ref_id]: Date.now() }));
      }
      setTitle('');
      setUrl('');
      setImageUrl('');
      setNotes('');
      setTagsInput('');
      setShowAddForm(false);
      showToast(
        shouldAutoCapture && saved.image_url ? '已收录参考并自动抓取网页截屏' : '已加入外部参考资料库',
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
    } finally {
      setIsCreating(false);
    }
  };

  const handleCapture = async (ref: ExternalReference) => {
    if (!ref.url) {
      showToast('该参考未配置网页地址，无法截屏');
      return;
    }
    setCapturingIds((prev) => ({ ...prev, [ref.ref_id]: true }));
    try {
      const res = await apiFetch<ExternalReference & { captured?: boolean }>(
        `/api/references/${encodeURIComponent(ref.ref_id)}/capture`,
        { method: 'POST', body: JSON.stringify({}) },
      );
      setCaptureBust((prev) => ({ ...prev, [ref.ref_id]: Date.now() }));
      await qc.invalidateQueries({ queryKey: queryKeys.referencesAll });
      await qc.invalidateQueries({ queryKey: queryKeys.designAll });
      if (res.captured === false) {
        showToast('未能抓取新截屏（目标站点可能拦截或超时），保留原有状态');
      } else {
        showToast(`已更新参考截屏：${ref.title}`);
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重新截屏失败');
    } finally {
      setCapturingIds((prev) => ({ ...prev, [ref.ref_id]: false }));
    }
  };

  const handleDelete = async (refId: string, refTitle: string) => {
    try {
      await deleteRef.mutateAsync(refId);
      showToast(`已移除参考：${refTitle}`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : '删除参考失败');
    }
  };

  const componentsCount = productComponents.length + styleRecipes.length;

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-3.5 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-[16px] font-bold tracking-tight text-[var(--text)]">
              视觉参考墙与组件规约库
            </h1>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              真实网页截屏参考墙、产品一等组件规约（Props / 状态 / 区域绑定）与跨产品风格配方。
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {resolvedProductId && (
              <div className="inline-flex rounded-full border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
                <button
                  type="button"
                  onClick={() => setScope('product')}
                  className={`inline-flex cursor-pointer items-center gap-1.5 rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    scope === 'product'
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Layers className="h-3 w-3" />
                  <span className="max-w-[140px] truncate">当前产品 · {effectiveProductTitle}</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScope('all')}
                  className={`inline-flex cursor-pointer items-center gap-1 rounded-full px-3 py-1 text-[11.5px] font-medium transition-colors ${
                    scope === 'all'
                      ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  全部资料库
                </button>
              </div>
            )}

            <div className="inline-flex rounded-[10px] border border-[var(--border)] bg-[var(--panel-2)] p-0.5">
              <button
                type="button"
                onClick={() => setTab('references')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium ${
                  tab === 'references'
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Bookmark className="h-3.5 w-3.5" />
                视觉参考墙{refsQuery.data ? ` (${references.length})` : ''}
              </button>
              <button
                type="button"
                onClick={() => setTab('components')}
                className={`inline-flex cursor-pointer items-center gap-1.5 rounded-[8px] px-3 py-1.5 text-[12px] font-medium ${
                  tab === 'components'
                    ? 'bg-[var(--panel)] text-[var(--accent)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--muted)] hover:text-[var(--text)]'
                }`}
              >
                <Component className="h-3.5 w-3.5" />
                组件规约 ({componentsCount})
              </button>
            </div>

            {tab === 'references' && (
              <Button variant="primary" onClick={handleOpenAddForm} className="min-h-8 px-3 text-xs">
                <Plus className="h-3.5 w-3.5" />
                收录参考
              </Button>
            )}
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-6 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-col gap-5">
          {tab === 'references' ? (
            <>
              {showAddForm && (
                <form
                  onSubmit={(e) => void handleCreate(e)}
                  className="grid grid-cols-1 gap-3 rounded-2xl border border-[var(--accent-border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)] md:grid-cols-2"
                >
                  <input
                    type="text"
                    required
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="参考名称（如：A24 Film Archive 暗房排版）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <div className="flex gap-2">
                    <select
                      aria-label="参考类型"
                      value={kind}
                      onChange={(e) => setKind(e.target.value as ExternalReferenceKind)}
                      className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)]"
                    >
                      <option value="website">参考网站</option>
                      <option value="image">参考图片</option>
                      <option value="snippet">交互切片</option>
                    </select>
                    <select
                      aria-label="绑定产品"
                      value={bindGroup}
                      onChange={(e) => setBindGroup(e.target.value)}
                      className="h-9 flex-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2.5 text-[12px] text-[var(--text)]"
                    >
                      <option value="">暂不绑定产品</option>
                      {groupNames.map((g) => (
                        <option key={g} value={g}>
                          绑定产品：{g}
                        </option>
                      ))}
                    </select>
                  </div>
                  <input
                    type="url"
                    value={url}
                    onChange={(e) => setUrl(e.target.value)}
                    placeholder="参考网址 https://..."
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={imageUrl}
                    onChange={(e) => setImageUrl(e.target.value)}
                    placeholder="可选：手动指定预览图地址（留空则自动截屏）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                  <input
                    type="text"
                    value={tagsInput}
                    onChange={(e) => setTagsInput(e.target.value)}
                    placeholder="标签（逗号分隔，如：cinema, typography, editorial）"
                    className="h-9 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-3 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                  />
                  <textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="拆解笔记：值得借鉴的排版、交互或氛围细节…"
                    className="rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-2.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)] md:col-span-2"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
                    <label className="inline-flex cursor-pointer items-center gap-2 text-[12px] text-[var(--text-2)] select-none">
                      <input
                        type="checkbox"
                        checked={autoCapture}
                        onChange={(e) => setAutoCapture(e.target.checked)}
                        className="h-3.5 w-3.5 accent-[var(--accent)]"
                      />
                      <Camera className="h-3.5 w-3.5 text-[var(--accent)]" />
                      <span>自动抓取网页截屏（1440×900 落盘本地资产）</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <Button
                        variant="ghost"
                        type="button"
                        onClick={() => setShowAddForm(false)}
                        className="min-h-8 px-3 text-xs"
                      >
                        取消
                      </Button>
                      <Button
                        variant="primary"
                        type="submit"
                        disabled={isCreating}
                        className="min-h-8 px-3.5 text-xs"
                      >
                        {isCreating ? (
                          <>
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            保存并抓取中…
                          </>
                        ) : (
                          '保存到参考库'
                        )}
                      </Button>
                    </div>
                  </div>
                </form>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ['', '全部类型'],
                      ['website', '参考网站'],
                      ['image', '参考图片'],
                      ['snippet', '交互切片'],
                    ] as const
                  ).map(([v, label]) => (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setKindFilter(v)}
                      className={`cursor-pointer rounded-full border px-3 py-1 text-[11.5px] font-medium transition-colors ${
                        kindFilter === v
                          ? 'border-[var(--accent)] bg-[var(--accent-soft)] text-[var(--accent)]'
                          : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:text-[var(--text)]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="font-mono text-[11px] text-[var(--muted)]">
                  {scope === 'product' && productVisualGroup
                    ? `过滤组：${productVisualGroup} · ${references.length} 条参考`
                    : `共 ${references.length} 条视觉参考`}
                </div>
              </div>

              {references.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)]/60 py-14 text-center">
                  <Bookmark className="h-6 w-6 text-[var(--muted)]" />
                  <p className="m-0 text-[13px] font-medium text-[var(--text-2)]">
                    当前筛选条件下暂无外部参考
                  </p>
                  <p className="m-0 text-[11.5px] text-[var(--muted)]">
                    点击右上角「收录参考」添加网站并自动抓取 1440×900 真实截屏，或切换「全部资料库」。
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
                  {references.map((ref) => {
                    const href = safeHref(ref.url);
                    const imgSrc = resolveReferenceImageUrl(ref.image_url, captureBust[ref.ref_id]);
                    const host = formatUrlHost(ref.url);
                    const isCapturing = Boolean(capturingIds[ref.ref_id]);
                    return (
                      <article
                        key={ref.ref_id}
                        className="group flex flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)] transition-colors hover:border-[var(--accent-border)]"
                      >
                        <div className="relative aspect-[16/10] w-full overflow-hidden border-b border-[var(--border)] bg-[var(--panel-2)]">
                          {imgSrc ? (
                            <SmartImage
                              src={imgSrc}
                              alt={ref.title}
                              className="h-full w-full object-cover object-top transition-transform duration-300 group-hover:scale-[1.02]"
                            />
                          ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-2 px-4 text-center text-[var(--muted)]">
                              <ImageIcon className="h-6 w-6 opacity-50" />
                              <span className="text-[11.5px]">尚未抓取视觉截屏</span>
                            </div>
                          )}

                          <div className="pointer-events-none absolute inset-x-2.5 top-2.5 flex items-center justify-between gap-2">
                            {host ? (
                              <span className="inline-flex max-w-[65%] items-center gap-1 truncate rounded-full border border-white/15 bg-black/70 px-2.5 py-0.5 font-mono text-[10.5px] text-white backdrop-blur-sm">
                                <Globe className="h-3 w-3 flex-none opacity-80" />
                                <span className="truncate">{host}</span>
                              </span>
                            ) : (
                              <span />
                            )}
                            <span className="rounded-full border border-white/15 bg-black/70 px-2 py-0.5 text-[10px] font-medium text-white/90 backdrop-blur-sm">
                              {kindLabel(ref.kind)}
                            </span>
                          </div>
                        </div>

                        <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                          <div className="flex flex-col gap-2">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="m-0 line-clamp-2 text-[14px] leading-snug font-semibold text-[var(--text)]">
                                {ref.title}
                              </h3>
                              <div className="flex flex-none items-center gap-1">
                                {href && (
                                  <button
                                    type="button"
                                    disabled={isCapturing}
                                    onClick={() => void handleCapture(ref)}
                                    title="重新抓取 1440×900 网页截屏"
                                    className="inline-flex h-7 cursor-pointer items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] px-2 text-[11px] font-medium text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] disabled:cursor-wait disabled:opacity-60"
                                  >
                                    {isCapturing ? (
                                      <Loader2 className="h-3 w-3 animate-spin" />
                                    ) : (
                                      <Camera className="h-3 w-3" />
                                    )}
                                    重新截屏
                                  </button>
                                )}
                                {href && (
                                  <a
                                    href={href}
                                    target="_blank"
                                    rel="noreferrer"
                                    aria-label={`访问 ${ref.title}`}
                                    className="flex h-7 w-7 items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--panel-2)] hover:text-[var(--accent)]"
                                  >
                                    <ExternalLink className="h-3.5 w-3.5" />
                                  </a>
                                )}
                                <button
                                  type="button"
                                  aria-label={`删除 ${ref.title}`}
                                  onClick={() => void handleDelete(ref.ref_id, ref.title)}
                                  className="flex h-7 w-7 cursor-pointer items-center justify-center rounded-lg text-[var(--muted)] hover:bg-[var(--danger-soft)] hover:text-[var(--danger)]"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                </button>
                              </div>
                            </div>

                            {ref.notes && (
                              <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                                {ref.notes}
                              </p>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--border)] pt-2.5">
                            <div className="flex flex-wrap gap-1">
                              {ref.tags.map((t) => (
                                <span
                                  key={t}
                                  className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)]"
                                >
                                  #{t}
                                </span>
                              ))}
                            </div>
                            {ref.product_groups.length > 0 && (
                              <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--accent)]">
                                {ref.product_groups.join(', ')}
                              </span>
                            )}
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </>
          ) : (
            <div className="flex flex-col gap-7">
              {/* First-Class Product Component Spec Registry */}
              <section className="flex flex-col gap-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Component className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="m-0 text-[14.5px] font-bold text-[var(--text)]">
                      产品一等组件规约
                      {productSnapshot ? ` · ${productSnapshot.title}` : ''}
                    </h2>
                    <span className="rounded-full bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--accent)]">
                      {productComponents.length}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-[var(--muted)]">
                    可直接交付编码 Agent 的组件契约（Props / 状态机 / 区域绑定 / A11y / 代码片段）
                  </span>
                </div>

                {isProductLoading ? (
                  <div className="flex items-center gap-2 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-6 text-[12.5px] text-[var(--muted)]">
                    <Loader2 className="h-4 w-4 animate-spin" />
                    正在加载产品组件规约…
                  </div>
                ) : productComponents.length === 0 ? (
                  <div className="rounded-2xl border border-dashed border-[var(--border)] bg-[var(--panel)]/60 p-8 text-center text-[12.5px] text-[var(--muted)]">
                    当前产品尚未定义组件规约（ComponentSpec）。
                  </div>
                ) : (
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    {productComponents.map((comp) => {
                      const cropSrc = resolveReferenceImageUrl(comp.visual_crop_url);
                      const regionBindings = comp.region_bindings ?? [];
                      const a11yRules = comp.a11y_rules ?? [];
                      return (
                        <article
                          key={comp.component_id}
                          className="flex flex-col gap-3.5 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
                        >
                          <div className="flex items-start justify-between gap-3">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <h3 className="m-0 text-[15px] font-bold text-[var(--text)]">{comp.name}</h3>
                                <span className="rounded-md bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[10.5px] text-[var(--muted)]">
                                  {comp.component_id}
                                </span>
                                {comp.status && (
                                  <span
                                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${statusBadgeStyle(
                                      comp.status,
                                    )}`}
                                  >
                                    {comp.status}
                                  </span>
                                )}
                              </div>
                              {comp.purpose && (
                                <p className="mt-1 mb-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                                  {comp.purpose}
                                </p>
                              )}
                            </div>
                            {comp.recipe_id && (
                              <span className="flex-none rounded-full border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                                配方: {comp.recipe_id}
                              </span>
                            )}
                          </div>

                          {cropSrc && (
                            <div className="aspect-[16/7] w-full overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--panel-2)]">
                              <SmartImage
                                src={cropSrc}
                                alt={`${comp.name} 视觉裁切参考`}
                                className="h-full w-full object-cover"
                              />
                            </div>
                          )}

                          {(regionBindings.length > 0 || comp.used_by_screens.length > 0) && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              {regionBindings.map((rb) => (
                                <span
                                  key={rb}
                                  className="inline-flex items-center gap-1 rounded-md border border-[var(--accent-border)] bg-[var(--accent-soft)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--accent)]"
                                >
                                  <MapPin className="h-3 w-3" />
                                  {rb}
                                </span>
                              ))}
                              {comp.used_by_screens.map((sid) => (
                                <span
                                  key={sid}
                                  className="rounded-md border border-[var(--border)] bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]"
                                >
                                  screen:{sid}
                                </span>
                              ))}
                            </div>
                          )}

                          {comp.states.length > 0 && (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-[11px] font-medium text-[var(--muted)]">状态:</span>
                              {comp.states.map((st) => (
                                <span
                                  key={st}
                                  className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text)]"
                                >
                                  {st}
                                </span>
                              ))}
                            </div>
                          )}

                          {comp.props_ts && (
                            <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="font-mono text-[10.5px] font-semibold text-[var(--muted)]">
                                  Props (TypeScript)
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyToClipboard(
                                      comp.props_ts ?? '',
                                      `已复制 ${comp.name} Props 定义`,
                                    )
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                                >
                                  <Copy className="h-3 w-3" />
                                  复制
                                </button>
                              </div>
                              <pre className="m-0 max-h-40 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                                {comp.props_ts}
                              </pre>
                            </div>
                          )}

                          {a11yRules.length > 0 && (
                            <div className="rounded-xl border border-[var(--border)] bg-[var(--panel-2)]/60 p-3">
                              <div className="mb-1.5 flex items-center gap-1.5 text-[11px] font-semibold text-[var(--text)]">
                                <ShieldCheck className="h-3.5 w-3.5 text-[var(--tone-emerald-text)]" />
                                无障碍与交互守则 (A11y)
                              </div>
                              <ul className="m-0 flex list-disc flex-col gap-1 pl-4 text-[11.5px] leading-relaxed text-[var(--text-2)]">
                                {a11yRules.map((rule) => (
                                  <li key={rule}>{rule}</li>
                                ))}
                              </ul>
                            </div>
                          )}

                          {comp.code_snippet && (
                            <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                              <div className="mb-1.5 flex items-center justify-between">
                                <span className="inline-flex items-center gap-1 font-mono text-[10.5px] font-semibold text-[var(--muted)]">
                                  <Code2 className="h-3 w-3" />
                                  参考实现片段
                                </span>
                                <button
                                  type="button"
                                  onClick={() =>
                                    void copyToClipboard(
                                      comp.code_snippet ?? '',
                                      `已复制 ${comp.name} 代码片段`,
                                    )
                                  }
                                  className="inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-0.5 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                                >
                                  <Copy className="h-3 w-3" />
                                  复制
                                </button>
                              </div>
                              <pre className="m-0 max-h-44 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                                {comp.code_snippet}
                              </pre>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </section>

              {/* Global Style Recipes (distinct from single-component specs) */}
              <section className="flex flex-col gap-3.5 border-t border-[var(--border)] pt-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Sparkles className="h-4 w-4 text-[var(--accent)]" />
                    <h2 className="m-0 text-[14.5px] font-bold text-[var(--text)]">风格配方</h2>
                    <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[11px] font-semibold text-[var(--text-2)]">
                      {styleRecipes.length}
                    </span>
                  </div>
                  <span className="text-[11.5px] text-[var(--muted)]">
                    0 硬缺陷已验证的整页 / 视觉系统级风格配方（非单组件规约）
                  </span>
                </div>

                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {styleRecipes.map((recipe) => (
                    <article
                      key={recipe.id}
                      className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="rounded-md bg-[var(--accent-soft)] px-1.5 py-0.5 text-[10px] font-semibold text-[var(--accent)]">
                              风格配方
                            </span>
                            <h3 className="m-0 text-[15px] font-bold text-[var(--text)]">{recipe.title}</h3>
                            <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                              {recipe.framework}
                            </span>
                          </div>
                          <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                            {recipe.family_id} · {recipe.world_id}
                          </div>
                        </div>
                        <span className="inline-flex flex-none items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tone-emerald-text)]">
                          <CheckCircle2 className="h-3 w-3" />0 硬缺陷
                        </span>
                      </div>

                      {recipe.layout_pattern && (
                        <p className="m-0 text-[12.5px] leading-relaxed text-[var(--text-2)]">
                          {recipe.layout_pattern}
                        </p>
                      )}

                      {recipe.token_snippet && (
                        <div className="relative rounded-xl border border-[var(--border)] bg-[var(--panel-2)] p-3">
                          <pre className="m-0 max-h-36 overflow-auto font-mono text-[11px] leading-relaxed text-[var(--text-2)]">
                            {recipe.token_snippet}
                          </pre>
                          <button
                            type="button"
                            onClick={() =>
                              void copyToClipboard(recipe.token_snippet, '已复制风格配方 Token 代码片段')
                            }
                            className="absolute top-2 right-2 inline-flex cursor-pointer items-center gap-1 rounded-md border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[10.5px] text-[var(--text-2)] hover:text-[var(--accent)]"
                          >
                            <Copy className="h-3 w-3" />
                            复制
                          </button>
                        </div>
                      )}
                    </article>
                  ))}
                </div>
              </section>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
