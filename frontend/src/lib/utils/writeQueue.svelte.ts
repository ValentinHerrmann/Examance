/** One-after-another writes with one save status (`ui/SaveStatus`): each write starts once the previous one ended, so it builds on what that one left. A failed write shows its error and resolves to null; the queue goes on. Used by `MarkWriter` and `NoteWriter`. */
import { errorText } from '#lib/utils/errorText';
import type { AutosaveStatus } from '#lib/utils/autosave';

export class WriteQueue {
  status = $state<AutosaveStatus>({ state: 'idle', error: '' });
  #queue: Promise<void> = Promise.resolve();

  /** Runs *work* after every earlier write; its result, or null when it threw. */
  run<T>(work: () => Promise<T>): Promise<T | null> {
    const next = this.#queue.then(async () => {
      this.status = { state: 'saving', error: '' };
      try {
        const result = await work();
        this.status = { state: 'saved', error: '' };
        return result;
      } catch (err) {
        this.status = { state: 'error', error: errorText(err) };
        return null;
      }
    });
    this.#queue = next.then(() => undefined);
    return next;
  }
}
