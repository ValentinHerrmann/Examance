// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { tick } from 'svelte';
import { translate } from '../../src/lib/i18n';
import type { AdminMaintenance } from '../../src/lib/api/maintenance';

const getMaintenance = vi.fn();
const startMaintenance = vi.fn();
vi.mock('../../src/lib/api/maintenance', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  getMaintenance: () => getMaintenance(),
  startMaintenance: (body: unknown) => startMaintenance(body),
}));
vi.mock('../../src/lib/stores/maintenanceStore', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  refreshMaintenance: async () => {},
}));

const { default: MaintenanceControl } = await import('../../src/lib/components/admin/MaintenanceControl.svelte');

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

function state(phase: 'none' | 'scheduled'): AdminMaintenance {
  return {
    status: {
      phase,
      kind: phase === 'none' ? null : 'manual',
      downtime_class: phase === 'none' ? null : 'short',
      revision: phase === 'none' ? null : 1,
      first_warning_at: null,
      second_warning_at: null,
      starts_at: phase === 'none' ? null : new Date(Date.now() + 300_000).toISOString(),
      server_time: new Date().toISOString(),
    },
    backup_wanted: false,
    backup_state: null,
    backup_file: null,
    backup_finished_at: null,
    offsite_state: null,
    counts: { online: 1, warned: null, ready: null },
  } as AdminMaintenance;
}

const startButton = () => screen.getByRole('button', { name: translate('maintenance.admin.start') });

// #472: a poll answered after an action must not show the older state, and an action that worked clears a load error.
describe('MaintenanceControl', () => {
  it('drops a poll that was in flight when an action answered', async () => {
    let answerPoll: (value: AdminMaintenance) => void = () => {};
    getMaintenance.mockReturnValueOnce(new Promise((resolve) => (answerPoll = resolve)));
    startMaintenance.mockResolvedValueOnce(state('scheduled'));
    render(MaintenanceControl);
    await fireEvent.click(startButton());
    await settle();
    expect(screen.queryByText(translate('maintenance.admin.statusNone'))).toBeNull();

    answerPoll(state('none'));
    await settle();
    expect(screen.queryByText(translate('maintenance.admin.statusNone'))).toBeNull();
  });

  it('clears a load error once an action succeeds', async () => {
    getMaintenance.mockRejectedValueOnce(new Error('offline'));
    startMaintenance.mockResolvedValueOnce(state('scheduled'));
    render(MaintenanceControl);
    await settle();
    expect(screen.getByText(translate('maintenance.admin.loadFailed'))).toBeTruthy();

    await fireEvent.click(startButton());
    await settle();
    expect(screen.queryByText(translate('maintenance.admin.loadFailed'))).toBeNull();
  });
});
