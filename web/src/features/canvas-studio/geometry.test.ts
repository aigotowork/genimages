import { expect, it } from 'vitest';
import { fitWorkspace, frameBounds } from './geometry';

it.each([390, 1192])('fits distant and negative coordinates between HUD and composer at %i', (width) => {
  const nodes = [
    { x: -520, y: -900, width: 320, height: 224 },
    { x: 2700, y: 3500, width: 210, height: 410 },
  ];
  const { x, y, zoom } = fitWorkspace(nodes, width, 64, 580);
  for (const node of nodes) {
    const b = frameBounds([node]);
    expect(x + b.x * zoom).toBeGreaterThanOrEqual(15.99);
    expect(y + b.y * zoom).toBeGreaterThanOrEqual(63.99);
    expect(x + (b.x + b.w) * zoom).toBeLessThanOrEqual(width - 15.99);
    expect(y + (b.y + b.h) * zoom).toBeLessThanOrEqual(580.01);
  }
});

it('applies a readable minimum zoom on narrow screens and keeps the board centered', () => {
  const nodes = [
    { x: 0, y: 0, width: 260, height: 260 },
    { x: 3400, y: 2300, width: 260, height: 260 },
  ];
  const plain = fitWorkspace(nodes, 390, 64, 580);
  const readable = fitWorkspace(nodes, 390, 64, 580, 0.2);
  expect(plain.zoom).toBeLessThan(0.15);
  expect(readable.zoom).toBeCloseTo(0.2, 5);
  // The content box midpoint stays centered between the safe-area edges.
  const bounds = frameBounds(nodes);
  const cx = readable.x + (bounds.x + bounds.w / 2) * readable.zoom;
  const cy = readable.y + (bounds.y + bounds.h / 2) * readable.zoom;
  expect(cx).toBeCloseTo(195, 5);
  expect(cy).toBeCloseTo((64 + 580) / 2, 5);
});

it('never upscales past the normal maximum zoom', () => {
  const nodes = [{ x: 0, y: 0, width: 100, height: 100 }];
  expect(fitWorkspace(nodes, 390, 64, 580, 3).zoom).toBeLessThanOrEqual(1.05);
});
