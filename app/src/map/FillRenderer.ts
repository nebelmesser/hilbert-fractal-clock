import { cellFillPixel, innerCurId, pastColorAt, resolveInner, resolveRamp } from '../theme/pastRamp';
import type { CellBox, MapLayout, ThemeColors } from '../types';

type FillBuf = { w: number; h: number; img: ImageData; buf: Uint32Array; cellLayer?: CanvasRenderingContext2D };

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
    changed?: { start: number; end: number },
  ): CellBox | undefined {
    const { grid, g, cellStart } = layout;
    const rec = this.buffer(ctx, grid.w, grid.h);
    const buf = rec.buf;
    if (!changed && grid.leftover) buf.fill(theme.surplus);
    const { ids, minId, maxId, pinkId } = resolveRamp(layout, curId);
    const inner = resolveInner(layout);
    const innerId = innerCurId(layout, now);
    const innerIds = inner ? inner.ids : null;
    const n = grid.cells;
    const dur = grid.cellDur;
    const colorAt = ids ? pastColorAt(theme, minId, maxId, pinkId, curId) : null;
    let left = grid.w, top = grid.h, right = 0, bottom = 0;
    const end = changed?.end ?? n;
    for (let i = changed?.start ?? 0; i < end; i++) {
      const x = g.xs[i], y = g.ys[i];
      if (changed) {
        left = Math.min(left, x); right = Math.max(right, x);
        top = Math.min(top, y); bottom = Math.max(bottom, y);
      }
      const p = x + y * grid.w;
      const t0 = cellStart[i];
      const l1Id = ids ? ids[i] : 0;
      buf[p] = cellFillPixel(
        theme, now, t0, dur, l1Id, curId,
        innerIds ? innerIds[i] : undefined, innerId, colorAt,
      );
    }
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
    const box = changed ? { x: left, y: top, w: right - left + 1, h: bottom - top + 1 } : undefined;
    if (box) target.putImageData(rec.img, 0, 0, box.x, box.y, box.w, box.h);
    else target.putImageData(rec.img, 0, 0);
    if (scaled) {
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(target.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
    }
    return box;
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
