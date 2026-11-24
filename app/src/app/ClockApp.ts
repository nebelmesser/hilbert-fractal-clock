import {
  ARB_DEBOUNCE_MS, ASPECT_MAX, ASPECT_MIN, AVAIL_H_MIN,
  INSET_MAX_D, LOOP_MAX_MS, LOOP_MIN_MS, MS_MIN, ORIENT_RELAYOUT_MS,
  PROBE_ROW_CAP, PINCH_SCALE_EPS, RESIZE_DEBOUNCE_MS, RESIZE_EPS, STAGE_GUTTER, STAGE_MIN_W,
  TILE_MIN, WIDE_STAGE_RATIO, ZOOM_HIDDEN, ZOOM_KEEP_AREA_HI, ZOOM_KEEP_AREA_LO, ZOOM_MIN_AREA,
  ZOOM_IDS,
} from '../constants';
import { curves } from '../curve/HilbertCurve';
import { grids } from '../grid/GridPlanner';
import { FitLayout, type Slot } from '../layout/FitLayout';
import { BoundRenderer } from '../map/BoundRenderer';
import { FillRenderer } from '../map/FillRenderer';
import { HighlightRenderer } from '../map/HighlightRenderer';
import { LabelRenderer } from '../map/LabelRenderer';
import { TimeMap, type MapHost } from '../map/TimeMap';
import { labels } from '../labels/LabelPlacer';
import { clamp } from '../math';
import { browserStorage, FrameStore } from '../persist/FrameStore';
import { Theme } from '../theme/Theme';
import { ClockTime } from '../time/ClockTime';
import {
  advanceEndedCustom, inclusiveDatesToRange, localDateValue, navStamp,
  parseDateInput, rangeForMode, startOfDay,
} from '../time/calendar';
import { ChromeController } from '../ui/ChromeController';
import { drawAllConnectors } from '../ui/connectors';
import { PresetBar } from '../ui/PresetBar';
import type { FitPack, GridSpec, ModeId, TimeRange, ZoomWindow } from '../types';
import { ZoomLadder } from '../zoom/ZoomLadder';

/**
 * Top-level clock: presets, fit layout, zoom lock, tick loop, and persistence.
 * Owns the two map slots and keeps them packed into the viewport.
 */
export class ClockApp {
  private readonly clock: ClockTime;
  private readonly theme = new Theme();
  private readonly store: FrameStore;
  private readonly zoomLadder: ZoomLadder;
  private readonly layout: FitLayout;
  private readonly presets: PresetBar;
  private readonly chrome: ChromeController;
  private readonly host: MapHost;

  private readonly stage: HTMLElement;
  private readonly stackEl: HTMLElement;
  private readonly connectors: SVGSVGElement;
  private readonly arbitraryRow: HTMLElement;
  private readonly arbFrom: HTMLInputElement;
  private readonly arbTo: HTMLInputElement;

  private readonly slots: Slot[] = [];
  private mode: ModeId = 'today';
  private arbitrary: TimeRange | null = null;
  private zoomSizeByMode: Record<ModeId, number> = { today: 0, month: 0, year: 0, epoch: 0, arbitrary: 0 };
  private zoomMsByMode: Record<ModeId, number> = { today: 0, month: 0, year: 0, epoch: 0, arbitrary: 0 };
  private zoomFollowStored = true;
  private lastZoomKey = '';
  private lastNavStamp = '';
  private insetTile: { w: number; h: number } | null = null;
  private lastLayoutWidth = 0;
  private lastLayoutHeight = 0;
  private lastVisibleHeight = 0;
  private resizeTimer = 0;
  private tickTimer = 0;
  private arbTimer = 0;
  private pendingResetZoom = false;

