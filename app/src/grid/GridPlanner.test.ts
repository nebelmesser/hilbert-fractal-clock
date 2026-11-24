import { describe, expect, it } from 'vitest';
import { MS_DAY, MS_HOUR, UNIX32_END } from '../constants';
import { GridPlanner } from './GridPlanner';

describe('GridPlanner', () => {
  it.each([
    23 * MS_HOUR, MS_DAY, 25 * MS_HOUR, 7 * MS_DAY,
    28 * MS_DAY, 29 * MS_DAY, 30 * MS_DAY, 31 * MS_DAY,
    365 * MS_DAY, 366 * MS_DAY, UNIX32_END, 973 * MS_DAY + 1234,
  ])('covers the entire interval of %i ms with one cell per measured canvas pixel', (duration) => {
    const planner = new GridPlanner();
    for (const [w, h] of [[301, 697], [2097, 1483], [5040, 2688], [5936, 3192]]) {
      const grid = planner.pickGrid(duration, { w, h });
      expect(grid).toEqual({ w, h, cells: w * h, cellDur: duration / (w * h), leftover: 0 });
      expect(Math.abs(grid.cells * grid.cellDur - duration)).toBeLessThan(0.001);
    }
  });

  it('keeps zoom cells readable in the inset even if the parent could refine further', () => {
    const planner = new GridPlanner(2);
    const parent = { w: 2700, h: 2920, cellDur: 4000, cells: 2700 * 2920, leftover: 0 };
    const plan = (w: number, h: number) => planner.insetPlanForBox(parent, { x: 0, y: 0, w, h }, 648);
    expect(plan(674, 1460)).toBeNull();
    expect(plan(160, 350)?.k).toBe(1);
    expect(plan(70, 150)?.k).toBe(3);
  });

  it.each([[3186, 5936], [5936, 3186], [1017, 1016], [1780, 381], [340, 950]])('fits a square only for the Unix preset in a %i×%i box', (w, h) => {
    const planner = new GridPlanner();
    const side = Math.min(w, h);
    const epoch = planner.pickGrid(UNIX32_END, planner.parentBox('epoch', w, h));
    expect(epoch).toMatchObject({ w: side, h: side, cells: side * side, cellDur: UNIX32_END / (side * side) });
    for (const mode of ['today', 'month', 'year', 'arbitrary'] as const) {
      expect(planner.parentBox(mode, w, h)).toEqual({ w, h });
    }
  });
});
