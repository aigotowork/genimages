import { useResourceCatalogQuery } from '@/shared/api/queries';
import type { ResourceCatalogItem } from '@/shared/api/types';
import { Button } from '@/shared/ui/Button';
import { SmartImage } from '@/shared/ui/SmartImage';
import { formatUrlHost, safeImageUrl } from '@/shared/utils/safeHref';
import { Bookmark, Check, Code2, Compass, Image as ImageIcon, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';

type ProviderFilter = 'all' | 'references' | 'catalog' | 'genimages' | 'components';

const PROVIDER_TABS: Array<{ id: ProviderFilter; label: string }> = [
  { id: 'all', label: '全部资源' },
  { id: 'references', label: '外部参考' },
  { id: 'catalog', label: '美学图谱' },
  { id: 'genimages', label: '视觉素材' },
  { id: 'components', label: '组件配方' },
];

export interface ResourcePickerDrawerProps {
  open: boolean;
  title?: string;
  defaultProvider?: ProviderFilter;
  selectedIds?: Set<string>;
  onClose: () => void;
  onPick: (item: ResourceCatalogItem, note: string) => void | Promise<void>;
}

export function ResourcePickerDrawer({
  open,
  title = '从跨工作台资源库挑选',
  defaultProvider = 'all',
  selectedIds,
  onClose,
  onPick,
}: ResourcePickerDrawerProps) {
  const [provider, setProvider] = useState<ProviderFilter>(defaultProvider);
  const [q, setQ] = useState('');
  const [note, setNote] = useState('');
  const [pickingId, setPickingId] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setProvider(defaultProvider);
      setNote('');
    }
  }, [open, defaultProvider]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const catalogQuery = useResourceCatalogQuery({ provider, q }, open);
  const items = catalogQuery.data?.items ?? [];

  if (!open) return null;

  const handleSelect = async (item: ResourceCatalogItem) => {
    setPickingId(item.resource_id);
    try {
      await onPick(item, note.trim() || item.note || '');
      setNote('');
    } finally {
      setPickingId(null);
    }
  };

  return (
    <dialog
      open
      aria-modal="true"
      aria-label={title}
      className="fixed inset-0 z-[80] m-0 flex h-full max-h-none w-full max-w-none justify-end border-0 bg-transparent p-0"
    >
      <button
        type="button"
        aria-label="关闭资源选择器"
        onClick={onClose}
        className="fixed inset-0 cursor-default border-0 bg-[#1a1815]/40 backdrop-blur-[2px]"
      />
      <aside className="relative z-10 flex h-full w-full max-w-[520px] flex-col border-l border-[var(--border)] bg-[var(--panel)] shadow-[var(--shadow-lg)]">
        <header className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-5 py-3.5">
          <div className="min-w-0">
            <h2 className="m-0 truncate text-[14.5px] font-semibold text-[var(--text)]">{title}</h2>
            <p className="m-0 text-[11.5px] text-[var(--muted)]">跨工作台只读引用 · 保持各供给侧单一事实源</p>
          </div>
          <Button variant="ghost" aria-label="关闭" onClick={onClose} className="h-8 w-8 p-0">
            <X className="h-4 w-4" />
          </Button>
        </header>

        <div className="flex flex-none flex-col gap-2.5 border-b border-[var(--border)] bg-[var(--panel-2)]/50 px-5 py-3">
          <div className="flex flex-wrap gap-1">
            {PROVIDER_TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setProvider(t.id)}
                className={`cursor-pointer rounded-lg px-2.5 py-1 text-[11.5px] font-medium transition-colors ${
                  provider === t.id
                    ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                    : 'text-[var(--text-2)] hover:bg-[var(--panel)] hover:text-[var(--text)]'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
            <input
              name="resource-search"
              aria-label="搜索跨工作台资源"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="搜索标题、标签、风格或材质…"
              className="h-9 w-full rounded-[10px] border border-[var(--border)] bg-[var(--panel)] pr-3 pl-8.5 text-[12.5px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
            />
          </div>

          <input
            name="resource-note"
            aria-label="借鉴点或使用备注"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="可选：记一句借鉴点或绑定用途（如：参考留白与衬线标题）"
            className="h-8.5 w-full rounded-[9px] border border-[var(--border)] bg-[var(--panel)] px-3 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
          {catalogQuery.isLoading ? (
            <div className="py-12 text-center text-xs text-[var(--muted)]">正在聚合跨工作台资源…</div>
          ) : items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[var(--border)] py-12 text-center text-xs text-[var(--muted)]">
              没有找到匹配资源，可切换来源或去对应工作台补充。
            </div>
          ) : (
            <div className="flex flex-col gap-2.5">
              {items.map((item) => {
                const imgSrc = safeImageUrl(item.image_url);
                const host = formatUrlHost(item.url);
                const already = selectedIds?.has(item.resource_id) ?? false;
                const busy = pickingId === item.resource_id;

                return (
                  <div
                    key={`${item.provider}:${item.resource_id}`}
                    className="flex items-center gap-3 rounded-xl border border-[var(--border)] bg-[var(--panel)] p-2.5 transition-colors hover:border-[var(--border-strong)]"
                  >
                    <div className="flex h-14 w-16 flex-none items-center justify-center overflow-hidden rounded-lg bg-[var(--panel-2)]">
                      {imgSrc ? (
                        <SmartImage src={imgSrc} alt={item.title} className="h-full w-full object-cover" />
                      ) : item.provider === 'references' ? (
                        <Bookmark className="h-4 w-4 text-[var(--accent)]" />
                      ) : item.provider === 'catalog' ? (
                        <Compass className="h-4 w-4 text-[var(--accent)]" />
                      ) : item.provider === 'components' ? (
                        <Code2 className="h-4 w-4 text-[var(--accent)]" />
                      ) : (
                        <ImageIcon className="h-4 w-4 text-[var(--muted)]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          title={item.title}
                          className="truncate text-[12.5px] font-semibold text-[var(--text)]"
                        >
                          {item.title}
                        </span>
                      </div>
                      <div className="mt-0.5 truncate text-[11px] text-[var(--muted)]">
                        {host || item.subtitle || item.provider}
                      </div>
                      {item.tags.length > 0 && (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {item.tags.slice(0, 3).map((t) => (
                            <span
                              key={t}
                              className="rounded bg-[var(--panel-2)] px-1.5 py-0.5 font-mono text-[9.5px] text-[var(--muted)]"
                            >
                              #{t}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <Button
                      variant={already ? 'ghost' : 'primary'}
                      disabled={busy}
                      onClick={() => void handleSelect(item)}
                      className="min-h-8 flex-none px-2.5 text-[11.5px]"
                    >
                      {already ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                      {already ? '已选' : '引用'}
                    </Button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </dialog>
  );
}
