/** Draws the grading viewer's annotation overlays: whole pages at most once per frame, and the live pen stroke segment by segment; split out of ScanCanvasViewer.svelte. */

import type { VectorStroke } from '#lib/grading/gradingStore';
import { drawPenSegment, drawStrokes } from '#lib/grading/strokeRenderer';

export interface OverlayPainterView {
  canvas(page: number): HTMLCanvasElement | undefined;
  pageCount(): number;
  /** Whether *page* is rendered yet; `onRendered` draws the others. */
  shown(page: number): boolean;
  /** Everything but the live stroke onto the cleared overlay of *page*. */
  drawBase(ctx: CanvasRenderingContext2D, canvas: HTMLCanvasElement, page: number): void;
  /** The stroke being drawn right now, if any. */
  live(): VectorStroke | null;
}

export class OverlayPainter {
  private frame = 0;
  private readonly pending = new Set<number>();
  /** Points of the live stroke `liveDrawnFor` already on its canvas. */
  private liveDrawn = 0;
  private liveDrawnFor: VectorStroke | null = null;

  constructor(private readonly view: OverlayPainterView) {}

  /** Pages not rendered yet are skipped, so a score change does not repaint every full-size overlay (#483). */
  redrawAll(): void {
    for (let page = 1; page <= this.view.pageCount(); page++) {
      if (this.view.shown(page)) this.redraw(page);
    }
  }

  redraw(page: number): void {
    const canvas = this.view.canvas(page);
    if (!canvas) return;
    const ctx = canvas.getContext('2d')!;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    this.view.drawBase(ctx, canvas, page);
    const live = this.view.live();
    if (live && (live.pageNumber ?? 1) === page) {
      drawStrokes(ctx, [live], page);
      this.liveDrawnFor = live;
      this.liveDrawn = live.points.length;
    }
  }

  /** Redraws *page* in the next frame (pointer events, above all a pen's, arrive faster than the screen refreshes); null only draws the live pen stroke's new points. */
  readonly schedule = (page: number | null): void => {
    if (page !== null) this.pending.add(page);
    if (!this.frame) this.frame = requestAnimationFrame(this.flush);
  };

  private readonly flush = (): void => {
    this.frame = 0;
    const pages = [...this.pending];
    this.pending.clear();
    for (const page of pages) this.redraw(page);
    const live = this.view.live();
    if (live?.tool !== 'pen') return;
    if (this.liveDrawnFor !== live) {
      this.liveDrawnFor = live;
      this.liveDrawn = 0;
    }
    if (this.liveDrawn >= live.points.length) return;
    const ctx = this.view.canvas(live.pageNumber ?? 1)?.getContext('2d');
    if (!ctx) return;
    drawPenSegment(ctx, live.points, this.liveDrawn);
    this.liveDrawn = live.points.length;
  };

  destroy(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
  }
}