  /**
   * Wire DOM, restore the last frame, and start the tick loop.
   */
  constructor() {
    this.clock = new ClockTime(location.search);
    this.store = new FrameStore(browserStorage());
    this.stage = document.getElementById('stage')!;
    this.stackEl = document.getElementById('map-stack')!;
    this.connectors = document.getElementById('connectors') as unknown as SVGSVGElement;
    this.arbitraryRow = document.getElementById('arbitrary')!;
    this.arbFrom = document.getElementById('arb-from') as HTMLInputElement;
    this.arbTo = document.getElementById('arb-to') as HTMLInputElement;
    this.layout = new FitLayout(this.stage);
    this.zoomLadder = new ZoomLadder(curves, grids, (grid, crop) => {
      if (this.insetTile) return grids.letterboxIn(crop.w / crop.h, this.insetTile.w, this.insetTile.h).w;
      const box = this.layout.availBox();
      const cap = this.layout.captionExtra(this.slots[0], this.chrome.hidden);
      const insetCap = this.slots[1] ? this.layout.captionExtra(this.slots[1], this.chrome.hidden) : cap;
      const pack = this.layout.packAspects(box.w, box.h, [grid.w / grid.h, crop.w / crop.h], [cap, insetCap]);
      return pack.widths[1];
    });
    this.presets = new PresetBar(
      document.getElementById('presets')!,
      (id) => this.setMode(id),
      (dir) => this.nudgeZoomSize(dir),
    );
    this.chrome = new ChromeController(this.stackEl, () => {
      this.lastLayoutWidth = 0;
      this.lastLayoutHeight = 0;
      this.lastVisibleHeight = 0;
      this.relayout();
    });
    this.host = {
      curves, grids, zoom: this.zoomLadder,
      labels: new LabelRenderer(labels),
      fill: new FillRenderer(),
      bounds: new BoundRenderer(),
      highlight: new HighlightRenderer(),
      theme: this.theme,
      clock: this.clock,
      zoomWantArea: (grid) => this.zoomWantArea(grid),
      currentZoomArea: () => this.currentZoomArea(),
      currentZoomMs: () => this.currentZoomMs(),
    };
    this.bindEvents();
    this.boot();
  }

  /** Stored yellow-box area for the active preset. */
  private currentZoomArea(): number {
    return this.zoomSizeByMode[this.mode] || 0;
  }

  /** Locked inset duration; survives reload and Fit grid changes. */
  private currentZoomMs(): number {
    return this.zoomMsByMode[this.mode] || 0;
  }

  /** Cells on this grid that match the locked window duration. */
  private zoomWantArea(grid: GridSpec): number {
    const lock = this.slots[0] && this.slots[0].map && this.slots[0].map._zoomLock;
    const dur = lock && lock.wantMs > 0 ? lock.wantMs : (this.zoomFollowStored ? this.currentZoomMs() : 0);
    if (dur > 0 && dur < 1e14 && grid && grid.cellDur > 0) return dur / grid.cellDur;
    if (!this.zoomFollowStored) return 0;
    const area = this.currentZoomArea();
    if (area >= ZOOM_MIN_AREA && area < 1e14) return area;
    return 0;
  }

  /** Persist the locked duration so reload does not jump a mixed sibling. */
  private persistZoomLevel(grid: GridSpec, wantArea: number, wantMs: number): void {
    if (!(wantMs > 0) || wantMs >= 1e14) return;
    const area = wantArea >= ZOOM_MIN_AREA ? wantArea : Math.round(wantMs / Math.max(1, grid && grid.cellDur || 1));
    this.zoomFollowStored = true;
    if (this.zoomSizeByMode[this.mode] === area && this.zoomMsByMode[this.mode] === wantMs) return;
    this.zoomSizeByMode[this.mode] = area;
    this.zoomMsByMode[this.mode] = wantMs;
    this.saveFrame();
  }

  /** Stored duration is for the old grid — forget it after a real window resize. */
  private forgetZoomOnResize(): void {
    this.zoomFollowStored = false;
    for (const mode of ZOOM_IDS) {
      if (this.zoomSizeByMode[mode] === ZOOM_HIDDEN) continue;
      this.zoomSizeByMode[mode] = 0;
      this.zoomMsByMode[mode] = 0;
    }
    const main = this.slots[0] && this.slots[0].map;
    if (main) main._zoomLock = null;
    this.saveFrame();
  }

  /** Write last preset + custom dates + zoom area/duration per mode. */
  private saveFrame(): void {
    this.store.save({
      mode: this.mode,
      layout: 'fit',
      zoom: this.zoomSizeByMode,
      zoomMs: this.zoomMsByMode,
      arbitrary: this.arbitrary || undefined,
    });
  }

  /** Create map tiles lazily; slot 0 is the parent. */
  private ensureSlot(i: number): Slot {
    while (this.slots.length <= i) {
      const block = document.createElement('div');
      block.className = 'map-block';
      const wrap = document.createElement('div');
      wrap.className = this.slots.length > 0 ? 'map map-zoom' : 'map';
      const cap = document.createElement('div');
      cap.className = 'caption';
      block.appendChild(wrap);
      block.appendChild(cap);
      this.stackEl.appendChild(block);
      this.slots.push({ block, map: new TimeMap(this.host, wrap, cap) });
    }
    this.slots[i].block.style.display = '';
    return this.slots[i];
  }

