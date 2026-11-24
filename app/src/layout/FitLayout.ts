import {
  CAPTION_FALLBACK,
  CAPTION_MIN, CAPTION_PAD, CHROME_BASE, CHROME_TOP_GAP, FIT_PAD,
  STAGE_GUTTER, STAGE_MIN_W, STAGE_USE_CLIENT_MIN,
  STACK_COL_GAP, STACK_ROW_FRAME, TILE_MIN,
} from '../constants';
import type { FitPack } from '../types';
import type { TimeMap } from '../map/TimeMap';

export type Slot = { block: HTMLDivElement; map: TimeMap };

/** Pack one or two maps into the viewport without scrolling. */
export class FitLayout {
  constructor(private stage: HTMLElement) {}

  /** Device upright — do not trust a collapsed stage or a short Chrome innerHeight. */
  pageIsPortrait(): boolean {
    if (typeof window.matchMedia === 'function') {
      if (window.matchMedia('(orientation: portrait)').matches) return true;
      if (window.matchMedia('(orientation: landscape)').matches) return false;
    }
    const sw = screen && screen.width, sh = screen && screen.height;
    if (sw && sh && sw !== sh) return sh > sw;
    return window.innerHeight >= window.innerWidth;
  }

  /** Fullscreen API (F11 on the document, or element.requestFullscreen). */
  pageIsFullscreen(): boolean {
    const doc = document as Document & { webkitFullscreenElement?: Element; msFullscreenElement?: Element };
    return !!(document.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement);
  }

  /** F chrome-off or OS/browser fullscreen — maps keep the caption strip. */
  captionsHidden(chromeHidden: boolean): boolean {
    return chromeHidden || this.pageIsFullscreen();
  }

  /** Caption height reserved under the tile. */
  captionExtra(slot: Slot, chromeHidden: boolean): number {
    if (this.captionsHidden(chromeHidden)) return 0;
    const el = slot.block.querySelector('.caption');
    if (!el) return CAPTION_FALLBACK;
    return Math.max(CAPTION_MIN, Math.ceil(el.getBoundingClientRect().height) + CAPTION_PAD);
  }

  /** Usable stage width, never below STAGE_MIN_W. */
  stageWidth(): number {
    return Math.max(STAGE_MIN_W, Math.round(this.stage.clientWidth || document.documentElement.clientWidth - STAGE_GUTTER));
  }

  /** Top bar + caption slack when the stage box is unknown. */
  chromeHeight(): number {
    let h = CHROME_BASE;
    const top = document.querySelector('.top-bar');
    const th = top ? top.getBoundingClientRect().height : 0;
    if (th > 0) h += th + CHROME_TOP_GAP;
    return h;
  }

  /** Stage inner box in Fit mode. */
  availBox(): { w: number; h: number } {
    const st = getComputedStyle(this.stage);
    const pl = parseFloat(st.paddingLeft) || 0;
    const pr = parseFloat(st.paddingRight) || 0;
    const pt = parseFloat(st.paddingTop) || 0;
    const pb = parseFloat(st.paddingBottom) || 0;
    const w = this.stage.clientWidth - pl - pr;
    const h = this.stage.clientHeight - pt - pb;
    if (w > STAGE_USE_CLIENT_MIN && h > STAGE_USE_CLIENT_MIN) return { w, h };
    return {
      w: this.stageWidth(),
      h: Math.max(STAGE_MIN_W, window.innerHeight - this.chromeHeight()),
    };
  }

  /** Horizontal padding from a map to the window edge (body + stage). */
  stageEdgeX(): number {
    const body = getComputedStyle(document.body);
    const st = getComputedStyle(this.stage);
    const bodyX = Math.max(parseFloat(body.paddingLeft) || 0, parseFloat(body.paddingRight) || 0);
    const stageX = Math.max(parseFloat(st.paddingLeft) || 0, parseFloat(st.paddingRight) || 0, FIT_PAD);
    return bodyX + stageX;
  }

  /** Between row tiles; >= stage edge, plus frames so they do not overlap. */
  rowStackGap(widths?: number[]): number {
    const minGap = this.stageEdgeX() + STACK_ROW_FRAME;
    if (!widths) return minGap;
    const free = this.availBox().w - widths[0] - widths[1];
    // Distribute spare space between the outer margins and the framed centre gap.
    return Math.min(free, Math.round(minGap + (free - minGap) / 3));
  }

  packAspects(availW: number, availH: number, aspects: number[], caps: number[]): FitPack {
    const n = aspects.length;
    if (!n) return { dir: 'col', widths: [], heights: [] };
    const capMax = Math.max.apply(null, caps);
    const capSum = caps.reduce((a, b) => a + b, 0);
    const colGap = n > 1 ? STACK_COL_GAP : 0;
    const rowGap = n > 1 ? this.rowStackGap() : 0;

    if (n === 1) {
      const r = 1 / aspects[0];
      const w = Math.max(TILE_MIN, Math.min(availW, Math.floor((availH - caps[0]) / Math.max(1e-6, r))));
      return { dir: 'col', widths: [w], heights: [Math.max(TILE_MIN, Math.round(w * r))] };
    }

    const hBudget = Math.max(TILE_MIN, availH - capSum - colGap);
    const colInv = aspects.reduce((s, a) => s + 1 / Math.max(1e-6, a), 0);
    const colW = Math.max(TILE_MIN, Math.min(availW, Math.floor(hBudget / Math.max(1e-6, colInv))));
    const colHeights = aspects.map((a) => Math.max(TILE_MIN, Math.round(colW / a)));
    const col: FitPack = {
      dir: 'col',
      widths: aspects.map(() => colW),
      heights: colHeights,
      area: colHeights.reduce((s, h) => s + colW * h, 0),
    };

    const wBudget = Math.max(TILE_MIN, availW - rowGap);
    const rowSumA = aspects.reduce((s, a) => s + a, 0);
    const rowH = Math.max(TILE_MIN, Math.min(
      Math.floor(availH - capMax),
      Math.floor(wBudget / Math.max(1e-6, rowSumA)),
    ));
    const rowWidths = aspects.map((a) => Math.max(TILE_MIN, Math.round(rowH * a)));
    const row: FitPack = {
      dir: 'row',
      widths: rowWidths,
      heights: aspects.map(() => rowH),
      area: rowWidths.reduce((s, w) => s + w * rowH, 0),
    };

    if (this.pageIsPortrait()) return col;
    return (row.area ?? 0) > (col.area ?? 0) ? row : col;
  }

  /** Fit budget is tileW×tileH; canvas letterboxes to the grid. */
  applySlotBox(slot: Slot, tileW: number, tileH: number, chromeHidden: boolean): void {
    slot.block.style.width = tileW + 'px';
    slot.block.style.height = (tileH + this.captionExtra(slot, chromeHidden)) + 'px';
  }

  /** Fit is the only layout; class drives the CSS lock. */
  applyLayoutClass(): void {
    document.documentElement.classList.add('fit-mode');
    document.body.classList.add('fit-mode');
  }
}
