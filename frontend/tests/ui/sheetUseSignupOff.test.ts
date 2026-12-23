// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/svelte';
import { writable } from 'svelte/store';
import { translate } from '../../src/lib/i18n';
import { schemeFromTemplate } from '../../src/lib/gradebook/schemes';

const live = { url: 'https://example.test/s', settings: { minSize: 1, maxSize: 4, askTopic: false, codesRequired: false, expiresAt: '2099-01-01T00:00:00Z' }, free: 1, codesLeft: 0, expiresAt: '2099-01-01T00:00:00Z' };
const syncSignup = vi.hoisted(() => vi.fn());
const item = { id: 'i', courseId: 'c', title: 'Referat', type: 'project', rubricGroup: 'g', rubric: { sheetId: '', sheetName: 'Referat', gradeId: 'n', content: { mode: 'points', levels: [0, 1], grades: [{ id: 'n', title: 'Note', sections: [] }] } } };

vi.mock('$app/state', () => ({ page: { params: { id: 'c', group: 'g' }, url: new URL('https://example.test/courses/c/sheets/g?tab=plan') } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn(), afterNavigate: vi.fn() }));
vi.mock('../../src/lib/stores/session', async (orig) => ({ ...(await orig<object>()), awaitSessionReady: async () => {}, sessionStore: writable({ sessionKey: null }) }));
vi.mock('../../src/lib/gradebook/gradebookData', async (orig) => ({ ...(await orig<object>()), loadGradebook: vi.fn(async () => ({ course: { id: 'c', title: 'C', gradingScheme: schemeFromTemplate('simple', (k) => k) }, items: [item], entries: [], members: [], stored: new Set(['i']) })) }));
vi.mock('../../src/lib/gradebook/teamSignupSync', async (orig) => ({ ...(await orig<object>()), syncSignup }));
vi.mock('../../src/lib/api/criterionSheets', async (orig) => ({ ...(await orig<object>()), getCriterionSheet: vi.fn(async () => null) }));

const { capabilitiesStore } = await import('../../src/lib/stores/capabilities');
const { default: SheetUsePage } = await import('../../src/routes/courses/[id]/sheets/[group]/+page.svelte');

describe('a sheet with team sign-up switched off', () => {
  beforeEach(() => {
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} });
    document.body.innerHTML = '<div class="app-main"></div>';
    capabilitiesStore.set({ features: { student_signup: false }, modules: [{ name: 'team_signup', parent: null, needs: [], blocked: true, choice: null, enabled: false }] } as never);
    syncSignup.mockReset();
  });
  afterEach(cleanup);

  it('still takes waiting teams over and offers the existing link', async () => {
    syncSignup.mockResolvedValue({ items: [item], added: [], skipped: 0, graded: 0, state: live });
    render(SheetUsePage);
    await vi.waitFor(() => expect(syncSignup).toHaveBeenCalledWith(expect.objectContaining({ courseId: 'c', group: 'g' })));
    expect(await screen.findByText(translate('gradebook.signup.buttonLive'))).toBeTruthy();
  });

  it('offers no new link', async () => {
    syncSignup.mockResolvedValue(null);
    render(SheetUsePage);
    await vi.waitFor(() => expect(syncSignup).toHaveBeenCalled());
    expect(screen.queryByText(translate('gradebook.signup.button'))).toBeNull();
    expect(screen.queryByText(translate('gradebook.signup.buttonLive'))).toBeNull();
  });
});