  /** Hide the inset (and any further) tiles. */
  private hideSlotsFrom(i: number): void {
    for (let k = i; k < this.slots.length; k++) {
      this.slots[k].block.style.display = 'none';
      this.slots[k].map.setZoomHighlight(null);
    }
    if (i <= 1) requestAnimationFrame(() => this.redrawConnectors());
  }

  /** True while the second tile is visible. */
  private insetSlotOn(): boolean {
    return !!(this.slots[1] && this.slots[1].block.style.display !== 'none');
  }

  /** Detect when the inset window must move. */
  private zoomChainKey(now: number): string {
    const main = this.slots[0] && this.slots[0].map;
    if (!main || !main.layout) return '';
    if (!this.insetTile) return 'none';
    if (!main.zoomRange) return this.listZoomLadder(now).uniq.length ? 'need' : 'none';
    if (!main.zoomContainsNow(now)) {
      const dur = main.layout.grid.cellDur;
      const idx = clamp(Math.floor((now - main.start) / dur), 0, main.layout.grid.cells - 1);
      return 'moved:' + idx;
    }
    const b = main.zoomBox;
    return b ? ('box:' + b.x + ',' + b.y + ',' + b.w + 'x' + b.h) : (main.zoomRange.start + '-' + main.zoomRange.end);
  }

  /** Switch preset; abandon a pending custom-date edit. */
  setMode(id: ModeId): void {
    clearTimeout(this.arbTimer);
    this.arbTimer = 0;
    this.mode = id;
    this.arbitraryRow.classList.toggle('open', id === 'arbitrary');
    if (id === 'arbitrary') {
      this.syncArbitraryBounds();
      if (!this.arbitrary) {
        const r = rangeForMode('arbitrary', this.clock.nowMs(), null);
        this.arbitrary = r;
        this.arbFrom.value = localDateValue(r.start);
        this.arbTo.value = localDateValue(r.end - 1);
      }
    }
    this.saveFrame();
    this.lastNavStamp = navStamp(this.clock.nowMs());
    this.presets.render(this.mode);
    this.syncZoomButtons();
    this.relayout();
  }

  /** Retitle D/M/Y at midnight; roll a finished custom range forward. */
  private followLiveCalendar(now: number): void {
    const rolled = advanceEndedCustom(this.arbitrary, now, !!this.arbTimer);
    if (rolled) {
      this.arbitrary = rolled;
      this.arbFrom.value = localDateValue(rolled.start);
      this.arbTo.value = localDateValue(rolled.end - 1);
      this.saveFrame();
    }
    if (navStamp(now) !== this.lastNavStamp) {
      this.lastNavStamp = navStamp(now);
      this.presets.render(this.mode);
      this.syncZoomButtons();
      this.syncArbitraryBounds();
    } else if (rolled) {
      this.syncArbitraryBounds();
    }
    if (rolled && this.mode === 'arbitrary') {
      this.relayout();
      return;
    }
    if (this.mode !== 'today' && this.mode !== 'month' && this.mode !== 'year') return;
    const r = rangeForMode(this.mode, now, this.arbitrary);
    const main = this.slots[0] && this.slots[0].map;
    if (main && main.start === r.start && main.end === r.end) return;
    this.relayout();
  }

  /** Choose space for a zoom leaf using dimensions only, before building either curve. */
  private zoomPack(main: TimeMap, w: number, h: number, cap: number, now: number, area = this.currentZoomArea()): FitPack | null {
    const duration = main.end - main.start;
    const dpr = grids.pixelRatio;
    const box = grids.parentBox(this.mode, w, h - cap);
    const fullCells = Math.round(box.w * dpr) * Math.round(box.h * dpr);
    if (area === ZOOM_HIDDEN || now < main.start || now >= main.end ||
        (area === 0 && duration / fullCells <= INSET_MAX_D)) return null;

    const wide = !this.layout.pageIsPortrait() && w >= h * WIDE_STAGE_RATIO;
    const probeW = wide ? Math.max(STAGE_MIN_W, Math.floor((w - this.layout.rowStackGap()) / 2)) : w;
    const probeH = Math.max(AVAIL_H_MIN, wide ? h - STAGE_GUTTER : Math.floor((h - PROBE_ROW_CAP) / 2));
    const probe = grids.parentBox(this.mode, probeW, probeH);
    const aspect = clamp(probe.w / probe.h, ASPECT_MIN, ASPECT_MAX);
    const grid = grids.pickGrid(duration, { w: Math.round(probe.w * dpr), h: Math.round(probe.w * dpr / aspect) });
    const nowIdx = clamp(Math.floor((now - main.start) / grid.cellDur), 0, grid.cells - 1);
    const levels = this.zoomLadder.ladderLevels(grid, probe.w, main.start, main.end, nowIdx);
    const level = this.zoomLadder.pickLevel(levels, this.zoomWantArea(grid));
    if (!level) return null;
    const insetCap = this.slots[1] ? this.layout.captionExtra(this.slots[1], this.chrome.hidden) : cap;
    return this.layout.packAspects(w, h, [aspect, level.w / level.h], [cap, insetCap]);
  }

