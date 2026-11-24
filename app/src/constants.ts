// Time. Changing these rescales every duration table, tick, and caption.
export const MS_SEC = 1000; // 1s — ticks, INSET_MAX_D, zoomable parent, formatDur
export const MS_MIN = 60000; // minute unit
export const MS_HOUR = 3600000; // hour unit
export const MS_DAY = 86400000; // day / D-M-Y ranges
export const MS_100 = 100; // 100ms unit on the boundary ladder
export const MS_10 = 10; // 10ms unit on the boundary ladder
export const UNIX32_END = 2147483648000; // last ms of signed 32-bit Unix time (2038-01-19). Unix preset end.

// Map layout and inset refinement.
export const MIN_CSS_PX = 8; // refuse / ignore maps smaller than this
export const ASPECT_MIN = 0.42; // minimum fitted panel aspect
export const ASPECT_MAX = 3.2; // never ask for a grid wider than this
export const ZOOM_K_DUR_EPS = 0.75; // k²×D must match parent duration within this many ms
export const HILBERT_CACHE_MAX = 10; // parent curves kept in cache; overflow clears the map
export const FACTOR_MIN = 2; // smallest refinement factor

// Boundary / label units. Changing these adds/drops strokes and which unit is lettered.
export const UNIT_MIN_CELL_SPAN = 2.2; // unit typical must span at least this many cells
export const UNIT_MIN_REGIONS = 1.6; // whole map is one slab — no internal edge
export const UNIT_MIN_CELLS_PER = 6; // region smaller than this is invisible as a bound
export const MAX_BOUND_LEVELS = 3; // century → … → second; drawn coarsest to hairline
export const LABEL_DAY_MIN = 1.5; // prefer day labels on a ~month view
export const LABEL_DAY_MAX = 45; // above this many days, do not force day labels
export const LABEL_TARGET_REGIONS = 18; // ideal count of labeled slabs
export const LABEL_TOO_MANY = 48; // more regions than this starts costing
export const LABEL_TOO_FEW = 4; // fewer than this starts costing
export const LABEL_TOO_FEW_WEIGHT = 4; // too-few penalty is this × (LABEL_TOO_FEW − n)
export const LABEL_TINY_FRAC = 0.55; // only regions below this × median area may be omitted
export const LABEL_MAX_OMISSIONS = 3; // at most this many tiny regions per layer may be omitted
export const LABEL_FALLBACK_PX = 16; // if fontFit fails, use this
export const LABEL_MAX_PX = 28; // cap the local labels; inherited watermarks remain uncapped
export const LABEL_PADDING_EM = 0.25; // reserve this × font size on every side before choosing the font
export const OVERLAY_MAX_PX = 160; // fallback cap for day HH:mm overlay; CSS `--overlay-max-px` wins
export const LABEL_FILL = 0.84; // fill fraction for the separate day-clock overlay
export const LABEL_LIVE_MS = 10 * MS_SEC; // live glyph place; raise to hold still, lower to chase the fill
export const LABEL_FONT = '500 '; // CSS font-weight prefix before the px size
export const LABEL_FONT_STACK = 'px system-ui, sans-serif';
export const LABEL_ALPHA = 0.38; // past glyph opacity vs the block fill (black on pastel). Raise = stronger type.
export const LABEL_EMPTY_ALPHA = 0.34; // future glyph opacity vs --future (white on dark)
export const LABEL_ECHO_ALPHA = 0.16; // parent-unit watermark on the inset, past (black on fill)
export const LABEL_ECHO_EMPTY_ALPHA = 0.14; // inset watermark on future / empty
export const LABEL_ECHO_LIVE_ALPHA = 0.22; // inset watermark for the live parent unit (red)

// Zoom / overlay. Changing these changes the yellow box, inset k×D, and frames.
export const INSET_MIN_D = 1; // finest inset cell: 1ms
export const INSET_MAX_D = MS_SEC; // coarsest inset cell: 1s — min zoom keeps the second panel at this
export const ZOOM_PARENT_SHARE = 0.28; // skip a leaf that still covers ~¼+ of the parent (day 12h)
export const ZOOM_KEEP_AREA_LO = 0.65; // sliding: next leaf may not shrink below this × locked area
export const ZOOM_KEEP_AREA_HI = 2.25; // allow a slightly coarser sibling so mixed 3-way does not zoom in
export const ZOOM_RANGE_SHARE = 0.2; // max fraction of the time range
export const ZOOM_BUDGET_QUARTER = 2; // target = budget / this. Raise = smaller yellow box; 1 = use the full budget
export const ZOOM_COLLECT_MIN = 64; // always consider packed blocks at least this large
export const ZOOM_AREA_SCORE = 1000; // prefer larger packed block, then finer D
export const ZOOM_ASPECT_WEIGHT = 2500000; // row layout: |log(boxAspect / parentAspect)| × this — beat area so the inset matches the main panel
export const ZOOM_ASPECT_LOG_TIE = 0.08; // treat aspects this close as equal (~8%), then use area
export const ZOOM_LABEL_MIN_PX = 18; // if inset glyphs would be smaller, take a coarser (larger) window
// Yellow-box min on the parent canvas is ZOOM_BOX_MIN_PX (with the Hilbert walk). Not the inset tile.
export const ZOOM_RES_MAX = 1.15; // inset cells may only slightly exceed the parent grid
export const INSET_CELL_CSS_PX = 3; // leave each refined time cell visible at normal viewing scale
export const ZOOM_REFINE_UPGRADE = 1.05; // keep exact 0.1–1s k if it already fills this fraction of the kMax budget
export const CURRENT_UNIT_MAX_SHARE = 0.9; // if coarsest unit is almost the whole map, drop to next
export const HL_PAD_PX = 3; // yellow frame sits outside pixels; hl canvas is padded
export const ZOOM_FRAME_W = 2; // yellow box stroke (CSS px). Also --zoom-frame-w on icons.
export const ZOOM_FRAME_OUTSET = 1; // yellow box sits this many px outside the cells
export const INSET_FRAME_OUT = 2; // yellow frame sits this far outside the canvas (ZOOM_FRAME_OUTSET + ZOOM_FRAME_W/2)

