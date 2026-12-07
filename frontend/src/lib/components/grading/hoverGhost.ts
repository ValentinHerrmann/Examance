/** The tool's hover shadow of the grading viewer (issue #394), drawn on its own small canvas per page; split out of ScanCanvasViewer.svelte. */

import type { VectorStroke } from '#lib/grading/gradingStore';
import { drawMarkGhost } from '#lib/grading/strokeRenderer';
import { ERASER_RADIUS, GHOST_SIZE } from './ScanCanvasViewer';

export interface HoverGhostView {
  /** The shadow to show, or null for none. */
  hover(): VectorStroke | null;
  ghostCanvas(page: number): HTMLCanvasElement | undefined;
  pageSize(page: number): { w: number; h: number } | undefined;
  /** A shadow was due but could not be drawn: the pointer must not stay hidden. */
  notDrawn(): void;
}

export class HoverGhost {
  private frame = 0;
  private shown: HTMLCanvasElement | null = null;

  constructor(private readonly view: HoverGhostView) {}

  /** Draws the shadow in the next frame, so a hover never repaints the page's overlay. */
  schedule = () => {
    if (!this.frame) this.frame = requestAnimationFrame(() => this.draw());
  };

  destroy() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  private draw() {
    this.frame = 0;
    const hover = this.view.hover();
    const page = hover?.pageNumber ?? 1;
    const ghost = hover ? (this.view.ghostCanvas(page) ?? null) : null;
    const size = this.view.pageSize(page);
    if (this.shown && this.shown !== ghost) this.shown.style.display = '';
    this.shown = ghost;
    if (!hover) return;
    if (!ghost || !size) {
      this.view.notDrawn();
      return;
    }
    const p = hover.points[0];
    const ctx = ghost.getContext('2d')!;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, GHOST_SIZE, GHOST_SIZE);
    ctx.translate(GHOST_SIZE / 2 - p.x, GHOST_SIZE / 2 - p.y);
    drawMarkGhost(ctx, hover, page, ERASER_RADIUS);
    Object.assign(ghost.style, {
      display: 'block',
      left: `${((p.x - GHOST_SIZE / 2) / size.w) * 100}%`,
      top: `${((p.y - GHOST_SIZE / 2) / size.h) * 100}%`,
      width: `${(GHOST_SIZE / size.w) * 100}%`,
      height: `${(GHOST_SIZE / size.h) * 100}%`,
    });
  }
}
