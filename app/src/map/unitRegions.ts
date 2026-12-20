import { curves } from '../curve/HilbertCurve';
import { forEachHistRect } from '../labels/LabelPlacer';
import type { CellBox, MapLayout } from '../types';

export type FillSplit = { pastEnd: number; futureStart: number };

export type UnitRegion = {
  runs: Array<{ start: number; end: number }>;
  cells: number; minx: number; miny: number; maxx: number; maxy: number;
};

const cachedRegions = new WeakMap<Int32Array, Map<number, UnitRegion>>();

/** Cells grouped by unit id, with a bounding box. Cached — the groups do not move. */
export function unitRegions(layout: MapLayout, ids: Int32Array): Map<number, UnitRegion> {
  const hit = cachedRegions.get(ids);
  if (hit) return hit;
  const { grid, g } = layout;
  const groups = new Map<number, UnitRegion>();
  for (let start = 0; start < grid.cells;) {
    const id = ids[start];
    let rec = groups.get(id);
    if (!rec) {
      rec = { runs: [], cells: 0, minx: g.xs[start], miny: g.ys[start], maxx: g.xs[start], maxy: g.ys[start] };
      groups.set(id, rec);
    }
    let end = start;
    while (end < grid.cells && ids[end] === id) {
      const x = g.xs[end], y = g.ys[end];
      if (x < rec.minx) rec.minx = x;
      if (y < rec.miny) rec.miny = y;
      if (x > rec.maxx) rec.maxx = x;
      if (y > rec.maxy) rec.maxy = y;
      end++;
    }
    rec.runs.push({ start, end });
    rec.cells += end - start;
    start = end;
  }
  cachedRegions.set(ids, groups);
  return groups;
}

/** Between consecutive partition edges the entire rectangle has the same fill. */
function regionCuts({ grid, g }: MapLayout, region: UnitRegion, split: FillSplit | null) {
  const xs = new Set<number>(), ys = new Set<number>();
  const add = ({ x, y, w, h }: CellBox) => {
    xs.add(x).add(x + w);
    ys.add(y).add(y + h);
  };
  for (const { start, end } of region.runs) {
    if (split) {
      curves.forEachRangeBox(g, grid.w, grid.h, start, Math.min(end, split.pastEnd), add);
      curves.forEachRangeBox(g, grid.w, grid.h, Math.max(start, split.pastEnd), Math.min(end, split.futureStart), add);
      curves.forEachRangeBox(g, grid.w, grid.h, Math.max(start, split.futureStart), end, add);
    } else {
      curves.forEachRangeBox(g, grid.w, grid.h, start, end, add);
    }
  }
  return { xs, ys };
}

/** Sample each rectangle once, retaining exact cell coordinates for glyphs and outlines. */
export function regionMask(
  layout: MapLayout, region: UnitRegion, ids: Int32Array, split: FillSplit | null = null,
  zoomBox: CellBox | null = null, framePad = 0,
) {
  const { grid, g } = layout;
  const { minx, miny, maxx, maxy } = region;
  // Insets have their own refined walk, so sample each of their cells.
  const cuts = layout.inherit ? null : regionCuts(layout, region, split);
  if (cuts && zoomBox) {
    for (const x of [zoomBox.x, zoomBox.x + zoomBox.w]) cuts.xs.add(x - framePad).add(x + framePad);
    for (const y of [zoomBox.y, zoomBox.y + zoomBox.h]) cuts.ys.add(y - framePad).add(y + framePad);
  }
  const axis = (cuts: Set<number> | undefined, min: number, max: number) => cuts
    ? [...cuts].filter((v) => v >= min && v <= max + 1).sort((a, b) => a - b)
    : Array.from({ length: max - min + 2 }, (_, i) => min + i);
  const xs = axis(cuts?.xs, minx, maxx), ys = axis(cuts?.ys, miny, maxy);
  const bw = xs.length - 1, bh = ys.length - 1;
  const mask = new Uint8Array(bw * bh);
  const future = split ? new Uint8Array(mask.length) : null;
  const id = ids[region.runs[0].start];
  let sx = 0, sy = 0;
  for (let y = 0; y < bh; y++) {
    for (let x = 0; x < bw; x++) {
      const i = g.at[ys[y] * grid.w + xs[x]];
      if (i < 0 || i >= grid.cells || ids[i] !== id) continue;
      const area = (xs[x + 1] - xs[x]) * (ys[y + 1] - ys[y]);
      sx += ((xs[x] + xs[x + 1]) / 2 - minx) * area;
      sy += ((ys[y] + ys[y + 1]) / 2 - miny) * area;
      if (!split || i < split.pastEnd) mask[y * bw + x] = 1;
      else if (future && i >= split.futureStart) future[y * bw + x] = 1;
    }
  }
  return { xs, ys, mask, future, cx: sx / region.cells, cy: sy / region.cells };
}

/** A maximal rectangle in the compressed mask expands to a maximal room in cells. */
export function forEachRoom(
  mask: Uint8Array, xs: number[], ys: number[],
  visit: (x: number, y: number, w: number, h: number) => void,
): void {
  forEachHistRect(mask, xs.length - 1, ys.length - 1, (col, row, cols, rows) => {
    visit(xs[col], ys[row], xs[col + cols] - xs[col], ys[row + rows] - ys[row]);
  });
}
