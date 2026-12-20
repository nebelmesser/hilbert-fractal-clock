// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { MS_DAY, MS_MIN, MS_SEC } from '../constants';
import { HilbertCurve } from '../curve/HilbertCurve';
import { Theme } from '../theme/Theme';
import { fillUnitIds, UNITS } from '../time/units';
import { FillRenderer } from './FillRenderer';
import { TimeMap, type MapHost } from './TimeMap';

afterEach(() => { vi.restoreAllMocks(); });

it('repaints the elapsed minute and its edges without repainting the day or hour outline', () => {
  const w = 360, h = 240, cells = w * h;
  const ctx = {
    canvas: { width: w, height: h },
    createImageData: () => ({ data: new Uint8ClampedArray(cells * 4) }),
    putImageData: vi.fn(),
  };
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(ctx as unknown as CanvasRenderingContext2D);
  const bounds = vi.fn(), highlight = vi.fn();
  const host = {
    theme: new Theme(), clock: {}, fill: new FillRenderer(),
    bounds: { paint: bounds }, highlight: { paint: highlight },
    labels: { paint: () => ({}) },
  } as unknown as MapHost;
  const map = new TimeMap(host, document.createElement('div'), null);
  const start = new Date(2026, 10, 24).getTime();
  map.setRange(start, start + MS_DAY);
  const cellStart = Float64Array.from({ length: cells }, (_, i) => start + i * MS_SEC);
  const levels = UNITS.filter((unit) => unit.id === 'hour' || unit.id === 'minute');
  const g = new HilbertCurve().build(w, h);
  map.layout = {
    grid: { w, h, cells, cellDur: MS_SEC, leftover: 0 }, g, cellStart, levels,
    levelIds: levels.map((unit) => fillUnitIds(unit, MS_SEC, cells, cellStart)),
    labelLevel: 0, cssWidth: w,
  };
  const minute = 16 * 60 + 24;
  const boundary = start + minute * MS_MIN;
  map.tick(boundary - 1);
  for (const now of [boundary, boundary - 1]) {
    map.tick(now);
    const box = bounds.mock.lastCall![5];
    expect(box.w * box.h).toBeLessThan(cells / 100);
    expect(ctx.putImageData.mock.lastCall!.slice(3)).toEqual([box.x, box.y, box.w, box.h]);
    for (let i = (minute - 1) * 60; i <= minute * 60; i++) {
      expect(g.xs[i] >= box.x && g.xs[i] < box.x + box.w).toBe(true);
      expect(g.ys[i] >= box.y && g.ys[i] < box.y + box.h).toBe(true);
    }
  }
  expect(highlight).toHaveBeenCalledTimes(1);
});
