import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/stores/capabilities', () => ({ effectiveLatexCompilation: () => 'local' }));

import { createPreviewQueue, PreviewCancelled, PRIORITY } from '../src/lib/latex/previewQueue';

/** A task whose run records its start and waits until released. */
function gate() {
  let release!: () => void;
  const done = new Promise<void>((r) => (release = r));
  return { done, release };
}

const tick = () => new Promise((r) => setTimeout(r, 0));

describe('previewQueue (issue #251)', () => {
  it('runs one at a time for the browser engine, in priority order', async () => {
    const q = createPreviewQueue(() => 1);
    const started: string[] = [];
    const first = gate();
    const add = (id: string, priority: number, g?: ReturnType<typeof gate>) =>
      q.enqueue({ id, owner: 'd', priority, run: async () => { started.push(id); await g?.done; return id; } });
    const blocker = add('blocker', PRIORITY.exercise, first);
    const ex = add('ex', PRIORITY.exercise);
    const loesung = add('loesung', PRIORITY.examLoesung);
    const angabe = add('angabe', PRIORITY.examAngabe);
    expect(started).toEqual(['blocker']);
    expect(q.size).toEqual({ queued: 3, running: 1 });
    first.release();
    await Promise.all([blocker, ex, loesung, angabe]);
    expect(started).toEqual(['blocker', 'angabe', 'loesung', 'ex']);
  });

  it('runs two at once for the server engine', async () => {
    const q = createPreviewQueue(() => 2);
    const gates = [gate(), gate(), gate()];
    const started: number[] = [];
    const all = gates.map((g, i) => q.enqueue({ id: String(i), owner: 'd', priority: 0, run: async () => { started.push(i); await g.done; } }));
    expect(started).toEqual([0, 1]);
    gates[0].release();
    await tick();
    expect(started).toEqual([0, 1, 2]);
    gates[1].release();
    gates[2].release();
    await Promise.all(all);
  });

  it('bump moves an open exercise ahead of the others, never back', async () => {
    const q = createPreviewQueue(() => 1);
    const block = gate();
    const started: string[] = [];
    const run = (id: string) => async () => { started.push(id); if (id === 'x') await block.done; };
    const tasks = [
      q.enqueue({ id: 'x', owner: 'd', priority: 0, run: run('x') }),
      q.enqueue({ id: 'a', owner: 'd', priority: PRIORITY.exercise, run: run('a') }),
      q.enqueue({ id: 'b', owner: 'd', priority: PRIORITY.exercise, run: run('b') }),
      q.enqueue({ id: 'l', owner: 'd', priority: PRIORITY.examLoesung, run: run('l') }),
    ];
    q.bump('b');
    q.bump('l', PRIORITY.exercise);
    block.release();
    await Promise.all(tasks);
    expect(started).toEqual(['x', 'l', 'b', 'a']);
  });

  it('cancel drops the queued tasks of one owner only', async () => {
    const q = createPreviewQueue(() => 1);
    const block = gate();
    const running = q.enqueue({ id: 'r', owner: 'a', priority: 0, run: () => block.done });
    const dropped = q.enqueue({ id: 'q', owner: 'a', priority: 1, run: async () => 'ran' });
    const kept = q.enqueue({ id: 'k', owner: 'b', priority: 1, run: async () => 'kept' });
    q.cancel('a');
    await expect(dropped).rejects.toBeInstanceOf(PreviewCancelled);
    block.release();
    await running;
    await expect(kept).resolves.toBe('kept');
  });

  it('a new task with the same id replaces the queued one', async () => {
    const q = createPreviewQueue(() => 1);
    const block = gate();
    const first = q.enqueue({ id: 'blocker', owner: 'd', priority: 0, run: () => block.done });
    const old = q.enqueue({ id: 'ex', owner: 'd', priority: 2, run: async () => 'old' });
    const fresh = q.enqueue({ id: 'ex', owner: 'd', priority: 2, run: async () => 'new' });
    await expect(old).rejects.toBeInstanceOf(PreviewCancelled);
    block.release();
    await first;
    await expect(fresh).resolves.toBe('new');
  });
});
