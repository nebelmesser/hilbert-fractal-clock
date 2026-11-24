import { BOUND_SEGMENTS_PER_PATH } from '../constants';
import { boundStrokeFromFill, innerCurId, pastColorAt, resolveInner, resolveRamp } from '../theme/pastRamp';
import type { CellBox, MapLayout, ThemeColors } from '../types';

/** Flat edge list: cell index + raster rectangle, 5 numbers per edge. */
type EdgeList = number[];

type BoundGeom = {
  width: number;
  height: number;
  levels: EdgeList[];
  inherit: EdgeList[];
};

/** Stroke unit edges: local ladder plus inherited coarser units on the inset. */
export class BoundRenderer {
  private geom = new WeakMap<MapLayout, BoundGeom>();

  /**
   * Up to 3 local levels + inherited coarser edges on the inset.
   * 3rd-order and anything finer than the labels are hairlines.
   * Stroke color is the cell fill plus `--bound-N-alpha` (white on dark, black on past).
   */
  paint(
    ctx: CanvasRenderingContext2D,
    layout: MapLayout,
    theme: ThemeColors,
    now = 0,
    curId: number | null = null,
    dirty?: CellBox,
  ): void {
    const { grid, levels, levelIds, inherit, cellStart } = layout;
    const { width, height } = ctx.canvas;
    const cw = width / grid.w;
    const ch = height / grid.h;
    let search: CellBox | undefined;
    if (dirty) {
      // Each rectangle stays inside its owning cell. Clear and refill exactly
      // the same snapped area, including the neighbours sharing a boundary.
      search = { x: dirty.x - 1, y: dirty.y - 1, w: dirty.w + 2, h: dirty.h + 2 };
      const { x, y, w, h } = search;
      const left = Math.round(x * cw), top = Math.round(y * ch);
      ctx.clearRect(left, top, Math.round((x + w) * cw) - left, Math.round((y + h) * ch) - top);
    } else {
      ctx.clearRect(0, 0, width, height);
    }
    const labelLi = layout.labelLevel || 0;
    const { ids: ids0, minId, maxId, pinkId } = resolveRamp(layout, curId);
    const inner = resolveInner(layout);
    const innerId = innerCurId(layout, now);
    const dur = grid.cellDur;
    const colorAt = ids0 ? pastColorAt(theme, minId, maxId, pinkId, curId) : null;
    const futureKey = 0x7fffffff;
    const curFutureKey = 0x7ffffffe;
    const innerKey = 0x7ffffffd;
    const rec = this.geometry(layout, width, height, search);
    for (let li = levels.length - 1; li >= 0; li--) {
      // 3rd level, or anything finer than the labels (minutes under hour numbers).
      const hair = li >= 2 || li > labelLi;
      const alpha = hair ? theme.boundAlpha3 : (li === 0 ? theme.boundAlpha1 : theme.boundAlpha2);
      const edges = rec.levels[li];
      if (!ids0 || !colorAt) {
        this.fillEdges(ctx, edges, () => 0, () => boundStrokeFromFill(theme.future, alpha));
        continue;
      }
      const strokeMemo = new Map<number, string>();
      this.fillEdges(
        ctx, edges,
        (i) => {
          if (now >= cellStart[i] + dur) {
            if (inner && innerId != null && inner.ids[i] === innerId) return innerKey;
            return ids0[i];
          }
          if (curId != null && ids0[i] === curId) return curFutureKey;
          return futureKey;
        },
        (key) => {
          let s = strokeMemo.get(key);
          if (s) return s;
          if (key === futureKey) s = boundStrokeFromFill(theme.future, alpha);
          else if (key === curFutureKey) s = boundStrokeFromFill(theme.curFuture, alpha);
          else if (key === innerKey) s = boundStrokeFromFill(theme.curInner, alpha);
          else s = boundStrokeFromFill(colorAt(key), alpha);
          strokeMemo.set(key, s);
          return s;
        },
      );
    }
    if (inherit) {
      for (let i = 0; i < inherit.length; i++) {
        this.fillEdges(ctx, rec.inherit[i], () => 0, () => theme.bound0);
      }
    }
  }

