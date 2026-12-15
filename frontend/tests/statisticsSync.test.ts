/** Statistics record rebuilds (issue #238): a rebuild that fires while the tab is locked runs again after the unlock. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { writable, type Writable } from 'svelte/store';

const mocks = vi.hoisted(() => ({ loadExamEncrypted: vi.fn(async () => null) }));

vi.mock('#lib/stores/session', () => ({ sessionStore: writable<{ sessionKey: CryptoKey | null }>({ sessionKey: null }) }));
vi.mock('#lib/stores/workspaceState', () => ({ workspaceStatusStore: writable({ state: 'ok' }), workspaceIdStore: writable('ws-1') }));
vi.mock('#lib/db/dbEncryption', () => ({ loadExamEncrypted: mocks.loadExamEncrypted, loadExamExercisesEncrypted: vi.fn(async () => []) }));
vi.mock('#lib/repositories/examRepository', () => ({ examRepository: { getSummaries: vi.fn(async () => []) } }));
vi.mock('#lib/repositories/scoreRepository', () => ({ scoreRepository: { getByExamId: vi.fn(async () => []) } }));
vi.mock('#lib/repositories/submissionRepository', () => ({ submissionRepository: { getByExamId: vi.fn(async () => []) } }));
vi.mock('#lib/repositories/statisticsRepository', () => ({ statisticsRepository: { list: vi.fn(async () => []), put: vi.fn(), findByExam: vi.fn(), delete: vi.fn() } }));
vi.mock('#lib/db/db', () => ({ db: {} }));
vi.mock('#lib/stores/storagePolicy', () => ({ resultsAreLocal: () => false }));
vi.mock('#lib/utils/idle', () => ({ whenIdle: () => () => {} }));

vi.stubGlobal('document', { addEventListener: vi.fn(), removeEventListener: vi.fn(), visibilityState: 'visible' });
vi.stubGlobal('window', { addEventListener: vi.fn(), removeEventListener: vi.fn() });

const { refreshStatistics, startStatisticsSync } = await import('#lib/analytics/statisticsSync');
const sessionStore = (await import('#lib/stores/session')).sessionStore as unknown as Writable<{ sessionKey: CryptoKey | null }>;
const { workspaceStatusStore } = await import('#lib/stores/workspaceState');

describe('statisticsSync', () => {
  let stop: () => void = () => {};
  afterEach(() => stop());

  it('runs a rebuild held back by a lock once the workspace is unlocked (regression #471: it was dropped)', async () => {
    stop = startStatisticsSync();
    expect(await refreshStatistics('exam-1', { clearWhenEmpty: true })).toBe(false);
    expect(mocks.loadExamEncrypted).not.toHaveBeenCalled();

    const key = {} as CryptoKey;
    sessionStore.set({ sessionKey: key });
    workspaceStatusStore.set({ state: 'ok' });
    await vi.waitFor(() => expect(mocks.loadExamEncrypted).toHaveBeenCalledWith('exam-1', key));
  });
});
