// @vitest-environment jsdom
/** A sheet left open here while points are entered on another device (docs/dev/storage_modes.md "Two devices"): nothing entered there is lost, and one device alone is never asked. */
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { cleanup, render, waitFor } from '@testing-library/svelte';
import { get } from 'svelte/store';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExerciseRecord } from '../../src/lib/db/schema';
import type { SaveConflictChoice } from '../../src/lib/stores/appDialogs';
import type { VectorStroke } from '../../src/lib/grading/gradingStore';
import { base64ToUint8Array } from '../../src/lib/crypto/aesGcm';
import { gradingServer } from '../helpers/gradingServer';

let key: CryptoKey;
const server = vi.hoisted(() => ({ current: null as unknown as ReturnType<typeof gradingServer> }));
const exercise = (id: string, questionType = 'free_text') => ({ id, name: id, latexBody: 'x', maxPoints: 9, questionType }) as unknown as ExerciseRecord;
const EXERCISES = [exercise('a'), exercise('b'), exercise('c')];

vi.mock('#lib/api/client', async (original) => {
  const forward = (method: 'get' | 'put' | 'post' | 'patch' | 'delete') => (...args: unknown[]) => (server.current.api[method] as (...a: unknown[]) => unknown)(...args);
  return { ...(await original<object>()), api: { getBinaryWithHeaders: async () => Promise.reject(Object.assign(new Error('no scan'), { status: 404 })), get: forward('get'), put: forward('put'), post: forward('post'), patch: forward('patch'), delete: forward('delete') } };
});
vi.mock('#lib/stores/session', async (original) => {
  const { writable } = await import('svelte/store');
  return { ...(await original<object>()), sessionStore: writable({ sessionKey: null, fallbackSessionKey: null }), isUnlocked: writable(true), isAuthenticated: writable(true), awaitSessionReady: async () => {} };
});
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/'), params: {} } }));
vi.mock('#lib/db/dbEncryption', async (original) => ({ ...(await original<object>()), loadExamEncrypted: async () => ({ id: 'exam', title: 'E' }), loadExamExercisesEncrypted: async () => EXERCISES }));
vi.mock('#lib/grading/scoreBoxes', async (original) => ({ ...(await original<object>()), loadScoreBoxContext: async () => null }));
vi.mock('#lib/sharing/reviewService', async (original) => ({ ...(await original<object>()), initReviews: async () => {}, showReview: vi.fn(), resetReviews: vi.fn() }));
vi.mock('#lib/components/grading/GradingWorkspace.svelte', async () => ({ default: (await import('../ui/stubs/WorkspaceStub.svelte')).default }));

const { sessionStore } = await import('../../src/lib/stores/session');
const { gradingStore } = await import('../../src/lib/grading/gradingStore');
const { setTotal } = await import('../../src/lib/grading/scoreEdits');
const { dialogQueue } = await import('../../src/lib/stores/appDialogs');
const { flushOfflineQueue, offlineQueue } = await import('../../src/lib/services/offlineQueue');
const { workspaceIdStore, workspaceStatusStore } = await import('../../src/lib/stores/workspaceState');
const { storagePolicyStore } = await import('../../src/lib/stores/storagePolicy');
const { scoreRepository } = await import('../../src/lib/repositories/scoreRepository');
const { saveSubmissionScores } = await import('../../src/lib/grading/scoreService');
const { db } = await import('../../src/lib/db/db');
const { default: GradingSession } = await import('../../src/lib/components/grading/GradingSession.svelte');

const byId = (id: string) => EXERCISES.find((ex) => ex.id === id)!;
const total = () => server.current.submissions.get('s1')?.total_score;
const asked = () => get(dialogQueue).filter((d) => d.kind === 'saveConflict').length;
const inputs = () => gradingStore.getState().scoreInputs;

async function open(pass?: string[]) {
  const unit = { exerciseId: 'a', partKey: null };
  const view = render(GradingSession, { examId: 'exam', ...(pass ? { scope: { order: pass, open: pass, startId: null, unit, onDone: vi.fn() } } : {}) });
  await waitFor(() => expect(gradingStore.getState().scoresSubmissionId).toBe('s1'));
  gradingStore.setCurrentStrokes([]);
  gradingStore.setStrokesSubmissionId('s1');
  return view;
}

