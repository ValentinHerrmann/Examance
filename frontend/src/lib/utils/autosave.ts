/** Forms that save themselves (issue #228): one debounced save at a time, a re-run for edits made during it, and one status for the "Saving… / Saved" line (`ui/SaveStatus`). Every self-saving form goes through it. */

import { translate } from "#lib/i18n";
import { errorText } from "#lib/utils/errorText";
import { isSaveConflict, resolveSaveConflict } from "#lib/utils/saveConflict";
import { get, writable, type Readable } from 'svelte/store';

/** `invalid`: an entry was refused by the form itself and is not stored. */
export type SaveState = 'idle' | 'pending' | 'saving' | 'saved' | 'invalid' | 'error';

/** What a save returns when it left out an invalid entry; nothing returned means everything is stored. */
export type SaveOutcome = 'invalid' | undefined;

export interface AutosaveStatus {
  state: SaveState;
  /** The failed save's message (state `error`). */
  error: string;
}

export const IDLE_SAVE: AutosaveStatus = { state: 'idle', error: '' };

export interface Autosave extends Readable<AutosaveStatus> {
  /** Saves after *delayMs* without a further call (an edit). */
  schedule(delayMs?: number): void;
  /** Saves now; during a running save, once more after it. */
  flush(): Promise<void>;
  /** Saves now only when an edit is unsaved (waiting, running or failed): before a reload or on leaving, where an idle form's older copy must never be written over a newer one. */
  flushUnsaved(): Promise<void>;
  /** Shows an immediate save (one that does not go through `run`) in the status, a result of `"invalid"` as not saved; rethrows its error. */
  track<T>(work: Promise<T>): Promise<T>;
  /** An edit is waiting, a save runs or a conflict was left for later: for leave guards. */
  readonly busy: boolean;
  /** Gives up what is not saved (the teacher chose to drop it): the next record starts clean. */
  discard(): void;
  /** Clears the timer and, when an edit is waiting, saves it (leaving a tab still saves what was typed); a conflict left for later is given up with the form. */
  dispose(): void;
}

export interface AutosaveOptions {
  /** Saves what changed since the last save; returns `"invalid"` when an entry was left out, throws on failure. */
  run: () => Promise<SaveOutcome | void>;
  delayMs?: number;
  /** The status line's text of a failed save. */
  message?: (err: unknown) => string;
  /** For saves sent with a compare-and-set precondition (#465): a save refused as stale asks "keep mine / take theirs" (`utils/saveConflict.ts`). Without it, a conflict is a plain failed save. */
  conflict?: {
    /** Adopts the stored version's precondition; the save then runs again and overwrites it. */
    rebase: () => Promise<void>;
    /** Replaces the local edits with the stored version. */
    reload: () => Promise<void>;
  };
}

export const AUTOSAVE_DELAY_MS = 800;

/** Autosaves with an edit waiting or a save running: a tab close or reload asks first (onDestroy's flush never runs then). */
const unsaved = new Set<Autosave>();
let unloadGuard = false;

/** Whether any autosave still holds an unsaved edit or runs a save. */
export function hasUnsavedAutosave(): boolean {
  return [...unsaved].some((save) => save.busy);
}

function guardUnload(save: Autosave) {
  if (save.busy) unsaved.add(save);
  else unsaved.delete(save);
  if (unloadGuard || typeof window === 'undefined') return;
  unloadGuard = true;
  window.addEventListener('beforeunload', (event) => {
    if (hasUnsavedAutosave()) event.preventDefault();
  });
}

export function createAutosave({ run, delayMs = AUTOSAVE_DELAY_MS, message = errorText, conflict }: AutosaveOptions): Autosave {
  const status = writable<AutosaveStatus>(IDLE_SAVE);
  let timer: ReturnType<typeof setTimeout> | null = null;
  let running: Promise<void> | null = null;
  // An edit arrived while a save ran: that save may not hold it, so one more follows.
  let again = false;
  let tracked = 0;
  // The teacher left a conflict for later: the edits stay unsaved (leave guards warn) until a new edit asks again.
  let deferred = false;
  let disposed = false;

  const set = (state: SaveState, error = '') => status.set({ state, error });

  function failed(err: unknown) {
    // An edit made during the failed save is kept: it saves on the next timer, never in a tight retry loop (issue #298).
    const edited = again;
    again = false;
    set('error', conflict && isSaveConflict(err) ? translate('common.saveConflict.title') : message(err));
    // After "decide later", an edit typed during the question waits for the next one instead of asking again at once.
    if (edited && !timer && !deferred) {
      timer = setTimeout(() => void flush(), delayMs);
      set('pending');
    }
  }

  /** One save; a conflict the teacher settles counts as saved, and one met again while keeping theirs asks again. */
  async function attempt(): Promise<SaveOutcome | void> {
    for (;;) {
      try {
        return await run();
      } catch (err) {
        if (!conflict || !isSaveConflict(err)) throw err;
        // The question may wait a while: never claim "Saving…" meanwhile.
        set('error', translate('common.saveConflict.title'));
        let rebased = false;
        const settled = await resolveSaveConflict(err, {
          keepMine: async () => {
            set('saving');
            await conflict.rebase();
            rebased = true;
          },
          takeTheirs: async () => {
            set('saving');
            // Edits made while the question was open are dropped with the rest.
            again = false;
            if (timer) clearTimeout(timer);
            timer = null;
            await conflict.reload();
          },
          later: () => {
            deferred = !disposed;
          },
        });
        if (!settled) throw err;
        if (!rebased) return;
      }
    }
  }

  async function runOnce(): Promise<void> {
    set('saving');
    try {
      const outcome = await attempt();
      deferred = false;
      set(tracked ? 'saving' : (outcome ?? 'saved'));
    } catch (err) {
      failed(err);
    }
  }

  function flush(): Promise<void> {
    // A conflict left for later is asked again by a new edit only, not by a save with nothing new (e.g. closing the form).
    if (deferred && !timer && !running) return Promise.resolve();
    if (timer) clearTimeout(timer);
    timer = null;
    if (running) {
      again = true;
      return running;
    }
    running = (async () => {
      do {
        again = false;
        await runOnce(); // NOSONAR: one save at a time by design; an edit during it saves once more
      } while (again);
      running = null;
      guardUnload(self);
    })();
    guardUnload(self);
    return running;
  }

  const self: Autosave = {
    subscribe: status.subscribe,
    schedule(ms = delayMs) {
      if (timer) clearTimeout(timer);
      if (running) again = true;
      else set('pending');
      timer = setTimeout(() => void flush(), ms);
      guardUnload(self);
    },
    flush,
    flushUnsaved: () => (self.busy || get(status).state === 'error' ? flush() : Promise.resolve()),
    async track<T>(work: Promise<T>): Promise<T> {
      tracked++;
      set('saving');
      guardUnload(self);
      try {
        const result = await work;
        tracked--;
        if (!tracked && !running) set((result as unknown) === 'invalid' ? 'invalid' : 'saved');
        return result;
      } catch (err) {
        tracked--;
        set('error', message(err));
        throw err;
      } finally {
        guardUnload(self);
      }
    },
    get busy() {
      return timer !== null || running !== null || tracked > 0 || deferred;
    },
    discard() {
      if (timer) clearTimeout(timer);
      timer = null;
      deferred = false;
      if (!running) status.set(IDLE_SAVE);
      guardUnload(self);
    },
    dispose() {
      disposed = true;
      deferred = false;
      if (timer) void flush();
      guardUnload(self);
    },
  };
  return self;
}
