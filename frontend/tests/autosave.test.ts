import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { get } from 'svelte/store';
import { createAutosave, hasUnsavedAutosave } from '../src/lib/utils/autosave';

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
});