  /** Fit the panels before measuring the parent canvas, independent of the selected period. */
  relayout(): void {
    this.layout.applyLayoutClass();
    const now = this.clock.nowMs();
    const range = rangeForMode(this.mode, now, this.arbitrary);
    this.lastLayoutWidth = this.layout.stageWidth();
    this.lastLayoutHeight = this.layoutViewportHeight();
    this.lastVisibleHeight = this.visibleHeight();
    grids.pixelRatio = window.devicePixelRatio || 1;
    const slot = this.ensureSlot(0);
    const main = slot.map;
    main.setRange(range.start, range.end);
    this.lastZoomKey = '';
    this.insetTile = null;
    const { w, h } = this.layout.availBox();
    const cap = this.layout.captionExtra(slot, this.chrome.hidden);
    const pack = this.zoomPack(main, w, h, cap, now);
    this.stackEl.classList.toggle('fit-row', pack?.dir === 'row');
    this.stackEl.classList.toggle('fit-col', pack?.dir === 'col');
    this.stackEl.style.setProperty('--stack-row-gap', (pack?.dir === 'row' ? this.layout.rowStackGap(pack.widths) : 0) + 'px');
    if (pack) {
      this.insetTile = { w: pack.widths[1], h: pack.heights[1] };
      this.layout.applySlotBox(slot, pack.widths[0], pack.heights[0], this.chrome.hidden);
      main.rebuildForCanvas(pack.widths[0], pack.heights[0], this.mode, () => {
        this.updateZoom(this.clock.nowMs(), true);
        this.scheduleTick(0);
      });
    } else {
      this.showSingle(main);
    }
  }

  private showSingle(main: TimeMap): void {
    this.insetTile = null;
    this.stackEl.classList.remove('fit-row', 'fit-col');
    this.hideSlotsFrom(1);
    const slot = this.slots[0];
    slot.block.style.width = '';
    slot.block.style.height = '';
    main.setZoomHighlight(null);
    this.lastZoomKey = 'none';
    const box = this.layout.availBox();
    const w = Math.max(TILE_MIN, Math.floor(box.w));
    const h = Math.max(TILE_MIN, Math.floor(box.h - this.layout.captionExtra(slot, this.chrome.hidden)));
    const fit = grids.parentBox(this.mode, w, h);
    main.rebuildForCanvas(fit.w, fit.h, this.mode, () => {
      this.syncZoomButtons();
      this.scheduleTick(0);
    });
  }

