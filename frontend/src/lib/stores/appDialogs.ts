/** Promise-based stand-ins for the browser's confirm, prompt and alert: callers await the answer, `AppDialogHost` (root layout) shows the app's own dialog; requests queue, so none is lost. */

import { get, writable } from 'svelte/store';

export type DialogRequest =
  | { kind: 'confirm'; message: string; title?: string; confirmText?: string; severity: 'primary' | 'danger'; settle: (ok: boolean) => void }
  | { kind: 'prompt'; message: string; title?: string; confirmText?: string; type: 'text' | 'password'; settle: (value: string | null) => void }
  | { kind: 'notice'; message: string; title?: string; severity: 'info' | 'error'; settle: () => void }
  | { kind: 'saveConflict'; gradedSheet?: boolean; settle: (choice: SaveConflictChoice | null) => void };

/** Keep the local edits (overwrite) or take the version saved elsewhere. */
export type SaveConflictChoice = 'mine' | 'theirs';

/** Open requests, the first one is shown. */
export const dialogQueue = writable<DialogRequest[]>([]);

function enqueue(request: DialogRequest): void {
  dialogQueue.update((queue) => [...queue, request]);
}

/** Removes the shown request once the host has settled it. */
export function dequeueDialog(request: DialogRequest): void {
  dialogQueue.update((queue) => queue.filter((r) => r !== request));
}

/** Settles a request as "no" / cancel / acknowledged and removes it. */
export function dismissDialog(request: DialogRequest): void {
  if (request.kind === 'confirm') request.settle(false);
  else if (request.kind === 'prompt' || request.kind === 'saveConflict') request.settle(null);
  else request.settle();
  dequeueDialog(request);
}

/** Cancels the shown and every queued request: a question asked on one page or session must not be answered on another. */
export function dismissAllDialogs(): void {
  const pending = get(dialogQueue);
  dialogQueue.set([]);
  for (const request of pending) dismissDialog(request);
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

/** Asks whether a save refused as stale overwrites the newer version (`utils/saveConflict.ts`); null when closed without a choice (also on navigation and lock), which keeps the edits unsaved. *gradedSheet*: keeping mine keeps only what was changed here, and the text says so. */
export function askSaveConflict(gradedSheet = false): Promise<SaveConflictChoice | null> {
  return new Promise((resolve) => enqueue({ kind: 'saveConflict', gradedSheet, settle: resolve }));
}
