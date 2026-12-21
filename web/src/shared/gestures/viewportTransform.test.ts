import { describe, expect, it } from 'vitest';
import { computeCanvasPinchViewport } from './canvasPinch';
import {
  DEFAULT_VIEWER_BOUNDS,
  IDENTITY_TRANSFORM,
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

describe('viewportTransform', () => {
  const stage = { width: 400, height: 800 };
  const content = { width: 360, height: 480 };

  it('damps overscroll symmetrically with rubberBand', () => {
    const pos = rubberBand(100, 400);
    const neg = rubberBand(-100, 400);
    expect(pos).toBeGreaterThan(0);
    expect(pos).toBeLessThan(100);
    expect(neg).toBeCloseTo(-pos, 5);
  });

  it('clamps pan to zero when content fits inside stage', () => {
    const clamped = clampViewerPan({ scale: 1, x: 120, y: -80 }, stage, content, false);
    expect(clamped).toEqual({ scale: 1, x: 0, y: 0 });
  });

  it('clamps pan within scaled overflow bounds when zoomed', () => {
    // At scale 2: scaledW = 720, maxX = (720-400)/2 = 160; scaledH = 960, maxY = (960-800)/2 = 80
    const clamped = clampViewerPan({ scale: 2, x: 300, y: -200 }, stage, content, false);
    expect(clamped).toEqual({ scale: 2, x: 160, y: -80 });
  });

  it('keeps the focal point anchored during zoomAtPoint', () => {
    const focal = { x: 260, y: 450 }; // offset (+60, +50) from center (200, 400)
    const zoomed = zoomAtPoint(IDENTITY_TRANSFORM, 2, focal, stage, content);
    expect(zoomed.scale).toBe(2);
    // Expected x = 60 - 60*2 = -60 (within maxX=160), y = 50 - 50*2 = -50 (within maxY=80)
    expect(zoomed.x).toBeCloseTo(-60, 5);
    expect(zoomed.y).toBeCloseTo(-50, 5);
  });

  it('anchors pinch midpoint and supports simultaneous two-finger pan', () => {
    const next = computePinchTransform(
      IDENTITY_TRANSFORM,
      { x: 200, y: 400 },
      100,
      { x: 230, y: 420 },
      200,
      stage,
      content,
      DEFAULT_VIEWER_BOUNDS,
    );
    expect(next.scale).toBeCloseTo(2, 5);
    expect(next.x).toBeCloseTo(30, 5);
    expect(next.y).toBeCloseTo(20, 5);
  });

  it('settles rubber-banded scale back to [minScale, maxScale]', () => {
    expect(settleViewerTransform({ scale: 0.8, x: 10, y: 10 }, stage, content)).toEqual(IDENTITY_TRANSFORM);
    const settled = settleViewerTransform({ scale: 9.5, x: 999, y: -999 }, stage, content);
    expect(settled.scale).toBe(DEFAULT_VIEWER_BOUNDS.maxScale);
  });

  it('computes adaptive max scale and 1:1 native scale for high-res images', () => {
    const bounds = computeAdaptiveViewerBounds({ width: 320, height: 180 }, { width: 3840, height: 2160 });
    expect(bounds.maxScale).toBe(12);
    expect(bounds.rubberMaxScale).toBe(14);
    const native = computeNativeScale({ width: 320, height: 180 }, { width: 1280, height: 720 }, bounds);
    expect(native).toBeCloseTo(4, 5);
  });

  it('zooms smoothly with double-tap-and-drag vertical delta', () => {
    const anchor = { x: 200, y: 400 };
    const zoomedIn = computeDoubleTapDragTransform(IDENTITY_TRANSFORM, anchor, 120, stage, content);
    expect(zoomedIn.scale).toBeGreaterThan(2);
    const zoomedOut = computeDoubleTapDragTransform(zoomedIn, anchor, -120, stage, content);
    expect(zoomedOut.scale).toBeLessThan(zoomedIn.scale);
  });

  it('toggles between zoomed and identity on double tap', () => {
    const zoomed = computeDoubleTapTransform(IDENTITY_TRANSFORM, { x: 240, y: 420 }, stage, content, {
      width: 1080,
      height: 1440,
    });
    expect(zoomed.scale).toBeGreaterThan(2);
    const reset = computeDoubleTapTransform(zoomed, { x: 240, y: 420 }, stage, content);
    expect(reset).toEqual(IDENTITY_TRANSFORM);
  });

  it('resolves horizontal swipe by distance or velocity and respects edges', () => {
    expect(resolveSwipeAction(-120, -0.1, 400, true, true)).toBe('next');
    expect(resolveSwipeAction(120, 0.1, 400, true, true)).toBe('prev');
    expect(resolveSwipeAction(-40, -0.6, 400, true, true)).toBe('next');
    expect(resolveSwipeAction(-120, -0.8, 400, true, false)).toBe('stay');
    expect(resolveSwipeAction(-20, -0.1, 400, true, true)).toBe('stay');
  });

  it('resolves downward dismiss gesture and progress metrics', () => {
    expect(resolveDismissAction(150, 0.1, 800)).toBe(true);
    expect(resolveDismissAction(60, 0.6, 800)).toBe(true);
    expect(resolveDismissAction(30, 0.1, 800)).toBe(false);
    expect(resolveDismissAction(-120, -0.9, 800)).toBe(false);
    const p = computeDismissProgress(180, 800);
    expect(p.progress).toBeGreaterThan(0);
    expect(p.scale).toBeLessThan(1);
    expect(p.backdropOpacity).toBeLessThan(1);
  });
});

describe('canvasPinch', () => {
  it('keeps the world point under startMid anchored at curMid while scaling', () => {
    const start = { x: 100, y: 50, zoom: 1 };
    // World point under (200, 150) is (100, 100)
    const next = computeCanvasPinchViewport(
      start,
      { x: 200, y: 150 },
      100,
      { x: 240, y: 170 },
      150,
      0.01,
      2.2,
    );
    expect(next.zoom).toBeCloseTo(1.5, 5);
    // Verify world point (100, 100) now projects to (240, 170)
    expect(next.x + 100 * next.zoom).toBeCloseTo(240, 5);
    expect(next.y + 100 * next.zoom).toBeCloseTo(170, 5);
  });
});
