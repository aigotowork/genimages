import { useCallback, useEffect, useRef } from 'react';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Film,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { resolveEffectiveBg, useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { copyToClipboard } from '@/shared/api/client';
import { usePatchArtifactMutation } from '@/shared/api/queries';
import type { ReviewStatus } from '@/shared/api/types';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { BgSwatchPicker } from '@/shared/ui/BgSwatchPicker';
import { Button, LinkButton } from '@/shared/ui/Button';

export function GalleryViewer() {
  const isOpen = useViewerStore((s) => s.isOpen);
  const items = useViewerStore((s) => s.items);
  const index = useViewerStore((s) => s.index);
  const zoomed = useViewerStore((s) => s.zoomed);
  const bgMode = useViewerStore((s) => s.bgMode);
  const filmstripOpen = useViewerStore((s) => s.filmstripOpen);
  const close = useViewerStore((s) => s.close);
  const goTo = useViewerStore((s) => s.goTo);
  const next = useViewerStore((s) => s.next);
  const prev = useViewerStore((s) => s.prev);
  const toggleZoom = useViewerStore((s) => s.toggleZoom);
  const setBgMode = useViewerStore((s) => s.setBgMode);
  const cycleBg = useViewerStore((s) => s.cycleBg);
  const toggleFilmstrip = useViewerStore((s) => s.toggleFilmstrip);
  const updateItemReview = useViewerStore((s) => s.updateItemReview);

  const openDetail = useUiStore((s) => s.openDetail);
  const showToast = useToastStore((s) => s.showToast);
  const patchArtifact = usePatchArtifactMutation();

  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const item = items[index];
  const effectiveBg = resolveEffectiveBg(bgMode, item);
  const canReview = Boolean(item?.runId && item?.artifactId);

  const handleToggleReview = useCallback(
    (target: 'approved' | 'rejected') => {
      if (!item?.runId || !item?.artifactId) return;
      const runId = item.runId;
      const artifactId = item.artifactId;
      const prevStatus: ReviewStatus = item.reviewStatus ?? 'pending';
      const nextStatus: ReviewStatus = prevStatus === target ? 'pending' : target;
      updateItemReview(runId, artifactId, nextStatus);
      patchArtifact.mutate(
        { runId, artifactId, reviewStatus: nextStatus },
        {
          onSuccess: () => {
            if (nextStatus === 'approved') showToast('已标记通过');
            else if (nextStatus === 'rejected') showToast('已标记驳回');
            else showToast('已恢复待审阅');
          },
          onError: (err) => {
            updateItemReview(runId, artifactId, prevStatus);
            showToast(err instanceof Error ? err.message : '更新审阅状态失败');
          },
        },
      );
    },
    [item, patchArtifact, showToast, updateItemReview],
  );

  const handleOpenRunDetail = useCallback(() => {
    if (!item?.runId) return;
    const rid = item.runId;
    close();
    openDetail(rid);
  }, [item, close, openDetail]);

  useKeyScope('viewer', isOpen, (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    switch (e.key) {
      case 'Escape':
        e.preventDefault();
        close();
        break;
      case 'ArrowRight':
      case ' ':
        e.preventDefault();
        next();
        break;
      case 'ArrowLeft':
        e.preventDefault();
        prev();
        break;
      case 'Home':
        e.preventDefault();
        goTo(0);
        break;
      case 'End':
        e.preventDefault();
        goTo(items.length - 1);
        break;
      case 'z':
      case 'Z':
        e.preventDefault();
        toggleZoom();
        break;
      case 'a':
      case 'A':
      case '1':
        e.preventDefault();
        handleToggleReview('approved');
        break;
      case 'x':
      case 'X':
      case '2':
        e.preventDefault();
        handleToggleReview('rejected');
        break;
      case 'c':
      case 'C':
        if (item?.absPath) {
          e.preventDefault();
          void copyToClipboard(item.absPath, '已复制路径');
        }
        break;
      case 'd':
      case 'D':
        if (item?.runId) {
          e.preventDefault();
          handleOpenRunDetail();
        }
        break;
      case 'b':
      case 'B':
        e.preventDefault();
        cycleBg();
        break;
      default:
        break;
    }
  });

  useEffect(() => {
    if (!isOpen || items.length <= 1) return;
    const offsets = [-1, 1, 2];
    for (const offset of offsets) {
      const targetIdx = (((index + offset) % items.length) + items.length) % items.length;
      const src = items[targetIdx]?.src;
      if (src) {
        const preloader = new Image();
        preloader.src = src;
      }
    }
  }, [isOpen, items, index]);

  useEffect(() => {
    if (!isOpen || !filmstripOpen) return;
    activeThumbRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [isOpen, filmstripOpen, index]);

  if (!isOpen || !item) return null;

  const isApproved = item.reviewStatus === 'approved';
  const isRejected = item.reviewStatus === 'rejected';

  return (
    <div
      className="fixed inset-0 z-[85] flex flex-col bg-[#06080d]/95 text-[var(--text)] backdrop-blur-lg"
      role="dialog"
      aria-modal="true"
      aria-label={item.title}
    >
      <header className="flex flex-none flex-wrap items-center justify-between gap-2 border-b border-white/10 bg-[#0b0e16]/90 px-4 py-2.5">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex-none rounded-md bg-white/8 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-200">
            {index + 1} / {items.length}
          </span>
          {item.mode && <ModeBadge mode={item.mode} />}
          <span className="truncate text-sm font-semibold text-white" title={item.title}>
            {item.title}
          </span>
          {item.runId && item.runTitle && (
            <button
              type="button"
              onClick={handleOpenRunDetail}
              title="打开所属 Run 详情 (D)"
              className="max-w-[200px] cursor-pointer truncate rounded-md border border-white/10 bg-white/5 px-2 py-0.5 text-xs text-slate-300 transition hover:border-indigo-400/50 hover:text-white"
            >
              {item.runTitle}
            </button>
          )}
          {item.width && item.height ? (
            <span className="flex-none text-xs tabular-nums text-[var(--muted)]">
              {item.width}×{item.height}
            </span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <BgSwatchPicker value={effectiveBg} onChange={setBgMode} />

          {canReview && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleToggleReview('approved')}
                title="标记通过 (A / 1)"
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  isApproved
                    ? 'border-emerald-400/60 bg-emerald-500/25 text-emerald-200'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:border-emerald-400/45 hover:text-emerald-200'
                }`}
              >
                <Check className="h-3.5 w-3.5" />
                <span>通过</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleReview('rejected')}
                title="标记驳回 (X / 2)"
                className={`inline-flex cursor-pointer items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                  isRejected
                    ? 'border-red-400/60 bg-red-500/25 text-red-200'
                    : 'border-white/15 bg-white/5 text-slate-300 hover:border-red-400/45 hover:text-red-200'
                }`}
              >
                <X className="h-3.5 w-3.5" />
                <span>驳回</span>
              </button>
            </div>
          )}

          <Button
            variant="ghost"
            onClick={toggleZoom}
            title="切换缩放 (Z)"
            className="px-2.5 py-1 text-xs"
          >
            {zoomed ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span>{zoomed ? '适应' : '1:1'}</span>
          </Button>

          {item.absPath && (
            <Button
              variant="ghost"
              onClick={() => void copyToClipboard(item.absPath!, '已复制路径')}
              title="复制绝对路径 (C)"
              className="px-2.5 py-1 text-xs"
            >
              <Copy className="h-3.5 w-3.5" />
              <span>路径</span>
            </Button>
          )}

          {item.runId && (
            <Button
              variant="ghost"
              onClick={handleOpenRunDetail}
              title="查看 Run 详情 (D)"
              className="px-2.5 py-1 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span>Run 详情</span>
            </Button>
          )}

          <LinkButton
            variant="ghost"
            href={item.src}
            download
            title="下载原图"
            className="px-2.5 py-1 text-xs"
          >
            <Download className="h-3.5 w-3.5" />
          </LinkButton>

          <Button
            variant={filmstripOpen ? 'primary' : 'ghost'}
            onClick={toggleFilmstrip}
            title="显示/隐藏胶片条"
            className="px-2.5 py-1 text-xs"
          >
            <Film className="h-3.5 w-3.5" />
            <span>胶片</span>
          </Button>

          <Button
            variant="ghost"
            onClick={close}
            title="关闭 (Esc)"
            className="px-2 py-1 text-xs"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      <div
        onClick={close}
        className={`relative flex min-h-0 flex-1 items-center justify-center p-4 ${
          zoomed ? 'overflow-auto' : 'overflow-hidden'
        }`}
      >
        {items.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              prev();
            }}
            title="上一张 (←)"
            className="fixed top-1/2 left-4 z-10 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#0e1018]/80 text-slate-200 shadow-lg backdrop-blur-md transition hover:border-indigo-400/60 hover:bg-[#1a1f2e] hover:text-white"
          >
            <ChevronLeft className="h-5 w-5" />
          </button>
        )}

        <div
          onClick={(e) => e.stopPropagation()}
          className={`flex items-center justify-center rounded-xl border border-white/10 shadow-[0_20px_60px_rgba(0,0,0,0.6)] ${effectiveBg} ${
            zoomed ? 'm-auto p-3' : 'max-h-full max-w-full overflow-hidden p-2'
          }`}
        >
          <img
            src={item.src}
            alt={item.title}
            onClick={(e) => {
              e.stopPropagation();
              toggleZoom();
            }}
            className={`block select-none ${
              zoomed
                ? 'max-h-none max-w-none cursor-zoom-out'
                : 'max-h-[calc(100vh-220px)] max-w-[calc(100vw-120px)] cursor-zoom-in object-contain'
            }`}
          />
        </div>

        {items.length > 1 && (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              next();
            }}
            title="下一张 (→ / Space)"
            className="fixed top-1/2 right-4 z-10 flex h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-white/15 bg-[#0e1018]/80 text-slate-200 shadow-lg backdrop-blur-md transition hover:border-indigo-400/60 hover:bg-[#1a1f2e] hover:text-white"
          >
            <ChevronRight className="h-5 w-5" />
          </button>
        )}
      </div>

      <footer className="flex-none border-t border-white/10 bg-[#0b0e16]/90">
        {filmstripOpen && (
          <div className="flex items-center gap-1.5 overflow-x-auto px-4 py-2.5">
            {items.map((slide, idx) => {
              const isActive = idx === index;
              const prevSlide = idx > 0 ? items[idx - 1] : null;
              const showDivider = Boolean(
                prevSlide?.runId && slide.runId && prevSlide.runId !== slide.runId,
              );
              return (
                <div key={`${slide.runId ?? 's'}-${slide.artifactId ?? idx}-${idx}`} className="flex flex-none items-center gap-1.5">
                  {showDivider && <div className="mx-1 h-9 w-px flex-none bg-white/15" />}
                  <button
                    ref={isActive ? activeThumbRef : null}
                    type="button"
                    onClick={() => goTo(idx)}
                    title={slide.title}
                    className={`relative flex h-14 w-14 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition ${
                      slide.isTransparent ? 'bg-checker' : 'bg-[#121622]'
                    } ${
                      isActive
                        ? 'border-[var(--accent)] ring-2 ring-indigo-500/45'
                        : 'border-white/10 opacity-70 hover:border-white/30 hover:opacity-100'
                    }`}
                  >
                    <img
                      src={slide.thumbSrc || slide.src}
                      alt={slide.title}
                      loading="lazy"
                      className="max-h-full max-w-full object-contain"
                    />
                    {slide.reviewStatus === 'approved' && (
                      <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--success)] ring-1 ring-black/60" />
                    )}
                    {slide.reviewStatus === 'rejected' && (
                      <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--danger)] ring-1 ring-black/60" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-white/5 px-4 py-1.5 text-[11px] text-[var(--muted)]">
          <span>← / → / Space 切换</span>
          <span>Home / End 首尾</span>
          <span>Z 缩放</span>
          <span>A / 1 通过</span>
          <span>X / 2 驳回</span>
          <span>B 底色</span>
          <span>C 复制路径</span>
          <span>D Run 详情</span>
          <span>Esc 关闭</span>
        </div>
      </footer>
    </div>
  );
}
