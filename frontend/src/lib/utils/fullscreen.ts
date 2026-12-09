import { onDestroy, onMount } from 'svelte';
import { get } from 'svelte/store';
import { isPhone } from '#lib/stores/viewport';

/** A request still in flight, so a layer closed before it lands can leave fullscreen once it does. */
let pending: Promise<void> | null = null;
/** Counts requests, so a late exit never ends a fullscreen a newer layer asked for. */
let generation = 0;

/** Browser fullscreen for the whole page; call from the tap or click that opens a cover layer. `phoneOnly` limits it to phones (hides the address and status bar); refusals (iPhone Safari) are ignored. */
export function enterFullscreen({ phoneOnly = false }: { phoneOnly?: boolean } = {}): void {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  if (phoneOnly && !get(isPhone)) return;
  // Older iPad Safari has no requestFullscreen.
  if (typeof document.documentElement.requestFullscreen !== 'function') return;
  const request = document.documentElement.requestFullscreen().catch(() => undefined);
  pending = request;
  generation++;
  void request.finally(() => {
    if (pending === request) pending = null;
  });
}

/** Leaves browser fullscreen now, or as soon as a request still in flight lands. */
export function leaveFullscreen(): void {
  if (typeof document === 'undefined') return;
  const exit = () => {
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  };
  if (document.fullscreenElement || !pending) return exit();
  const asked = generation;
  void pending.then(() => {
    if (generation === asked) exit();
  });
}

/** Ties a cover layer to browser fullscreen: leaving fullscreen (Escape, Android back, system gesture) calls `onExit`, and closing the layer leaves fullscreen. Call during component init. */
export function followFullscreen(onExit: () => void): void {
  let wentFull = false;
  const changed = () => {
    if (document.fullscreenElement) wentFull = true;
    else if (wentFull) {
      wentFull = false;
      onExit();
    }
  };
  onMount(() => {
    wentFull = !!document.fullscreenElement;
    document.addEventListener('fullscreenchange', changed);
    return () => document.removeEventListener('fullscreenchange', changed);
  });
  onDestroy(leaveFullscreen);
}
