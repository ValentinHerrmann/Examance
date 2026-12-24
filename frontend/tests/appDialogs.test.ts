import { get } from 'svelte/store';
import { beforeEach, describe, expect, it } from 'vitest';

import { askConfirm, askSaveConflict, askText, dequeueDialog, dialogQueue, dismissAllDialogs, tellUser } from '../src/lib/stores/appDialogs';

describe('appDialogs', () => {
  beforeEach(() => dialogQueue.set([]));

  it('queues requests in order and settles each one', async () => {
    const first = askConfirm('Delete?', { severity: 'danger' });
    const second = askText('Name?');
    const queue = get(dialogQueue);
    expect(queue.map((r) => r.kind)).toEqual(['confirm', 'prompt']);

    const [a, b] = queue;
    if (a?.kind === 'confirm') a.settle(false);
    if (b?.kind === 'prompt') b.settle(null);
    dequeueDialog(a!);
    dequeueDialog(b!);

    expect(await first).toBe(false);
    expect(await second).toBeNull();
    expect(get(dialogQueue)).toEqual([]);
  });

  it('resolves a notice once acknowledged', async () => {
    const done = tellUser('Saved', { severity: 'error' });
    const [request] = get(dialogQueue);
    expect(request).toMatchObject({ kind: 'notice', severity: 'error' });
    if (request?.kind === 'notice') request.settle();
    await expect(done).resolves.toBeUndefined();
  });

  it('a dismissed save conflict chooses neither side (#465)', async () => {
    const choice = askSaveConflict();
    expect(get(dialogQueue)[0]?.kind).toBe('saveConflict');
    dismissAllDialogs();
    await expect(choice).resolves.toBeNull();
  });

  it('a page change keeps only the question that belongs to no page; a lock closes it too', async () => {
    const remove = askConfirm('Delete scan?');
    const editor = askSaveConflict();
    const waiting = askSaveConflict({ staysOnNavigation: true });
    dismissAllDialogs({ navigated: true });
    await expect(remove).resolves.toBe(false);
    await expect(editor).resolves.toBeNull();
    expect(get(dialogQueue)).toHaveLength(1);

    dismissAllDialogs();
    await expect(waiting).resolves.toBeNull();
    expect(get(dialogQueue)).toEqual([]);
  });

  it('dismissAllDialogs cancels the shown and every queued request', async () => {
    const remove = askConfirm('Delete scan?', { severity: 'danger' });
    const name = askText('Name?');
    const notice = tellUser('Saved');
    dismissAllDialogs();

    expect(get(dialogQueue)).toEqual([]);
    await expect(remove).resolves.toBe(false);
    await expect(name).resolves.toBeNull();
    await expect(notice).resolves.toBeUndefined();
  });
});
