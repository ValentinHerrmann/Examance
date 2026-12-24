// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { get, readable } from 'svelte/store';

const refreshCapabilities = vi.hoisted(() => vi.fn(async () => {}));
const put = vi.hoisted(() => vi.fn());
vi.mock('../../src/lib/api/client', async (orig) => ({ ...(await orig<object>()), api: { put } }));
vi.mock('../../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), isUnlocked: readable(true), isAuthenticated: readable(true) }));
vi.mock('../../src/lib/db/workspace', async (orig) => ({ ...(await orig<object>()), refreshCapabilities }));

import HeldWritesBanner from '../../src/lib/components/storage/HeldWritesBanner.svelte';
import { flushOfflineQueue, offlineQueue } from '../../src/lib/services/offlineQueue';
import { dialogQueue } from '../../src/lib/stores/appDialogs';
import { requestedModeSwitch } from '../../src/lib/services/storageModeSwitch';
import { capabilitiesStore } from '../../src/lib/stores/capabilities';
import { storagePolicyStore } from '../../src/lib/stores/storagePolicy';
import { workspaceIdStore, workspaceStatusStore } from '../../src/lib/stores/workspaceState';
import { translate } from '../../src/lib/i18n';

const text = (key: 'send' | 'switch' | 'discard') => translate(`storagePolicy.held.${key}`);

describe('the notice about changes waiting in this browser', () => {
  beforeEach(() => {
    workspaceIdStore.set('w');
    offlineQueue.set([{ id: 'q', url: '/exams/e/submissions', method: 'POST', body: {}, timestamp: 1, workspaceId: 'w', held: true }]);
    requestedModeSwitch.set(null);
  });
  afterEach(cleanup);

  it('asks for the current mode and offers the move while results stay in the browser', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    capabilitiesStore.set({ storageMode: 'hybrid', allowedStorageModes: ['all-server', 'hybrid'] } as never);
    render(HeldWritesBanner);
    expect(refreshCapabilities).toHaveBeenCalled();
    expect(screen.queryByText(text('send'))).toBeNull();
    await fireEvent.click(screen.getByText(text('switch')));
    expect(get(requestedModeSwitch)).toBe('all-server');
  });

  it('names the reason of a refusal, and offers no move the account may not make', () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    capabilitiesStore.set({ storageMode: 'hybrid', allowedStorageModes: ['hybrid'] } as never);
    offlineQueue.update((q) => q.map((req) => ({ ...req, heldReason: { kind: 'refused' as const, message: 'not found' } })));
    render(HeldWritesBanner);
    expect(screen.getByText(/not found/)).toBeTruthy();
    expect(screen.queryByText(text('switch'))).toBeNull();
    expect(screen.getByText(text('discard'))).toBeTruthy();
  });

  it('names a blocked module instead of the storage location', () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    offlineQueue.update((q) => q.map((req) => ({ ...req, heldReason: { kind: 'module' as const, module: 'participation' as const } })));
    const { container } = render(HeldWritesBanner);
    expect(container.textContent).toContain(translate('storagePolicy.held.moduleBlocked', { names: translate('modules.names.participation') }));
    expect(container.textContent).not.toContain(translate('storagePolicy.held.sendHint'));
    cleanup();
    offlineQueue.update((q) => q.map((req) => ({ ...req, heldReason: { kind: 'storage' as const } })));
    expect(render(HeldWritesBanner).container.textContent).toContain(translate('storagePolicy.held.sendHint'));
  });

  it('says that a student was erased since, and leaves the decision to the teacher', () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    offlineQueue.update((q) => q.map((req) => ({ ...req, url: '/courses/c', heldReason: { kind: 'erasure' as const } })));
    const { container } = render(HeldWritesBanner);
    expect(container.textContent).toContain(translate('storagePolicy.held.erasure'));
    expect(container.textContent).toContain(translate('storagePolicy.held.decide'));
    expect(screen.getByText(text('send'))).toBeTruthy();
    expect(screen.getByText(text('discard'))).toBeTruthy();
  });

  it('discards only after a confirmation', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    render(HeldWritesBanner);
    expect(screen.getByText(text('send'))).toBeTruthy();
    await fireEvent.click(screen.getByText(text('discard')));
    expect(get(offlineQueue)).toHaveLength(1);
    const buttons = await screen.findAllByRole('button', { name: text('discard') });
    await fireEvent.click(buttons.at(-1)!);
    await vi.waitFor(() => expect(get(offlineQueue)).toEqual([]));
  });

  it('offers the open decision, and says so when the server cannot be asked', async () => {
    workspaceStatusStore.set({ state: 'ok' });
    await flushOfflineQueue();
    offlineQueue.set([{ id: 'q', url: '/exams/e/submissions/s/scores', method: 'PUT', body: {}, timestamp: 1, workspaceId: 'w', awaitingDecision: true }]);
    render(HeldWritesBanner);
    const decide = () => fireEvent.click(screen.getByText(translate('storagePolicy.held.decideNow')));
    put.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }));
    await decide();
    await screen.findByText(new RegExp(translate('storagePolicy.held.undecidedNotReached')));
    put.mockRejectedValueOnce(Object.assign(new Error('changed'), { status: 412, code: 'ERR_SCORES_CHANGED' }));
    await decide();
    await vi.waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('saveConflict'));
    await vi.waitFor(() => expect(screen.queryByText(new RegExp(translate('storagePolicy.held.undecidedNotReached')))).toBeNull());
    dialogQueue.set([]);
  });

  it('forgets a missing answer of the server once nothing waits for a decision', async () => {
    const undecided = (id: string) => ({ id, url: '/exams/e/submissions/s/scores', method: 'PUT' as const, body: {}, timestamp: 1, workspaceId: 'w', awaitingDecision: true as const });
    workspaceStatusStore.set({ state: 'ok' });
    await flushOfflineQueue();
    offlineQueue.set([undecided('q1')]);
    render(HeldWritesBanner);
    const notReached = () => screen.queryByText(new RegExp(translate('storagePolicy.held.undecidedNotReached')));
    put.mockRejectedValueOnce(Object.assign(new Error('down'), { status: 503 }));
    await fireEvent.click(screen.getByText(translate('storagePolicy.held.decideNow')));
    await vi.waitFor(() => expect(notReached()).toBeTruthy());
    offlineQueue.set([]);
    await vi.waitFor(() => expect(screen.queryByText(translate('storagePolicy.held.decideNow'))).toBeNull());
    offlineQueue.set([undecided('q2')]);
    await screen.findByText(translate('storagePolicy.held.decideNow'));
    expect(notReached()).toBeNull();
  });
});
