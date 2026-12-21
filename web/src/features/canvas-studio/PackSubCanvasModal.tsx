import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { StatusDot } from '@/entities/artifact/StatusDot';
import { isTransparentMode } from '@/entities/artifact/model';
import { useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { apiFetch, fileUrl, thumbUrl } from '@/shared/api/client';
import { useReprocessRunMutation } from '@/shared/api/queries';
import type { CanvasNode, CanvasPackItem, PreviewBg, ViewerSlide } from '@/shared/api/types';
import { usePrefsStore } from '@/shared/store/prefsStore';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { Button } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { SmartImage } from '@/shared/ui/SmartImage';
import { ArrowUpRight, Check, Loader2, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { useCanvasStore } from './canvasStore';

const BG_OPTIONS: Array<{ value: PreviewBg; label: string }> = [
  { value: 'bg-checker', label: '棋盘格' },
  { value: 'bg-light', label: '纯白底' },
  { value: 'bg-dark', label: '暗黑底' },
  { value: 'bg-green', label: '绿幕底' },
];

export interface PackSubCanvasModalProps {
  pack: CanvasNode | null;
  scope: string;
  onRefreshCanvas: () => void;
}

export function PackSubCanvasModal({ pack, scope, onRefreshCanvas }: PackSubCanvasModalProps) {
  const setOpenPackId = useCanvasStore((s) => s.setOpenPackId);
  const subRefs = useCanvasStore((s) => s.subRefs);
  const toggleSubRef = useCanvasStore((s) => s.toggleSubRef);
  const detailOpen = useUiStore((s) => Boolean(s.detailRunId));
  const viewerOpen = useViewerStore((s) => s.isOpen);
  const openDetail = useUiStore((s) => s.openDetail);
  const cacheBust = useUiStore((s) => s.cacheBust);
  const openViewer = useViewerStore((s) => s.open);
  const showToast = useToastStore((s) => s.showToast);
  const reprocessMutation = useReprocessRunMutation();

  const [query, setQuery] = useState('');
  const [previewBg, setPreviewBg] = useState<PreviewBg>('bg-checker');
  const [removeHoles, setRemoveHoles] = useState(false);
  const [tolerance, setTolerance] = useState(28);
  const [padding, setPadding] = useState(4);
  const [pinBusyIds, setPinBusyIds] = useState<Record<string, boolean>>({});
  const [localPinned, setLocalPinned] = useState<Record<string, boolean>>({});

  useEffect(() => {
    setQuery('');
    setLocalPinned({});
    setPinBusyIds({});
    if (pack?.id) {
      const prefs = usePrefsStore.getState();
      setPreviewBg(isTransparentMode(pack.mode, pack.kind) ? prefs.transparentBg : prefs.opaqueBg);
    }
  }, [pack?.id, pack?.mode, pack?.kind]);

  const items = useMemo(() => pack?.items ?? pack?.previews ?? [], [pack]);

  const filteredItems = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (it) =>
        it.title.toLowerCase().includes(q) ||
        it.artifact_id.toLowerCase().includes(q) ||
        it.kind.toLowerCase().includes(q),
    );
  }, [items, query]);

  const isItemPinned = (item: CanvasPackItem): boolean =>
    item.node_id in localPinned ? localPinned[item.node_id] : item.pinned;

  const handleOpenGallery = (startIndex: number) => {
    if (!pack || !filteredItems.length) return;
    const slides: ViewerSlide[] = filteredItems.map((it) => {
      const ver = it.version || pack.version || '';
      const isAnim = it.kind === 'animation_gif' || it.kind === 'animation_webp';
      const src = fileUrl(it.run_id, it.path, ver, cacheBust);
      return {
        src,
        thumbSrc: isAnim ? src : thumbUrl(it.run_id, it.path, 220, ver, cacheBust),
        title: it.title,
        runId: it.run_id,
        runTitle: pack.run_title || pack.title,
        mode: pack.mode,
        artifactId: it.artifact_id,
        width: it.img_width,
        height: it.img_height,
        reviewStatus: it.review_status,
        isTransparent: isTransparentMode(pack.mode, it.kind),
        kind: it.kind,
        nodeId: it.node_id,
        relPath: it.path,
        version: ver,
        group: pack.group,
      };
    });
    openViewer(slides, startIndex, { source: 'pack', group: pack.group });
  };

  const handleTogglePin = async (item: CanvasPackItem) => {
    if (!pack || pinBusyIds[item.node_id]) return;
    const nextPinned = !isItemPinned(item);
    setPinBusyIds((prev) => ({ ...prev, [item.node_id]: true }));
    setLocalPinned((prev) => ({ ...prev, [item.node_id]: nextPinned }));
    try {
      await apiFetch('/api/canvas/pin', {
        method: 'POST',
        body: JSON.stringify({
          scope,
          node_id: item.node_id,
          pinned: nextPinned,
          pos: nextPinned ? { x: Math.round(pack.x + pack.width + 64), y: Math.round(pack.y) } : undefined,
        }),
      });
      onRefreshCanvas();
      showToast(nextPinned ? '已提至外层画布' : '已收回包内');
    } catch (err) {
      setLocalPinned((prev) => ({ ...prev, [item.node_id]: !nextPinned }));
      showToast(err instanceof Error ? err.message : '操作失败');
    } finally {
      setPinBusyIds((prev) => {
        const next = { ...prev };
        delete next[item.node_id];
        return next;
      });
    }
  };

  const handleReprocess = async () => {
    if (!pack || reprocessMutation.isPending) return;
    try {
      await reprocessMutation.mutateAsync({
        runId: pack.run_id,
        payload: {
          remove_holes: removeHoles,
          tolerance,
          padding,
        },
      });
      onRefreshCanvas();
      showToast('重抠图完成');
    } catch (err) {
      showToast(err instanceof Error ? err.message : '重抠图失败');
    }
  };

  const isSpritePack = pack?.node_type === 'sprite_pack';

  return (
    <ModalShell
      scope="pack"
      open={Boolean(pack) && !detailOpen && !viewerOpen}
      onOpenChange={(open) => {
        if (!open) setOpenPackId(null);
      }}
      title={pack?.title || '子画布'}
      contentClassName="w-[min(1180px,94vw)] max-h-[88vh] h-auto"
      zIndexClass="z-[55]"
    >
      {pack && (
        <div className="flex max-h-[88vh] flex-col">
          {/* Header */}
          <div className="flex flex-none items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--panel)] px-4 py-3">
            <div className="flex min-w-0 items-center gap-2.5">
              <ModeBadge mode={pack.mode} label={isSpritePack ? '精灵子画布' : '状态子画布'} />
              <h3 className="m-0 truncate text-[15px] font-semibold text-[var(--text)]">{pack.title}</h3>
              <span className="flex-none rounded-full bg-[var(--panel-3)] px-2 py-0.5 text-[11px] tabular-nums text-[var(--muted)]">
                {filteredItems.length} / {items.length}
              </span>
            </div>
            <div className="flex flex-none items-center gap-2">
              <Button
                variant="ghost"
                onClick={() => openDetail(pack.run_id)}
                className="px-2.5 py-1.5 text-xs"
              >
                完整详情
              </Button>
              <Button variant="icon" title="关闭" aria-label="关闭" onClick={() => setOpenPackId(null)}>
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Toolbar */}
          <div className="flex flex-none flex-col gap-2.5 border-b border-[var(--border)] bg-[var(--panel-2)] px-4 py-3">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--muted)]" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.preventDefault();
                      e.currentTarget.blur();
                    }
                  }}
                  placeholder="筛选素材名称或 ID…"
                  className="w-56 rounded-lg border border-[var(--border)] bg-[var(--panel)] py-1.5 pr-2.5 pl-8 text-[12px] text-[var(--text)] outline-none placeholder:text-[var(--muted)] focus:border-[var(--accent)]"
                />
              </div>
              <select
                aria-label="预览背景"
                value={previewBg}
                onChange={(e) => setPreviewBg(e.target.value as PreviewBg)}
                className="cursor-pointer rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2.5 py-1.5 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
              >
                {BG_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    背景：{opt.label}
                  </option>
                ))}
              </select>
            </div>

            {isSpritePack && (
              <div className="flex flex-wrap items-center gap-2.5 text-[12px] text-[var(--text-2)]">
                <span className="rounded-md bg-[var(--panel-3)] px-1.5 py-0.5 text-[11px] font-semibold">
                  整包重抠图
                </span>
                <label className="inline-flex cursor-pointer items-center gap-1.5 select-none">
                  <input
                    type="checkbox"
                    checked={removeHoles}
                    onChange={(e) => setRemoveHoles(e.target.checked)}
                  />
                  抠内部空洞
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--muted)]">容差</span>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={tolerance}
                    onChange={(e) => setTolerance(Math.max(0, Math.min(120, Number(e.target.value) || 0)))}
                    className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <label className="inline-flex items-center gap-1.5">
                  <span className="text-[var(--muted)]">留白</span>
                  <input
                    type="number"
                    min={0}
                    max={64}
                    value={padding}
                    onChange={(e) => setPadding(Math.max(0, Math.min(64, Number(e.target.value) || 0)))}
                    className="w-16 rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text)] outline-none focus:border-[var(--accent)]"
                  />
                </label>
                <Button
                  variant="primary"
                  disabled={reprocessMutation.isPending || !filteredItems.length}
                  onClick={() => void handleReprocess()}
                  className="ml-auto px-3 py-1.5 text-xs"
                >
                  {reprocessMutation.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  {reprocessMutation.isPending ? '重抠图中…' : `整包重抠图 (${items.length})`}
                </Button>
              </div>
            )}
          </div>

          {/* Grid */}
          <div className="min-h-0 flex-1 overflow-y-auto bg-[var(--bg)] p-4">
            {filteredItems.length === 0 ? (
              <div className="flex h-48 flex-col items-center justify-center gap-3 text-sm text-[var(--muted)]">
                <span>没有匹配的素材项</span>
                <Button variant="ghost" onClick={() => setQuery('')} className="text-xs">
                  清空筛选
                </Button>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {filteredItems.map((item, idx) => {
                  const pinned = isItemPinned(item);
                  const inSubRef = Boolean(subRefs[item.node_id]);
                  const ver = item.version || pack.version || '';
                  return (
                    <div
                      key={item.node_id}
                      className={`flex flex-col overflow-hidden rounded-2xl border bg-[var(--panel)] shadow-[var(--shadow-sm)] transition ${
                        inSubRef
                          ? 'border-emerald-300 ring-2 ring-emerald-200/70'
                          : 'border-[var(--border)] hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-md)]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => handleOpenGallery(idx)}
                        className={`relative flex aspect-square w-full cursor-pointer items-center justify-center overflow-hidden p-2 ${previewBg}`}
                      >
                        <SmartImage
                          src={thumbUrl(item.run_id, item.path, 320, ver, cacheBust)}
                          alt={item.title}
                          draggable={false}
                          className="h-full w-full object-contain transition duration-150 hover:scale-[1.03]"
                        />
                        {pinned && (
                          <span className="absolute top-1.5 left-1.5 rounded-md bg-sky-600/90 px-1.5 py-0.5 text-[10px] font-medium text-white">
                            外层已提
                          </span>
                        )}
                      </button>

                      <div className="flex flex-col gap-1.5 border-t border-[var(--border)] p-2.5">
                        <div className="flex items-center justify-between gap-1.5">
                          <span
                            className="min-w-0 flex-1 truncate text-[12px] font-medium text-[var(--text)]"
                            title={item.title}
                          >
                            {item.title}
                          </span>
                          <StatusDot status={item.review_status} />
                        </div>
                        <div className="text-[11px] tabular-nums text-[var(--muted)]">
                          {item.img_width > 0 && item.img_height > 0
                            ? `${item.img_width}×${item.img_height}`
                            : item.kind}
                        </div>
                        <div className="flex items-center gap-1 pt-0.5">
                          <button
                            type="button"
                            disabled={Boolean(pinBusyIds[item.node_id])}
                            onClick={() => void handleTogglePin(item)}
                            className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[11px] transition-colors disabled:opacity-50 ${
                              pinned
                                ? 'border-sky-200 bg-sky-50 text-sky-700 hover:bg-sky-100'
                                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)]'
                            }`}
                          >
                            {pinned ? (
                              '收回包内'
                            ) : (
                              <>
                                <ArrowUpRight className="h-3 w-3" />
                                提至外层
                              </>
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              toggleSubRef({
                                node_id: item.node_id,
                                run_id: item.run_id,
                                artifact_id: item.artifact_id,
                                path: item.path,
                                version: ver,
                                title: item.title,
                                group: pack.group || '',
                              })
                            }
                            className={`flex flex-1 cursor-pointer items-center justify-center gap-1 rounded-lg border px-1.5 py-1 text-[11px] transition-colors ${
                              inSubRef
                                ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)] hover:brightness-110'
                                : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:bg-[var(--panel-2)]'
                            }`}
                          >
                            {inSubRef ? <Check className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
                            {inSubRef ? '参考中' : '参考'}
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}
    </ModalShell>
  );
}