/** Leaves the tab, which saves at once instead of after three seconds. */
function saveNow() {
  Object.defineProperty(document, 'visibilityState', { value: 'hidden', configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

/** Types points and saves; resolves when the save is through or a question is open. */
async function type(points: Record<string, number | null>) {
  for (const [id, value] of Object.entries(points)) setTotal(byId(id), value);
  saveNow();
  await waitFor(() => expect(asked() > 0 || !gradingStore.getState().isDirty).toBe(true));
}

async function answer(choice: SaveConflictChoice | null) {
  await waitFor(() => expect(asked()).toBe(1));
  const [request] = get(dialogQueue);
  dialogQueue.set([]);
  if (request.kind === 'saveConflict') request.settle(choice);
}

beforeEach(async () => {
  key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(5), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  server.current = gradingServer(() => key);
  server.current.submissions.set('s1', { id: 's1', pseudonym_hmac: 'a', pseudonym_version: 2 });
  (sessionStore as unknown as { set: (v: object) => void }).set({ sessionKey: key, fallbackSessionKey: null });
  storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  workspaceIdStore.set('w');
  workspaceStatusStore.set({ state: 'ok' });
  await flushOfflineQueue();
  offlineQueue.set([]);
  dialogQueue.set([]);
  EXERCISES[2] = exercise('c');
});
/** Waits until the page has no save running or waiting, so none reaches the next test. */
async function settle() {
  let seen = -1;
  await waitFor(() => {
    const { length } = server.current.log;
    const quiet = length === seen;
    seen = length;
    expect(quiet).toBe(true);
  }, { interval: 60 });
}

afterEach(async () => {
  await settle();
  cleanup();
  gradingStore.reset();
  await settle();
});

describe('points entered on another device while the sheet is open', () => {
  it('stay when this page keeps its own changes, and the total counts them', async () => {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await server.current.store({ submissionId: 's1', exerciseId: 'b', score: 2 });
    await type({ c: 3 });
    expect(await server.current.points('s1')).toEqual({ a: 5, b: 2 });
    await answer('mine');
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({ a: 5, b: 2, c: 3 }));
    await waitFor(() => expect(total()).toBe(10));
    expect(inputs()).toEqual({ a: 5, b: 2, c: 3 });
    expect(asked()).toBe(0);
  });

  it('give way to the same exercise changed here when this page keeps its own', async () => {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await type({ a: 2 });
    await answer('mine');
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({ a: 2 }));
  });

  it('are shown when the teacher takes the stored version', async () => {
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await type({ a: 2, b: 1 });
    await answer('theirs');
    await waitFor(() => expect(inputs()).toEqual({ a: 5, b: null, c: null }));
    expect(await server.current.points('s1')).toEqual({ a: 5 });
    // The page goes on from there without another question.
    await type({ b: 4 });
    expect(asked()).toBe(0);
    expect(await server.current.points('s1')).toEqual({ a: 5, b: 4 });
  });

  it('stay while the teacher has not decided, and also when only a comment was added here', async () => {
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    gradingStore.setCurrentStrokes([{ tool: 'pen', points: [{ x: 1, y: 1 }], color: 'red' } as VectorStroke]);
    gradingStore.markDirty();
    saveNow();
    await answer(null);
    expect(await server.current.points('s1')).toEqual({ a: 5 });
    expect(total()).toBeUndefined();
  });

  it('leave the next student alone when the teacher decides later and moves on', async () => {
    server.current.submissions.set('s2', { id: 's2', pseudonym_hmac: 'b', pseudonym_version: 2 });
    const { component } = await open(['s1', 's2']);
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await type({ b: 2 });
    await answer(null);
    const next = component.confirmAndNext();
    await waitFor(() => expect(get(dialogQueue)[0]?.kind).toBe('confirm'));
    const [drop] = get(dialogQueue);
    dialogQueue.set([]);
    if (drop.kind === 'confirm') drop.settle(true);
    await next;
    await waitFor(() => expect(gradingStore.getState().scoresSubmissionId).toBe('s2'));
    const { hasUnsavedAutosave } = await import('../../src/lib/utils/autosave');
    expect(hasUnsavedAutosave()).toBe(false);
    expect(await server.current.points('s1')).toEqual({ a: 5 });
  });

  it('stay when cleared points were changed there meanwhile', async () => {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await type({ a: null });
    expect(await server.current.points('s1')).toEqual({ a: 5 });
    await answer('mine');
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({}));
  });

  it('stay in an exercise pass too', async () => {
    await open(['s1']);
    await server.current.store({ submissionId: 's1', exerciseId: 'b', score: 5 });
    await type({ a: 2 });
    await answer('mine');
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({ a: 2, b: 5 }));
  });

  it('join the sheet without a question when an AI agent only suggested points for untouched exercises', async () => {
    await open();
    await server.current.store({ submissionId: 's1', exerciseId: 'b', score: 5, omrMeta: { source: 'agent', confidence: 'high' } });
    await type({ a: 2 });
    expect(asked()).toBe(0);
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({ a: 2, b: 5 }));
    expect(gradingStore.getState().mcState.b.omrMeta).toMatchObject({ source: 'agent' });
  });
});

