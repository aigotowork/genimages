import { ModeBadge } from '@/entities/artifact/ModeBadge';
import { ArtifactAnnotationPanel } from '@/features/annotations/ArtifactAnnotationPanel';
import { useCanvasStore } from '@/features/canvas-studio/canvasStore';
import { ArtifactRoleMenu } from '@/features/design-system/ArtifactRoleMenu';
import { resolveEffectiveBg, useViewerStore } from '@/features/gallery-viewer/viewerStore';
import { ArtifactReviewPanel } from '@/features/reviews/ArtifactReviewPanel';
import { copyToClipboard } from '@/shared/api/client';
import { usePatchArtifactMutation, useRunDetailQuery } from '@/shared/api/queries';
import type { ReviewStatus, ViewerSlide } from '@/shared/api/types';
import { useMediaStageGestures } from '@/shared/gestures/useMediaStageGestures';
import { useKeyScope } from '@/shared/hooks/useKeyScope';
import { useToastStore } from '@/shared/store/toastStore';
import { useUiStore } from '@/shared/store/uiStore';
import { BgSwatchPicker } from '@/shared/ui/BgSwatchPicker';
import { Button, LinkButton } from '@/shared/ui/Button';
import { ModalShell } from '@/shared/ui/ModalShell';
import { SmartImage, isImageCached, markImageLoaded } from '@/shared/ui/SmartImage';
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Film,
  Loader2,
  Maximize2,
  MessageSquare,
  Minimize2,
  Minus,
  Palette,
  Plus,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { type ReactNode, type RefObject, useCallback, useEffect, useRef, useState } from 'react';

const IMG_FIT_CLASS =
  'block select-none object-contain max-h-[calc(100dvh-156px)] max-w-full sm:max-h-[calc(100dvh-216px)]';

