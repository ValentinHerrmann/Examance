/** Starts the local LaTeX engine download in the background once local compilation is chosen, but only after the page has loaded and gone quiet (issue #414): the engine's megabytes must not compete with the boot. The compiler is imported lazily so its worker asset stays out of the root-layout chunk (same reason as `clearCompileCache` in db/hygiene.ts). A compile requested earlier boots the engine itself. */

import { whenIdle } from '#lib/utils/idle';

/** Quiet time after the load event before the preload may start. */
export const PRELOAD_DELAY_MS = 5_000;
/** Longest wait for an idle moment; a page that is never idle still gets its engine. */
const IDLE_TIMEOUT_MS = 10_000;

/** `whenIdle` that first waits for the document's `load` event; returns a cancel that stops it at any stage. */
export function whenIdleAfterLoad(run: () => void, delayMs = PRELOAD_DELAY_MS): () => void {
  let cancelIdle: (() => void) | null = null;
  const afterLoad = () => {
    cancelIdle = whenIdle(run, { delayMs, timeoutMs: IDLE_TIMEOUT_MS });
  };
  if (document.readyState === 'complete') afterLoad();
  else window.addEventListener('load', afterLoad, { once: true });
  return () => {
    window.removeEventListener('load', afterLoad);
    cancelIdle?.();
  };
}

let cancelScheduled: (() => void) | null = null;

/** Schedules the background preload; repeated calls while one is scheduled do nothing (the compiler side is idempotent per worker). */
export function preloadLocalLatexEngine(): void {
  if (typeof window === 'undefined' || cancelScheduled) return;
  cancelScheduled = whenIdleAfterLoad(() => {
    cancelScheduled = null;
    import('./compiler')
      .then((compiler) => compiler.preloadLocalEngine())
      .catch((err) => console.warn('[compiler] Could not load the local LaTeX engine:', err));
  });
}

/** Drops a scheduled preload that has not started, e.g. when the engine setting flips to the server. */
export function cancelLocalLatexEnginePreload(): void {
  cancelScheduled?.();
  cancelScheduled = null;
}
