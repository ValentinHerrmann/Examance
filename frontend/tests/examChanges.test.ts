import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// Issue #414: the exam sidebar loads once and reloads only on a write; scans travel as raw bytes, one at a time.
vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { emitAllExamsChanged, emitExamChanged, revisitReloads, watchExamChanges } from '../src/lib/stores/examChanges';
import { loadExamHeader } from '../src/lib/exam/examHeader';
import { computeMcVerificationStats } from '../src/lib/grading/mcVerification';
import { examRepository } from '../src/lib/repositories/examRepository';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { loadLocalMcGroups, saveExerciseEncrypted, sealScan, openScan } from '../src/lib/db/dbEncryption';
import { db } from '../src/lib/db/db';
import { ScanPrefetch } from '../src/lib/grading/scanPrefetch';
import { rereadEach, emptyRereadCounts } from '../src/lib/grading/mcRerun';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import type { ExamRecord, SubmissionRecord } from '../src/lib/db/schema';

const EXAM = 'exam-414';
const HMAC = 'a'.repeat(64);

async function seedExam(): Promise<void> {
  await examRepository.create(
    { id: EXAM, teacherId: 't', title: 'Probe', retentionUntil: '2028-01-01', compilationStatus: 'compiled', createdAt: '2026-12-01T00:00:00Z' } as ExamRecord,
    { exercise_links: [], mc_groups: [] }
  );
  await saveExerciseEncrypted({ id: 'ex-1', name: 'One', maxPoints: 3, questionType: 'free_text', penalty: 0 } as never, null);
  fakeServer.state.links.set(EXAM, [{ exercise_id: 'ex-1', order_index: 1 }]);
}

describe('examChanges signal (issue #414)', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('reloads once, debounced, after writes to this exam or to every exam; never for another exam', () => {
    const reload = vi.fn();
    const { stop } = watchExamChanges(EXAM, reload, { delayMs: 300 });
    // Subscribing replays nothing: entering the exam is the layout's own one load.
    vi.advanceTimersByTime(1000);
    expect(reload).not.toHaveBeenCalled();

    emitExamChanged('other-exam');
    vi.advanceTimersByTime(1000);
    expect(reload).not.toHaveBeenCalled();

    emitExamChanged(EXAM);
    emitExamChanged(EXAM);
    vi.advanceTimersByTime(299);
    expect(reload).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(reload).toHaveBeenCalledTimes(1);

    emitAllExamsChanged();
    vi.advanceTimersByTime(300);
    expect(reload).toHaveBeenCalledTimes(2);

    // A pending reload dies with the watch (the layout leaves the exam).
    emitExamChanged(EXAM);
    stop();
    vi.advanceTimersByTime(1000);
    expect(reload).toHaveBeenCalledTimes(2);
  });

  it('reloads at most once per gap while writes go on, and a flush runs a pending reload at once', () => {
    const reload = vi.fn();
    const watch = watchExamChanges(EXAM, reload, { delayMs: 300, minGapMs: 15_000 });
    emitExamChanged(EXAM);
    vi.advanceTimersByTime(300);
    expect(reload).toHaveBeenCalledTimes(1);
    // Autosaves every 3 s: the next reload waits for the gap.
    for (let i = 0; i < 4; i++) {
      vi.advanceTimersByTime(3000);
      emitExamChanged(EXAM);
    }
    expect(reload).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(3000);
    expect(reload).toHaveBeenCalledTimes(2);
    // Nothing pending: a flush does not reload.
    watch.flush();
    expect(reload).toHaveBeenCalledTimes(2);
    emitExamChanged(EXAM);
    watch.flush();
    expect(reload).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(30_000);
    expect(reload).toHaveBeenCalledTimes(3);
    watch.stop();
  });

  it('a revisit reloads a pending change at once, else only data older than the stale limit', () => {
    expect(revisitReloads(true, 1000, 1000, 60_000)).toBe(true);
    expect(revisitReloads(false, 0, 60_000, 60_000)).toBe(false);
    expect(revisitReloads(false, 0, 60_001, 60_000)).toBe(true);
    // Without a limit only a pending change reloads.
    expect(revisitReloads(false, 0, 1e12, Infinity)).toBe(false);

    const reload = vi.fn();
    const watch = watchExamChanges(EXAM, reload, { minGapMs: 15_000, staleAfterMs: 60_000 });
    vi.advanceTimersByTime(59_000);
    watch.flush();
    expect(reload).not.toHaveBeenCalled();
    // An objection or an agent suggestion announces nothing: the page change after a minute picks it up.
    vi.advanceTimersByTime(2000);
    watch.flush();
    expect(reload).toHaveBeenCalledTimes(1);
    // A successful load restarts the clock.
    watch.loaded();
    watch.flush();
    expect(reload).toHaveBeenCalledTimes(1);
    watch.stop();
  });

  it('repository writes announce their exam', async () => {
    vi.useRealTimers();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    fakeServer.reset();
    await seedExam();
    const reload = vi.fn();
    const { stop } = watchExamChanges(EXAM, reload, { delayMs: 0 });
    await examRepository.saveStepChecks(EXAM, {});
    await new Promise((r) => setTimeout(r, 5));
    expect(reload).toHaveBeenCalledTimes(1);
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, createdAt: '2026-12-01T00:00:00Z' }, key);
    await new Promise((r) => setTimeout(r, 5));
    expect(reload).toHaveBeenCalledTimes(2);
    stop();
  });
});

