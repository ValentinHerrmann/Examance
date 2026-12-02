/** A vertical resize handle as an action (the grading view's sample-solution panel, issue #237): pointer drag with capture and arrow keys. */

export interface ResizeDragOptions {
  /** The width when the drag starts. */
  width: () => number;
  /** +1 when dragging right widens (handle on the right edge), -1 when dragging left widens. */
  direction: 1 | -1;
  /** Called on every move and key press with the wanted width; the owner clamps it. */
  onResize: (width: number) => void;
  /** Called once a drag or key press is over, e.g. to save the width and refit. */
  onEnd?: () => void;
}

const KEY_STEP = 24;

export function resizeDrag(node: HTMLElement, initial: ResizeDragOptions) {
  let opts = initial;
  let startX = 0;
  let startWidth = 0;
  let dragging = false;

  function down(e: PointerEvent) {
    if (e.button !== 0) return;
    e.preventDefault();
    dragging = true;
    startX = e.clientX;
    startWidth = opts.width();
    node.setPointerCapture(e.pointerId);
  }
  function move(e: PointerEvent) {
    if (dragging) opts.onResize(startWidth + opts.direction * (e.clientX - startX));
  }
  function up(e: PointerEvent) {
    if (!dragging) return;
    dragging = false;
    if (node.hasPointerCapture(e.pointerId)) node.releasePointerCapture(e.pointerId);
    opts.onEnd?.();
  }
  function key(e: KeyboardEvent) {
    const sign = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!sign) return;
    // The grading view's ← → switch students; a resize key must not reach it.
    e.preventDefault();
    e.stopPropagation();
    opts.onResize(opts.width() + sign * opts.direction * KEY_STEP);
    opts.onEnd?.();
  }

  node.addEventListener('pointerdown', down);
  node.addEventListener('pointermove', move);
  node.addEventListener('pointerup', up);
  node.addEventListener('pointercancel', up);
  node.addEventListener('keydown', key);
  return {
    update(next: ResizeDragOptions) {
      opts = next;
    },
    destroy() {
      node.removeEventListener('pointerdown', down);
      node.removeEventListener('pointermove', move);
      node.removeEventListener('pointerup', up);
      node.removeEventListener('pointercancel', up);
      node.removeEventListener('keydown', key);
    },
  };
}
