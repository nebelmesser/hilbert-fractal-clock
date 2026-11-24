# Hilbert Clock — functional requirements

This document is the behavior contract for the Hilbert Clock. Source of truth
during the TypeScript migration was the former single-file
`hilbert/clock.html`. The public URL stays
`https://nebelmesser.com/hilbert/clock.html`.

The clock draws a half-open time interval `[start, end)` as a 2D space-filling
curve (generalized Hilbert / Gilbert). Consecutive moments stay adjacent on
screen, so an interval appears as a compact region rather than scattered
pixels.

## Theme and tunables

Map colors and most visual constants live as CSS custom properties on `:root`.
JavaScript reads them (`Theme` / `cssPixel`) and does not hard-code the
palette.

Tokens:

- `--bg` — page + surplus behind the map
- `--fg` — body text, button labels
- `--muted` — captions under the maps
- `--btn-border` — idle button + date-input stroke
- `--btn-active` — pressed preset fill
- `--btn-active-border` — pressed preset stroke
- `--accent` — pressed preset label
- `--input-bg` — custom date fields
- `--past` — elapsed cells not in the live unit
- `--future` — cells still ahead
- `--cur-past` — elapsed cells inside the live coarsest unit
- `--cur-future` — remaining cells inside the live unit
- `--head` — the living cell (`now`)
- `--surplus` — leftover cells past the range
- `--label` — labels on filled (past) regions
- `--label-empty` — labels on empty (future) regions
- `--label-live` — live-unit label on the filled half
- `--label-live-empty` — live-unit label on the empty half
- `--current-outline` — stroke around the live unit
- `--zoom` — yellow box + inset frame
- `--zoom-frame-w` — square zoom icons + map frames
- `--zoom-muted` — disabled zoom icons
- `--connector` — diagonals from parent box to inset
- `--bound-0` … `--bound-3` — inherited / coarsest / middle / hairline edges

Numeric thresholds (zoom, labels, fit, loop) are named constants
with the values from the original file.

## Map layers

Each panel is four stacked canvases:

1. **base** — cell fill (`ImageData`, `alpha: false`), pixelated
2. **bounds** — unit edges
3. **labels** — text
4. **hl** — live-unit outline + yellow zoom frame outside the cells
   (`HL_PAD_PX`, `ZOOM_FRAME_OUTSET`)

Cells are never stretched: a Fit slot letterboxes to the grid aspect.

## Fill

For each curve cell with start `t0` and duration `dur`:

- `now >= t0 + dur` → `--past`, or `--cur-past` if the cell is in the live
  coarsest unit
- `now` inside the cell → `--head`
- otherwise → `--future` / `--cur-future`
- leftover cells past the range → `--surplus`

The live unit is the coarsest unit on that map. If it covers more than
`CURRENT_UNIT_MAX_SHARE` (0.9) of the map, drop to the next level (or do not
highlight).

## Curve

- Generalized Hilbert (Gilbert) fill of an arbitrary `w × h` grid.
- Wide slabs split along `ax`, tall slabs along `bx`.
- An even square splits into four Hilbert quadrants, not a 3-way Gilbert band.
- Parent curves are cached (`HILBERT_CACHE_MAX = 10`).
- Inset: each parent cell becomes `k × k`. The refined path stays 4-connected
  (8 reflections × 2 directions, `pickZoomVariant`).

## Grid (`pickGrid`)

All presets use the primary canvas content box in browser raster pixels.
The Unix overview fits the largest square within its panel, including when
the inset is open. Use the shorter measured axis for both grid dimensions.
Measure both axes after layout with `ResizeObserverEntry.devicePixelContentBoxSize`.
Where unavailable, round each CSS dimension multiplied by the current device
pixel ratio. Each of the `w × h` pixels gets one equal part of the half-open
range, with `cellDur = (end - start) / (w × h)`. This also applies when the
inset is visible. The inset uses its own fitted dimensions to keep its cells
readable.

## Boundary and label units

Ladder, coarse → fine. **No weeks.**

century (roman XXI) → year → month (English names) → day (ordinal 1st) →
hour (`HH`) → minute (`HH:MM`) → second (`HH:MM:SS`) → ms100 → ms10 → ms1

- Up to `MAX_BOUND_LEVELS` (3) local levels, coarsest on top of hairlines
- Region boundaries and the live-unit outline occupy one canvas pixel. Theme
  opacity distinguishes levels, with `--bound-0` for inherited inset boundaries.
- A unit that is too small (typical span, region count, cells-per) is not
  drawn

## Labels

- One label level: prefer days on a ~month view (`LABEL_DAY_MIN` … `MAX`),
  else ~18 regions (`LABEL_TARGET_REGIONS`)
- Text stays horizontal. Measure actual glyph ink bounds rather than choosing
  square / 4×3 / 16×9 slots from character counts
- Fit and center using measurements at the final font size; system-font
  optical sizing means bounds measured at 100 px cannot simply be scaled down
- Enumerate maximal rectangles contained in the allowed region. Maximize the
  common font size across all retained regions, reserving `LABEL_PADDING_EM`
  (0.25 em) of equal clearance on every side before choosing the size,
  and `LABEL_MAX_PX` as the local-label cap (inherited watermarks are uncapped)
- At that size, maximize the minimum distance from the ink rectangle to the
  region boundary. Among equally spacious positions, choose the one nearest
  the area centroid. Centering must not pull a label against a boundary
- Only regions below `LABEL_TINY_FRAC` × median region area may be omitted;
  omit at most `LABEL_MAX_OMISSIONS` (3), smallest first. Slot shape alone
  must never cause a label to be omitted
