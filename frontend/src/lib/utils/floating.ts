/** Keeps one axis of a floating panel inside the viewport: at least *margin* from the start, and from the end while the panel fits. */
export function clampToViewport(start: number, size: number, viewport: number, margin: number): number {
  return Math.max(margin, Math.min(start, viewport - size - margin));
}
