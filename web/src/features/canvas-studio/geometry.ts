import type { CanvasNode, CanvasViewport } from '@/shared/api/types';

type Box = Pick<CanvasNode, 'x' | 'y' | 'width' | 'height'>;

export function frameBounds(nodes: Box[]) {
  const x = Math.min(...nodes.map((n) => n.x)) - 36;
  const y = Math.min(...nodes.map((n) => n.y)) - 56;
  const w = Math.max(...nodes.map((n) => n.x + n.width)) + 36 - x;
  const h = Math.max(...nodes.map((n) => n.y + n.height)) + 32 - y;
  return { x, y, w, h };
}

export function fitWorkspace(
  nodes: Box[],
  width: number,
  top: number,
  bottom: number,
  minZoom = 0,
): CanvasViewport {
  if (!nodes.length) return { x: 0, y: 0, zoom: 1 };
  const bounds = frameBounds(nodes);
  let zoom = Math.min(1.05, Math.max(1, width - 32) / bounds.w, Math.max(1, bottom - top) / bounds.h);
  // Callers can request a readable floor (narrow touch screens): the content stays centered and
  // the user pans, instead of shrinking a whole board to an unreadable ~10%.
  if (minZoom > 0) zoom = Math.max(zoom, Math.min(1.05, minZoom));
  return {
    x: width / 2 - (bounds.x + bounds.w / 2) * zoom,
    y: (top + bottom) / 2 - (bounds.y + bounds.h / 2) * zoom,
    zoom,
  };
}
