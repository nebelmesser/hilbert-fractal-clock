import { curves } from '../curve/HilbertCurve';
import {
  boundStrokeFromFill, cellFillPixel, innerCurId, packedToRgb, pastColorAt, resolveInner, resolveRamp,
} from '../theme/pastRamp';
import type { CellBox, MapLayout, ThemeColors } from '../types';
import { unitRegions } from './unitRegions';

type FillBuf = { w: number; h: number; img: ImageData; buf: Uint32Array; cellLayer?: CanvasRenderingContext2D };
type ChangedCells = { start: number; end: number; previousCurId: number | null };

/** Paint past / future / live / surplus cells into the base ImageData layer. */
export class FillRenderer {
  private bufs = new WeakMap<CanvasRenderingContext2D, FillBuf>();

  /**
   * Fill along the curve up to now.
   * Elapsed first-level blocks use the last elapsed fraction of
   * `--past-from` → `--past-mid` → `--past-to`; the live L1 block is `--cur-past`.
   * The elapsed part of the live L2 block (parent's second unit on the inset) is `--cur-inner`.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    layout: MapLayout,
    now: number,
    theme: ThemeColors,
    curId: number | null,
    changed?: ChangedCells,
  ): CellBox | undefined {
    const { grid, g, cellStart } = layout;
    const rec = this.buffer(ctx, grid.w, grid.h);
    const buf = rec.buf;
    const { ids, minId, maxId, pinkId } = resolveRamp(layout, curId);
    const inner = resolveInner(layout);
    const innerId = innerCurId(layout, now);
    const innerIds = inner ? inner.ids : null;
    const n = grid.cells;
    const dur = grid.cellDur;
    const colorAt = ids ? pastColorAt(theme, minId, maxId, pinkId, curId) : null;
    // putImageData ignores transforms. Stage the cell colours only when a cell
    // covers multiple output pixels, so the full-size parent keeps its direct write.
    const scaled = grid.w !== ctx.canvas.width || grid.h !== ctx.canvas.height;
    if (scaled && !rec.cellLayer) {
      const cells = document.createElement('canvas');
      cells.width = grid.w;
      cells.height = grid.h;
      rec.cellLayer = cells.getContext('2d', { alpha: false })!;
    }
    const target = scaled ? rec.cellLayer! : ctx;
    const redrawBounds = changed && changed.previousCurId !== curId && colorAt &&
      this.retintOuterUnits(target, layout, theme, changed, curId, colorAt);
    const box = changed ? this.changedBox(layout, changed) : { x: 0, y: 0, w: grid.w, h: grid.h };
    // A ramp change paints uniform blocks directly on the canvas. Recompute
    // every pixel we upload, including neighbours inside the bounding box.
    for (let y = box.y; y < box.y + box.h; y++) {
      const row = y * grid.w;
      for (let p = row + box.x; p < row + box.x + box.w; p++) {
        const i = g.at[p];
        if (i < 0 || i >= n) {
          buf[p] = theme.surplus;
          continue;
        }
        buf[p] = cellFillPixel(
          theme, now, cellStart[i], dur, ids ? ids[i] : 0, curId,
          innerIds ? innerIds[i] : undefined, innerId, colorAt,
        );
      }
    }
    target.putImageData(rec.img, 0, 0, box.x, box.y, box.w, box.h);
    if (scaled) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(target.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    return changed && !redrawBounds ? box : undefined;
  }

  private changedBox({ g, grid }: MapLayout, { start, end }: ChangedCells): CellBox {
    let left = grid.w, top = grid.h, right = 0, bottom = 0;
    for (let i = start; i < end; i++) {
      left = Math.min(left, g.xs[i]);
      right = Math.max(right, g.xs[i]);
      top = Math.min(top, g.ys[i]);
      bottom = Math.max(bottom, g.ys[i]);
    }
    return { x: left, y: top, w: right - left + 1, h: bottom - top + 1 };
  }

  /** At the top of an hour the past ramp moves. Outside the moving front
   * each unit has a uniform fill, and its edges only depend on light vs dark.
   */
  private retintOuterUnits(
    target: CanvasRenderingContext2D, layout: MapLayout, theme: ThemeColors, changed: ChangedCells,
    curId: number | null, colorAt: (id: number) => number,
  ): boolean {
    const { grid, g, levelIds } = layout;
    const { previousCurId } = changed;
    const prev = resolveRamp(layout, previousCurId);
    const previousColor = pastColorAt(theme, prev.minId, prev.maxId, prev.pinkId, previousCurId);
    let redrawBounds = false;
    const retint = (from: number, to: number, before: number, after: number) => {
      if (from >= to || before === after) return;
      if (boundStrokeFromFill(before, 1) !== boundStrokeFromFill(after, 1)) redrawBounds = true;
      target.fillStyle = packedToRgb(after);
      curves.forEachRangeBox(g, grid.w, grid.h, from, to, ({ x, y, w, h }) => target.fillRect(x, y, w, h));
    };
    for (const [id, region] of unitRegions(layout, levelIds[0])) {
      for (const { start, end } of region.runs) {
        retint(start, Math.min(end, changed.start), previousColor(id), colorAt(id));
        retint(Math.max(start, changed.end), end,
          id === previousCurId ? theme.curFuture : theme.future,
          id === curId ? theme.curFuture : theme.future);
      }
    }
    return redrawBounds;
  }

  /** Reuse ImageData per canvas so speedup does not allocate a full grid every tick. */
  private buffer(ctx: CanvasRenderingContext2D, w: number, h: number): FillBuf {
    let rec = this.bufs.get(ctx);
    if (!rec || rec.w !== w || rec.h !== h) {
      const img = ctx.createImageData(w, h);
      rec = { w, h, img, buf: new Uint32Array(img.data.buffer) };
      this.bufs.set(ctx, rec);
    }
    return rec;
  }
}
