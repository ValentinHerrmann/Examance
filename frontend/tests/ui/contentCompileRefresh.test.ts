// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';
import { hkdfMasterKey } from '../helpers/keys';

const EXAM = '00000000-0000-4000-8000-000000000001';
const id = (n: number) => `00000000-0000-4000-8000-0000000000${n}`;

vi.mock('../../src/lib/api/client', async () => (await import('../helpers/fakeServer')).clientModule);
vi.mock('../../src/lib/components/exam/ExamPreviewPanel.svelte', () => import('./stubs/PreviewPanelStub.svelte'));
vi.mock('$app/state', () => ({ page: { params: { id: EXAM }, url: new URL(`https://example.test/exam/${EXAM}/content`), state: {} } }));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn(), afterNavigate: vi.fn(), onNavigate: vi.fn() }));
vi.mock('$app/env', () => ({ browser: true, dev: false, building: false, version: '' }));

const { clientModule, fakeServer } = await import('../helpers/fakeServer');
const { saveExamEncrypted, saveExerciseEncrypted } = await import('../../src/lib/db/dbEncryption');
const { markSessionReady, sessionStore } = await import('../../src/lib/stores/session');
const { default: ContentPage } = await import('../../src/routes/exam/[id]/content/+page.svelte');

const stored = () => (fakeServer.state.links.get(EXAM) ?? []).map((l: { exercise_id: string }) => l.exercise_id);
const link = (ids: string[]) => ids.map((exercise_id, order_index) => ({ exercise_id, order_index }));

beforeEach(async () => {
  document.body.innerHTML = '<div class="app-main"></div>';
  vi.stubGlobal('matchMedia', () => ({ matches: true, addEventListener() {}, removeEventListener() {} }));
  fakeServer.reset();
  const key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
  await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  markSessionReady();
  await saveExamEncrypted({ id: EXAM, teacherId: 't', title: 'Test', createdAt: '2026-01-10T10:00:00.000Z' } as never, key);
  for (const n of [10, 11, 12]) {
    await saveExerciseEncrypted({ id: id(n), exerciseGroupId: id(n + 10), variantKey: 'A', version: 1, isCurrent: true, penalty: 0, name: `E${n}`, latexBody: '\\BE', maxPoints: 1, questionType: 'free_text' } as never, key);
  }
  fakeServer.state.links.set(EXAM, link([id(10), id(11)]) as never);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const shown = (names: string) => screen.findByText(names, { selector: 'output' }, { timeout: 10_000 });
const removeFirst = () => fireEvent.click(screen.getAllByRole('button', { name: translate('exam.mcStagingPanel.remove') })[0]);
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Removes E10 with its save held open; the returned call makes that save fail. */
async function removeWithHeldSave() {
  render(ContentPage);
  await shown('E10,E11');
  let fail!: (err: Error) => void;
  const patch = vi.spyOn(clientModule.api, 'patch').mockImplementationOnce(() => new Promise((_resolve, reject) => (fail = reject)));
  await removeFirst();
  await vi.waitFor(() => expect(patch).toHaveBeenCalledTimes(1));
  return () => fail(new Error('offline'));
}

it('compiling without an edit takes over exercises changed in another tab instead of writing this page\'s older list', async () => {
  render(ContentPage);
  await screen.findByText('E10,E11', {}, { timeout: 10_000 });
  await clientModule.api.patch(`/exams/${EXAM}`, { exercise_links: link([id(12), id(10), id(11)]) });
  const patch = vi.spyOn(clientModule.api, 'patch');
  await fireEvent.click(screen.getByText('compile'));
  await screen.findByText('E12,E10,E11', {}, { timeout: 10_000 });
  expect(patch).not.toHaveBeenCalled();
  expect(stored()).toEqual([id(12), id(10), id(11)]);
}, 30_000);

it('compiling while a link save runs that then fails keeps the edit, and the retry stores it', async () => {
  const failSave = await removeWithHeldSave();
  await fireEvent.click(screen.getByText('compile'));
  failSave();
  await vi.waitFor(() => expect(stored()).toEqual([id(11)]), { timeout: 5000 });
  await shown('E11');
}, 30_000);

it('adding a retake while a link save runs that then fails shows the error instead of the dialog', async () => {
  const failSave = await removeWithHeldSave();
  await fireEvent.click(screen.getByRole('button', { name: translate('versions.add') }));
  await fireEvent.click(await screen.findByText(translate('versions.addRetake')));
  failSave();
  expect(await screen.findByText(translate('exam.page.exerciseLinks.saveFailed'), {}, { timeout: 5000 })).toBeTruthy();
  await pause(100);
  expect(screen.queryByText(translate('versions.print.retake.title'))).toBeNull();
}, 30_000);

it('an edit made while a compile reloads the exam is not replaced by the older answer', async () => {
  render(ContentPage);
  await shown('E10,E11');
  const realGet = clientModule.api.get;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  const get = vi.spyOn(clientModule.api, 'get').mockImplementationOnce(async (path: string) => {
    const older = await realGet(path);
    await held;
    return older;
  });
  await fireEvent.click(screen.getByText('compile'));
  await vi.waitFor(() => expect(get).toHaveBeenCalledWith(`/exams/${EXAM}`, expect.anything()));
  await removeFirst();
  await vi.waitFor(() => expect(stored()).toEqual([id(11)]));
  release();
  await pause(300);
  await shown('E11');
}, 30_000);
