import type { CanvasViewport } from '@/shared/api/types';
import { type Point, clamp } from './viewportTransform';

/**
 * Computes the next infinite-canvas viewport during a two-finger pinch + pan gesture,
 * keeping the world point initially under `startMid` anchored under `curMid`.
 */
export function computeCanvasPinchViewport(
  start: CanvasViewport,
  startMid: Point,
  startDist: number,
  curMid: Point,
  curDist: number,
  minZoom: number,
  maxZoom: number,
): CanvasViewport {
  const ratio = startDist > 1 ? curDist / startDist : 1;
  const nextZoom = clamp(start.zoom * ratio, minZoom, maxZoom);
  const safeStartZoom = start.zoom > 0 ? start.zoom : 1;
  const worldX = (startMid.x - start.x) / safeStartZoom;
  const worldY = (startMid.y - start.y) / safeStartZoom;
  return {
    zoom: nextZoom,
    x: curMid.x - worldX * nextZoom,
    y: curMid.y - worldY * nextZoom,
  };
}
