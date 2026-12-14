/** Promise-based stand-ins for the browser's confirm, prompt and alert: callers await the answer, `AppDialogHost` (root layout) shows the app's own dialog; requests queue, so none is lost. */

import { writable } from 'svelte/store';

export type DialogRequest =
  | { kind: 'confirm'; message: string; title?: string; confirmText?: string; severity: 'primary' | 'danger'; settle: (ok: boolean) => void }
  | { kind: 'prompt'; message: string; title?: string; confirmText?: string; type: 'text' | 'password'; settle: (value: string | null) => void }
  | { kind: 'notice'; message: string; title?: string; severity: 'info' | 'error'; settle: () => void };

/** Open requests, the first one is shown. */
export const dialogQueue = writable<DialogRequest[]>([]);

function enqueue(request: DialogRequest): void {
  dialogQueue.update((queue) => [...queue, request]);
}

/** Removes the shown request once the host has settled it. */
export function dequeueDialog(request: DialogRequest): void {
  dialogQueue.update((queue) => queue.filter((r) => r !== request));
}

/** Replaces `confirm()`; destructive actions pass `severity: 'danger'` and the action's own verb as `confirmText`. */
export function askConfirm(message: string, opts: { title?: string; confirmText?: string; severity?: 'primary' | 'danger' } = {}): Promise<boolean> {
  return new Promise((resolve) => enqueue({ kind: 'confirm', message, severity: 'primary', ...opts, settle: resolve }));
}

/** Replaces `prompt()`; null when cancelled. */
export function askText(message: string, opts: { title?: string; confirmText?: string; type?: 'text' | 'password' } = {}): Promise<string | null> {
  return new Promise((resolve) => enqueue({ kind: 'prompt', message, type: opts.type ?? 'text', title: opts.title, confirmText: opts.confirmText, settle: resolve }));
}

/** Replaces `alert()`; resolves when the teacher closes it. */
export function tellUser(message: string, opts: { title?: string; severity?: 'info' | 'error' } = {}): Promise<void> {
  return new Promise((resolve) => enqueue({ kind: 'notice', message, severity: opts.severity ?? 'info', title: opts.title, settle: resolve }));
}
