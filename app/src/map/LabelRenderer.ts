import {
  LABEL_ECHO_ALPHA, LABEL_ECHO_EMPTY_ALPHA, LABEL_ECHO_LIVE_ALPHA,
  LABEL_FALLBACK_PX, LABEL_FONT, LABEL_FONT_STACK, LABEL_LIVE_MS, LABEL_MAX_PX, LABEL_TINY_FRAC,
} from '../constants';
import {
  LabelPlacer, eraseFrameBand, pickSharedLabelFont, zoomFramePadCells,
  type GlyphMetrics, type LabelGeometry,
} from '../labels/LabelPlacer';
import { forEachRoom, regionMask, unitRegions, type FillSplit, type UnitRegion } from './unitRegions';
import { monthAbbrev } from '../time/format';
import { innerCurId, pastColorAt, rampCurId, resolveInner, resolveRamp } from '../theme/pastRamp';
import type { CellBox, MapLayout, ThemeColors, TimeUnit } from '../types';

export type LiveLabelCache = {
  slot: number;
  text: string;
  geometry: LabelGeometry;
  ox: number;
  oy: number;
  onFilled: boolean;
  zoomKey: string;
};

export type PinnedPlaces = Map<string, LabelGeometry>;

type Item = {
  n: number;
  color: string;
  liveColors?: { filled: string; empty: string };
  geometry: LabelGeometry;
  variants: Array<{ text: string; glyph: GlyphMetrics; maxFont: number }>;
  ox: number;
  oy: number;
};

type LayerOpts = {
  zoomBox: CellBox | null;
  liveLabel: LiveLabelCache | null;
  labelPlaces: PinnedPlaces | null;
  keyPrefix: string;
  capPx: number | null;
  alphas?: { filled: number; empty: number; live?: number };
  innerIds: Int32Array | null;
  innerId: number | null;
  innerUnitId: string | null;
  hideLiveHour: boolean;
};

/** Fit the shared text scale, then maximize each label's clearance from its boundaries. */
export class LabelRenderer {
  /** Bind the geometry solver used for mask → measured text. */
  constructor(private placer: LabelPlacer) {}

  /**
   * One maximal font that fits all retained regions, using measured ink bounds.
   * Only up to three much-smaller regions may stay unlabeled.
   * Months: full English name when it fits; else first three letters.
   * Live glyph stays `--label-live*`. Other glyphs use the block fill plus `--label-*-alpha`.
   * On the inset, the parent unit is drawn first (faint, uncapped) under the local labels.
   */
  paint(
    ctx: CanvasRenderingContext2D,
    layout: MapLayout,
    cssW: number,
    cssH: number,
    now: number,
    theme: ThemeColors,
    timeLapse: boolean,
    liveLabel: LiveLabelCache | null,
    labelPlaces: PinnedPlaces | null,
    zoomBox: CellBox | null = null,
    echoLive: LiveLabelCache | null = null,
    overlay = false,
  ): { liveLabel: LiveLabelCache | null; echoLive: LiveLabelCache | null; labelPlaces: PinnedPlaces | null } {
    ctx.clearRect(0, 0, cssW, cssH);
    const { grid, levels, labelLevel, echo } = layout;
    if (!grid) return { liveLabel, echoLive, labelPlaces };
    const cw = cssW / grid.w;
    const ch = cssH / grid.h;
    const t0 = layout.ramp ? layout.ramp.start : 0;
    const t1 = layout.ramp ? layout.ramp.end : Number.POSITIVE_INFINITY;
    const curId = rampCurId(layout, now, t0, t1);
    const { ids: ids0, minId, maxId, pinkId } = resolveRamp(layout, curId);
    const colorAt = ids0 ? pastColorAt(theme, minId, maxId, pinkId, curId) : null;
    const inner = resolveInner(layout);
    const innerId = innerCurId(layout, now);
    let nextPlaces = labelPlaces;
    let nextEcho = echoLive;

    if (echo) {
      const painted = this.paintLayer(ctx, layout, echo.unit, echo.ids, cw, ch, now, theme, timeLapse, curId, colorAt, {
        zoomBox: null,
        liveLabel: echoLive,
        labelPlaces: nextPlaces,
        keyPrefix: 'echo:',
        capPx: null,
        alphas: { filled: LABEL_ECHO_ALPHA, empty: LABEL_ECHO_EMPTY_ALPHA, live: LABEL_ECHO_LIVE_ALPHA },
        innerIds: inner ? inner.ids : null,
        innerId,
        innerUnitId: inner ? inner.unit.id : null,
        hideLiveHour: false,
      });
      nextEcho = timeLapse ? echoLive : painted.liveLabel;
      nextPlaces = painted.labelPlaces;
    }

    if (!levels.length) return { liveLabel, echoLive: nextEcho, labelPlaces: nextPlaces };
    const li = labelLevel || 0;
    const unit = levels[li];
    const ids = layout.levelIds[li];
    if (!unit || !ids) return { liveLabel, echoLive: nextEcho, labelPlaces: nextPlaces };
    const local = this.paintLayer(ctx, layout, unit, ids, cw, ch, now, theme, timeLapse, curId, colorAt, {
      zoomBox,
      liveLabel,
      labelPlaces: nextPlaces,
      keyPrefix: '',
      capPx: LABEL_MAX_PX,
      innerIds: inner ? inner.ids : null,
      innerId,
      innerUnitId: inner ? inner.unit.id : null,
      hideLiveHour: overlay && unit.id === 'hour',
    });
    return {
      liveLabel: timeLapse ? liveLabel : local.liveLabel,
      echoLive: nextEcho,
      labelPlaces: local.labelPlaces,
    };
  }

