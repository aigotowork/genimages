import { copyToClipboard } from '@/shared/api/client';
import {
  useCatalogRecipesQuery,
  useDeleteExternalReferenceMutation,
  useDesignBundlesQuery,
  useExternalReferencesQuery,
  useUpsertExternalReferenceMutation,
} from '@/shared/api/queries';
import type { ExternalReferenceKind, OverviewResponse } from '@/shared/api/types';
import { useToastStore } from '@/shared/store/toastStore';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeHref, safeImageUrl } from '@/shared/utils/safeHref';
import {
  Bookmark,
  CheckCircle2,
  Code2,
  Copy,
  ExternalLink,
  Globe,
  Image as ImageIcon,
  Plus,
  Trash2,
} from 'lucide-react';
import { type FormEvent, useMemo, useState } from 'react';

type LibraryTab = 'references' | 'components';

export function LibraryWorkbenchView({ overview }: { overview?: OverviewResponse }) {
  const showToast = useToastStore((s) => s.showToast);
  const [tab, setTab] = useState<LibraryTab>('references');
  const [kindFilter, setKindFilter] = useState<string>('');
  const [showAddForm, setShowAddForm] = useState(false);

  const [title, setTitle] = useState('');
  const [kind, setKind] = useState<ExternalReferenceKind>('website');
  const [url, setUrl] = useState('');
  const [imageUrl, setImageUrl] = useState('');
  const [notes, setNotes] = useState('');
  const [tagsInput, setTagsInput] = useState('');
  const [bindGroup, setBindGroup] = useState('');

  const { data: designBundles } = useDesignBundlesQuery();
  const refsQuery = useExternalReferencesQuery(
    kindFilter ? { kind: kindFilter } : undefined,
    tab === 'references',
  );
  const recipesQuery = useCatalogRecipesQuery(undefined, true);
  const upsertRef = useUpsertExternalReferenceMutation();
  const deleteRef = useDeleteExternalReferenceMutation();

  const groupNames = useMemo(() => {
    const set = new Set<string>();
    for (const b of designBundles?.groups ?? []) {
      if (b.group) set.add(b.group);
    }
    for (const g of overview?.groups ?? []) {
      if (g.name) set.add(g.name);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [designBundles, overview]);

  const handleCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim() || (!url.trim() && !imageUrl.trim())) {
      showToast('请填写标题，并至少提供参考网址或图片地址');
      return;
    }
    try {
      await upsertRef.mutateAsync({
        title: title.trim(),
        kind,
        url: url.trim(),
        image_url: imageUrl.trim(),
        notes: notes.trim(),
        tags: tagsInput
          .split(/[,，\s]+/)
          .map((s) => s.trim())
          .filter(Boolean),
        product_groups: bindGroup ? [bindGroup] : [],
      });
      setTitle('');
      setUrl('');
      setImageUrl('');
      setNotes('');
      setTagsInput('');
      setShowAddForm(false);
      showToast('已加入外部参考资料库');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '保存失败');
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

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden bg-[var(--bg)]">
      <header className="flex-none border-b border-[var(--border)] bg-[var(--panel)]/95 px-4 py-3.5 sm:px-7">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="m-0 text-[16px] font-bold tracking-tight text-[var(--text)]">参考与组件工作台</h1>
            <p className="mt-0.5 mb-0 text-[12px] text-[var(--muted)]">
              集中管理外部参考网站、灵感图片与 0 硬缺陷已验证组件配方，按需引用到任意产品。
            </p>
          </div>

          <div className="flex items-center gap-2">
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
                外部参考库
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
                <Code2 className="h-3.5 w-3.5" />
                组件配方{recipesQuery.data ? ` (${recipesQuery.data.total})` : ''}
              </button>
            </div>

            {tab === 'references' && (
              <Button
                variant="primary"
                onClick={() => setShowAddForm((v) => !v)}
                className="min-h-8 px-3 text-xs"
              >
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
                    placeholder="可选：预览图片地址 https://... 或 /files/..."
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
                  <div className="flex justify-end gap-2 md:col-span-2">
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
                      disabled={upsertRef.isPending}
                      className="min-h-8 px-3.5 text-xs"
                    >
                      保存到参考库
                    </Button>
                  </div>
                </form>
              )}

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['', '全部'],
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

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {(refsQuery.data?.references ?? []).map((ref) => {
                  const href = safeHref(ref.url);
                  const imgSrc = safeImageUrl(ref.image_url);
                  const host = formatUrlHost(ref.url);
                  return (
                    <article
                      key={ref.ref_id}
                      className="flex flex-col justify-between overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-sm)]"
                    >
                      {imgSrc && (
                        <div className="aspect-[16/9] w-full overflow-hidden bg-[var(--panel-2)]">
                          <SmartImage src={imgSrc} alt={ref.title} className="h-full w-full object-cover" />
                        </div>
                      )}
                      <div className="flex flex-1 flex-col justify-between gap-3 p-4">
                        <div className="flex flex-col gap-2">
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex min-w-0 items-center gap-2">
                              <span className="flex h-7 w-7 flex-none items-center justify-center rounded-lg bg-[var(--panel-2)] text-[var(--accent)]">
                                {ref.kind === 'image' ? (
                                  <ImageIcon className="h-3.5 w-3.5" />
                                ) : (
                                  <Globe className="h-3.5 w-3.5" />
                                )}
                              </span>
                              <div className="min-w-0">
                                <h3 className="m-0 truncate text-[14px] font-semibold text-[var(--text)]">
                                  {ref.title}
                                </h3>
                                {host && (
                                  <div className="truncate font-mono text-[10.5px] text-[var(--muted)]">
                                    {host}
                                  </div>
                                )}
                              </div>
                            </div>
                            <div className="flex flex-none items-center gap-1">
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
            </>
          ) : (
            <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
              {(recipesQuery.data?.recipes ?? []).map((recipe) => (
                <article
                  key={recipe.id}
                  className="flex flex-col gap-3 rounded-2xl border border-[var(--border)] bg-[var(--panel)] p-5 shadow-[var(--shadow-sm)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h3 className="m-0 text-[15px] font-bold text-[var(--text)]">{recipe.title}</h3>
                        <span className="rounded-full bg-[var(--panel-2)] px-2 py-0.5 font-mono text-[10.5px] text-[var(--text-2)]">
                          {recipe.framework}
                        </span>
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-[var(--muted)]">
                        {recipe.family_id} · {recipe.world_id}
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 rounded-full bg-[var(--tone-emerald-bg)] px-2.5 py-0.5 text-[11px] font-semibold text-[var(--tone-emerald-text)]">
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
                          void copyToClipboard(recipe.token_snippet, '已复制组件 Token 代码片段')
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
          )}
        </div>
      </div>
    </div>
  );
}
