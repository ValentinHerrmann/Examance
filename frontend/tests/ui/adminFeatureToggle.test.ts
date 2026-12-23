// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { writable } from 'svelte/store';
import { DEFAULT_FEATURES, type AccountFeatures, type AdminUser } from '../../src/lib/api/admin';

const updateUserFeatures = vi.fn();
const openLayoutReportCount = vi.fn(async () => 3);
const listLayoutReports = vi.fn();

vi.mock('$app/state', async () => import('./stubs/pageState.svelte'));
vi.mock('../../src/lib/stores/session', () => ({
  awaitSessionReady: async () => {},
  isUnlocked: writable(true),
  sessionStore: writable({ role: 'admin', teacherId: 'admin-id' }),
}));
vi.mock('../../src/lib/db/workspace', () => ({ refreshCapabilities: vi.fn() }));
vi.mock('../../src/lib/api/admin', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  listUsers: async () => [user],
  listAllowedDomains: async () => [],
  updateUserFeatures: (id: string, change: Partial<AccountFeatures>) => updateUserFeatures(id, change),
}));
vi.mock('../../src/lib/api/layoutReports', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  openLayoutReportCount: () => openLayoutReportCount(),
  listLayoutReports: (status: string) => listLayoutReports(status),
}));
vi.mock('../../src/lib/components/admin/AccountList.svelte', async () => import('./stubs/PropsProbe.svelte'));

const user: AdminUser = {
  id: 'u1',
  email: 't@example.org',
  role: 'teacher',
  created_at: '2026-12-01T10:00:00Z',
  approved_at: '2026-12-01T10:00:00Z',
  registration_note: null,
  features: { ...DEFAULT_FEATURES },
  password_set: true,
  password_blocked: false,
};

const { default: AdminUsersPage } = await import('../../src/routes/admin/users/+page.svelte');

type ListProps = { users: AdminUser[]; onToggleFeature: (u: AdminUser, change: Partial<AccountFeatures>) => void };
const listProps = () => (globalThis as { __probeProps?: ListProps }).__probeProps!;

const settle = async () => {
  for (let i = 0; i < 8; i++) await tick();
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
  localStorage.clear();
});

// #472: a second switch flipped before the first save answered must build on the row as shown, not undo the first.
describe('admin feature switches', () => {
  it('merges a change onto the current row, not the one captured at click time', async () => {
    render(AdminUsersPage);
    await settle();
    const clicked = listProps().users[0];
    updateUserFeatures.mockReturnValue(new Promise(() => {}));

    listProps().onToggleFeature(clicked, { server_latex: false });
    await settle();
    listProps().onToggleFeature(clicked, { exercise_sharing: false });
    await settle();

    const features = listProps().users[0].features;
    expect(features.server_latex).toBe(false);
    expect(features.exercise_sharing).toBe(false);
  });

  it('reads the open report count with one request', async () => {
    render(AdminUsersPage);
    await settle();
    expect(openLayoutReportCount).toHaveBeenCalledTimes(1);
    expect(listLayoutReports).not.toHaveBeenCalled();
  });
});