export function GalleryViewer() {
  const isOpen = useViewerStore((s) => s.isOpen);
  const items = useViewerStore((s) => s.items);
  const index = useViewerStore((s) => s.index);
  const zoomed = useViewerStore((s) => s.zoomed);
  const bgMode = useViewerStore((s) => s.bgMode);
  const filmstripOpen = useViewerStore((s) => s.filmstripOpen);
  const context = useViewerStore((s) => s.context);
  const close = useViewerStore((s) => s.close);
  const suspend = useViewerStore((s) => s.suspend);
  const goTo = useViewerStore((s) => s.goTo);
  const next = useViewerStore((s) => s.next);
  const prev = useViewerStore((s) => s.prev);
  const setZoomed = useViewerStore((s) => s.setZoomed);
  const setBgMode = useViewerStore((s) => s.setBgMode);
  const cycleBg = useViewerStore((s) => s.cycleBg);
  const toggleFilmstrip = useViewerStore((s) => s.toggleFilmstrip);
  const updateItemReview = useViewerStore((s) => s.updateItemReview);

  const openDetail = useUiStore((s) => s.openDetail);
  const showToast = useToastStore((s) => s.showToast);
  const patchArtifact = usePatchArtifactMutation();

  const selectedIds = useCanvasStore((s) => s.selectedIds);
  const subRefs = useCanvasStore((s) => s.subRefs);
  const toggleSelectId = useCanvasStore((s) => s.toggleSelectId);
  const toggleSubRef = useCanvasStore((s) => s.toggleSubRef);

  const activeThumbRef = useRef<HTMLButtonElement | null>(null);
  const stageRef = useRef<HTMLDivElement | null>(null);
  const trackRef = useRef<HTMLDivElement | null>(null);
  const activeFrameRef = useRef<HTMLDivElement | null>(null);
  const activeImgRef = useRef<HTMLImageElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);

  const [zoomScale, setZoomScale] = useState(1);
  const [zoomHudVisible, setZoomHudVisible] = useState(false);
  const [pixelOverride, setPixelOverride] = useState<boolean | null>(null);
  const [chromeVisible, setChromeVisible] = useState(true);
  const [drawerTab, setDrawerTab] = useState<'annotation' | 'review' | null>(null);
  const zoomHudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const item = items[index];
  const { data: runDetail, isLoading: runDetailLoading } = useRunDetailQuery(
    isOpen && drawerTab !== null && item?.runId ? item.runId : null,
  );
  const activeArtifact =
    runDetail?.artifacts.find((a) => a.id === item?.artifactId) ?? runDetail?.artifacts[0] ?? null;
  const hasMultiple = items.length > 1;
  const prevItem: ViewerSlide | undefined = hasMultiple
    ? items[(index - 1 + items.length) % items.length]
    : undefined;
  const nextItem: ViewerSlide | undefined = hasMultiple ? items[(index + 1) % items.length] : undefined;

  const effectiveBg = resolveEffectiveBg(bgMode, item);
  const prevBg = resolveEffectiveBg(bgMode, prevItem);
  const nextBg = resolveEffectiveBg(bgMode, nextItem);
  const canReview = Boolean(item?.runId && item?.artifactId);

  const isCanvasContext = context?.source === 'canvas' || context?.source === 'pack';
  const canToggleRef = Boolean(isCanvasContext && item?.nodeId && item?.runId);
  const isInRef = Boolean(
    canToggleRef &&
      item?.nodeId &&
      (context?.source === 'pack' ? Boolean(subRefs[item.nodeId]) : selectedIds.includes(item.nodeId)),
  );

  // Run-local position so the viewer and the detail panel share one visible position cue.
  const runIndices = item?.runId
    ? items.map((it, i) => (it.runId === item.runId ? i : -1)).filter((i) => i >= 0)
    : [];
  const runPosition = runIndices.indexOf(index) + 1;
  const runTotal = runIndices.length;

  const prevScaleRef = useRef(1);
  const handleScaleChange = useCallback(
    (scale: number) => {
      const changed = Math.abs(scale - prevScaleRef.current) >= 0.02;
      prevScaleRef.current = scale;
      setZoomScale(scale);
      setZoomed(scale > 1.02);
      if (changed) {
        setZoomHudVisible(true);
        if (zoomHudTimerRef.current !== null) clearTimeout(zoomHudTimerRef.current);
        zoomHudTimerRef.current = setTimeout(() => {
          zoomHudTimerRef.current = null;
          setZoomHudVisible(false);
        }, 850);
      }
    },
    [setZoomed],
  );

  const handleSingleTap = useCallback((pointerType: string) => {
    if (pointerType === 'mouse') return;
    setChromeVisible((v) => !v);
  }, []);

  const itemKey = `${index}:${item?.src ?? ''}`;

  const gestures = useMediaStageGestures({
    stageRef,
    trackRef,
    activeFrameRef,
    activeImgRef,
    backdropRef,
    canPrev: hasMultiple,
    canNext: hasMultiple,
    itemKey,
    enabled: isOpen && Boolean(item),
    onNext: next,
    onPrev: prev,
    onClose: close,
    onSingleTap: handleSingleTap,
    onScaleChange: handleScaleChange,
  });

  useEffect(() => {
    if (isOpen) {
      setChromeVisible(true);
    } else {
      setDrawerTab(null);
      setZoomHudVisible(false);
      setPixelOverride(null);
      prevScaleRef.current = 1;
    }
  }, [isOpen]);

  useEffect(() => {
    void itemKey;
    setPixelOverride(null);
    setZoomHudVisible(false);
    prevScaleRef.current = 1;
  }, [itemKey]);

  useEffect(() => {
    return () => {
      if (zoomHudTimerRef.current !== null) clearTimeout(zoomHudTimerRef.current);
    };
  }, []);

  const handleToggleCanvasRef = useCallback(() => {
    if (!canToggleRef || !item?.nodeId || !item.runId) return;
    if (context?.source === 'pack') {
      const wasIn = Boolean(subRefs[item.nodeId]);
      toggleSubRef({
        node_id: item.nodeId,
        run_id: item.runId,
        artifact_id: item.artifactId || '',
        path: item.relPath || '',
        version: item.version || '',
        title: item.title,
        group: item.group || context?.group || '',
      });
      showToast(wasIn ? '已移出画布参考' : '已加入画布参考');
    } else {
      const wasIn = selectedIds.includes(item.nodeId);
      toggleSelectId(item.nodeId);
      showToast(wasIn ? '已移出画布参考' : '已加入画布参考');
    }
  }, [canToggleRef, item, context, subRefs, selectedIds, toggleSubRef, toggleSelectId, showToast]);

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
    if (useUiStore.getState().detailRunId === rid) {
      close();
      return;
    }
    suspend();
    openDetail(rid, { returnToViewer: true });
  }, [item, suspend, openDetail, close]);

  useKeyScope('viewer', isOpen, (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const target = e.target as HTMLElement | null;
    if (
      target &&
      (target.tagName === 'INPUT' ||
        target.tagName === 'TEXTAREA' ||
        target.tagName === 'SELECT' ||
        target.isContentEditable)
    ) {
      return;
    }
    switch (e.key) {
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
        gestures.toggleZoom();
        break;
      case '+':
      case '=':
        e.preventDefault();
        gestures.zoomBy(1.3);
        break;
      case '-':
      case '_':
        e.preventDefault();
        gestures.zoomBy(0.77);
        break;
      case '0':
        e.preventDefault();
        gestures.resetTransform(true);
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
      case 'r':
      case 'R':
        if (canToggleRef) {
          e.preventDefault();
          handleToggleCanvasRef();
        }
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
      if (src && !isImageCached(src)) {
        const preloader = new Image();
        preloader.decoding = 'async';
        preloader.onload = () => markImageLoaded(src);
        preloader.src = src;
      }
    }
  }, [isOpen, items, index]);

  useEffect(() => {
    if (!isOpen || !filmstripOpen || index < 0) return;
    activeThumbRef.current?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  }, [isOpen, filmstripOpen, index]);

  if (!isOpen || !item) return null;

  const isApproved = item.reviewStatus === 'approved';
  const isRejected = item.reviewStatus === 'rejected';
  const isZoomed = zoomed || zoomScale > 1.02;
  const isSpriteLike = item.mode === 'spirits-assets' || item.mode === 'spirits-gif';
  const isPixelated = pixelOverride ?? (isSpriteLike && zoomScale >= 2);

  return (
    <ModalShell
      fullscreen
      fullscreenBgClass="bg-transparent"
      open={isOpen}
      title={item.title}
      scope="viewer"
      zIndexClass="z-[85]"
      onOpenChange={close}
    >
      <header
        inert={!chromeVisible}
        aria-hidden={!chromeVisible}
        className={`z-20 flex flex-none flex-nowrap items-center justify-between gap-1.5 border-b border-[var(--border)] bg-[var(--panel)]/92 px-2.5 pt-[max(0.5rem,env(safe-area-inset-top))] pb-2 backdrop-blur-md transition-opacity duration-150 sm:gap-2 sm:px-4 sm:py-2.5 ${
          chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <span className="flex-none rounded-lg bg-[var(--panel-3)] px-2 py-1 text-[12px] font-semibold tabular-nums text-[var(--text-2)]">
            {index + 1} / {items.length}
          </span>
          {item.mode && (
            <span className="hidden flex-none sm:inline-flex">
              <ModeBadge mode={item.mode} />
            </span>
          )}
          <span
            className="min-w-0 flex-1 truncate text-[13.5px] font-semibold text-[var(--text)] max-sm:hidden"
            title={item.title}
          >
            {item.title}
          </span>
          {item.runId && item.runTitle && (
            <button
              type="button"
              onClick={handleOpenRunDetail}
              title="打开所属 Run 详情 (D)"
              className="hidden max-w-[180px] flex-none cursor-pointer truncate rounded-lg border border-[var(--border)] bg-[var(--panel)] px-2 py-1 text-[12px] text-[var(--text-2)] transition-colors hover:border-[var(--accent-border)] hover:text-[var(--accent)] lg:inline-block"
            >
              {item.runTitle}
            </button>
          )}
          {runTotal > 1 && (
            <span
              className="hidden flex-none rounded-lg bg-[var(--panel-3)] px-2 py-1 text-[11px] tabular-nums text-[var(--muted)] md:inline"
              title="当前素材在所属 Run 内的位置"
            >
              包内 {runPosition} / {runTotal}
            </span>
          )}
          {item.width && item.height ? (
            <span className="hidden flex-none text-[12px] tabular-nums text-[var(--muted)] xl:inline">
              {item.width}×{item.height}
            </span>
          ) : null}
        </div>

        <div className="flex flex-none items-center gap-1 sm:gap-1.5">
          <span className="hidden md:inline-flex">
            <BgSwatchPicker value={effectiveBg} onChange={setBgMode} />
          </span>
          <Button
            variant="ghost"
            onClick={cycleBg}
            title="切换底色 (B)"
            aria-label="切换底色"
            className="h-8 px-2 py-1 text-xs md:hidden"
          >
            <Palette className="h-3.5 w-3.5" />
          </Button>

          {canToggleRef && (
            <button
              type="button"
              onClick={handleToggleCanvasRef}
              title={isInRef ? '移出画布参考 (R)' : '加入画布参考 (R)'}
              aria-label={isInRef ? '移出画布参考' : '加入画布参考'}
              className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[10px] border px-2 text-xs font-medium whitespace-nowrap transition-colors ${
                isInRef
                  ? 'border-[var(--tone-emerald-border)] bg-[var(--tone-emerald-bg)] text-[var(--tone-emerald-text)] hover:brightness-110'
                  : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--border-strong)] hover:text-[var(--text)]'
              }`}
            >
              {isInRef ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              <span className="hidden sm:inline">{isInRef ? '参考中' : '参考'}</span>
            </button>
          )}

          {canReview && (
            <div className="inline-flex items-center gap-1">
              <button
                type="button"
                onClick={() => handleToggleReview('approved')}
                title="标记通过 (A / 1)"
                aria-label="标记通过"
                aria-pressed={isApproved}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[10px] border px-2 text-xs font-medium transition-colors ${
                  isApproved
                    ? 'border-[var(--success-border)] bg-[var(--success-soft)] text-[var(--success)] hover:brightness-110'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--success-border)] hover:text-[var(--success)]'
                }`}
              >
                <Check className="h-3.5 w-3.5" strokeWidth={2.4} />
                <span className="hidden md:inline">通过</span>
              </button>
              <button
                type="button"
                onClick={() => handleToggleReview('rejected')}
                title="标记驳回 (X / 2)"
                aria-label="标记驳回"
                aria-pressed={isRejected}
                className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-[10px] border px-2 text-xs font-medium transition-colors ${
                  isRejected
                    ? 'border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:brightness-110'
                    : 'border-[var(--border)] bg-[var(--panel)] text-[var(--text-2)] hover:border-[var(--danger-border)] hover:text-[var(--danger)]'
                }`}
              >
                <X className="h-3.5 w-3.5" strokeWidth={2.4} />
                <span className="hidden md:inline">驳回</span>
              </button>
            </div>
          )}

          {canReview && item.runId && item.artifactId && (
            <ArtifactRoleMenu
              runId={item.runId}
              artifactId={item.artifactId}
              path={item.relPath}
              label={item.title}
              group={item.group || context?.group}
              width={item.width}
              height={item.height}
            />
          )}

          <Button
            variant={isZoomed ? 'mini-accent' : 'ghost'}
            onClick={() => gestures.toggleZoom()}
            title="切换缩放 (Z) / 0 重置"
            aria-label="切换缩放"
            className="h-8 px-2 py-1 text-xs tabular-nums"
          >
            {isZoomed ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            <span className={isZoomed ? 'inline' : 'hidden lg:inline'}>
              {isZoomed ? `${zoomScale.toFixed(1)}×` : '缩放'}
            </span>
          </Button>

          {item.absPath && (
            <span className="hidden sm:inline-flex">
              <Button
                variant="ghost"
                onClick={() => item.absPath && void copyToClipboard(item.absPath, '已复制路径')}
                title="复制绝对路径 (C)"
                aria-label="复制绝对路径"
                className="h-8 px-2 py-1 text-xs"
              >
                <Copy className="h-3.5 w-3.5" />
                <span className="hidden 2xl:inline">路径</span>
              </Button>
            </span>
          )}

          {item.runId && (
            <Button
              variant={drawerTab === 'review' ? 'mini-accent' : 'ghost'}
              onClick={() => setDrawerTab((prev) => (prev === 'review' ? null : 'review'))}
              title="评审打分、定点批注与一键复制给 Agent"
              aria-label="评审反馈"
              aria-expanded={drawerTab === 'review'}
              className="h-8 px-2 py-1 text-xs"
            >
              <MessageSquare className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">评审</span>
            </Button>
          )}

          {item.runId && (
            <Button
              variant={drawerTab === 'annotation' ? 'mini-accent' : 'ghost'}
              onClick={() => setDrawerTab((prev) => (prev === 'annotation' ? null : 'annotation'))}
              title="查看/编辑成图视觉解读与标签"
              aria-label="标签与解读"
              aria-expanded={drawerTab === 'annotation'}
              className="h-8 px-2 py-1 text-xs"
            >
              <Tag className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">标签/解读</span>
            </Button>
          )}

          {item.runId && (
            <Button
              variant="ghost"
              onClick={handleOpenRunDetail}
              title="查看 Run 详情 (D)"
              aria-label="查看 Run 详情"
              className="h-8 px-2 py-1 text-xs"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              <span className="hidden lg:inline">Run 详情</span>
            </Button>
          )}

          <span className="hidden sm:inline-flex">
            <LinkButton
              variant="ghost"
              href={item.src}
              download
              title="下载原图"
              aria-label="下载原图"
              className="h-8 px-2 py-1 text-xs"
            >
              <Download className="h-3.5 w-3.5" />
            </LinkButton>
          </span>

          {hasMultiple && (
            <Button
              variant={filmstripOpen ? 'mini-accent' : 'ghost'}
              onClick={toggleFilmstrip}
              title="显示/隐藏胶片条"
              aria-label="显示/隐藏胶片条"
              className="h-8 px-2 py-1 text-xs"
            >
              <Film className="h-3.5 w-3.5" />
              <span className="hidden 2xl:inline">胶片</span>
            </Button>
          )}

          <Button
            variant="ghost"
            onClick={close}
            title="关闭 (Esc)"
            aria-label="关闭看图器"
            className="h-8 flex-none px-2 py-1 text-xs"
          >
            <X className="h-4 w-4" />
          </Button>
        </div>
      </header>

      {/* Main body: gesture-driven media stage + side-by-side drawer on lg+ (overlay on <lg) */}
      <div className="relative flex min-h-0 flex-1 overflow-hidden">
        <div
          ref={stageRef}
          data-viewer-stage
          onPointerDown={gestures.onPointerDown}
          onPointerMove={gestures.onPointerMove}
          onPointerUp={gestures.onPointerUp}
          onPointerCancel={gestures.onPointerCancel}
          className={`relative flex min-h-0 min-w-0 flex-1 touch-none overscroll-none select-none items-center justify-center overflow-hidden ${
            isZoomed ? 'cursor-grab active:cursor-grabbing' : 'cursor-zoom-in'
          }`}
        >
          {/* Stage backdrop layer (fades on pull-down dismiss) */}
          <div ref={backdropRef} className="pointer-events-none absolute inset-0 bg-[var(--bg-soft)]" />

          {/* 3-slot horizontal swipe track */}
          <div
            ref={trackRef}
            className="relative flex h-full w-full items-center justify-center will-change-transform"
          >
            {/* Previous slide peek */}
            {prevItem && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex -translate-x-full items-center justify-center p-3 sm:p-4"
              >
                <div
                  className={`flex items-center justify-center rounded-2xl border border-black/5 p-2 shadow-[0_24px_70px_-28px_rgba(28,25,23,0.45)] sm:p-2.5 ${prevBg}`}
                >
                  <img
                    src={isImageCached(prevItem.src) ? prevItem.src : prevItem.thumbSrc || prevItem.src}
                    alt=""
                    decoding="async"
                    draggable={false}
                    className={IMG_FIT_CLASS}
                  />
                </div>
              </div>
            )}

            {/* Active slide */}
            <div className="relative flex h-full w-full items-center justify-center p-3 sm:p-4">
              <div
                ref={activeFrameRef}
                className={`relative flex items-center justify-center overflow-hidden rounded-2xl border border-black/5 p-2 shadow-[0_24px_70px_-28px_rgba(28,25,23,0.45)] will-change-transform sm:p-2.5 ${effectiveBg}`}
              >
                <ProgressiveStageImage
                  key={item.src}
                  src={item.src}
                  thumbSrc={item.thumbSrc}
                  alt={item.title}
                  pixelated={isPixelated}
                  imgRef={activeImgRef}
                />
              </div>
            </div>

            {/* Next slide peek */}
            {nextItem && (
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 flex translate-x-full items-center justify-center p-3 sm:p-4"
              >
                <div
                  className={`flex items-center justify-center rounded-2xl border border-black/5 p-2 shadow-[0_24px_70px_-28px_rgba(28,25,23,0.45)] sm:p-2.5 ${nextBg}`}
                >
                  <img
                    src={isImageCached(nextItem.src) ? nextItem.src : nextItem.thumbSrc || nextItem.src}
                    alt=""
                    decoding="async"
                    draggable={false}
                    className={IMG_FIT_CLASS}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Desktop side navigation arrows (hidden on touch/narrow viewports where swipe is primary) */}
          {hasMultiple && (
            <button
              type="button"
              data-stage-control
              inert={!chromeVisible}
              aria-hidden={!chromeVisible}
              onClick={(e) => {
                e.stopPropagation();
                prev();
              }}
              title="上一张 (←)"
              aria-label="上一张"
              className={`absolute top-1/2 left-4 z-10 hidden h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--panel)]/92 text-[var(--text-2)] shadow-[var(--shadow-md)] backdrop-blur-sm transition-all hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:flex ${
                chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <ChevronLeft className="h-5 w-5" />
            </button>
          )}

          {hasMultiple && (
            <button
              type="button"
              data-stage-control
              inert={!chromeVisible}
              aria-hidden={!chromeVisible}
              onClick={(e) => {
                e.stopPropagation();
                next();
              }}
              title="下一张 (→ / Space)"
              aria-label="下一张"
              className={`absolute top-1/2 right-4 z-10 hidden h-11 w-11 -translate-y-1/2 cursor-pointer items-center justify-center rounded-full border border-[var(--border)] bg-[var(--panel)]/92 text-[var(--text-2)] shadow-[var(--shadow-md)] backdrop-blur-sm transition-all hover:border-[var(--border-strong)] hover:text-[var(--text)] sm:flex ${
                chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
              }`}
            >
              <ChevronRight className="h-5 w-5" />
            </button>
          )}

          {/* Transient zoom scale HUD pill during pinch / wheel / drag-zoom */}
          <div
            aria-live="polite"
            className={`pointer-events-none absolute top-4 left-1/2 z-20 -translate-x-1/2 rounded-full border border-[var(--border)] bg-[var(--panel)]/92 px-3 py-1 text-[12px] font-semibold tabular-nums text-[var(--text)] shadow-[var(--shadow-md)] backdrop-blur-md transition-opacity duration-150 ${
              zoomHudVisible ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {Math.round(zoomScale * 100)}%
          </div>

          {/* Floating bottom zoom bar + mobile caption */}
          <div
            className={`pointer-events-none absolute inset-x-3 bottom-3 z-20 flex flex-col items-center gap-1.5 transition-opacity duration-150 ${
              chromeVisible || isZoomed ? 'opacity-100' : 'opacity-0'
            }`}
          >
            {chromeVisible && !isZoomed && (
              <span className="max-w-full truncate rounded-full border border-[var(--border)] bg-[var(--panel)]/88 px-3 py-1 text-[11.5px] font-medium text-[var(--text-2)] shadow-[var(--shadow-sm)] backdrop-blur-sm sm:hidden">
                {item.runTitle || item.title}
              </span>
            )}
            <div
              data-stage-control
              onPointerDown={(e) => e.stopPropagation()}
              className={`inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-[var(--panel)]/92 p-1 shadow-[var(--shadow-md)] backdrop-blur-md ${
                chromeVisible || isZoomed ? 'pointer-events-auto' : 'pointer-events-none'
              }`}
            >
              <button
                type="button"
                onClick={() => gestures.zoomBy(0.74)}
                disabled={!isZoomed}
                title="缩小 (-)"
                aria-label="缩小"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)] disabled:cursor-not-allowed disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => (isZoomed ? gestures.resetTransform(true) : gestures.zoomToNative())}
                title={isZoomed ? '恢复适应屏幕 (0)' : '查看 1:1 原图细节'}
                aria-label={isZoomed ? '恢复适应屏幕' : '查看 1:1 原图细节'}
                className="flex h-8 min-w-[54px] cursor-pointer items-center justify-center rounded-full px-2 text-[12px] font-semibold tabular-nums text-[var(--text)] transition-colors hover:bg-[var(--panel-3)]"
              >
                {isZoomed ? `${zoomScale.toFixed(1)}×` : '100%'}
              </button>
              <button
                type="button"
                onClick={() => gestures.zoomBy(1.38)}
                title="放大 (+)"
                aria-label="放大"
                className="flex h-8 w-8 cursor-pointer items-center justify-center rounded-full text-[var(--text-2)] transition-colors hover:bg-[var(--panel-3)] hover:text-[var(--text)]"
              >
                <Plus className="h-3.5 w-3.5" />
              </button>
              {isZoomed && (
                <>
                  <span className="mx-0.5 h-4 w-px bg-[var(--border)]" />
                  <button
                    type="button"
                    onClick={() => setPixelOverride((prev) => !(prev ?? isPixelated))}
                    title="切换像素锐利采样"
                    aria-label="切换像素锐利采样"
                    aria-pressed={isPixelated}
                    className={`inline-flex h-8 cursor-pointer items-center gap-1 rounded-full px-2.5 text-[11px] font-medium transition-colors ${
                      isPixelated
                        ? 'bg-[var(--accent-soft)] text-[var(--accent)]'
                        : 'text-[var(--text-2)] hover:bg-[var(--panel-3)] hover:text-[var(--text)]'
                    }`}
                  >
                    <Sparkles className="h-3 w-3" />
                    <span>锐利</span>
                  </button>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Right annotation & review drawer: reflows beside stage on lg+, overlays on smaller screens */}
        {drawerTab !== null && item.runId && (
          <aside
            aria-label={drawerTab === 'review' ? '评审反馈抽屉' : '成图视觉解读抽屉'}
            data-stage-control
            onPointerDown={(e) => e.stopPropagation()}
            onWheel={(e) => e.stopPropagation()}
            className="absolute inset-y-0 right-0 z-30 flex w-[min(410px,92vw)] flex-none cursor-auto flex-col border-l border-[var(--border)] bg-[var(--panel)]/96 select-text shadow-[var(--shadow-lg)] backdrop-blur-md lg:static lg:z-auto lg:w-[400px] lg:shadow-none"
          >
            <div className="flex flex-none items-center justify-between gap-2 border-b border-[var(--border)] px-3.5 py-2">
              <div
                role="tablist"
                aria-label="抽屉面板切换"
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--border)] bg-[var(--panel-2)] p-0.5"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'annotation'}
                  onClick={() => setDrawerTab('annotation')}
                  className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
                    drawerTab === 'annotation'
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <Tag className="h-3 w-3" />
                  视觉解读
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'review'}
                  onClick={() => setDrawerTab('review')}
                  className={`inline-flex min-h-7 cursor-pointer items-center gap-1 rounded-md px-2.5 text-[11.5px] font-medium transition-colors ${
                    drawerTab === 'review'
                      ? 'bg-[var(--panel)] text-[var(--text)] shadow-[var(--shadow-sm)]'
                      : 'text-[var(--muted)] hover:text-[var(--text)]'
                  }`}
                >
                  <MessageSquare className="h-3 w-3" />
                  评审反馈
                </button>
              </div>
              <Button
                variant="icon-ghost"
                onClick={() => setDrawerTab(null)}
                aria-label="关闭侧边抽屉"
                className="h-7 w-7"
              >
                <X className="h-3.5 w-3.5" />
              </Button>
            </div>
            <div className="flex-1 overflow-y-auto p-3">
              {runDetailLoading ? (
                <div className="py-10 text-center text-xs text-[var(--muted)]">加载产物详情中…</div>
              ) : activeArtifact ? (
                drawerTab === 'review' ? (
                  <ArtifactReviewPanel
                    key={activeArtifact.id}
                    runId={item.runId}
                    runTitle={runDetail?.title || item.runTitle}
                    group={runDetail?.group || item.group || context?.group}
                    artifact={activeArtifact}
                    compact
                  />
                ) : (
                  <ArtifactAnnotationPanel
                    key={activeArtifact.id}
                    runId={item.runId}
                    artifact={activeArtifact}
                    compact
                    onNavigateTag={() => {
                      setDrawerTab(null);
                      close();
                    }}
                  />
                )
              ) : (
                <div className="py-10 text-center text-xs text-[var(--muted)]">未找到对应产物记录</div>
              )}
            </div>
          </aside>
        )}
      </div>

      <footer
        inert={!chromeVisible}
        aria-hidden={!chromeVisible}
        className={`z-20 flex-none border-t border-[var(--border)] bg-[var(--panel)] pb-[env(safe-area-inset-bottom)] transition-opacity duration-150 ${
          chromeVisible ? 'opacity-100' : 'pointer-events-none opacity-0'
        }`}
      >
        {filmstripOpen && hasMultiple && (
          <div className="no-scrollbar flex touch-pan-x items-center gap-1.5 overflow-x-auto px-3 py-2 sm:px-4 sm:py-2.5">
            {items.map((slide, idx) => {
              const isActive = idx === index;
              const prevSlide = idx > 0 ? items[idx - 1] : null;
              const showDivider = Boolean(prevSlide?.runId && slide.runId && prevSlide.runId !== slide.runId);
              return (
                <div
                  key={`${slide.runId ?? 's'}-${slide.artifactId ?? idx}-${idx}`}
                  className="flex flex-none items-center gap-1.5"
                >
                  {showDivider && <div className="mx-1 h-8 w-px flex-none bg-[var(--border)] sm:h-9" />}
                  <button
                    ref={isActive ? activeThumbRef : null}
                    type="button"
                    onClick={() => goTo(idx)}
                    title={slide.title}
                    className={`relative flex h-11 w-11 flex-none cursor-pointer items-center justify-center overflow-hidden rounded-lg border transition sm:h-14 sm:w-14 ${
                      slide.isTransparent ? 'bg-checker' : 'bg-[var(--panel-3)]'
                    } ${
                      isActive
                        ? 'border-[var(--accent)] ring-2 ring-[var(--accent)]/25'
                        : 'border-[var(--border)] opacity-70 hover:border-[var(--border-strong)] hover:opacity-100'
                    }`}
                  >
                    <SmartImage
                      src={slide.thumbSrc || slide.src}
                      alt={slide.title}
                      draggable={false}
                      retryable={false}
                      className="max-h-full max-w-full object-contain"
                    />
                    {slide.reviewStatus === 'approved' && (
                      <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--success)] ring-1 ring-[var(--panel)]" />
                    )}
                    {slide.reviewStatus === 'rejected' && (
                      <span className="absolute top-1 right-1 h-2 w-2 rounded-full bg-[var(--danger)] ring-1 ring-[var(--panel)]" />
                    )}
                  </button>
                </div>
              );
            })}
          </div>
        )}
        <div className="hidden flex-wrap items-center justify-center gap-x-3.5 gap-y-1 border-t border-[var(--border)] px-4 py-2 text-[11px] text-[var(--muted)] sm:flex">
          <span>
            <Kbd>←</Kbd> <Kbd>→</Kbd> 切换
          </span>
          <span>
            <Kbd>Z</Kbd> / 滚轮 / 双击 缩放
          </span>
          <span>
            <Kbd>A</Kbd> 通过
          </span>
          <span>
            <Kbd>X</Kbd> 驳回
          </span>
          <span>
            <Kbd>B</Kbd> 底色
          </span>
          {canToggleRef && (
            <span>
              <Kbd>R</Kbd> 参考
            </span>
          )}
          <span>
            <Kbd>C</Kbd> 复制路径
          </span>
          <span>
            <Kbd>D</Kbd> Run 详情
          </span>
          <span>
            <Kbd>Esc</Kbd> 关闭
          </span>
        </div>
      </footer>
    </ModalShell>
  );
}