- The yellow frame is an obstacle with its actual stroke width; search both
  sides instead of discarding the side with less area
- Live glyph in wall-clock mode: place is refreshed every `LABEL_LIVE_MS`
  (10s). For a live unit that is not `second`, search both filled and empty
  parts using the same clearance objective. Keep the entire glyph on one
  background; choose its live color from the selected room
- **Speedup / timelapse (`speedup ≠ 1`):** live / past / empty **colors**
  follow `now`; **`placeMask` stays the full region**; glyph slots are pinned
  (`_labelPlaces`); `_liveLabel` is not cached
- Colors: `--label` / `--label-empty` / `--label-live` / `--label-live-empty`
  (muted, not translucent)

## Ranges and presets

Buttons: **D** (today), **M** (month), **Y** (year), **Unix**, **Range**, then
**+** / **−**.

- D / M / Y are the current local civil period and roll over at midnight
  (`navStamp`)
- Unix: `[0, 2147483648000)` — signed 32-bit epoch, exactly `2³¹` seconds
- Range: two `<input type="date">`, inclusive on the inputs; engine range is
  `[from, to + 1 day)`. `from` ≤ today, `to` ≥ today. Apply after a 1s debounce
- When a custom window has ended, advance to the next same-length window that
  contains `now`
- Epoch does not move
- Range is selected by the **Range** button or `R`

## Zoom / inset

- A second panel refines one packed Hilbert-tree leaf around *now*
- Yellow box sits outside the cells; the inset has its own yellow frame
- SVG connectors: two diagonals (row: parent right → inset left; column:
  parent bottom → inset top)
- `+` / `↑` / `=` — smaller window (deeper); `−` / `↓` / `_` — larger
- Steps are tree depths, not an arbitrary bbox. Skip a depth that only halves
  the current leaf or still covers ≳¼ of the parent (`ZOOM_PARENT_SHARE`)
- Prefer inset stops with `D ≤ 1s` (`INSET_MAX_D`). When the available
  space only admits coarser cells, keep those stops usable. The finest
  subdivision is `1ms` (`INSET_MIN_D`).
- When the full parent canvas gives at most one second per cell, the default is one panel.
  In every preset, `−` past the coarsest step dismisses the inset
  (`ZOOM_HIDDEN`); `+` brings the coarsest window back
- While `now` is inside the locked box, do not jump to another depth. When it
  leaves, slide to the next packed sibling with the same locked duration
  (`ZOOM_KEEP_AREA_LO` / `HI`) — no spontaneous zoom-in on a mixed 3-way split
- The inset plans its subdivision from its own fitted width. Aim for at least
  3 CSS pixels per time cell before final frame clearance. Prefer crops that
  reach one second per cell within this budget.
- A grid change that is not a user `+/−` keeps the window duration. A window
  resize or a change of display density replans visible zoom levels and
  preserves a dismissed inset.

## Fit layout

- Both maps stay on the viewport with no page scroll (`fit-mode`)
- Row: shared paint height. Column: shared paint width. Prefer the packing
  with more map area. **Portrait always stacks**
- Row gap ≥ each map’s margin to the window edge, plus the yellow frame
- Reserve room for captions and frames before measuring the parent canvas
- Landscape phones (`max-height: 540px`) shrink chrome
- Captions show `formatRange · w×h @ cellDur · +leftover`. When a time cell
  covers several pixels, the caption includes the canvas dimensions in px
  before the time grid.

## Chrome (F-mode)

- `F`, or a **double click / double tap on any `.map-block`**, hides the top
  bar, the info link, and captions. Maps take the freed space
- Session only — not written to `localStorage`
- Detect on `pointerdown`, primary pointer, left button; window
  `CHROME_DBL_MS = 450`, `CHROME_DBL_PX = 40`; ignore a compatibility mouse
  event after touch (&lt; 700ms)
- CSS `touch-action: manipulation` on panels — do not zoom the page
- Browser fullscreen (`fullscreenchange`) hides captions and relayouts like F

## Keyboard

Ignore when Ctrl / Meta / Alt is down, or when focus is in an input.

- `D` `M` `Y` `U` `R` — presets
- `F` — chrome; `Esc` leaves F-mode
- `+` `=` `↑` zoom in; `−` `_` `↓` zoom out

## Persistence

`localStorage` key `clock-hilbert-frame`:

```
{ mode, layout: "fit", zoom, zoomMs, arbitrary? }

`zoom[mode] === ZOOM_HIDDEN` (−1) means the inset was dismissed.
```

F-mode is not persisted. Corrupt JSON is ignored.

## Query parameters

- `?time=` or `?start=` — `YYYY-MM-DD-HH:MM:SS` or `YYYY-MM-DD` (local
  midnight). The clock keeps ticking from that origin
- `?speedup=X` (`X > 0`) — simulated time is `origin + X × wall elapsed`,
  capped at `1e12`. Enables timelapse label rules. Tick period is
  `finestCellDur / speedup`, clamped to 16…1000ms. Invalid values fall back
  to `1`

## Other UI

- Hover (mouse only): `title` is the local instant of that cell
  (`formatMoment`). Surplus / off-map is empty. Touch must not set `title`
- Info link `i` → `/hilbert/`
- gtag `G-5D8EGFYM3L`; Open Graph / Twitter / canonical as on the live page
- Resize / orientation: debounce 120ms, ignore jitter &lt; 8px;
  `orientationchange` waits 200ms. A `ResizeObserver` on the stage does
  **not** drop stored zoom

## Out of scope

- Weeks on the unit ladder
- A “Full” (scrolling) layout
- Pixel / visual regression tests
- A shared monorepo with `4d/app`
