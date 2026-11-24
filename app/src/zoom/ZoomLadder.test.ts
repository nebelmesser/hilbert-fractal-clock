import { describe, expect, it } from 'vitest';
import { MS_DAY, ZOOM_MIN_AREA, ZOOM_PARENT_SHARE } from '../constants';
import { HilbertCurve } from '../curve/HilbertCurve';
import { GridPlanner } from '../grid/GridPlanner';
import { ZoomLadder } from './ZoomLadder';

describe('ZoomLadder', () => {
  it('keeps readable zoom stops for the current leaf on a narrow portrait year', () => {
    const width = 1050, height = 2287, cells = width * height;
    const duration = 365 * MS_DAY;
    const grid = { w: width, h: height, cells, cellDur: duration / cells, leftover: 0 };
    const ladder = new ZoomLadder(new HilbertCurve(), new GridPlanner(3), () => 210);
    const levels = ladder.ladderLevels(grid, 336, 0, duration, Math.floor(cells * 326.5 / 365));
    expect(levels.length).toBeGreaterThan(0);
    for (const level of levels) expect(210 / (level.w * level.k)).toBeGreaterThanOrEqual(3);
  });

  it('returns packed leaves that contain nowIdx and meet ZOOM_MIN_AREA', () => {
    const curves = new HilbertCurve();
    const grids = new GridPlanner();
    const ladder = new ZoomLadder(curves, grids);
    const grid = grids.pickGrid(MS_DAY, { w: 640, h: 582 });
    const g = curves.get(grid.w, grid.h);
    const nowIdx = Math.floor(g.n / 3);
    const levels = ladder.ladderLevels(grid, 640, 0, MS_DAY, nowIdx);
    for (const L of levels) {
      expect(L.area).toBeGreaterThanOrEqual(ZOOM_MIN_AREA);
      expect((L.area)).toBeLessThanOrEqual(grid.w * grid.h * ZOOM_PARENT_SHARE + 1e-9);
      const leaf = curves.leafAt(grid.w, grid.h, nowIdx, L.depth);
      expect(leaf).not.toBeNull();
      expect(leaf!.i0).toBeLessThanOrEqual(nowIdx);
      expect(leaf!.i1).toBeGreaterThan(nowIdx);
    }
  });
});