// Region boundaries occupy one raster pixel. Theme opacity distinguishes levels.
export const BOUND_SEGMENTS_PER_PATH = 2048; // keep dense same-colour boundaries within one canvas draw's capacity
export const BOUND_ALPHA_1 = 0.55; // L1 opacity vs the cell fill. Raise = stronger hour/day edges
export const BOUND_ALPHA_2 = 0.28; // L2 opacity vs the cell fill
export const BOUND_ALPHA_3 = 0.12; // L3/hair opacity vs the cell fill
export const BOUND_LUMA_SPLIT = 70; // fill luma below this → white overlay (future); else black overlay (past)
export const PAST_SAT_DIP = 0.5; // HSL sat cut inside each ramp half (4t(1−t)). 0 = linear; 1 = gray mid-of-half.

// Fit / chrome. Changing these changes packing, overflow shrink, and F / resize timing.
export const STAGE_MIN_W = 160; // floor for stage / probe width
export const STAGE_GUTTER = 24; // fallback width = viewport − this, when stage.clientWidth is 0
export const AVAIL_H_MIN = 120; // never treat remaining height as smaller than this
export const TILE_MIN = 80; // smallest Fit tile side
export const STACK_COL_GAP = 28; // column: keep the caption from kissing the next map
export const STACK_ROW_FRAME = 4; // yellow outline / hl pad sticks out of a row tile — add to the gutter
export const CAPTION_FALLBACK = 22; // caption height if the node is not laid out yet
export const CAPTION_MIN = 18; // never reserve less than this under a tile
export const CAPTION_PAD = 4; // added to measured caption height
export const CHROME_BASE = 20; // chromeHeight() when the top bar is unknown
export const CHROME_TOP_GAP = 10; // gap under the top bar in chromeHeight
export const FIT_PAD = 2; // inner margin of the stage when testing overflow
export const RESIZE_EPS = 8; // ignore viewport jitter smaller than this
export const PINCH_SCALE_EPS = 0.02; // visualViewport.scale this far from 1 → pinch; do not rebuild maps
export const RESIZE_DEBOUNCE_MS = 120; // wait after the last resize before relayout
export const ORIENT_RELAYOUT_MS = 200; // delay after orientationchange
export const ARB_DEBOUNCE_MS = 1000; // Custom dates: relayout this long after the last input
export const CHROME_DBL_MS = 450; // double-click / double-tap on a panel toggles F
export const CHROME_DBL_PX = 40; // max travel between the two taps (fat-finger slop)
export const LOOP_MIN_MS = 16; // tick floor (~60 Hz)
export const LOOP_MAX_MS = 1000; // tick ceiling (never wait more than 1s)
export const WIDE_STAGE_RATIO = 1.05; // stage is "wide" (side-by-side probe) if w ≥ h × this
export const PROBE_ROW_CAP = 48; // caption+gap reserved when probing a stacked two-panel layout
export const STAGE_USE_CLIENT_MIN = 40; // trust stage.clientWidth/Height only if both exceed this
export const TOP_USED_FALLBACK = 8; // top-bar height if the node is missing
export const FORMAT_MAX_PARTS = 2; // formatDur: at most this many "1d 4h" chunks
export const ORDINAL_TEEN_LO = 11; // 11th…13th, not 11st
export const ORDINAL_TEEN_HI = 13;

export const MONTHS = [ // full English names on the map (not the D/M/Y buttons)
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const ZOOM_MIN_AREA = 8; // smallest packed parent block we will zoom (must match collectBlocks)
export const ZOOM_HIDDEN = -1; // stored zoom area: user dismissed the inset (− past coarsest)
export const ZOOM_BOX_MIN_PX = 8; // min yellow-box side on the parent canvas (CSS px). Not the inset tile.
export const HILBERT_ZOOM_MAX_DEPTH = 12; // Gilbert children at this depth are already tiny
export const ZOOM_DEPTH_AREA_RATIO = 1.15; // skip a depth whose largest leaf is this close to the last kept size
export const ZOOM_STEP_MIN_SHRINK = 2.5; // +/−: skip a half-split of now's leaf; keep ~4-way / quartering
export const ZOOM_MIN_FILL_MS = 3 * MS_MIN; // finest yellow box must take at least this long to fill

export const FRAME_KEY = 'clock-hilbert-frame'; // localStorage: last preset + Custom dates + zoom per mode. F-mode is not stored.
export const ZOOM_IDS = ['today', 'month', 'year', 'epoch', 'arbitrary'] as const; // keys of zoom area / duration maps
