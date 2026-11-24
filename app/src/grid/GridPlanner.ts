import { FACTOR_MIN, INSET_CELL_CSS_PX, INSET_MIN_D, MIN_CSS_PX, ZOOM_K_DUR_EPS, ZOOM_RES_MAX } from '../constants';
import type { CellBox, GridSpec, InsetPlan, ModeId } from '../types';

type RasterSize = { w: number; h: number };

/**
 * Pick w×h and cellDur for a time range, and plan inset refinement k×D.
 */
export class GridPlanner {
  constructor(public pixelRatio = 1) {}

  /** Integer k with k² × D = parent cell duration (within ZOOM_K_DUR_EPS). */
  exactZoomK(parentDur: number, D: number): number {
    if (!(parentDur > 0) || !(D > 0)) return 0;
    const k = Math.round(Math.sqrt(parentDur / D));
    if (k < FACTOR_MIN) return 0;
    if (Math.abs(k * k * D - parentDur) > ZOOM_K_DUR_EPS) return 0;
    return k;
  }

  /** Every parent pixel covers an equal share of the selected half-open range. */
  pickGrid(durationMs: number, { w, h }: RasterSize): GridSpec {
    const cells = w * h;
    return { w, h, cells, cellDur: durationMs / cells, leftover: 0 };
  }

  /** The Unix overview uses the largest square that fits both axes. */
  parentBox(mode: ModeId, w: number, h: number): RasterSize {
    if (mode === 'epoch') {
      const side = Math.min(w, h);
      return { w: side, h: side };
    }
    return { w, h };
  }

  /** Do not let the inset greatly out-resolve the parent or the CSS tile. */
  insetCellCap(srcW: number, srcH: number, cssWidth: number, parentW: number, parentH: number): number {
    const cellsAcross = cssWidth / INSET_CELL_CSS_PX;
    const tileCells = Math.floor(cellsAcross * cellsAcross * srcH / srcW);
    const parentCells = parentW * parentH;
    return parentCells > 0 ? Math.min(tileCells, Math.ceil(parentCells * ZOOM_RES_MAX)) : tileCells;
  }

  /** Fill the tile; prefer D ≤ 1s without a huge inset grid. */
  chooseZoomK(parentDur: number, srcW: number, srcH: number, cssWidth: number, parentW: number, parentH: number): number {
    const cap = this.insetCellCap(srcW, srcH, cssWidth, parentW, parentH);
    const kFit = Math.floor(Math.sqrt(cap / (srcW * srcH)));
    const kFine = Math.max(1, Math.floor(Math.sqrt(parentDur / INSET_MIN_D)));
    return Math.min(kFit, kFine);
  }

  /** Skip a crop when even its unrefined cells would be too small to see. */
  insetPlanForBox(grid: GridSpec, box: CellBox, cssWidth: number): InsetPlan | null {
    const k = this.chooseZoomK(grid.cellDur, box.w, box.h, cssWidth, grid.w, grid.h);
    return k >= 1 ? { k, D: grid.cellDur / (k * k) } : null;
  }

  /** Largest aspect-w/h rectangle that fits in boxW×boxH. */
  letterboxIn(aspect: number, boxW: number, boxH: number): { w: number; h: number } {
    const boxA = boxW / Math.max(1, boxH);
    if (Math.abs(Math.log(boxA / Math.max(1e-6, aspect))) < 0.02) {
      return { w: boxW, h: boxH };
    }
    if (boxA > aspect) {
      return { w: Math.max(MIN_CSS_PX, Math.round(boxH * aspect)), h: boxH };
    }
    return { w: boxW, h: Math.max(MIN_CSS_PX, Math.round(boxW / aspect)) };
  }

  /** CSS box of the refined block inside the Fit tile. */
  insetLetterbox(boxW: number, boxH: number, k: number, tileW: number, tileH: number): { cssW: number; cssH: number } {
    const w = boxW * k, h = boxH * k;
    const box = this.letterboxIn(w / Math.max(1, h), tileW, tileH);
    return { cssW: box.w, cssH: box.h };
  }
}

export const grids = new GridPlanner();
