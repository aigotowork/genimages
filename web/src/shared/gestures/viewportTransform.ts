export interface Point {
  x: number;
  y: number;
}

export interface Size {
  width: number;
  height: number;
}

export interface Transform2D {
  scale: number;
  x: number;
  y: number;
}

export interface ViewerBounds {
  minScale: number;
  maxScale: number;
  rubberMinScale: number;
  rubberMaxScale: number;
}

export const DEFAULT_VIEWER_BOUNDS: ViewerBounds = {
  minScale: 1,
  maxScale: 8,
  rubberMinScale: 0.65,
  rubberMaxScale: 10,
};

export const IDENTITY_TRANSFORM: Transform2D = {
  scale: 1,
  x: 0,
  y: 0,
};

export function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Compute adaptive zoom bounds so large/wide images on narrow mobile screens
 * can always zoom past 1:1 native pixels.
 */
export function computeAdaptiveViewerBounds(content: Size, natural?: Size): ViewerBounds {
  let maxScale = DEFAULT_VIEWER_BOUNDS.maxScale;
  if (natural && natural.width > 0 && natural.height > 0 && content.width > 0 && content.height > 0) {
    const nativeRatio = Math.max(natural.width / content.width, natural.height / content.height);
    maxScale = clamp(Math.ceil(Math.max(8, nativeRatio * 2)), 8, 12);
  }
  return {
    minScale: 1,
    maxScale,
    rubberMinScale: 0.65,
    rubberMaxScale: maxScale + 2,
  };
}

/**
 * Compute the scale factor that renders the image at 1:1 native pixels.
 */
export function computeNativeScale(
  content: Size,
  natural?: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
): number {
  if (!natural || natural.width <= 0 || natural.height <= 0 || content.width <= 0 || content.height <= 0) {
    return 2.5;
  }
  const nativeRatio = Math.max(natural.width / content.width, natural.height / content.height);
  if (nativeRatio <= 1.15) {
    return clamp(2.5, bounds.minScale, bounds.maxScale);
  }
  return clamp(nativeRatio, 1.5, bounds.maxScale);
}

/**
 * One-handed double-tap-and-drag zoom (drag down = zoom in, drag up = zoom out).
 */
export function computeDoubleTapDragTransform(
  start: Transform2D,
  anchor: Point,
  deltaY: number,
  stage: Size,
  content: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
): Transform2D {
  const factor = Math.exp(deltaY * 0.0085);
  const nextScale = start.scale * factor;
  return zoomAtPoint(start, nextScale, anchor, stage, content, bounds, true);
}

/**
 * iOS-style rubber band damping for overscroll/overzoom resistance.
 * Preserves the sign of overshoot.
 */
export function rubberBand(overshoot: number, dimension: number, factor = 0.55): number {
  if (overshoot === 0) return 0;
  const dim = Math.max(120, dimension);
  const abs = Math.abs(overshoot);
  const damped = (abs * dim * factor) / (dim + abs * factor);
  return overshoot < 0 ? -damped : damped;
}

export function getPanBounds(scale: number, stage: Size, content: Size): { maxX: number; maxY: number } {
  const scaledW = content.width * scale;
  const scaledH = content.height * scale;
  return {
    maxX: Math.max(0, (scaledW - stage.width) / 2),
    maxY: Math.max(0, (scaledH - stage.height) / 2),
  };
}

export function clampViewerPan(
  t: Transform2D,
  stage: Size,
  content: Size,
  allowOverscroll = false,
): Transform2D {
  const { maxX, maxY } = getPanBounds(t.scale, stage, content);

  let x = t.x;
  if (x > maxX) {
    x = allowOverscroll ? maxX + rubberBand(x - maxX, stage.width) : maxX;
  } else if (x < -maxX) {
    x = allowOverscroll ? -maxX + rubberBand(x + maxX, stage.width) : -maxX;
  }

  let y = t.y;
  if (y > maxY) {
    y = allowOverscroll ? maxY + rubberBand(y - maxY, stage.height) : maxY;
  } else if (y < -maxY) {
    y = allowOverscroll ? -maxY + rubberBand(y + maxY, stage.height) : -maxY;
  }

  return { scale: t.scale, x: x === 0 ? 0 : x, y: y === 0 ? 0 : y };
}

