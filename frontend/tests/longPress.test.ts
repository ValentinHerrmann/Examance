// @vitest-environment jsdom
// Long-press action (issue #389): a held press or a context-menu request fires once; moving, a second pointer or a cancel stops it; the click after it is swallowed.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LONG_PRESS_MS, longPress, type LongPressAt } from '../src/lib/utils/longPress';

/** A cancelable event with pointer fields set on it. */
function fire(target: EventTarget, type: string, extra: Record<string, unknown> = {}): Event {
  const e = new Event(type, { bubbles: true, cancelable: true });
  const fields = { pointerId: 1, isPrimary: true, button: 0, clientX: 10, clientY: 10, pointerType: 'touch', timeStamp: 0, ...extra };
  for (const [key, value] of Object.entries(fields)) Object.defineProperty(e, key, { value });
  target.dispatchEvent(e);
  return e;
}

let node: HTMLElement;
let fired: LongPressAt[];
let action: ReturnType<typeof longPress>;

beforeEach(() => {
  vi.useFakeTimers();
  node = document.createElement('div');
  document.body.append(node);
  fired = [];
  action = longPress(node, { onLongPress: (at) => fired.push(at) });
});

afterEach(() => {
  action.destroy();
  vi.useRealTimers();
  document.body.replaceChildren();
});

describe('longPress', () => {
  it('fires once a press is held still, and swallows the click after it', () => {
    fire(node, 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS - 1);
    expect(fired).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(fired).toEqual([{ clientX: 10, clientY: 10, source: 'press' }]);
    fire(node, 'pointerup', { timeStamp: 600 });
    const click = fire(node, 'click', { timeStamp: 610 });
    expect(click.defaultPrevented).toBe(true);
  });

  it('does not swallow the click of a new tap that starts inside the grace window', () => {
    fire(node, 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    fire(node, 'pointerup', { timeStamp: 600 });
    fire(node, 'pointerdown', { timeStamp: 700 });
    fire(node, 'pointerup', { timeStamp: 720 });
    expect(fire(node, 'click', { timeStamp: 730 }).defaultPrevented).toBe(false);
  });

  it('lets a short tap and its click through', () => {
    fire(node, 'pointerdown');
    fire(node, 'pointerup', { timeStamp: 100 });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fired).toEqual([]);
    expect(fire(node, 'click', { timeStamp: 110 }).defaultPrevented).toBe(false);
  });

  it('stops on a move past the slop, a cancel or a second pointer', () => {
    fire(node, 'pointerdown');
    fire(node, 'pointermove', { clientX: 30 });
    fire(node, 'pointerdown', { timeStamp: 1 });
    fire(node, 'pointercancel');
    fire(node, 'pointerdown');
    fire(node, 'pointerdown', { pointerId: 2, isPrimary: false });
    vi.advanceTimersByTime(LONG_PRESS_MS * 2);
    expect(fired).toEqual([]);
  });

  it('takes a context-menu request instead of the browser menu, but fires a held touch only once', () => {
    const menu = fire(node, 'contextmenu', { clientX: 5, clientY: 6 });
    expect(menu.defaultPrevented).toBe(true);
    expect(fired).toEqual([{ clientX: 5, clientY: 6, source: 'contextmenu' }]);
    fire(node, 'pointerdown');
    vi.advanceTimersByTime(LONG_PRESS_MS);
    fire(node, 'contextmenu');
    expect(fired).toHaveLength(2);
  });

  it('leaves the context menu alone when asked to, and skips presses it does not accept', () => {
    action.update({ onLongPress: (at) => fired.push(at), contextMenu: false, accept: (e) => e.pointerType === 'touch' });
    expect(fire(node, 'contextmenu').defaultPrevented).toBe(false);
    fire(node, 'pointerdown', { pointerType: 'mouse' });
    vi.advanceTimersByTime(LONG_PRESS_MS);
    expect(fired).toEqual([]);
  });
});
