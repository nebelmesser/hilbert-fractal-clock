import { expect, it } from 'vitest';
import { BOUND_SEGMENTS_PER_PATH, MS_SEC } from '../constants';
import { HilbertCurve } from '../curve/HilbertCurve';
import { Theme } from '../theme/Theme';
import { UNITS } from '../time/units';
import type { MapLayout } from '../types';
import { BoundRenderer } from './BoundRenderer';

it.each([[64, 64], [128, 128], [159, 101]])('paints every boundary once on a %i×%i raster', (width, height) => {
  const w = 64, h = 64, cells = w * h;
  const second = UNITS.find((unit) => unit.id === 'second')!;
  const layout: MapLayout = {
    grid: { w, h, cells, cellDur: MS_SEC, leftover: 0 },
    g: new HilbertCurve().get(w, h),
    cellStart: Float64Array.from({ length: cells }, (_, i) => i * MS_SEC),
    levels: [second], levelIds: [Int32Array.from({ length: cells }, (_, i) => i)],
    labelLevel: 0, cssWidth: w,
  };
  const pixels = new Uint8Array(width * height);
  const batches: number[] = [];
  let rectangles = 0;
  const ctx = {
    canvas: { width, height },
    clearRect() {},
    beginPath() { rectangles = 0; },
    rect(x: number, y: number, rw: number, rh: number) {
      rectangles++;
      if (![x, y, rw, rh].every(Number.isInteger)) throw new Error('Fractional pixel boundary');
      for (let row = y; row < y + rh; row++) {
        for (let col = x; col < x + rw; col++) pixels[row * width + col]++;
      }
    },
    fill() { batches.push(rectangles); },
  } as unknown as CanvasRenderingContext2D;

  new BoundRenderer().paint(ctx, layout, new Theme().colors, -1);
  expect(batches.length).toBeGreaterThan(1);
  expect(Math.max(...batches)).toBeLessThanOrEqual(BOUND_SEGMENTS_PER_PATH);
  const cols = new Set(Array.from({ length: w - 1 }, (_, i) => Math.round((i + 1) * width / w) - 1));
  const rows = new Set(Array.from({ length: h - 1 }, (_, i) => Math.round((i + 1) * height / h) - 1));
  const expected = Uint8Array.from(pixels, (_, i) => Number(cols.has(i % width) || rows.has(Math.floor(i / width))));
  expect(pixels).toEqual(expected);
});