  /** Refine the current leaf inside the space reserved for the inset. */
  private updateZoom(now: number, force = false): void {
    const main = this.slots[0] && this.slots[0].map;
    if (!main || !main.layout) return;
    if (!this.insetTile) {
      main.setZoomHighlight(null);
      this.hideSlotsFrom(1);
      this.lastZoomKey = 'none';
      requestAnimationFrame(() => this.redrawConnectors());
      this.syncZoomButtons();
      return;
    }
    const minute = Math.floor(now / MS_MIN);
    let win: ZoomWindow | null = null;
    if (!force && main._zoomLock && main.zoomContainsNow(now)) {
      win = main.lockedZoomWin();
    }
    if (!win && !force && main._zoomLock) win = main.slideZoomWindow(now);
    if (!win) {
      win = main.pickZoomWindow(now);
      if (!force && win && main._zoomLock && win.depth !== main._zoomLock.depth) {
        win = main.slideZoomWindow(now) || win;
      }
    }
    if (!win && main._zoomLock && main.zoomContainsNow(now)) win = main.lockedZoomWin();
    if (win) {
      const wantMs = (win.wantMs && win.wantMs > 0) ? win.wantMs : (win.wantArea || win.area) * main.layout.grid.cellDur;
      main._zoomLock = {
        depth: win.ladderDepth || win.depth,
        maxArea: win.wantArea || win.maxArea || win.area,
        wantMs,
        wantW: win.wantW ?? win.box.w,
        wantH: win.wantH ?? win.box.h,
        w: win.box.w, h: win.box.h, k: win.k, cssW: main.cssW,
      };
      main._zoomMinute = minute;
      this.persistZoomLevel(main.layout.grid, main._zoomLock.maxArea, wantMs);
    }
    if (!win) {
      this.showSingle(main);
      return;
    }
    const tile = this.insetTile;
    const layoutKey = (win.depth || 0) + ':' + win.box.x + ',' + win.box.y + ':' + win.box.w + 'x' + win.box.h + 'k' + win.k + '@' + tile.w + 'x' + tile.h;
    main.setZoomHighlight(win.box, { start: win.start, end: win.end });
    const slot = this.ensureSlot(1);
    const inset = slot.map;
    main._zoomAspect = main.layout.grid.w / main.layout.grid.h;
    if (force || inset._cropKey !== layoutKey) {
      this.layout.applySlotBox(slot, tile.w, tile.h, this.chrome.hidden);
      inset.rebuildZoom(tile, main.layout, win);
      inset._cropKey = layoutKey;
    }
    this.hideSlotsFrom(2);
    this.lastZoomKey = this.zoomChainKey(now);
    requestAnimationFrame(() => this.redrawConnectors());
    this.syncZoomButtons();
  }

  /** Tree depths, small→large; idx is the locked depth. */
  private listZoomLadder(now: number): { uniq: Array<{ box: { x: number; y: number; w: number; h: number }; w: number; h: number; area: number; k: number; depth: number; start: number; end: number }>; idx: number } {
    const main = this.slots[0] && this.slots[0].map;
    if (!main || !main.layout) return { uniq: [], idx: -1 };
    const { grid } = main.layout;
    const cssW = main.tileW || main.cssW;
    const nowIdx = (now >= main.start && now < main.end)
      ? clamp(Math.floor((now - main.start) / grid.cellDur), 0, grid.cells - 1)
      : 0;
    const levels = this.zoomLadder.ladderLevels(grid, cssW, main.start, main.end, nowIdx);
    const uniq = [];
    for (let t = 0; t < levels.length; t++) {
      const L = levels[t];
      uniq.push({
        box: { x: 0, y: 0, w: L.w, h: L.h },
        w: L.w,
        h: L.h,
        area: L.area,
        k: L.k,
        depth: L.depth,
        start: 0,
        end: 0,
      });
    }
    uniq.sort((a, b) => a.area - b.area);
    const lock = main._zoomLock;
    let idx = -1;
    if (lock && lock.depth >= 1) {
      for (let i = 0; i < uniq.length; i++) {
        if (uniq[i].depth !== lock.depth) continue;
        if (lock.maxArea >= ZOOM_MIN_AREA) {
          const a = uniq[i].area;
          if (a < lock.maxArea * ZOOM_KEEP_AREA_LO || a > lock.maxArea * ZOOM_KEEP_AREA_HI) continue;
        }
        idx = i;
        break;
      }
    }
    if (idx < 0 && lock && lock.wantW >= 1 && lock.wantH >= 1) {
      for (let i = 0; i < uniq.length; i++) {
        if (uniq[i].w === lock.wantW && uniq[i].h === lock.wantH) { idx = i; break; }
      }
    }
    if (idx < 0 && lock && lock.w >= 1 && lock.h >= 1) {
      for (let i = 0; i < uniq.length; i++) {
        if (uniq[i].w === lock.w && uniq[i].h === lock.h) { idx = i; break; }
      }
    }
    if (idx < 0 && main.zoomBox) {
      for (let i = 0; i < uniq.length; i++) {
        if (uniq[i].w === main.zoomBox.w && uniq[i].h === main.zoomBox.h) { idx = i; break; }
      }
    }
    if (idx < 0 && main.zoomBox) {
      const area = main.zoomBox.w * main.zoomBox.h;
      let best = Infinity;
      for (let i = 0; i < uniq.length; i++) {
        const d = Math.abs(uniq[i].area - area);
        if (d < best) { best = d; idx = i; }
      }
    }
    if (idx < 0 && this.currentZoomArea() > 0 && this.currentZoomArea() < 1e14) {
      const want = this.currentZoomArea();
      let best = Infinity;
      for (let i = 0; i < uniq.length; i++) {
        const d = Math.abs(uniq[i].area - want);
        if (d < best) { best = d; idx = i; }
      }
    }
    return { uniq, idx };
  }

