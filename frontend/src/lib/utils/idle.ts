type IdleWindow = { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number; cancelIdleCallback?: (id: number) => void };

/** Runs `fn` once the browser is idle after at least `delayMs` (setTimeout where `requestIdleCallback` is missing, e.g. Safari); background work then never competes with a page's first load. Returns a cancel. */
export function whenIdle(fn: () => void, { delayMs = 0, timeoutMs = 5000 } = {}): () => void {
  const w = (typeof window === 'undefined' ? {} : window) as IdleWindow;
  let idleId: number | undefined;
  const timer = setTimeout(() => {
    if (w.requestIdleCallback) idleId = w.requestIdleCallback(fn, { timeout: timeoutMs });
    else fn();
  }, delayMs);
  return () => {
    clearTimeout(timer);
    if (idleId !== undefined) w.cancelIdleCallback?.(idleId);
  };
}