  /** Neighbour walk is cached per layout + raster size; speedup only rekeys and restrokes. */
  private geometry(layout: MapLayout, width: number, height: number, search?: CellBox): BoundGeom {
    const { grid, levelIds, inherit } = layout;
    let rec = this.geom.get(layout);
    if (!search && rec && rec.width === width && rec.height === height) return rec;
    rec = {
      width,
      height,
      levels: levelIds.map((ids) => this.collectEdges(layout, width, height, ids, search)),
      inherit: inherit ? inherit.map((ids) => this.collectEdges(layout, width, height, ids, search)) : [],
    };
    if (!search) this.geom.set(layout, rec);
    return rec;
  }

  /** One-pixel right and bottom edges, owned by the cell above or to the left. */
  private collectEdges(layout: MapLayout, width: number, height: number, ids: Int32Array, search?: CellBox): EdgeList {
    const { grid, g } = layout;
    const cw = width / grid.w;
    const ch = height / grid.h;
    const at = g.at;
    const nCells = grid.cells;
    const out: number[] = [];
    const left = Math.max(0, search?.x ?? 0), top = Math.max(0, search?.y ?? 0);
    const right = search ? Math.min(grid.w, search.x + search.w) : grid.w;
    const bottom = search ? Math.min(grid.h, search.y + search.h) : grid.h;
    for (let y = top; y < bottom; y++) {
      const y0 = Math.round(y * ch), y1 = Math.round((y + 1) * ch);
      if (y0 === y1) continue;
      for (let x = left; x < right; x++) {
        const pos = y * grid.w + x;
        const i = at[pos];
        if (i < 0 || i >= nCells) continue;
        const id = ids[i];
        const r = x + 1 < grid.w ? at[pos + 1] : -1;
        const b = y + 1 < grid.h ? at[pos + grid.w] : -1;
        const rightEdge = r >= 0 && r < nCells && ids[r] !== id;
        const bottomEdge = b >= 0 && b < nCells && ids[b] !== id;
        if (!rightEdge && !bottomEdge) continue;
        const x0 = Math.round(x * cw), x1 = Math.round((x + 1) * cw);
        if (x0 === x1) continue;
        if (rightEdge) out.push(i, x1 - 1, y0, 1, y1 - y0);
        // Give the shared corner to the vertical edge, including across path batches.
        const bottomWidth = x1 - x0 - (rightEdge ? 1 : 0);
        if (bottomEdge && bottomWidth > 0) out.push(i, x0, y1 - 1, bottomWidth, 1);
      }
    }
    return out;
  }

  private fillEdges(
    ctx: CanvasRenderingContext2D,
    edges: EdgeList,
    keyOf: (i: number) => number,
    colorOf: (key: number) => string,
  ): void {
    const buckets = new Map<number, number[]>();
    for (let e = 0; e < edges.length; e += 5) {
      const key = keyOf(edges[e]);
      let pts = buckets.get(key);
      if (!pts) { pts = []; buckets.set(key, pts); }
      pts.push(edges[e + 1], edges[e + 2], edges[e + 3], edges[e + 4]);
    }
    for (const [key, pts] of buckets) {
      ctx.fillStyle = colorOf(key);
      // A full day's future seconds can share a million edges of one colour.
      // Keep each path small enough for the canvas backend.
      const batchSize = 4 * BOUND_SEGMENTS_PER_PATH;
      for (let start = 0; start < pts.length; start += batchSize) {
        const end = Math.min(start + batchSize, pts.length);
        ctx.beginPath();
        for (let k = start; k < end; k += 4) {
          ctx.rect(pts[k], pts[k + 1], pts[k + 2], pts[k + 3]);
        }
        ctx.fill();
      }
    }
  }
}