  /** Disable +/− when that step does not exist. − stays on while the inset is visible. */
  private syncZoomButtons(): void {
    const main = this.slots[0] && this.slots[0].map;
    const on = !!(main && main.zoomRange && this.insetSlotOn());
    if (!on) {
      const { w, h } = this.layout.availBox();
      const canOpen = main && this.zoomPack(main, w, h, this.layout.captionExtra(this.slots[0], this.chrome.hidden), this.clock.nowMs(), 1e15);
      this.presets.syncButtons(!canOpen, true);
      return;
    }
    const lad = this.listZoomLadder(this.clock.nowMs());
    const n = lad.uniq.length;
    const idx = lad.idx < 0 ? 0 : lad.idx;
    this.presets.syncButtons(n < 1 || idx <= 0, false);
  }

  /** − past the coarsest window drops the second panel in every preset. */
  private hideFineInset(): void {
    this.zoomSizeByMode[this.mode] = ZOOM_HIDDEN;
    this.zoomMsByMode[this.mode] = 0;
    this.saveFrame();
    const main = this.slots[0] && this.slots[0].map;
    if (main) main.setZoomHighlight(null);
    this.hideSlotsFrom(1);
    this.lastZoomKey = 'none';
    this.relayout();
  }

  /** +1 larger yellow box, −1 smaller; + / ↑ send −1. */
  nudgeZoomSize(dir: number): void {
    const main = this.slots[0] && this.slots[0].map;
    if (!main || !main.layout) return;
    const now = this.clock.nowMs();
    const on = !!(main.zoomRange && this.insetSlotOn());
    if (!on) {
      if (dir >= 0) return;
      this.zoomFollowStored = false;
      this.zoomSizeByMode[this.mode] = 1e15;
      this.zoomMsByMode[this.mode] = 0;
      this.saveFrame();
      this.relayout();
      return;
    }
    const lad = this.listZoomLadder(now);
    if (!lad.uniq.length) {
      if (dir > 0) this.hideFineInset();
      return;
    }
    let idx = lad.idx;
    if (idx < 0) {
      const want = this.currentZoomArea();
      if (on && want > 0 && want < 1e14) {
        let best = Infinity;
        for (let i = 0; i < lad.uniq.length; i++) {
          const d = Math.abs(lad.uniq[i].area - want);
          if (d < best) { best = d; idx = i; }
        }
      } else {
        idx = on ? lad.uniq.length - 1 : 0;
      }
    }
    const next = idx + dir;
    if (next >= lad.uniq.length && dir > 0) {
      this.hideFineInset();
      return;
    }
    if (next < 0 || next >= lad.uniq.length) return;
    const win = lad.uniq[next];
    this.zoomFollowStored = false;
    this.zoomSizeByMode[this.mode] = win.area;
    this.zoomMsByMode[this.mode] = 0;
    this.saveFrame();
    main._zoomLock = null;
    main._zoomMinute = Math.floor(now / MS_MIN);
    this.updateZoom(now, true);
    this.scheduleTick(0);
  }

  /** from ≤ today; to ≥ today. */
  private syncArbitraryBounds(): void {
    const today = localDateValue(startOfDay(new Date(this.clock.nowMs())));
    this.arbFrom.max = today;
    this.arbTo.min = today;
    if (this.arbFrom.value && this.arbFrom.value > today) this.arbFrom.value = today;
    if (this.arbTo.value && this.arbTo.value < today) this.arbTo.value = today;
  }

  /** Date inputs are inclusive; engine range is [start, end). */
  private applyArbitraryFromInputs(): void {
    this.arbTimer = 0;
    this.syncArbitraryBounds();
    const a = parseDateInput(this.arbFrom.value);
    const b = parseDateInput(this.arbTo.value);
    const today = startOfDay(new Date(this.clock.nowMs()));
    if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return;
    if (a > today || b < today) return;
    const next = inclusiveDatesToRange(a, b);
    if (this.mode === 'arbitrary' && this.arbitrary && this.arbitrary.start === next.start && this.arbitrary.end === next.end) return;
    this.arbitrary = next;
    this.mode = 'arbitrary';
    this.arbitraryRow.classList.add('open');
    this.saveFrame();
    this.lastNavStamp = navStamp(this.clock.nowMs());
    this.presets.render(this.mode);
    this.relayout();
  }