describe('waiting changes and another device', () => {
  /** Two saves wait in the queue; meanwhile the other device stores 5 for exercise a. */
  async function twoWaiting() {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await open();
    server.current.fail(99);
    await type({ a: 2 });
    await type({ b: 3 });
    server.current.fail(0);
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 5 });
    await server.current.store({ submissionId: 's1', exerciseId: 'c', score: 4 });
    void flushOfflineQueue();
  }

  it('keep mine sends every waiting save after one question', async () => {
    await twoWaiting();
    await answer('mine');
    await waitFor(() => expect(get(offlineQueue)).toEqual([]));
    expect(await server.current.points('s1')).toEqual({ a: 2, b: 3, c: 4 });
    await waitFor(() => expect(total()).toBe(9));
    expect(asked()).toBe(0);
  });

  it('keep mine keeps points changed there on an exercise not changed here, with the right total', async () => {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await server.current.store({ submissionId: 's1', exerciseId: 'c', score: 1 });
    await open();
    server.current.fail(99);
    await type({ a: 2 });
    await type({ b: 3 });
    server.current.fail(0);
    await server.current.store({ submissionId: 's1', exerciseId: 'c', score: 4 });
    void flushOfflineQueue();
    await answer('mine');
    await waitFor(() => expect(total()).toBe(9));
    expect(await server.current.points('s1')).toEqual({ a: 2, b: 3, c: 4 });
  });

  it('take theirs drops every waiting save of the sheet, its total included', async () => {
    await twoWaiting();
    server.current.submissions.get('s1')!.total_score = 9;
    await answer('theirs');
    await waitFor(() => expect(get(offlineQueue)).toEqual([]));
    expect(await server.current.points('s1')).toEqual({ a: 5, c: 4 });
    expect(total()).toBe(9);
    expect(asked()).toBe(0);
  });
});

