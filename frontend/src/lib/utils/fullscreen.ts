import { onDestroy, onMount } from 'svelte';
import { get } from 'svelte/store';
import { isPhone } from '#lib/stores/viewport';

/** Browser fullscreen for the whole page; call from the tap or click that opens a cover layer. `phoneOnly` limits it to phones (hides the address and status bar); refusals (iPhone Safari) are ignored. */
export function enterFullscreen({ phoneOnly = false }: { phoneOnly?: boolean } = {}): void {
  if (typeof document === 'undefined' || document.fullscreenElement) return;
  if (phoneOnly && !get(isPhone)) return;
  document.documentElement.requestFullscreen?.().catch(() => undefined);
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
  onDestroy(() => {
    if (typeof document !== 'undefined' && document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
  });
}
