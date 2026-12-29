import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createAutosave, hasUnsavedAutosave } from '../src/lib/utils/autosave';
import { dialogQueue, type SaveConflictChoice } from '../src/lib/stores/appDialogs';

const stale = () => Object.assign(new Error('changed'), { status: 412, code: 'ERR_SEALED_ROW_STALE' });

/** Answers the conflict question once it is asked. */
async function answer(choice: SaveConflictChoice | null) {
  await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
  const [request] = get(dialogQueue);
  dialogQueue.set([]);
  if (request?.kind === 'saveConflict') request.settle(choice);
}

describe('createAutosave', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('debounces edits into one save', async () => {
    const run = vi.fn(async () => {});
    const save = createAutosave({ run, delayMs: 100 });
    save.schedule();
    save.schedule();
    expect(get(save).state).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(1);
    expect(get(save).state).toBe('saved');
    expect(save.busy).toBe(false);
  });

  // Regression (issue #228): an edit made while a save ran was never saved and the status hung on "Saving…".
  it('saves again for an edit made during a save', async () => {
    let release!: () => void;
    const run = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const save = createAutosave({ run, delayMs: 100 });
    save.schedule();
    await vi.advanceTimersByTimeAsync(100);
    save.schedule();
    await vi.advanceTimersByTimeAsync(100);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(get(save).state).toBe('saved');
    expect(save.busy).toBe(false);
  });

  it('reports a failed save and stops', async () => {
    const save = createAutosave({ run: async () => Promise.reject(new Error('offline')), delayMs: 10 });
    save.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(get(save)).toEqual({ state: 'error', error: 'offline' });
    expect(save.busy).toBe(false);
  });

  // Regression (issue #298): an edit whose timer fired during a failing save was dropped.
  it('still saves an edit made during a failed save', async () => {
    let fail!: (err: Error) => void;
    const run = vi.fn().mockImplementationOnce(() => new Promise<void>((_, reject) => (fail = reject))).mockResolvedValue(undefined);
    const save = createAutosave({ run, delayMs: 100 });
    save.schedule();
    await vi.advanceTimersByTimeAsync(100);
    save.schedule();
    await vi.advanceTimersByTimeAsync(100);
    fail(new Error('offline'));
    await vi.advanceTimersByTimeAsync(0);
    expect(get(save).state).toBe('pending');
    await vi.advanceTimersByTimeAsync(100);
    expect(run).toHaveBeenCalledTimes(2);
    expect(get(save).state).toBe('saved');
  });

  // Regression (issue #458): two quick exam link edits sent overlapping PATCHes; the older one could land last and the server kept the older order.
  it('runs immediate saves one at a time and ends on the newest edit', async () => {
    let local = 'A';
    let server = 'A';
    let inFlight = 0;
    let release!: () => void;
    const run = vi.fn(async () => {
      const sent = local;
      inFlight++;
      expect(inFlight).toBe(1);
      await new Promise<void>((resolve) => (release = resolve));
      server = sent;
      inFlight--;
    });
    const save = createAutosave({ run });
    local = 'B';
    const first = save.flush();
    local = 'C';
    const second = save.flush();
    expect(run).toHaveBeenCalledTimes(1);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(2);
    release();
    await Promise.all([first, second]);
    expect(server).toBe('C');
    expect(get(save).state).toBe('saved');
    expect(save.busy).toBe(false);
  });

  it('shows immediate saves through track', async () => {
    const save = createAutosave({ run: async () => {} });
    const work = save.track(Promise.resolve(1));
    expect(get(save).state).toBe('saving');
    await expect(work).resolves.toBe(1);
    expect(get(save).state).toBe('saved');
  });

  // Regression: a save that left out an invalid entry was reported as "Saved".
  it('reports a refused entry as not saved, until a save stores everything', async () => {
    let entry = 'bad';
    const save = createAutosave({ run: async () => (entry === 'bad' ? 'invalid' : undefined), delayMs: 10 });
    save.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(get(save)).toEqual({ state: 'invalid', error: '' });
    expect(save.busy).toBe(false);
    entry = 'good';
    save.schedule();
    await vi.advanceTimersByTimeAsync(10);
    expect(get(save).state).toBe('saved');
  });

  it('reports a refused entry of an immediate save', async () => {
    const save = createAutosave({ run: async () => {} });
    await save.track(Promise.resolve('invalid'));
    expect(get(save).state).toBe('invalid');
  });

  it('saves a waiting edit on dispose', async () => {
    const run = vi.fn(async () => {});
    const save = createAutosave({ run, delayMs: 1000 });
    save.schedule();
    save.dispose();
    await vi.advanceTimersByTimeAsync(0);
    expect(run).toHaveBeenCalledTimes(1);
  });

  // Regression (#466): closing the tab within the debounce lost the edit without asking.
  it('reports an unsaved edit until its save finished', async () => {
    let release!: () => void;
    const save = createAutosave({ run: () => new Promise<void>((resolve) => (release = resolve)), delayMs: 100 });
    expect(hasUnsavedAutosave()).toBe(false);
    save.schedule();
    expect(hasUnsavedAutosave()).toBe(true);
    await vi.advanceTimersByTimeAsync(100);
    expect(hasUnsavedAutosave()).toBe(true);
    release();
    await vi.advanceTimersByTimeAsync(0);
    expect(hasUnsavedAutosave()).toBe(false);
  });

  it('flushUnsaved writes only an unsaved edit: waiting or failed, never an idle or saved form', async () => {
    const run = vi.fn(async () => {});
    const save = createAutosave({ run, delayMs: 10_000 });
    await save.flushUnsaved();
    expect(run).not.toHaveBeenCalled();
    run.mockRejectedValueOnce(new Error('offline'));
    save.schedule();
    await save.flushUnsaved();
    expect(get(save).state).toBe('error');
    await save.flushUnsaved();
    expect(get(save).state).toBe('saved');
    await save.flushUnsaved();
    expect(run).toHaveBeenCalledTimes(2);
  });

  describe('a save refused as stale (#465)', () => {
    const setup = () => {
      const run = vi.fn<() => Promise<void>>().mockRejectedValueOnce(stale()).mockResolvedValue(undefined);
      const conflict = { rebase: vi.fn(async () => {}), reload: vi.fn(async () => {}) };
      return { run, conflict, save: createAutosave({ run, delayMs: 10, conflict }) };
    };

    it('keep mine adopts the stored precondition and saves again', async () => {
      const { run, conflict, save } = setup();
      const done = save.flush();
      await answer('mine');
      await done;
      expect(conflict.rebase).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(2);
      expect(conflict.reload).not.toHaveBeenCalled();
      expect(get(save).state).toBe('saved');
    });

    it('take theirs reloads and drops the edits without saving', async () => {
      const { run, conflict, save } = setup();
      const done = save.flush();
      save.schedule(); // typed while the question is open
      await answer('theirs');
      await done;
      await vi.advanceTimersByTimeAsync(50);
      expect(conflict.reload).toHaveBeenCalledTimes(1);
      expect(run).toHaveBeenCalledTimes(1);
      expect(get(save).state).toBe('saved');
      expect(save.busy).toBe(false);
    });

    it('deciding later keeps the error and the edits', async () => {
      const { run, conflict, save } = setup();
      const done = save.flush();
      await answer(null);
      await done;
      expect(get(save).state).toBe('error');
      expect(run).toHaveBeenCalledTimes(1);
      expect(conflict.rebase).not.toHaveBeenCalled();
      expect(conflict.reload).not.toHaveBeenCalled();
      save.dispose();
    });

    it('shows the edits as not saved, never "Saving…", while the question waits', async () => {
      const { save } = setup();
      const done = save.flush();
      await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
      expect(get(save).state).toBe('error');
      await answer('mine');
      await done;
    });

    it('asks again when keeping mine meets another newer version', async () => {
      const { run, conflict, save } = setup();
      run.mockReset().mockRejectedValueOnce(stale()).mockRejectedValueOnce(stale()).mockResolvedValue(undefined);
      const done = save.flush();
      await answer('mine');
      await answer('mine');
      await done;
      expect(conflict.rebase).toHaveBeenCalledTimes(2);
      expect(run).toHaveBeenCalledTimes(3);
      expect(get(save).state).toBe('saved');
    });

    it('typing during the question, then keep mine, saves the newest edits too', async () => {
      let text = 'a';
      const saved: string[] = [];
      const run = vi.fn(async () => {
        if (saved.length === 0 && run.mock.calls.length === 1) throw stale();
        saved.push(text);
      });
      const save = createAutosave({ run, delayMs: 10, conflict: { rebase: async () => {}, reload: async () => {} } });
      const done = save.flush();
      await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
      text = 'ab';
      save.schedule();
      await answer('mine');
      await done;
      expect(saved.at(-1)).toBe('ab');
      expect(get(save).state).toBe('saved');
      expect(save.busy).toBe(false);
    });

    it('after deciding later, leaving still warns, closing does not ask again, and dispose gives it up', async () => {
      const { run, save } = setup();
      const done = save.flush();
      save.schedule(); // typed while the question is open
      await answer(null);
      await done;
      await vi.advanceTimersByTimeAsync(50);
      expect(run).toHaveBeenCalledTimes(1);
      expect(save.busy).toBe(true);
      expect(hasUnsavedAutosave()).toBe(true);
      await save.flush();
      expect(run).toHaveBeenCalledTimes(1);
      expect(get(dialogQueue)).toEqual([]);
      save.dispose();
      expect(save.busy).toBe(false);
      expect(hasUnsavedAutosave()).toBe(false);
    });

    it('after deciding later, a new edit asks again', async () => {
      const { run, save } = setup();
      run.mockReset().mockRejectedValue(stale());
      const done = save.flush();
      await answer(null);
      await done;
      save.schedule();
      await vi.advanceTimersByTimeAsync(20);
      await answer(null);
      expect(run).toHaveBeenCalledTimes(2);
      save.dispose();
    });

    it('never asks without the conflict option', async () => {
      const save = createAutosave({ run: async () => Promise.reject(stale()), delayMs: 10 });
      await save.flush();
      expect(get(dialogQueue)).toEqual([]);
      expect(get(save).state).toBe('error');
    });
  });
});
