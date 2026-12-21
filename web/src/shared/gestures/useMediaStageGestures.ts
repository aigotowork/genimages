import {
  type PointerEvent as ReactPointerEvent,
  type RefObject,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
} from 'react';
import {
  IDENTITY_TRANSFORM,
  type Point,
  type Size,
  type Transform2D,
  type ViewerBounds,
  clampViewerPan,
  computeAdaptiveViewerBounds,
  computeDismissProgress,
  computeDoubleTapDragTransform,
  computeDoubleTapTransform,
  computeNativeScale,
  computePinchTransform,
  resolveDismissAction,
  resolveSwipeAction,
  rubberBand,
  settleViewerTransform,
  zoomAtPoint,
} from './viewportTransform';

type GestureMode = 'idle' | 'pending' | 'pan' | 'swipe-x' | 'dismiss-y' | 'pinch' | 'double-tap-zoom';

interface ActivePointer {
  id: number;
  x: number;
  y: number;
  pointerType: string;
}

type PointerMap = Map<number, ActivePointer>;

export interface UseMediaStageGesturesOptions {
  stageRef: RefObject<HTMLDivElement | null>;
  trackRef: RefObject<HTMLDivElement | null>;
  activeFrameRef: RefObject<HTMLDivElement | null>;
  activeImgRef: RefObject<HTMLImageElement | null>;
  backdropRef?: RefObject<HTMLDivElement | null>;
  canPrev: boolean;
  canNext: boolean;
  itemKey: string;
  enabled: boolean;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  onSingleTap?: (pointerType: string) => void;
  onScaleChange?: (scale: number) => void;
}

export interface MediaStageController {
  resetTransform: (animate?: boolean) => void;
  toggleZoom: () => void;
  zoomBy: (factor: number) => void;
  zoomTo: (scale: number, animate?: boolean) => void;
  zoomToNative: () => void;
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerMove: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => void;
  onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => void;
}

const SETTLE_TRANSITION = 'transform 220ms cubic-bezier(0.2, 0.85, 0.25, 1)';
const SWIPE_COMMIT_MS = 220;
const DOUBLE_TAP_MS = 270;
const DOUBLE_TAP_DIST = 36;
const VELOCITY_STALE_MS = 80;

function getPairMetrics(a: ActivePointer, b: ActivePointer, rect: DOMRect): { mid: Point; dist: number } {
  return {
    mid: {
      x: (a.x + b.x) / 2 - rect.left,
      y: (a.y + b.y) / 2 - rect.top,
    },
    dist: Math.hypot(b.x - a.x, b.y - a.y),
  };
}

function normalizeWheelDeltaY(e: WheelEvent): number {
  if (e.deltaMode === 1) return e.deltaY * 16;
  if (e.deltaMode === 2) return e.deltaY * 400;
  return e.deltaY;
}