  /** Custom: relayout after the last edit settles. */
  private scheduleArbitraryApply(): void {
    clearTimeout(this.arbTimer);
    this.arbTimer = window.setTimeout(() => this.applyArbitraryFromInputs(), ARB_DEBOUNCE_MS);
  }

  /** Layout viewport height — innerHeight does not change during pinch-zoom. */
  private layoutViewportHeight(): number {
    return window.innerHeight || document.documentElement.clientHeight || 0;
  }

  /** Visible viewport height (URL bar / pinch). */
  private visibleHeight(): number {
    const vv = window.visualViewport;
    return (vv && vv.height) || this.layoutViewportHeight();
  }

  /** Browser pinch-zoom: visualViewport.scale moved off 1. */
  private isPinchZoom(): boolean {
    const vv = window.visualViewport;
    return !!(vv && Math.abs(vv.scale - 1) > PINCH_SCALE_EPS);
  }

  /**
   * Pinch shrinks visualViewport.width while innerWidth stays put.
   * Distinguishes pinch (first frame may still report scale=1) from the URL bar.
   */
  private isPinchVisualWidth(): boolean {
    const vv = window.visualViewport;
    const lw = window.innerWidth || document.documentElement.clientWidth || 0;
    return !!(vv && lw > 0 && vv.width < lw * (1 - PINCH_SCALE_EPS));
  }

  /** Ignore sub-RESIZE_EPS jitter (mobile chrome hide). Skip pinch-zoom. */
  private scheduleRelayout(resetZoom = false): void {
    if (this.isPinchZoom()) {
      clearTimeout(this.resizeTimer);
      this.pendingResetZoom = false;
      return;
    }
    if (resetZoom) this.pendingResetZoom = true;
    clearTimeout(this.resizeTimer);
    this.resizeTimer = window.setTimeout(() => {
      if (this.isPinchZoom()) {
        this.pendingResetZoom = false;
        return;
      }
      const w = this.layout.stageWidth();
      const layoutH = this.layoutViewportHeight();
      const visH = this.visibleHeight();
      const layoutSame =
        Math.abs(w - this.lastLayoutWidth) < RESIZE_EPS &&
        Math.abs(layoutH - this.lastLayoutHeight) < RESIZE_EPS;
      const visSame = Math.abs(visH - this.lastVisibleHeight) < RESIZE_EPS;
      if (layoutSame && (visSame || this.isPinchVisualWidth()) && grids.pixelRatio === (window.devicePixelRatio || 1)) {
        this.pendingResetZoom = false;
        if (visSame) requestAnimationFrame(() => this.redrawConnectors());
        return;
      }
      if (this.pendingResetZoom) this.forgetZoomOnResize();
      this.pendingResetZoom = false;
      this.relayout();
    }, RESIZE_DEBOUNCE_MS);
  }

  /** Browser fullscreen: hide panel captions and relayout like F. */
  private syncFullscreenClass(): void {
    const on = this.layout.pageIsFullscreen();
    if (document.body.classList.contains('is-fullscreen') === on) return;
    document.body.classList.toggle('is-fullscreen', on);
    this.lastLayoutWidth = 0;
    this.lastLayoutHeight = 0;
    this.lastVisibleHeight = 0;
    this.relayout();
  }

  /** Yellow leaders from the parent box to the inset frame. */
  private redrawConnectors(): void {
    drawAllConnectors(this.stage, this.connectors, this.stackEl, this.slots);
  }

  /** Keyboard, resize, orientation, custom dates. */
  private bindEvents(): void {
    this.arbFrom.addEventListener('input', () => this.scheduleArbitraryApply());
    this.arbTo.addEventListener('input', () => this.scheduleArbitraryApply());
    document.addEventListener('fullscreenchange', () => this.syncFullscreenClass());
    document.addEventListener('webkitfullscreenchange', () => this.syncFullscreenClass());
    document.addEventListener('keydown', (e) => this.onKey(e));
    window.addEventListener('resize', () => this.scheduleRelayout(true));
    window.visualViewport?.addEventListener('resize', () => this.scheduleRelayout(true));
    if (typeof window.matchMedia === 'function') {
      const orientMq = window.matchMedia('(orientation: portrait)');
      const onOrient = () => { this.lastLayoutWidth = 0; this.scheduleRelayout(true); };
      if (orientMq.addEventListener) orientMq.addEventListener('change', onOrient);
      else orientMq.addListener(onOrient);
    }
    window.addEventListener('orientationchange', () => {
      this.lastLayoutWidth = 0;
      this.pendingResetZoom = true;
      setTimeout(() => {
        if (this.pendingResetZoom) this.forgetZoomOnResize();
        this.pendingResetZoom = false;
        this.relayout();
      }, ORIENT_RELAYOUT_MS);
    });
    if (typeof ResizeObserver !== 'undefined') {
      new ResizeObserver(() => this.scheduleRelayout()).observe(this.stage);
    }
  }

