import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import * as pdfLib from 'pdf-lib';

import { db } from '../src/lib/db/db';
import { openScan, sealScan } from '../src/lib/db/dbEncryption';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { scoreRepository } from '../src/lib/repositories/scoreRepository';
import type { ExerciseScoreRecord } from '../src/lib/db/schema';
import { saveBooklet } from '../src/lib/scan/saveBooklet';
import type { IngestWarning } from '../src/lib/scan/ingestTypes';
import type { PdfPageRef } from '../src/lib/scan/pageGrouping';
import { mergeCheckedRows } from '../src/lib/scan/bookletAssembly';
import { addPlaceholderPage, placeholderOf } from '../src/lib/scan/scanPdf';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import type { OmrRunInfo } from '../src/lib/grading/omrSettings';
import { hkdfMasterKey } from './helpers/keys';

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

// The keyed pseudonym is covered in tests/crypto.test.ts; here it only has to match the stored submission.
vi.mock('../src/lib/services/pseudonymRekey', () => ({
  pseudonymFor: vi.fn(async (_examId: string, raw: string) => ({ pseudonymHmac: `keyed:${raw}`, pseudonymVersion: 2, pseudonymRaw: raw })),
}));

const EXAM = 'exam-1';

describe('saveBooklet joining a graded hybrid submission (issue #282)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.examStudents.clear(), db.exerciseScores.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('keeps the annotations and the total when the missing page arrives', async () => {
    const earlier = await pdfLib.PDFDocument.create();
    earlier.addPage();
    await addPlaceholderPage(pdfLib, earlier, 2);
    const { ct, iv } = await sealScan('sub-1', await earlier.save(), key);
    await submissionRepository.save(
      {
        id: 'sub-1',
        examId: EXAM,
        pseudonymHmac: 'keyed:S1',
        pseudonymVersion: 2,
        scanCt: ct,
        scanIv: iv,
        annotationCt: new Uint8Array(16).fill(7),
        annotationIv: new Uint8Array(12).fill(7),
        totalScore: 12,
        createdAt: '2026-11-01T00:00:00Z',
      },
      key,
    );

    const later = await pdfLib.PDFDocument.create();
    later.addPage();
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [{ doc: later, index: 0, page: 2 }] };
    const run = { runId: 'r', detectedAt: '2026-11-02T00:00:00Z', trigger: 'scan', algorithmVersion: 4 } as unknown as OmrRunInfo;
    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [], new Map(), {
      templatePages: 2,
      submissions: await submissionRepository.getByExamId(EXAM, key),
      pageCodes: true,
    });

    const row = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(row?.annotationCt).toEqual(new Uint8Array(16).fill(7));
    expect(row?.totalScore).toBe(12);
    const pages = (await pdfLib.PDFDocument.load(await openScan('sub-1', row!.scanCt!, row!.scanIv!, key))).getPages();
    expect(pages).toHaveLength(2);
    expect(pages.map((p) => placeholderOf(pdfLib, p))).toEqual([null, null]);
  });
});

// Regression (C1): the upload read its submissions once, so a merge, straighten or assign done while it saved was overwritten.
describe('saveBooklet re-reads the scan it joins', () => {
  let key: CryptoKey;
  const run = { runId: 'r', detectedAt: '2026-11-02T00:00:00Z', trigger: 'scan', algorithmVersion: 4 } as unknown as OmrRunInfo;

  async function storeEarlier(firstWidth: number, pseudonymHmac = 'keyed:S1') {
    const doc = await pdfLib.PDFDocument.create();
    doc.addPage([firstWidth, 842]);
    await addPlaceholderPage(pdfLib, doc, 2);
    const { ct, iv } = await sealScan('sub-1', await doc.save(), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac, pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
  }

  async function uploadPage2(submissions: Awaited<ReturnType<typeof submissionRepository.getByExamId>>) {
    const later = await pdfLib.PDFDocument.create();
    later.addPage([700, 842]);
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [{ doc: later, index: 0, page: 2 }] };
    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [], new Map(), { templatePages: 2, submissions, pageCodes: true });
  }

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.examStudents.clear(), db.exerciseScores.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('builds on the stored scan, not on the copy the upload listed', async () => {
    await storeEarlier(500);
    const listed = await submissionRepository.getByExamId(EXAM, key);
    // Changed meanwhile (e.g. page 1 straightened).
    await storeEarlier(510);
    await uploadPage2(listed);
    const row = await submissionRepository.getById(EXAM, 'sub-1', key);
    const pages = (await pdfLib.PDFDocument.load(await openScan('sub-1', row!.scanCt!, row!.scanIv!, key))).getPages();
    expect(pages.map((p) => [Math.round(p.getWidth()), placeholderOf(pdfLib, p)])).toEqual([[510, null], [700, null]]);
  });

  it('never joins a scan assigned to another student meanwhile', async () => {
    await storeEarlier(500);
    const listed = await submissionRepository.getByExamId(EXAM, key);
    await storeEarlier(500, 'keyed:S2');
    await uploadPage2(listed);
    expect((await submissionRepository.getById(EXAM, 'sub-1', key))?.pseudonymHmac).toBe('keyed:S2');
    expect(await submissionRepository.getByExamId(EXAM, key)).toHaveLength(2);
  });
});