export function zoomAtPoint(
  t: Transform2D,
  nextScale: number,
  focal: Point,
  stage: Size,
  content: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
  allowOverscroll = false,
): Transform2D {
  const clampedScale = clamp(
    nextScale,
    allowOverscroll ? bounds.rubberMinScale : bounds.minScale,
    allowOverscroll ? bounds.rubberMaxScale : bounds.maxScale,
  );
  if (clampedScale <= bounds.minScale && !allowOverscroll) {
    return IDENTITY_TRANSFORM;
  }

  const fx = focal.x - stage.width / 2;
  const fy = focal.y - stage.height / 2;
  const ratio = t.scale > 0 ? clampedScale / t.scale : 1;
  const x = fx - (fx - t.x) * ratio;
  const y = fy - (fy - t.y) * ratio;

  return clampViewerPan({ scale: clampedScale, x, y }, stage, content, allowOverscroll);
}

export function computePinchTransform(
  start: Transform2D,
  startMid: Point,
  startDist: number,
  curMid: Point,
  curDist: number,
  stage: Size,
  content: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
): Transform2D {
  const ratio = startDist > 1 ? curDist / startDist : 1;
  const rawScale = start.scale * ratio;

  let nextScale = rawScale;
  if (rawScale < bounds.minScale) {
    const under = bounds.minScale - rawScale;
    nextScale = Math.max(bounds.rubberMinScale, bounds.minScale - under * 0.45);
  } else if (rawScale > bounds.maxScale) {
    const over = rawScale - bounds.maxScale;
    nextScale = Math.min(bounds.rubberMaxScale, bounds.maxScale + over * 0.35);
  }

  const sMidX = startMid.x - stage.width / 2;
  const sMidY = startMid.y - stage.height / 2;
  const cMidX = curMid.x - stage.width / 2;
  const cMidY = curMid.y - stage.height / 2;

  const localX = start.scale > 0 ? (sMidX - start.x) / start.scale : 0;
  const localY = start.scale > 0 ? (sMidY - start.y) / start.scale : 0;

  const x = cMidX - localX * nextScale;
  const y = cMidY - localY * nextScale;

  return clampViewerPan({ scale: nextScale, x, y }, stage, content, true);
}

export function settleViewerTransform(
  t: Transform2D,
  stage: Size,
  content: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
): Transform2D {
  if (t.scale <= bounds.minScale + 0.02) {
    return IDENTITY_TRANSFORM;
  }
  const clampedScale = clamp(t.scale, bounds.minScale, bounds.maxScale);
  const ratio = t.scale > 0 ? clampedScale / t.scale : 1;
  return clampViewerPan(
    {
      scale: clampedScale,
      x: t.x * ratio,
      y: t.y * ratio,
    },
    stage,
    content,
    false,
  );
}

export function computeDoubleTapTransform(
  current: Transform2D,
  tapPoint: Point,
  stage: Size,
  content: Size,
  natural?: Size,
  bounds: ViewerBounds = DEFAULT_VIEWER_BOUNDS,
): Transform2D {
  if (current.scale > 1.05) {
    return IDENTITY_TRANSFORM;
  }

  let targetScale = 2.5;
  if (natural && natural.width > 0 && natural.height > 0 && content.width > 0 && content.height > 0) {
    const nativeRatio = Math.max(natural.width / content.width, natural.height / content.height);
    if (nativeRatio > 1.35) {
      targetScale = clamp(nativeRatio, 2, Math.min(3.5, bounds.maxScale));
    }
  }

  return zoomAtPoint(IDENTITY_TRANSFORM, targetScale, tapPoint, stage, content, bounds, false);
}

export function resolveSwipeAction(
  dx: number,
  vx: number,
  stageWidth: number,
  canPrev: boolean,
  canNext: boolean,
): 'prev' | 'next' | 'stay' {
  const distanceThreshold = Math.min(Math.max(stageWidth * 0.22, 64), 115);
  const velocityThreshold = 0.42;

  if (dx < 0 && canNext && (Math.abs(dx) >= distanceThreshold || (dx < -24 && vx <= -velocityThreshold))) {
    return 'next';
  }
  if (dx > 0 && canPrev && (Math.abs(dx) >= distanceThreshold || (dx > 24 && vx >= velocityThreshold))) {
    return 'prev';
  }
  return 'stay';
}

export function resolveDismissAction(dy: number, vy: number, stageHeight: number): boolean {
  if (dy <= 0) return false;
  const distanceThreshold = Math.min(Math.max(stageHeight * 0.18, 90), 140);
  return dy >= distanceThreshold || (dy >= 48 && vy >= 0.48);
}

export function computeDismissProgress(
  dy: number,
  stageHeight: number,
): { progress: number; scale: number; backdropOpacity: number } {
  const maxDist = Math.max(240, stageHeight * 0.45);
  const progress = clamp(dy / maxDist, 0, 1);
  return {
    progress,
    scale: 1 - progress * 0.22,
    backdropOpacity: 1 - progress * 0.72,
  };
}