describe('exam header and MC stats read the exam once (issue #414)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    fakeServer.reset();
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await seedExam();
    const sealed = await sealScan('sub-1', new Uint8Array([37, 80, 68, 70]), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, scanCt: sealed.ct, scanIv: sealed.iv, totalScore: 2, createdAt: '2026-12-01T00:00:00Z' }, key);
    fakeServer.state.requests.length = 0;
  });

  it('takes the exercises from the exam response and never reads the library', async () => {
    const data = await loadExamHeader(EXAM, key, { resultDelivery: false });
    expect(data.exam?.id).toBe(EXAM);
    expect(data.counts).toMatchObject({ exerciseCount: 1, submissionCount: 1, gradedCount: 1 });
    const reqs = fakeServer.state.requests;
    expect(reqs.filter((r) => r === `GET /exams/${EXAM}`)).toHaveLength(1);
    expect(reqs.some((r) => r.startsWith('GET /exercises'))).toBe(false);
    expect(reqs.some((r) => r.startsWith(`GET /exams/${EXAM}/exercises`))).toBe(false);
    // The list read carries no scans: the header never downloads one.
    expect(reqs.some((r) => r.includes('/scan'))).toBe(false);
  });

  it('opening the exam refreshes its MC groups in the local mirror before they are read', async () => {
    // This browser's mirror still holds another device's older group.
    await db.examMcGroups.put({ id: 'g-1', examId: EXAM, title: 'Alt', scoringText: '', orderIndex: 1 } as never);
    fakeServer.state.mcGroups.set(EXAM, [{ id: 'g-1', title: 'Neu', scoring_text: '', order_index: 1 }]);
    fakeServer.state.links.set(EXAM, [{ exercise_id: 'ex-1', order_index: 1, mc_group_id: 'g-1', sub_index: 1 }]);
    const header = loadExamHeader(EXAM, key, { resultDelivery: false });
    // Read while the sidebar load still runs, as an MC check page opened with the exam does.
    const groups = await loadLocalMcGroups(EXAM);
    await header;
    expect(groups).toEqual([expect.objectContaining({ id: 'g-1', title: 'Neu', memberIds: ['ex-1'] })]);
    // No extra request: the mirror reuses the sidebar's exam read.
    expect(fakeServer.state.requests.filter((r) => r === `GET /exams/${EXAM}`)).toHaveLength(1);
  });

  it('computeMcVerificationStats with injected data makes no exercise or submission read', async () => {
    const { exercises } = await examRepository.getWithExercises(EXAM);
    const submissions = await submissionRepository.getByExamId(EXAM, key);
    fakeServer.state.requests.length = 0;
    await computeMcVerificationStats(EXAM, key, { exercises, submissions, students: [] });
    const reqs = fakeServer.state.requests;
    expect(reqs.some((r) => r.includes('/exercises'))).toBe(false);
    expect(reqs.some((r) => r.includes('/submissions') && !r.includes('/scores'))).toBe(false);
    expect(reqs).toContain(`GET /exams/${EXAM}/scores`);
  });

  it('reads a scan through the binary endpoint and opens it to the same bytes', async () => {
    const scan = await submissionRepository.getScan(EXAM, 'sub-1');
    expect(fakeServer.state.requests).toContain(`GET /exams/${EXAM}/submissions/sub-1/scan`);
    expect(await openScan('sub-1', scan!.ct, scan!.iv, key)).toEqual(new Uint8Array([37, 80, 68, 70]));
    const whole = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(fakeServer.state.requests).toContain(`GET /exams/${EXAM}/submissions/sub-1?include_scan=false`);
    expect(await openScan('sub-1', whole!.scanCt!, whole!.scanIv!, key)).toEqual(new Uint8Array([37, 80, 68, 70]));
    // `scan: false` leaves the scan out entirely.
    fakeServer.state.requests.length = 0;
    expect((await submissionRepository.getById(EXAM, 'sub-1', key, { scan: false }))?.scanCt).toBeUndefined();
    expect(fakeServer.state.requests.some((r) => r.endsWith('/scan'))).toBe(false);
  });

  it('a list read with scans fetches each scan as bytes, never inside the JSON', async () => {
    const [row] = await submissionRepository.getByExamId(EXAM, key, { includeScans: true });
    expect(fakeServer.state.requests).toEqual([`GET /exams/${EXAM}/submissions`, `GET /exams/${EXAM}/submissions/sub-1/scan`]);
    expect(await openScan('sub-1', row.scanCt!, row.scanIv!, key)).toEqual(new Uint8Array([37, 80, 68, 70]));
  });
});

