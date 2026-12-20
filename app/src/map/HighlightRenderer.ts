import { ZOOM_FRAME_OUTSET, ZOOM_FRAME_W } from '../constants';
import type { CellBox, MapLayout, ThemeColors } from '../types';
import { regionMask, unitRegions } from './unitRegions';

/** Live-unit outline and the yellow zoom frame outside the cells. */
export class HighlightRenderer {
  /** Current-unit outline + yellow zoom frame (or the inset hug). */
  paint(
    ctx: CanvasRenderingContext2D,
    layout: MapLayout,
    cssW: number,
    cssH: number,
    hlPad: number,
    theme: ThemeColors,
    curId: number | null,
    zoomBox: CellBox | null,
    insetFrame: boolean,
  ): void {
    ctx.clearRect(-hlPad, -hlPad, cssW + hlPad * 2, cssH + hlPad * 2);
    const { grid, levelIds } = layout;
    const cw = cssW / grid.w;
    const ch = cssH / grid.h;
    const ids = levelIds[0];
    const current = curId != null && ids ? unitRegions(layout, ids).get(curId) : null;
    if (current) {
      const { xs, ys, mask } = regionMask(layout, current, ids);
      const cols = xs.length - 1;
      const { a, d, e, f } = ctx.getTransform();
      const pixelW = Math.round(cssW * a) / grid.w;
      const pixelH = Math.round(cssH * d) / grid.h;
      ctx.save();
      ctx.setTransform(1, 0, 0, 1, e, f);
      ctx.fillStyle = theme.currentOutline;
      ctx.beginPath();
      for (let i = 0; i < mask.length; i++) {
        if (!mask[i]) continue;
        const x = i % cols, y = Math.floor(i / cols);
        const x0 = Math.round(xs[x] * pixelW), x1 = Math.round(xs[x + 1] * pixelW);
        const y0 = Math.round(ys[y] * pixelH), y1 = Math.round(ys[y + 1] * pixelH);
        // Use the same side of each shared edge as the boundaries layer.
        if (x === 0 || !mask[i - 1]) ctx.rect(Math.max(0, x0 - 1), y0, 1, y1 - y0);
        if (x === cols - 1 || !mask[i + 1]) ctx.rect(x1 - 1, y0, 1, y1 - y0);
        if (!mask[i - cols]) ctx.rect(x0, Math.max(0, y0 - 1), x1 - x0, 1);
        if (!mask[i + cols]) ctx.rect(x0, y1 - 1, x1 - x0, 1);
      }
      ctx.fill();
      ctx.restore();
    }
    if (zoomBox) {
      const b = zoomBox;
      const rx = b.x * cw;
      const ry = b.y * ch;
      const rw = b.w * cw;
      const rh = b.h * ch;
      ctx.strokeStyle = theme.zoom;
      ctx.lineWidth = ZOOM_FRAME_W;
      ctx.lineJoin = 'miter';
      ctx.strokeRect(rx - ZOOM_FRAME_OUTSET, ry - ZOOM_FRAME_OUTSET, rw + ZOOM_FRAME_OUTSET * 2, rh + ZOOM_FRAME_OUTSET * 2);
    } else if (insetFrame) {
      ctx.strokeStyle = theme.zoom;
      ctx.lineWidth = ZOOM_FRAME_W;
      ctx.lineJoin = 'miter';
      ctx.strokeRect(-ZOOM_FRAME_OUTSET, -ZOOM_FRAME_OUTSET, cssW + ZOOM_FRAME_OUTSET * 2, cssH + ZOOM_FRAME_OUTSET * 2);
    }
  }
}
