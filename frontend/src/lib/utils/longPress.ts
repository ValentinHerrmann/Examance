/** Svelte action: a press held still for `LONG_PRESS_MS` (pointer events, since Svelte 5 touch handlers are passive), or a context-menu request (right-click, the Menu key, Shift+F10), as one "more" gesture. Movement past the tap slop (`pdf/tap.ts`), a second pointer, a release or a cancel stops the timer; the click that follows a long-press is swallowed. */
import { createTapTracker } from '#lib/pdf/tap';

/** How long a press is held still before it counts. */
export const LONG_PRESS_MS = 500;
/** A click this soon after a fired press ends still belongs to it. */
const CLICK_GRACE_MS = 400;

export interface LongPressAt {
  clientX: number;
  clientY: number;
  /** `'contextmenu'` for the context-menu trigger. */
  source: 'press' | 'contextmenu';
}

export interface LongPressOptions {
  onLongPress: (at: LongPressAt) => void;
  /** Which presses may start the timer (default: every primary press with the main button). */
  accept?: (e: PointerEvent) => boolean;
  /** Also take the context-menu request, with its default menu suppressed (default true). */
  contextMenu?: boolean;
  /** Listen in the capture phase, ahead of the children's own handlers (default false). */
  capture?: boolean;
  /** Swallow the click that follows a fired press (default true). */
  swallowClick?: boolean;
}

export function longPress(node: HTMLElement, initial: LongPressOptions) {
  let options = initial;
  const taps = createTapTracker();
  let timer: ReturnType<typeof setTimeout> | undefined;
  let pressId: number | null = null;
  /** The held pointer whose press already fired: its click and a context menu it raises are swallowed. */
  let firedId: number | null = null;
  /** Event time until which a click still follows the fired press. */
  let swallowUntil = -1;

  const stop = () => {
    clearTimeout(timer);
    timer = undefined;
    pressId = null;
  };

  const fire = (at: LongPressAt, held: number | null) => {
    stop();
    firedId = held;
    options.onLongPress(at);
  };

  function onDown(e: PointerEvent) {
    taps.down(e);
    const second = pressId !== null;
    stop();
    firedId = null;
    // A new press starts fresh: the previous press's click window must not eat this one's click.
    swallowUntil = -1;
    if (second || !e.isPrimary || e.button !== 0 || options.accept?.(e) === false) return;
    const id = e.pointerId;
    pressId = id;
    const { clientX, clientY } = e;
    timer = setTimeout(() => fire({ clientX, clientY, source: 'press' }, id), LONG_PRESS_MS);
  }

  function onMove(e: PointerEvent) {
    if (e.pointerId === pressId && taps.moved(e)) stop();
  }

  function onEnd(e: PointerEvent) {
    if (e.type === 'pointercancel') taps.cancel(e);
    else taps.up(e);
    if (e.pointerId === pressId) stop();
    if (e.pointerId === firedId) {
      firedId = null;
      swallowUntil = e.timeStamp + CLICK_GRACE_MS;
    }
  }

  function onClick(e: MouseEvent) {
    if (firedId === null && e.timeStamp > swallowUntil) return;
    swallowUntil = -1;
    if (options.swallowClick === false) return;
    e.preventDefault();
    e.stopImmediatePropagation();
  }

  function onContextMenu(e: MouseEvent) {
    if (options.contextMenu === false) return;
    e.preventDefault();
    // A touch long-press raises its own context menu after the timer fired.
    if (firedId !== null) return;
    const box = node.getBoundingClientRect();
    // The Menu key and Shift+F10 report no position: the element's centre.
    const keyboard = e.clientX === 0 && e.clientY === 0;
    // Raised by a held touch before the timer: that press fired, and its click is swallowed.
    fire({ clientX: keyboard ? box.left + box.width / 2 : e.clientX, clientY: keyboard ? box.top + box.height / 2 : e.clientY, source: 'contextmenu' }, pressId);
  }

  const capture = initial.capture ?? false;
  const passive = { capture, passive: true };
  node.addEventListener('pointerdown', onDown, passive);
  node.addEventListener('pointermove', onMove, passive);
  node.addEventListener('pointerup', onEnd, passive);
  node.addEventListener('pointercancel', onEnd, passive);
  node.addEventListener('click', onClick, { capture: true });
  node.addEventListener('contextmenu', onContextMenu, { capture });

  return {
    update(next: LongPressOptions) {
      options = next;
    },
    destroy() {
      stop();
      node.removeEventListener('pointerdown', onDown, { capture });
      node.removeEventListener('pointermove', onMove, { capture });
      node.removeEventListener('pointerup', onEnd, { capture });
      node.removeEventListener('pointercancel', onEnd, { capture });
      node.removeEventListener('click', onClick, { capture: true });
      node.removeEventListener('contextmenu', onContextMenu, { capture });
    },
  };
}