  /** D/M/Y/U/R presets, F chrome, Esc leaves F, +/− zoom. Ignore when typing in an input. */
  private onKey(e: KeyboardEvent): void {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
    if (k === 'Escape') {
      if (!this.chrome.hidden) return;
      e.preventDefault();
      this.chrome.setHidden(false);
      return;
    }
    const t = e.target as HTMLElement | null;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (k === 'f') {
      e.preventDefault();
      this.chrome.toggle();
      return;
    }
    if (k === 'ArrowUp' || k === 'ArrowDown' || k === '+' || k === '-' || k === '=' || k === '_') {
      e.preventDefault();
      const zoomIn = k === 'ArrowUp' || k === '+' || k === '=';
      this.nudgeZoomSize(zoomIn ? -1 : 1);
      return;
    }
    const modes: Record<string, ModeId> = { d: 'today', m: 'month', y: 'year', u: 'epoch', r: 'arbitrary' };
    if (!modes[k]) return;
    e.preventDefault();
    this.setMode(modes[k]);
  }

  /** Restore frame, paint the first maps, start the aligned tick loop. */
  private boot(): void {
    this.theme.load();
    const saved = this.store.load();
    this.mode = saved.mode;
    this.zoomSizeByMode = saved.zoom;
    this.zoomMsByMode = saved.zoomMs;
    this.arbitrary = saved.arbitrary;
    this.layout.applyLayoutClass();
    this.lastNavStamp = navStamp(this.clock.nowMs());
    this.presets.render(this.mode);
    this.arbitraryRow.classList.toggle('open', this.mode === 'arbitrary');
    const now = this.clock.nowMs();
    const rolled = advanceEndedCustom(this.arbitrary, now, false);
    if (rolled) this.arbitrary = rolled;
    if (this.arbitrary) {
      this.arbFrom.value = localDateValue(this.arbitrary.start);
      this.arbTo.value = localDateValue(this.arbitrary.end - 1);
    } else {
      const century = rangeForMode('arbitrary', now, null);
      this.arbFrom.value = localDateValue(century.start);
      this.arbTo.value = localDateValue(century.end - 1);
    }
    this.syncArbitraryBounds();
    if (this.arbitrary) {
      const a = parseDateInput(this.arbFrom.value);
      const b = parseDateInput(this.arbTo.value);
      if (Number.isFinite(a) && Number.isFinite(b) && b >= a) {
        this.arbitrary = inclusiveDatesToRange(a, b);
      }
    }
    this.relayout();
    this.loop();
  }

  private scheduleTick(delay: number): void {
    clearTimeout(this.tickTimer);
    this.tickTimer = window.setTimeout(() => this.loop(), delay);
  }

  /** Wake at the next visible cell boundary in simulated time. */
  private loop(): void {
    // Moving between displays can change density without sending a resize event.
    if (grids.pixelRatio !== (window.devicePixelRatio || 1) && !this.isPinchZoom()) {
      this.forgetZoomOnResize();
      this.relayout();
    }
    const now = this.clock.nowMs();
    this.followLiveCalendar(now);
    let nextTick = now + LOOP_MAX_MS * this.clock.speedup;
    for (const { block, map } of this.slots) {
      if (block.style.display === 'none' || !map.layout) continue;
      map.tick(now);
      const dur = map.layout.grid.cellDur;
      const nextCell = Math.floor((now - map.start) / dur) + 1;
      nextTick = Math.min(nextTick, map.start + nextCell * dur);
    }
    if (this.zoomChainKey(now) !== this.lastZoomKey) this.updateZoom(now);
    const delay = (nextTick - this.clock.nowMs()) / this.clock.speedup;
    this.scheduleTick(clamp(Math.ceil(delay), LOOP_MIN_MS, LOOP_MAX_MS));
  }
}