export function useMediaStageGestures({
  stageRef,
  trackRef,
  activeFrameRef,
  activeImgRef,
  backdropRef,
  canPrev,
  canNext,
  itemKey,
  enabled,
  onNext,
  onPrev,
  onClose,
  onSingleTap,
  onScaleChange,
}: UseMediaStageGesturesOptions): MediaStageController {
  const pointersRef = useRef<PointerMap>(new Map());
  const modeRef = useRef<GestureMode>('idle');
  const transformRef = useRef<Transform2D>(IDENTITY_TRANSFORM);
  const rafRef = useRef<number | null>(null);
  const commitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  // Start baselines for the active gesture
  const startPointRef = useRef<Point>({ x: 0, y: 0 });
  const startTransformRef = useRef<Transform2D>(IDENTITY_TRANSFORM);
  const lastSampleRef = useRef<{ x: number; y: number; t: number }>({ x: 0, y: 0, t: 0 });
  const velocityRef = useRef<{ vx: number; vy: number }>({ vx: 0, vy: 0 });
  const pinchStartRef = useRef<{ mid: Point; dist: number; transform: Transform2D }>({
    mid: { x: 0, y: 0 },
    dist: 1,
    transform: IDENTITY_TRANSFORM,
  });

  const swipeOffsetRef = useRef(0);
  const dismissOffsetRef = useRef(0);
  const lastReportedScaleRef = useRef(1);
  const doubleTapPendingRef = useRef<{ anchor: Point; startTransform: Transform2D } | null>(null);

  const clearSingleTapTimer = useCallback(() => {
    if (singleTapTimerRef.current !== null) {
      clearTimeout(singleTapTimerRef.current);
      singleTapTimerRef.current = null;
    }
  }, []);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (commitTimerRef.current !== null) {
      clearTimeout(commitTimerRef.current);
      commitTimerRef.current = null;
    }
    clearSingleTapTimer();
  }, [clearSingleTapTimer]);

  const getStageSize = useCallback((): Size => {
    const rect = stageRef.current?.getBoundingClientRect();
    return {
      width: rect?.width || window.innerWidth || 1,
      height: rect?.height || window.innerHeight || 1,
    };
  }, [stageRef]);

  const getContentSize = useCallback((): Size => {
    const frame = activeFrameRef.current;
    if (frame && frame.offsetWidth > 0 && frame.offsetHeight > 0) {
      return { width: frame.offsetWidth, height: frame.offsetHeight };
    }
    const img = activeImgRef.current;
    if (img && img.offsetWidth > 0 && img.offsetHeight > 0) {
      return { width: img.offsetWidth, height: img.offsetHeight };
    }
    return getStageSize();
  }, [activeFrameRef, activeImgRef, getStageSize]);

  const getNaturalSize = useCallback((): Size | undefined => {
    const img = activeImgRef.current;
    if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
      return { width: img.naturalWidth, height: img.naturalHeight };
    }
    return undefined;
  }, [activeImgRef]);

  const getBounds = useCallback(
    (content?: Size): ViewerBounds =>
      computeAdaptiveViewerBounds(content ?? getContentSize(), getNaturalSize()),
    [getContentSize, getNaturalSize],
  );

  const reportScale = useCallback(
    (scale: number, force = false) => {
      const rounded = Math.round(scale * 100) / 100;
      if (force || Math.abs(rounded - lastReportedScaleRef.current) >= 0.01) {
        lastReportedScaleRef.current = rounded;
        onScaleChange?.(rounded);
      }
    },
    [onScaleChange],
  );

  const applyVisuals = useCallback(
    (animate = false) => {
      if (rafRef.current !== null) {
        cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      const frame = activeFrameRef.current;
      const track = trackRef.current;
      const backdrop = backdropRef?.current;
      const t = transformRef.current;
      const swipeX = swipeOffsetRef.current;
      const dismissY = dismissOffsetRef.current;

      if (track) {
        track.style.transition = animate ? SETTLE_TRANSITION : 'none';
        track.style.transform = `translate3d(${swipeX}px, 0, 0)`;
      }

      if (frame) {
        frame.style.transition = animate ? SETTLE_TRANSITION : 'none';
        if (dismissY > 0) {
          const stage = getStageSize();
          const { scale } = computeDismissProgress(dismissY, stage.height);
          frame.style.transform = `translate3d(0, ${dismissY}px, 0) scale(${scale})`;
        } else {
          frame.style.transform = `translate3d(${t.x}px, ${t.y}px, 0) scale(${t.scale})`;
        }
      }

      if (backdrop) {
        backdrop.style.transition = animate ? 'opacity 200ms ease' : 'none';
        if (dismissY > 0) {
          const stage = getStageSize();
          const { backdropOpacity } = computeDismissProgress(dismissY, stage.height);
          backdrop.style.opacity = String(backdropOpacity);
        } else {
          backdrop.style.opacity = '1';
        }
      }
    },
    [activeFrameRef, trackRef, backdropRef, getStageSize],
  );

  const scheduleVisuals = useCallback(() => {
    if (rafRef.current !== null) return;
    rafRef.current = requestAnimationFrame(() => {
      rafRef.current = null;
      applyVisuals(false);
    });
  }, [applyVisuals]);

  const resetTransform = useCallback(
    (animate = false) => {
      clearTimers();
      lastTapRef.current = null;
      doubleTapPendingRef.current = null;
      pointersRef.current.clear();
      modeRef.current = 'idle';
      transformRef.current = IDENTITY_TRANSFORM;
      swipeOffsetRef.current = 0;
      dismissOffsetRef.current = 0;
      velocityRef.current = { vx: 0, vy: 0 };
      applyVisuals(animate);
      reportScale(1, true);
    },
    [clearTimers, applyVisuals, reportScale],
  );

  const toggleZoom = useCallback(() => {
    const stage = getStageSize();
    const content = getContentSize();
    const bounds = getBounds(content);
    const center: Point = { x: stage.width / 2, y: stage.height / 2 };
    transformRef.current = computeDoubleTapTransform(
      transformRef.current,
      center,
      stage,
      content,
      getNaturalSize(),
      bounds,
    );
    swipeOffsetRef.current = 0;
    dismissOffsetRef.current = 0;
    applyVisuals(true);
    reportScale(transformRef.current.scale);
  }, [getStageSize, getContentSize, getBounds, getNaturalSize, applyVisuals, reportScale]);

  const zoomTo = useCallback(
    (scale: number, animate = true) => {
      const stage = getStageSize();
      const content = getContentSize();
      const bounds = getBounds(content);
      const center: Point = { x: stage.width / 2, y: stage.height / 2 };
      transformRef.current = zoomAtPoint(transformRef.current, scale, center, stage, content, bounds, false);
      swipeOffsetRef.current = 0;
      dismissOffsetRef.current = 0;
      applyVisuals(animate);
      reportScale(transformRef.current.scale);
    },
    [getStageSize, getContentSize, getBounds, applyVisuals, reportScale],
  );

  const zoomBy = useCallback(
    (factor: number) => {
      zoomTo(transformRef.current.scale * factor, true);
    },
    [zoomTo],
  );

  const zoomToNative = useCallback(() => {
    const content = getContentSize();
    const bounds = getBounds(content);
    const nativeScale = computeNativeScale(content, getNaturalSize(), bounds);
    if (Math.abs(transformRef.current.scale - nativeScale) < 0.12) {
      resetTransform(true);
    } else {
      zoomTo(nativeScale, true);
    }
  }, [getContentSize, getBounds, getNaturalSize, resetTransform, zoomTo]);

  // Reset transform synchronously before paint whenever the active slide or enabled state changes
  useLayoutEffect(() => {
    void itemKey;
    void enabled;
    resetTransform(false);
  }, [itemKey, enabled, resetTransform]);

  // Clean up timers on unmount
  useEffect(() => {
    return () => {
      clearTimers();
    };
  }, [clearTimers]);

  // Wheel zoom anchored at cursor (desktop mouse wheel + trackpad pinch)
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !enabled) return;
    const onWheel = (e: WheelEvent) => {
      if (commitTimerRef.current !== null) return;
      const deltaY = normalizeWheelDeltaY(e);
      if (deltaY === 0) return;
      e.preventDefault();
      const rect = stage.getBoundingClientRect();
      const focal: Point = { x: e.clientX - rect.left, y: e.clientY - rect.top };
      const sensitivity = e.ctrlKey ? 0.008 : 0.0018;
      const factor = Math.exp(-deltaY * sensitivity);
      const stageSize: Size = { width: rect.width, height: rect.height };
      const contentSize = getContentSize();
      const bounds = getBounds(contentSize);
      transformRef.current = zoomAtPoint(
        transformRef.current,
        transformRef.current.scale * factor,
        focal,
        stageSize,
        contentSize,
        bounds,
        false,
      );
      swipeOffsetRef.current = 0;
      dismissOffsetRef.current = 0;
      applyVisuals(false);
      reportScale(transformRef.current.scale);
    };
    const preventSafariGesture = (e: Event) => {
      e.preventDefault();
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    stage.addEventListener('gesturestart', preventSafariGesture, { passive: false });
    stage.addEventListener('gesturechange', preventSafariGesture, { passive: false });
    stage.addEventListener('gestureend', preventSafariGesture, { passive: false });
    return () => {
      stage.removeEventListener('wheel', onWheel);
      stage.removeEventListener('gesturestart', preventSafariGesture);
      stage.removeEventListener('gesturechange', preventSafariGesture);
      stage.removeEventListener('gestureend', preventSafariGesture);
    };
  }, [stageRef, enabled, getContentSize, getBounds, applyVisuals, reportScale]);

  const beginPinch = useCallback(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const list = Array.from(pointersRef.current.values());
    if (list.length < 2) return;
    const rect = stage.getBoundingClientRect();
    const { mid, dist } = getPairMetrics(list[0], list[1], rect);
    modeRef.current = 'pinch';
    swipeOffsetRef.current = 0;
    dismissOffsetRef.current = 0;
    velocityRef.current = { vx: 0, vy: 0 };
    pinchStartRef.current = {
      mid,
      dist: Math.max(dist, 1),
      transform: { ...transformRef.current },
    };
  }, [stageRef]);

  const onPointerDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!enabled) return;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if ((e.target as Element).closest('button, a, input, select, textarea, [data-stage-control]')) {
        return;
      }
      if (commitTimerRef.current !== null) return;

      clearSingleTapTimer();

      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore pointer capture errors on synthetic events
      }

      pointersRef.current.set(e.pointerId, {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        pointerType: e.pointerType,
      });

      const now = performance.now();

      if (pointersRef.current.size === 1) {
        modeRef.current = 'pending';
        startPointRef.current = { x: e.clientX, y: e.clientY };
        startTransformRef.current = { ...transformRef.current };
        lastSampleRef.current = { x: e.clientX, y: e.clientY, t: now };
        velocityRef.current = { vx: 0, vy: 0 };
        const lastTap = lastTapRef.current;
        if (
          lastTap !== null &&
          now - lastTap.time <= DOUBLE_TAP_MS &&
          Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= DOUBLE_TAP_DIST
        ) {
          const rect = stageRef.current?.getBoundingClientRect();
          const stageSize = getStageSize();
          const anchor: Point = rect
            ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
            : { x: stageSize.width / 2, y: stageSize.height / 2 };
          doubleTapPendingRef.current = { anchor, startTransform: { ...transformRef.current } };
        } else {
          doubleTapPendingRef.current = null;
        }
      } else if (pointersRef.current.size === 2) {
        lastTapRef.current = null;
        doubleTapPendingRef.current = null;
        beginPinch();
      }
    },
    [enabled, beginPinch, clearSingleTapTimer, stageRef, getStageSize],
  );

  const onPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const existing = pointersRef.current.get(e.pointerId);
      if (!existing) return;
      existing.x = e.clientX;
      existing.y = e.clientY;

      const stage = stageRef.current;
      if (!stage) return;

      if (modeRef.current === 'pinch' && pointersRef.current.size >= 2) {
        const list = Array.from(pointersRef.current.values());
        const rect = stage.getBoundingClientRect();
        const { mid, dist } = getPairMetrics(list[0], list[1], rect);
        const stageSize: Size = { width: rect.width, height: rect.height };
        const contentSize = getContentSize();
        const bounds = getBounds(contentSize);
        transformRef.current = computePinchTransform(
          pinchStartRef.current.transform,
          pinchStartRef.current.mid,
          pinchStartRef.current.dist,
          mid,
          dist,
          stageSize,
          contentSize,
          bounds,
        );
        scheduleVisuals();
        reportScale(transformRef.current.scale);
        return;
      }

      if (pointersRef.current.size !== 1) return;

      const now = performance.now();
      const dt = now - lastSampleRef.current.t;
      if (dt > 0) {
        const instVx = (e.clientX - lastSampleRef.current.x) / dt;
        const instVy = (e.clientY - lastSampleRef.current.y) / dt;
        velocityRef.current = {
          vx: velocityRef.current.vx * 0.4 + instVx * 0.6,
          vy: velocityRef.current.vy * 0.4 + instVy * 0.6,
        };
        lastSampleRef.current = { x: e.clientX, y: e.clientY, t: now };
      }

      const dx = e.clientX - startPointRef.current.x;
      const dy = e.clientY - startPointRef.current.y;
      const slop = e.pointerType === 'touch' ? 8 : 4;

      if (modeRef.current === 'pending') {
        if (Math.hypot(dx, dy) < slop) return;
        clearSingleTapTimer();
        if (doubleTapPendingRef.current && Math.abs(dy) >= Math.abs(dx) * 0.75) {
          modeRef.current = 'double-tap-zoom';
          lastTapRef.current = null;
        } else if (transformRef.current.scale > 1.02) {
          doubleTapPendingRef.current = null;
          modeRef.current = 'pan';
        } else if (Math.abs(dx) >= Math.abs(dy) * 1.15) {
          doubleTapPendingRef.current = null;
          modeRef.current = 'swipe-x';
        } else if (dy > 0) {
          doubleTapPendingRef.current = null;
          modeRef.current = 'dismiss-y';
        } else {
          return;
        }
      }

      const stageSize = getStageSize();

      if (modeRef.current === 'double-tap-zoom' && doubleTapPendingRef.current) {
        const contentSize = getContentSize();
        const bounds = getBounds(contentSize);
        transformRef.current = computeDoubleTapDragTransform(
          doubleTapPendingRef.current.startTransform,
          doubleTapPendingRef.current.anchor,
          dy,
          stageSize,
          contentSize,
          bounds,
        );
        scheduleVisuals();
        reportScale(transformRef.current.scale);
        return;
      }

      if (modeRef.current === 'pan') {
        const contentSize = getContentSize();
        transformRef.current = clampViewerPan(
          {
            scale: startTransformRef.current.scale,
            x: startTransformRef.current.x + dx,
            y: startTransformRef.current.y + dy,
          },
          stageSize,
          contentSize,
          true,
        );
        scheduleVisuals();
        return;
      }

      if (modeRef.current === 'swipe-x') {
        const atLeftEdge = dx > 0 && !canPrev;
        const atRightEdge = dx < 0 && !canNext;
        swipeOffsetRef.current = atLeftEdge || atRightEdge ? rubberBand(dx, stageSize.width, 0.38) : dx;
        scheduleVisuals();
        return;
      }

      if (modeRef.current === 'dismiss-y') {
        dismissOffsetRef.current = Math.max(0, dy);
        scheduleVisuals();
      }
    },
    [
      stageRef,
      getContentSize,
      getBounds,
      getStageSize,
      canPrev,
      canNext,
      scheduleVisuals,
      reportScale,
      clearSingleTapTimer,
    ],
  );

  const finishGesture = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>, cancelled: boolean) => {
      if (!pointersRef.current.has(e.pointerId)) return;
      pointersRef.current.delete(e.pointerId);

      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // Ignore
      }

      const stageSize = getStageSize();
      const contentSize = getContentSize();
      const bounds = getBounds(contentSize);

      // 3+ finger -> 2+ finger handoff: re-anchor pinch baseline
      if (!cancelled && modeRef.current === 'pinch' && pointersRef.current.size >= 2) {
        beginPinch();
        return;
      }

      // Two-finger -> one-finger handoff without jump
      if (!cancelled && modeRef.current === 'pinch' && pointersRef.current.size === 1) {
        const remaining = Array.from(pointersRef.current.values())[0];
        if (transformRef.current.scale > 1.02) {
          modeRef.current = 'pan';
          startPointRef.current = { x: remaining.x, y: remaining.y };
          startTransformRef.current = { ...transformRef.current };
          lastSampleRef.current = { x: remaining.x, y: remaining.y, t: performance.now() };
          velocityRef.current = { vx: 0, vy: 0 };
        } else {
          modeRef.current = 'idle';
          transformRef.current = settleViewerTransform(transformRef.current, stageSize, contentSize, bounds);
          applyVisuals(true);
          reportScale(transformRef.current.scale);
        }
        return;
      }

      if (pointersRef.current.size > 0) return;

      const prevMode = modeRef.current;
      modeRef.current = 'idle';
      doubleTapPendingRef.current = null;

      const now = performance.now();
      const effectiveVelocity =
        now - lastSampleRef.current.t > VELOCITY_STALE_MS ? { vx: 0, vy: 0 } : velocityRef.current;

      if (cancelled) {
        swipeOffsetRef.current = 0;
        dismissOffsetRef.current = 0;
        transformRef.current = settleViewerTransform(transformRef.current, stageSize, contentSize, bounds);
        applyVisuals(true);
        reportScale(transformRef.current.scale);
        return;
      }

      if (prevMode === 'pending') {
        const lastTap = lastTapRef.current;
        const isDoubleTap =
          lastTap !== null &&
          now - lastTap.time <= DOUBLE_TAP_MS &&
          Math.hypot(e.clientX - lastTap.x, e.clientY - lastTap.y) <= DOUBLE_TAP_DIST;

        if (isDoubleTap) {
          lastTapRef.current = null;
          clearSingleTapTimer();
          const rect = stageRef.current?.getBoundingClientRect();
          const tapPoint: Point = rect
            ? { x: e.clientX - rect.left, y: e.clientY - rect.top }
            : { x: stageSize.width / 2, y: stageSize.height / 2 };
          transformRef.current = computeDoubleTapTransform(
            transformRef.current,
            tapPoint,
            stageSize,
            contentSize,
            getNaturalSize(),
            bounds,
          );
          applyVisuals(true);
          reportScale(transformRef.current.scale);
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
          if (onSingleTap) {
            const pointerType = e.pointerType;
            singleTapTimerRef.current = setTimeout(() => {
              singleTapTimerRef.current = null;
              onSingleTap(pointerType);
            }, DOUBLE_TAP_MS);
          }
        }
        return;
      }

      if (prevMode === 'pinch' || prevMode === 'pan' || prevMode === 'double-tap-zoom') {
        transformRef.current = settleViewerTransform(transformRef.current, stageSize, contentSize, bounds);
        applyVisuals(true);
        reportScale(transformRef.current.scale);
        return;
      }

      if (prevMode === 'swipe-x') {
        const dx = swipeOffsetRef.current;
        const action = resolveSwipeAction(dx, effectiveVelocity.vx, stageSize.width, canPrev, canNext);
        if (action === 'next' || action === 'prev') {
          swipeOffsetRef.current = action === 'next' ? -stageSize.width : stageSize.width;
          applyVisuals(true);
          commitTimerRef.current = setTimeout(() => {
            commitTimerRef.current = null;
            if (action === 'next') onNext();
            else onPrev();
          }, SWIPE_COMMIT_MS);
        } else {
          swipeOffsetRef.current = 0;
          applyVisuals(true);
        }
        return;
      }

      if (prevMode === 'dismiss-y') {
        const dy = dismissOffsetRef.current;
        if (resolveDismissAction(dy, effectiveVelocity.vy, stageSize.height)) {
          dismissOffsetRef.current = 0;
          onClose();
        } else {
          dismissOffsetRef.current = 0;
          applyVisuals(true);
        }
      }
    },
    [
      getStageSize,
      getContentSize,
      getBounds,
      getNaturalSize,
      stageRef,
      beginPinch,
      applyVisuals,
      reportScale,
      clearSingleTapTimer,
      canPrev,
      canNext,
      onNext,
      onPrev,
      onClose,
      onSingleTap,
    ],
  );

  const onPointerUp = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => finishGesture(e, false),
    [finishGesture],
  );

  const onPointerCancel = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => finishGesture(e, true),
    [finishGesture],
  );

  return {
    resetTransform,
    toggleZoom,
    zoomBy,
    zoomTo,
    zoomToNative,
    onPointerDown,
    onPointerMove,
    onPointerUp,
    onPointerCancel,
  };
}
