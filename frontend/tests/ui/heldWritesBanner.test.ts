// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { get } from 'svelte/store';

const refreshCapabilities = vi.hoisted(() => vi.fn(async () => {}));
vi.mock('../../src/lib/db/workspace', async (orig) => ({ ...(await orig<object>()), refreshCapabilities }));

import HeldWritesBanner from '../../src/lib/components/storage/HeldWritesBanner.svelte';
import { offlineQueue } from '../../src/lib/services/offlineQueue';
import { requestedModeSwitch } from '../../src/lib/services/storageModeSwitch';
import { capabilitiesStore } from '../../src/lib/stores/capabilities';
import { storagePolicyStore } from '../../src/lib/stores/storagePolicy';
import { workspaceIdStore } from '../../src/lib/stores/workspaceState';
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
});