describe('one device alone is never asked', () => {
  afterEach(() => expect(asked()).toBe(0));

  it('typing, clearing and typing again', async () => {
    await open();
    await type({ a: 3, b: 1, c: 1 });
    expect(total()).toBe(5);
    await type({ a: null });
    expect(await server.current.points('s1')).toEqual({ b: 1, c: 1 });
    expect(total()).toBeNull();
    await type({ a: 4 });
    expect(await server.current.points('s1')).toEqual({ a: 4, b: 1, c: 1 });
  });

  it('changing points and back again', async () => {
    await server.current.store({ submissionId: 's1', exerciseId: 'a', score: 1 });
    await open();
    await type({ a: 2 });
    await type({ a: 1 });
    expect(await server.current.points('s1')).toEqual({ a: 1 });
  });

  it('marks of a sheet opened again while its last save still waits', async () => {
    const pen = (x: number) => ({ tool: 'pen', points: [{ x, y: 1 }], color: 'red' }) as VectorStroke;
    const draw = async (strokes: VectorStroke[]) => {
      gradingStore.setCurrentStrokes(strokes);
      gradingStore.markDirty();
      saveNow();
      await waitFor(() => expect(gradingStore.getState().isDirty).toBe(false));
    };
    await open();
    server.current.fail(99);
    await draw([pen(1)]);
    cleanup();
    gradingStore.reset();
    await open();
    await draw([pen(1), pen(2)]);
    server.current.fail(0);
    await flushOfflineQueue();
    await waitFor(() => expect(get(offlineQueue)).toEqual([]));
    const { annotation_ciphertext_b64: ct, annotation_iv_b64: iv } = server.current.submissions.get('s1') as Record<string, string>;
    const { openAnnotation } = await import('../../src/lib/db/dbEncryption');
    const bytes = await openAnnotation('s1', base64ToUint8Array(ct), base64ToUint8Array(iv), key, null);
    expect(JSON.parse(new TextDecoder().decode(bytes))).toHaveLength(2);
  });

  it('a save whose answer was lost', async () => {
    await open();
    server.current.loseAnswers(1);
    await type({ a: 3 });
    await type({ a: 4 });
    await flushOfflineQueue();
    expect(get(offlineQueue)).toEqual([]);
    expect(await server.current.points('s1')).toEqual({ a: 4 });
  });

  it('saves that waited while the server was away, with a new one before they were sent', async () => {
    await open();
    server.current.fail(99);
    await type({ a: 1 });
    await type({ a: null, b: 2, c: 1 });
    expect(get(offlineQueue).length).toBeGreaterThan(2);
    server.current.fail(0);
    await type({ a: 3 });
    await flushOfflineQueue();
    expect(get(offlineQueue)).toEqual([]);
    expect(await server.current.points('s1')).toEqual({ a: 3, b: 2, c: 1 });
    expect(total()).toBe(6);
  });

  it('a sheet opened again while its last save still waits', async () => {
    await open();
    server.current.fail(99);
    await type({ a: 1 });
    cleanup();
    gradingStore.reset();
    await open();
    expect(inputs().a).toBe(1);
    server.current.fail(0);
    await type({ b: 2 });
    await flushOfflineQueue();
    expect(await server.current.points('s1')).toEqual({ a: 1, b: 2 });
  });

  it('another view of the same tab that wrote rows of the open sheet', async () => {
    EXERCISES[2] = exercise('c', 'mc');
    await server.current.store({ submissionId: 's1', exerciseId: 'c', score: 1, selectedOptions: [0], omrMeta: { source: 'omr', confidence: 'high' } });
    await open();
    const [row] = await scoreRepository.getBySubmissionId('exam', 's1', key);
    await scoreRepository.saveOne('exam', { ...row, omrMeta: { ...row.omrMeta!, donation: {} } as never }, key);
    await type({ a: 2 });
    expect(await server.current.points('s1')).toEqual({ a: 2, c: 1 });
  });

  it('marks merged from the server between two attempts of one save', async () => {
    await open();
    server.current.submissions.get('s1')!.annotation_iv_b64 = null;
    const post = server.current.api.post;
    let refused = false;
    server.current.api.post = (path, body) => {
      if (refused) return post(path, body);
      refused = true;
      return Promise.reject(Object.assign(new Error('changed'), { status: 412, code: 'ERR_ANNOTATIONS_CHANGED' }));
    };
    await type({ a: 2 });
    await waitFor(async () => expect(await server.current.points('s1')).toEqual({ a: 2 }));
    expect(refused).toBe(true);
  });
});

describe('results kept in this browser', () => {
  it('asks when another tab changed the sheet, and keeps its other points', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    await db.exerciseScores.clear();
    await db.submissions.clear();
    const { submissionRepository } = await import('../../src/lib/repositories/submissionRepository');
    await submissionRepository.save({ id: 's1', examId: 'exam', pseudonymHmac: 'a', pseudonymVersion: 2, createdAt: '2026-12-23T00:00:00Z' }, key);
    await open();
    await type({ a: 1 });
    expect(asked()).toBe(0);
    // The other tab: a row this one neither read nor wrote.
    const { encryptScore } = await import('../../src/lib/db/dbEncryption');
    await db.exerciseScores.put(await encryptScore({ id: 'x', submissionId: 's1', exerciseId: 'b', score: 7 }, key));
    await type({ c: 2 });
    await answer('mine');
    await waitFor(async () => {
      const rows = await scoreRepository.getBySubmissionId('exam', 's1', key);
      expect(Object.fromEntries(rows.map((r) => [r.exerciseId, r.score]))).toEqual({ a: 1, b: 7, c: 2 });
    });
  });
});

it('a save outside the grading page never deletes points it did not see', async () => {
  await saveSubmissionScores('exam', { id: 's1', examId: 'exam', pseudonymHmac: 'a', pseudonymVersion: 2, createdAt: '' }, ['a', 'b'], new Map([['a', null], ['b', 1]]));
  expect(server.current.log.some((line) => line.startsWith('DELETE'))).toBe(false);
});
