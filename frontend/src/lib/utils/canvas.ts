/** Frees a canvas's pixels now: WebKit keeps a dropped canvas's backing store until GC and ends the tab once the sum passes its canvas cap (iPad crashes). Call it on every large canvas you drop. */
export function releaseCanvas(canvas: HTMLCanvasElement | undefined | null): void {
  if (!canvas) return;
  canvas.width = 0;
  canvas.height = 0;
}