describe('ScanPrefetch (issue #414)', () => {
  const sealed = (n: number) => ({ ct: new Uint8Array([n]), iv: new Uint8Array(12) });

  it('holds at most one scan and hands it only to its own student', async () => {
    const read = vi.fn(async (_exam: string, id: string) => sealed(Number(id)));
    const ahead = new ScanPrefetch(read);
    ahead.prefetch(EXAM, '1');
    ahead.prefetch(EXAM, '2');
    expect(ahead.heldId).toBe('2');
    // A switch to someone else drops what was held.
    expect(ahead.take(EXAM, '3')).toBeNull();
    expect(ahead.heldId).toBeNull();
    ahead.prefetch(EXAM, '4');
    expect((await ahead.take(EXAM, '4'))?.ct).toEqual(new Uint8Array([4]));
    expect(ahead.heldId).toBeNull();
    ahead.prefetch(EXAM, '5');
    ahead.clear();
    expect(ahead.take(EXAM, '5')).toBeNull();
  });

  it('reads again when the fetch ahead failed', async () => {
    const read = vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(sealed(7));
    const ahead = new ScanPrefetch(read);
    ahead.prefetch(EXAM, '7');
    expect((await ahead.take(EXAM, '7'))?.ct).toEqual(new Uint8Array([7]));
    expect(read).toHaveBeenCalledTimes(2);
  });
});

describe('MC re-run fetches scans one by one (issue #414)', () => {
  it('never holds two scans at once and visits every submission', async () => {
    let inFlight = 0;
    let peak = 0;
    const fetched: string[] = [];
    const spy = vi.spyOn(submissionRepository, 'getScan').mockImplementation(async (_exam, id) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((r) => setTimeout(r, 1));
      inFlight--;
      fetched.push(id);
      // Unopenable bytes: the re-read reports the scan as unreadable and moves on, without a PDF engine.
      return { ct: new Uint8Array([1, 2, 3]), iv: new Uint8Array(12) };
    });
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const subs = ['a', 'b', 'c'].map((id) => ({ id, examId: EXAM, pseudonymHmac: HMAC, hasScan: true, createdAt: '' }) as SubmissionRecord);
    const progress: number[] = [];
    const counts = emptyRereadCounts();
    await rereadEach(subs, { examId: EXAM, key, templatesOf: async () => [], answerKeys: [], omrRun: { params: {} } as never, runOmr: vi.fn() }, counts, (current) => progress.push(current));
    expect(fetched).toEqual(['a', 'b', 'c']);
    expect(peak).toBe(1);
    expect(progress).toEqual([1, 2, 3]);
    // Regression (#462): an unopenable scan was skipped without a trace in the summary.
    expect(counts.unreadable).toBe(3);
    spy.mockRestore();
  });

  it('fetches nothing for a submission flagged without a scan', async () => {
    const spy = vi.spyOn(submissionRepository, 'getScan').mockResolvedValue(null);
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const subs = [{ id: 'none', examId: EXAM, pseudonymHmac: HMAC, hasScan: false, createdAt: '' } as SubmissionRecord];
    const counts = emptyRereadCounts();
    await rereadEach(subs, { examId: EXAM, key, templatesOf: async () => [], answerKeys: [], omrRun: { params: {} } as never, runOmr: vi.fn() }, counts, () => {});
    expect(spy).not.toHaveBeenCalled();
    expect(counts.unreadable).toBe(0);
    spy.mockRestore();
  });
});