describe('saveBooklet never overwrites checked MC answers (issue #283)', () => {
  let key: CryptoKey;
  const run = { runId: 'r', detectedAt: '2026-11-02T00:00:00Z', trigger: 'scan', algorithmVersion: 4 } as unknown as OmrRunInfo;
  const reading = (exerciseId: string, pageRef: PdfPageRef, selected: number) => ({
    result: { exerciseId, pageIndex: (pageRef.page ?? 1) - 1, selectedOptions: [selected], score: 1, confidence: 'high' as const, flaggedOptions: [], bubbles: [] },
    pageStats: {} as never,
    pageRef,
  });
  const scanned = async (pages: number[]) => {
    const doc = await pdfLib.PDFDocument.create();
    for (const _ of pages) doc.addPage();
    return pages.map((page, index) => ({ doc, index, page }));
  };
  const selectedOf = async (subId: string) =>
    Object.fromEntries((await scoreRepository.getBySubmissionId(EXAM, subId, key)).map((r) => [r.exerciseId, r.selectedOptions]));

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.examStudents.clear(), db.exerciseScores.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('a page that came twice keeps its first reading and is pointed out', async () => {
    const [p1, p2, again] = await scanned([1, 2, 1]);
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [p1, p2, again] };
    const warnings: IngestWarning[] = [];
    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [reading('ex1', p1, 0), reading('ex1', again, 2)], new Map(), { templatePages: 2, warnings, pageCodes: true });

    const [sub] = await submissionRepository.getByExamId(EXAM, key, { includeScans: true });
    expect(await selectedOf(sub.id)).toEqual({ ex1: [0] });
    expect(warnings).toContainEqual({ kind: 'repeatedPages', student: 'S1', pages: [1], graded: false });
    expect((await pdfLib.PDFDocument.load(await openScan(sub.id, sub.scanCt!, sub.scanIv!, key))).getPageCount()).toBe(3);
  });

  it('filling a placeholder reads only the new page and keeps verified and hand-set rows', async () => {
    const earlier = await pdfLib.PDFDocument.create();
    earlier.addPage();
    await addPlaceholderPage(pdfLib, earlier, 2);
    const { ct, iv } = await sealScan('sub-1', await earlier.save(), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: 'keyed:S1', pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
    const omr = (reviewedAt?: string) => ({ confidence: 'high', source: 'omr', ...(reviewedAt ? { reviewedAt } : {}) }) as ExerciseScoreRecord['omrMeta'];
    await scoreRepository.saveMany(
      EXAM,
      'sub-1',
      [
        { id: 'a', submissionId: 'sub-1', exerciseId: 'ex1', score: 1, selectedOptions: [1], omrMeta: omr('2026-11-01T10:00:00Z') },
        { id: 'b', submissionId: 'sub-1', exerciseId: 'exHand', score: 2, selectedOptions: [1] },
        { id: 'c', submissionId: 'sub-1', exerciseId: 'exOld', score: 0, selectedOptions: [], omrMeta: omr() },
      ],
      key,
    );

    const [p1, p2] = await scanned([1, 2]);
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [p1, p2] };
    const warnings: IngestWarning[] = [];
    const readings = [reading('ex1', p1, 3), reading('exHand', p2, 3), reading('exOld', p2, 3), reading('exNew', p2, 3)];
    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, readings, new Map(), {
      templatePages: 2,
      warnings,
      submissions: await submissionRepository.getByExamId(EXAM, key),
      pageCodes: true,
    });

    expect(await selectedOf('sub-1')).toEqual({ ex1: [1], exHand: [1], exOld: [3], exNew: [3] });
    expect(warnings).toContainEqual({ kind: 'repeatedPages', student: 'S1', pages: [1], graded: true });
  });

  async function storeComplete(pages: number) {
    const doc = await pdfLib.PDFDocument.create();
    for (let i = 0; i < pages; i++) doc.addPage();
    const { ct, iv } = await sealScan('sub-1', await doc.save(), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: 'keyed:S1', pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
    await scoreRepository.saveMany(EXAM, 'sub-1', [{ id: 'a', submissionId: 'sub-1', exerciseId: 'ex1', score: 1, selectedOptions: [1], omrMeta: { confidence: 'high', source: 'omr', reviewedAt: 't' } as never }], key);
  }

  // Review finding: a complete booklet scanned again started a second submission with unverified answers.
  it('scanning a complete booklet again joins it, keeps its answers and reads only pages it never had', async () => {
    await storeComplete(2);
    const [p1, p2, p3] = await scanned([1, 2, 3]);
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [p1, p2, p3] };
    const warnings: IngestWarning[] = [];
    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [reading('ex1', p1, 3), reading('ex3', p3, 2)], new Map(), {
      templatePages: 0,
      warnings,
      submissions: await submissionRepository.getByExamId(EXAM, key),
      pageCodes: true,
    });

    expect((await submissionRepository.getByExamId(EXAM, key)).map((s) => s.id)).toEqual(['sub-1']);
    expect(await selectedOf('sub-1')).toEqual({ ex1: [1], ex3: [2] });
    expect(warnings).toContainEqual({ kind: 'repeatedPages', student: 'S1', pages: [1, 2], graded: false });
  });

  // Review finding: rows written after the scan were lost for good when that write failed, because the retry found no placeholder.
  it('writes a joined scan\'s rows before the scan, so a failed save can be retried', async () => {
    const earlier = await pdfLib.PDFDocument.create();
    earlier.addPage();
    await addPlaceholderPage(pdfLib, earlier, 2);
    const { ct, iv } = await sealScan('sub-1', await earlier.save(), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: 'keyed:S1', pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
    const [p2] = await scanned([2]);
    const booklet = { pseudonymId: 'S1', fallbackCode: 'S1', isUnmatched: false, pageRefs: [p2] };
    const opts = async () => ({ templatePages: 2, warnings: [] as IngestWarning[], submissions: await submissionRepository.getByExamId(EXAM, key), pageCodes: true });
    vi.spyOn(submissionRepository, 'save').mockRejectedValueOnce(new Error('offline'));
    await expect(saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [reading('ex2', p2, 1)], new Map(), await opts())).rejects.toThrow('offline');
    expect(await selectedOf('sub-1')).toEqual({ ex2: [1] });
    vi.restoreAllMocks();

    await saveBooklet(booklet, { examId: EXAM, getSessionKey: () => key }, run, [reading('ex2', p2, 1)], new Map(), await opts());
    const row = await submissionRepository.getById(EXAM, 'sub-1', key);
    const pages = (await pdfLib.PDFDocument.load(await openScan('sub-1', row!.scanCt!, row!.scanIv!, key))).getPages();
    expect(pages.map((p) => placeholderOf(pdfLib, p))).toEqual([null, null]);
  });

  it('mergeCheckedRows keeps the teacher\'s decision on verified and hand-set rows', () => {
    const row = (exerciseId: string, selectedOptions: number[], omrMeta?: ExerciseScoreRecord['omrMeta']) => ({ id: exerciseId, submissionId: 's', exerciseId, selectedOptions, omrMeta }) as ExerciseScoreRecord;
    const detected = { confidence: 'high', source: 'omr', detections: { pageIndex: 0, bubbles: [] } } as unknown as ExerciseScoreRecord['omrMeta'];
    const stored = [row('verified', [1], { ...detected!, reviewedAt: 't' }), row('manual', [2], { ...detected!, source: 'manual' }), row('hand', [3]), row('detected', [0], detected)];
    const fresh = ['verified', 'manual', 'hand', 'detected', 'new'].map((id) => row(id, [4], detected));
    expect(mergeCheckedRows(fresh, stored).map((r) => [r.exerciseId, r.selectedOptions])).toEqual([
      ['verified', [1]],
      ['manual', [2]],
      ['hand', [3]],
      ['detected', [4]],
      ['new', [4]],
    ]);
  });

  it('mergeCheckedRows never replaces an agent suggestion, confirmed or not (issue #361)', () => {
    const row = (exerciseId: string, score: number, omrMeta?: ExerciseScoreRecord['omrMeta']) => ({ id: exerciseId, submissionId: 's', exerciseId, score, selectedOptions: [], omrMeta }) as ExerciseScoreRecord;
    const detected = { confidence: 'high', source: 'omr', detections: { pageIndex: 0, bubbles: [] } } as unknown as ExerciseScoreRecord['omrMeta'];
    const agent = { confidence: 'high', source: 'agent', agentNote: 'n' } as ExerciseScoreRecord['omrMeta'];
    const stored = [row('open', 2, agent), row('confirmed', 3, { ...agent!, reviewedAt: 't' })];
    const merged = mergeCheckedRows([row('open', 0, detected), row('confirmed', 0, detected)], stored);
    expect(merged).toEqual(stored);
  });
});