function ProgressiveStageImage({
  src,
  thumbSrc,
  alt,
  pixelated,
  imgRef,
}: {
  src: string;
  thumbSrc?: string;
  alt: string;
  pixelated?: boolean;
  imgRef: RefObject<HTMLImageElement | null>;
}) {
  const hasDistinctThumb = Boolean(thumbSrc && thumbSrc !== src);
  const [fullReady, setFullReady] = useState(() => isImageCached(src));
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  const effectiveSrc = retryCount > 0 ? `${src}${src.includes('?') ? '&' : '?'}r=${retryCount}` : src;

  useEffect(() => {
    if (isImageCached(effectiveSrc)) {
      setFullReady(true);
      setFailed(false);
      return;
    }
    let cancelled = false;
    const loader = new Image();
    loader.decoding = 'async';
    const finish = () => {
      if (cancelled) return;
      markImageLoaded(effectiveSrc);
      setFullReady(true);
      setFailed(false);
    };
    loader.onload = () => {
      if (typeof loader.decode === 'function') {
        void loader.decode().then(finish, finish);
      } else {
        finish();
      }
    };
    loader.onerror = () => {
      if (cancelled) return;
      setFailed(true);
    };
    loader.src = effectiveSrc;
    return () => {
      cancelled = true;
      loader.onload = null;
      loader.onerror = null;
    };
  }, [effectiveSrc]);

  const displaySrc = fullReady || !hasDistinctThumb ? effectiveSrc : thumbSrc;

  return (
    <>
      {!fullReady && !hasDistinctThumb && !failed && (
        <span
          aria-hidden="true"
          className="img-shimmer pointer-events-none absolute inset-2 rounded-xl bg-[var(--panel-3)]/80"
        />
      )}
      {failed && !hasDistinctThumb ? (
        <div className="flex min-h-[180px] min-w-[220px] flex-col items-center justify-center gap-2 text-xs text-[var(--muted)]">
          <span>原图加载失败</span>
          <Button
            variant="ghost"
            onClick={(e) => {
              e.stopPropagation();
              setFailed(false);
              setRetryCount((c) => c + 1);
            }}
            className="h-7 px-2.5 text-xs"
          >
            重试
          </Button>
        </div>
      ) : (
        <img
          ref={imgRef}
          src={displaySrc}
          alt={alt}
          decoding="async"
          draggable={false}
          onLoad={() => {
            if (displaySrc === effectiveSrc) {
              markImageLoaded(effectiveSrc);
              setFullReady(true);
            }
          }}
          className={`${IMG_FIT_CLASS} transition-[opacity,filter] duration-200 ${
            pixelated ? 'pixelated' : ''
          } ${fullReady ? 'opacity-100 blur-0' : hasDistinctThumb ? 'opacity-95 blur-[1px]' : 'opacity-0'}`}
        />
      )}
      {!fullReady && !failed && (
        <span
          aria-label="正在加载原图"
          className="pointer-events-none absolute right-3 bottom-3 inline-flex items-center gap-1.5 rounded-full border border-[var(--border)] bg-[var(--panel)]/88 px-2.5 py-1 text-[11px] font-medium text-[var(--text-2)] shadow-[var(--shadow-sm)] backdrop-blur-sm"
        >
          <Loader2 className="h-3 w-3 animate-spin text-[var(--accent)]" />
          <span>原图</span>
        </span>
      )}
    </>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-[var(--border)] bg-[var(--panel-3)] px-1.5 py-[1px] font-sans text-[10.5px] font-medium text-[var(--text-2)]">
      {children}
    </kbd>
  );
}