  /**
   * One unit: collect allowed regions, solve the layer size, center text, draw.
   */
  private paintLayer(
    ctx: CanvasRenderingContext2D,
    layout: MapLayout,
    unit: TimeUnit,
    ids: Int32Array,
    cw: number,
    ch: number,
    now: number,
    theme: ThemeColors,
    timeLapse: boolean,
    curId: number | null,
    colorAt: ((id: number) => number) | null,
    opts: LayerOpts,
  ): { liveLabel: LiveLabelCache | null; labelPlaces: PinnedPlaces | null } {
    const { grid, cellStart } = layout;
    const regions = unitRegions(layout, ids);
    if (!regions.size) return { liveLabel: opts.liveLabel, labelPlaces: opts.labelPlaces };
    const dur = grid.cellDur;
    const zoomBox = opts.zoomBox;
    const framePad = zoomBox ? zoomFramePadCells(cw, ch) : 0;
    const isMonth = unit.id === 'month';
    const liveSlot = Math.floor(now / LABEL_LIVE_MS);
    const zoomKey = zoomBox ? zoomBox.x + ',' + zoomBox.y + ',' + zoomBox.w + 'x' + zoomBox.h + ':' + framePad : '';
    const front = this.fillSplit(cellStart, dur, now);
    const items: Item[] = [];
    let nextLive = opts.liveLabel;
    let nextPlaces = opts.labelPlaces;
    for (const region of regions.values()) {
      const sample = region.runs[0].start;
      const text = unit.label(cellStart[sample] + dur * 0.5);
      const tMax = cellStart[region.runs[region.runs.length - 1].end - 1] + dur;
      const live = now >= cellStart[sample] && now < tMax;
      if (opts.hideLiveHour && live) continue;
      const { minx: ox, miny: oy } = region;
      const placeKey = opts.keyPrefix + ox + ':' + oy + ':' + text + ':' + zoomKey;
      const pinned = timeLapse || !live;
      let geometry = pinned ? nextPlaces?.get(placeKey) : undefined;
      let onFilled = tMax <= now;
      let split: FillSplit | null = null;
      if (live) {
        let past = 0, future = 0;
        for (const { start, end } of region.runs) {
          past += Math.max(0, Math.min(end, front.pastEnd) - start);
          future += Math.max(0, end - Math.max(start, front.futureStart));
        }
        onFilled = past >= future && past > 0;
        if (!timeLapse && unit.id !== 'second' && past + future > 0) split = front;
        const cached = opts.liveLabel;
        if (!pinned && cached && cached.slot === liveSlot && cached.text === text &&
            cached.ox === ox && cached.oy === oy && cached.onFilled === onFilled && cached.zoomKey === zoomKey) {
          geometry = cached.geometry;
        }
      }
      if (!geometry) {
        geometry = this.regionGeometry(layout, region, ids, split, onFilled, zoomBox, framePad);
        if (pinned) {
          if (!nextPlaces) nextPlaces = new Map();
          nextPlaces.set(placeKey, geometry);
        }
      }
      if (!pinned) nextLive = { slot: liveSlot, text, geometry, ox, oy, onFilled, zoomKey };

      const l1 = ids0Id(layout, sample);
      const inInner = onFilled && opts.innerUnitId === unit.id &&
        opts.innerId != null && opts.innerIds != null && opts.innerIds[sample] === opts.innerId;
      const fill = inInner
        ? theme.curInner
        : onFilled
          ? (colorAt ? colorAt(l1) : theme.past)
          : (curId != null && l1 === curId ? theme.curFuture : theme.future);
      const color = this.placer.labelColor(theme, onFilled, live, fill, opts.alphas);
      const liveColors = split ? {
        filled: this.placer.labelColor(theme, true, true, fill, opts.alphas),
        empty: this.placer.labelColor(theme, false, true, fill, opts.alphas),
      } : undefined;
      const texts = isMonth ? [text, monthAbbrev(text)] : [text];
      const variants = texts.map((variant) => {
        const glyph = this.placer.measureGlyph(ctx, variant);
        return { text: variant, glyph, maxFont: this.placer.maxFont(geometry, glyph, cw, ch) };
      });
      items.push({ n: region.cells, color, liveColors, geometry, variants, ox, oy });
    }

    const scored = items.map((it, i) => ({ i, area: it.n, px: Math.max(...it.variants.map((v) => v.maxFont)) }));
    const picked = pickSharedLabelFont(scored, LABEL_TINY_FRAC, LABEL_FALLBACK_PX);
    // Optical sizing makes system-font ink bounds nonlinear in font size.
    // Reference metrics only bracket the search; every fit and the final
    // placement use ink measured at the actual candidate size.
    const measurements = new Map<number, Map<string, GlyphMetrics>>();
    const glyphAt = (text: string, size: number): GlyphMetrics => {
      let atSize = measurements.get(size);
      if (!atSize) { atSize = new Map(); measurements.set(size, atSize); }
      let glyph = atSize.get(text);
      if (!glyph) { glyph = this.placer.measureGlyph(ctx, text, size); atSize.set(text, glyph); }
      return glyph;
    };
    const fits = (size: number) => items.every((it, i) => !picked.draw.has(i) || it.variants.some((variant) =>
      this.placer.maxFont(it.geometry, glyphAt(variant.text, size), cw, ch) + 1e-7 >= size,
    ));
    let upper = opts.capPx == null ? picked.fontSize : opts.capPx;
    if (opts.capPx == null) while (fits(upper)) upper *= 2;
    let fontSize = upper;
    if (!fits(upper)) {
      let lower = 0;
      for (let iteration = 0; iteration < 20; iteration++) {
        const middle = (lower + upper) / 2;
        if (fits(middle)) lower = middle;
        else upper = middle;
      }
      fontSize = lower;
    }

    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = LABEL_FONT + fontSize + LABEL_FONT_STACK;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      if (!picked.draw.has(i)) continue;
      // Prefer the full name at the solved scale; an abbreviation is just another glyph.
      const variant = it.variants.find((v) =>
        this.placer.maxFont(it.geometry, glyphAt(v.text, fontSize), cw, ch) + 1e-7 >= fontSize,
      )!;
      const glyph = glyphAt(variant.text, fontSize);
      const box = this.placer.placeGlyph(it.geometry, glyph, fontSize, cw, ch)!;
      ctx.fillStyle = it.liveColors && box.onFilled != null
        ? (box.onFilled ? it.liveColors.filled : it.liveColors.empty)
        : it.color;
      ctx.fillText(variant.text,
        (it.ox + box.x + box.w / 2) * cw + (glyph.left - glyph.right) * fontSize / 2,
        (it.oy + box.y + box.h / 2) * ch + (glyph.ascent - glyph.descent) * fontSize / 2);
    }
    return { liveLabel: timeLapse ? opts.liveLabel : nextLive, labelPlaces: nextPlaces };
  }

  /** Keep the current cell out of both label backgrounds, including at a fractional boundary. */
  private fillSplit(times: Float64Array, dur: number, now: number): FillSplit {
    let lo = 0, hi = times.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (times[mid] + dur <= now) lo = mid + 1;
      else hi = mid;
    }
    const pastEnd = lo;
    while (lo < times.length && times[lo] <= now) lo++;
    return { pastEnd, futureStart: lo };
  }

  private regionGeometry(
    layout: MapLayout, region: UnitRegion, ids: Int32Array, split: FillSplit | null,
    onFilled: boolean, zoomBox: CellBox | null, framePad: number,
  ): LabelGeometry {
    const { minx, miny } = region;
    const { xs, ys, mask, future, cx, cy } = regionMask(layout, region, ids, split, zoomBox, framePad);
    const rooms: LabelGeometry['rooms'] = [];
    const collect = (cells: Uint8Array, filled: boolean) => {
      const allowed = zoomBox ? eraseFrameBand(cells, xs, ys, zoomBox, framePad) : cells;
      forEachRoom(allowed, xs, ys, (x, y, w, h) => {
        rooms.push({ x: x - minx, y: y - miny, w, h, area: w * h, onFilled: filled });
      });
    };
    collect(mask, split ? true : onFilled);
    if (future) collect(future, false);
    return { cx, cy, rooms };
  }
}

/** L1 id for color, from the shared ramp when the inset inherits the parent. */
function ids0Id(layout: MapLayout, sample: number): number {
  const ids = layout.ramp ? layout.ramp.ids : layout.levelIds[0];
  return ids ? ids[sample] : 0;
}
