import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDFDocument } from 'pdf-lib';

import { db } from '../src/lib/db/db';
import { openScan, sealAnnotation, sealScan } from '../src/lib/db/dbEncryption';
import type { ExerciseScoreRecord, OmrScoreMeta, StudentRecord, SubmissionRecord } from '../src/lib/db/schema';
import { scoreRepository } from '../src/lib/repositories/scoreRepository';
import { studentRepository } from '../src/lib/repositories/studentRepository';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { assignScan, deleteScans, hasInk, loadScanForRearrange, mergeScans, rearrangeScan, removeOrphanedUnmatched, restoreScanPages, splitScan, SplitRefused, straightenScanPages, tiltCountToStore } from '../src/lib/scan/scanActions';
import { addPlaceholderPage, placeholderOf, straightenedOf } from '../src/lib/scan/scanPdf';
import { bytesToHex } from '../src/lib/crypto/hex';
import { arrangementOf, movePage } from '../src/lib/scan/pageArrangement';
import * as pdfLib from 'pdf-lib';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { hkdfMasterKey } from './helpers/keys';
import { api } from '../src/lib/api/client';
import { offlineQueue } from '../src/lib/services/offlineQueue';
import { uint8ArrayToBase64 } from '../src/lib/crypto/aesGcm';

// The MC re-read needs a template and a worker; the rearrange tests check the pages and rows only.
vi.mock('../src/lib/grading/mcRerun', () => ({ rereadWithVersionTemplates: vi.fn(async () => false), renderScanPage: vi.fn(async () => null), spawnOmrRunner: vi.fn(() => ({ run: vi.fn(), measureTilt: vi.fn(async () => null), terminate: vi.fn() })) }));

// A two-page exam template, for the merge's slots.
vi.mock('../src/lib/grading/omrTemplatePins', () => ({ versionCandidatesLoader: () => async () => ({ candidates: [{ payload: { pages: [{}, {}] } }] }) }));

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), getBinaryWithHeaders: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const EXAM = 'exam-1';
const HMAC = 'a'.repeat(64);

const mcRow = (exerciseId: string, pageIndex: number): ExerciseScoreRecord => ({
  id: `row-${exerciseId}`,
  submissionId: 'sub-1',
  exerciseId,
  score: 1,
  selectedOptions: [0],
  omrMeta: { confidence: 'high', source: 'omr', detections: { pageIndex, bubbles: [] } } as unknown as OmrScoreMeta,
});

describe('scan split and delete (issue #292)', () => {
  let key: CryptoKey;

  const pageCount = async (sub: SubmissionRecord | null) =>
    (await PDFDocument.load(await openScan(sub!.id, sub!.scanCt!, sub!.scanIv!, key))).getPageCount();

  async function storeScan(id: string, pages: number, pseudonymHmac = HMAC) {
    const doc = await PDFDocument.create();
    for (let i = 0; i < pages; i++) doc.addPage();
    const { ct, iv } = await sealScan(id, await doc.save(), key);
    await submissionRepository.save({ id, examId: EXAM, pseudonymHmac, pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
  }

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.exerciseScores.clear(), db.examStudents.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    await storeScan('sub-1', 4);
  });

  afterEach(() => vi.restoreAllMocks());

  const item = { id: 'sub-1', pseudonymHmac: HMAC, pseudonymVersion: 2 as const, createdAt: '2026-11-01T00:00:00Z' };

  it('moves the later pages and their MC rows to a second submission', async () => {
    await scoreRepository.saveMany(EXAM, 'sub-1', [mcRow('ex-early', 0), mcRow('ex-late', 3)], key);
    await expect(splitScan(EXAM, item, 3, { key })).resolves.toEqual({ firstEnd: 2, secondStart: 3, totalPages: 4 });

    const subs = await submissionRepository.getByExamId(EXAM, key);
    const part2 = subs.find((s) => s.id !== 'sub-1')!;
    expect(await pageCount(await submissionRepository.getById(EXAM, 'sub-1', key))).toBe(2);
    expect(await pageCount(await submissionRepository.getById(EXAM, part2.id, key))).toBe(2);
    expect((await scoreRepository.getBySubmissionId(EXAM, 'sub-1', key)).map((r) => r.exerciseId)).toEqual(['ex-early']);
    const moved = await scoreRepository.getBySubmissionId(EXAM, part2.id, key);
    expect(moved).toMatchObject([{ exerciseId: 'ex-late', omrMeta: { detections: { pageIndex: 1 } } }]);
  });

  it('leaves the original untouched when the second part cannot be stored', async () => {
    vi.spyOn(submissionRepository, 'save').mockRejectedValueOnce(new Error('offline'));
    await expect(splitScan(EXAM, item, 3, { key })).rejects.toThrow('offline');
    expect(await pageCount(await submissionRepository.getById(EXAM, 'sub-1', key))).toBe(4);
  });

  it('refuses a scan with hand grading', async () => {
    await scoreRepository.saveMany(EXAM, 'sub-1', [{ id: 'r', submissionId: 'sub-1', exerciseId: 'ex-1', score: 2 }], key);
    await expect(splitScan(EXAM, item, 3, { key })).rejects.toBeInstanceOf(SplitRefused);
    expect(await pageCount(await submissionRepository.getById(EXAM, 'sub-1', key))).toBe(4);
  });

  // Regression (#462): a grading tab that scored the paper while it was split was overwritten by the shrunk original.
  it('refuses to write when the scan got hand grading while it was split', async () => {
    const before = (await submissionRepository.getById(EXAM, 'sub-1', key))!.scanIv;
    const read = scoreRepository.getBySubmissionId.bind(scoreRepository);
    vi.spyOn(scoreRepository, 'getBySubmissionId')
      .mockImplementationOnce(read)
      .mockResolvedValueOnce([{ id: 'r', submissionId: 'sub-1', exerciseId: 'ex-1', score: 2 }]);
    await expect(splitScan(EXAM, item, 3, { key })).rejects.toMatchObject({ key: 'scanning.splitGraded' });
    expect((await submissionRepository.getById(EXAM, 'sub-1', key))!.scanIv).toEqual(before);
    expect(await submissionRepository.getByExamId(EXAM, key)).toHaveLength(1);
  });

  it('keeps a student another scan still uses, and deletes them with the last one', async () => {
    const student = { examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, fallbackCode: 'X', piiCt: new Uint8Array([0]), piiIv: new Uint8Array(12) } as StudentRecord;
    await studentRepository.save(student, key);
    await storeScan('sub-2', 1);
    const group = 'g-1';

    await deleteScans(EXAM, [item], { group, key });
    expect(await studentRepository.getByExamId(EXAM, key)).toHaveLength(1);

    await deleteScans(EXAM, [{ ...item, id: 'sub-2' }], { group, key });
    expect(await studentRepository.getByExamId(EXAM, key)).toHaveLength(0);
  });

  // Regression (#466): the Overview's "delete all scans" deleted students entered on the Students page too.
  it('keeps a student from the class list even when the caller does not say so', async () => {
    const student = { examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, fallbackCode: 'X', fromList: true, piiCt: new Uint8Array([0]), piiIv: new Uint8Array(12) } as StudentRecord;
    await studentRepository.save(student, key);
    await deleteScans(EXAM, [item], { group: 'g-1', key });
    expect(await submissionRepository.getByExamId(EXAM, key)).toHaveLength(0);
    expect(await studentRepository.getByExamId(EXAM, key)).toHaveLength(1);
  });

  it('all-server: a failed second-part save is never queued and the original is not shrunk', async () => {
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'server' });
    offlineQueue.set([]);
    const doc = await PDFDocument.create();
    for (let i = 0; i < 4; i++) doc.addPage();
    const { ct, iv } = await sealScan('sub-1', await doc.save(), key);
    vi.mocked(api.get).mockImplementation(async (path: string) =>
      (path.endsWith('/scores')
        ? []
        : { id: 'sub-1', exam_id: EXAM, pseudonym_hmac: HMAC, pseudonym_version: 2, has_scan: true, scan_iv_b64: uint8ArrayToBase64(iv), created_at: item.createdAt }) as never,
    );
    // The scan comes as raw bytes from its own endpoint (issue #414).
    vi.mocked(api.getBinaryWithHeaders).mockResolvedValue({ bytes: ct.slice().buffer, headers: { 'X-Scan-Iv': uint8ArrayToBase64(iv) } });
    const unavailable = Object.assign(new Error('HTTP 503'), { status: 503 });
    vi.mocked(api.post).mockImplementation(async (path: string) => {
      if (path.endsWith('/submissions')) throw unavailable;
      return undefined as never;
    });

    await expect(splitScan(EXAM, item, 3, { key })).rejects.toThrow('HTTP 503');
    const submissionPosts = vi.mocked(api.post).mock.calls.filter(([path]) => String(path).endsWith('/submissions'));
    expect(submissionPosts).toHaveLength(1);
    expect(submissionPosts[0][1]).not.toMatchObject({ id: 'sub-1' });
    let queued: unknown[] = [];
    offlineQueue.subscribe((q) => (queued = q))();
    expect(queued.filter((q: any) => String(q.url).endsWith('/submissions'))).toHaveLength(0);
  });

  describe('arrange pages (issue #381)', () => {
    // Page 2 unrecognised: [page 1, placeholder 2, page 3, loose page] with the loose page's MC row on index 3.
    async function storeGap() {
      const doc = await PDFDocument.create();
      doc.addPage([100, 100]);
      await addPlaceholderPage(pdfLib, doc, 2);
      doc.addPage([300, 300]);
      doc.addPage([200, 200]);
      await doc.attach(new Uint8Array([1, 2, 3]), 'original-scan.pdf', { mimeType: 'application/pdf' });
      const { ct, iv } = await sealScan('sub-1', await doc.save(), key);
      await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key);
    }

    it('puts a loose page into its gap, keeps every page and the original, and moves its MC row', async () => {
      await storeGap();
      await scoreRepository.saveMany(EXAM, 'sub-1', [mcRow('ex-2', 3), mcRow('ex-3', 2)], key);
      const scan = await loadScanForRearrange(EXAM, 'sub-1', { key });
      expect(scan.placeholders).toEqual([null, 2, null, null]);

      const result = await rearrangeScan(EXAM, 'sub-1', movePage(arrangementOf(scan.placeholders, 3), 3, 1), { key });
      expect(result).toEqual({ missing: [], reread: false });

      const sub = await submissionRepository.getById(EXAM, 'sub-1', key);
      const doc = await PDFDocument.load(await openScan('sub-1', sub!.scanCt!, sub!.scanIv!, key));
      expect(doc.getPages().map((p) => p.getSize().width)).toEqual([100, 200, 300]);
      expect(doc.getPages().every((p) => placeholderOf(pdfLib, p) === null)).toBe(true);
      expect(doc.catalog.toString()).toContain('EmbeddedFiles');
      const rows = await scoreRepository.getBySubmissionId(EXAM, 'sub-1', key);
      const indexOf = (id: string) => rows.find((r) => r.exerciseId === id)?.omrMeta?.detections?.pageIndex;
      expect([indexOf('ex-2'), indexOf('ex-3')]).toEqual([1, 2]);
    });

    it('refuses a scan with hand grading', async () => {
      await storeGap();
      await scoreRepository.saveMany(EXAM, 'sub-1', [{ id: 'r', submissionId: 'sub-1', exerciseId: 'ex-1', score: 2 }], key);
      await expect(loadScanForRearrange(EXAM, 'sub-1', { key })).rejects.toMatchObject({ key: 'scanning.rearrange.graded' });
    });

    // Regression (C2): a queued scan write landed later over a merge or straighten done meanwhile.
    it('never sends the rearranged scan or its rows to the offline queue', async () => {
      await storeGap();
      await scoreRepository.saveMany(EXAM, 'sub-1', [mcRow('ex-2', 3)], key);
      const save = vi.spyOn(submissionRepository, 'save');
      const saveMany = vi.spyOn(scoreRepository, 'saveMany');
      const scan = await loadScanForRearrange(EXAM, 'sub-1', { key });
      await rearrangeScan(EXAM, 'sub-1', movePage(arrangementOf(scan.placeholders, 3), 3, 1), { key });
      expect(save.mock.calls.every(([, , opts]) => opts?.noQueue === true)).toBe(true);
      expect(saveMany.mock.calls.at(-1)?.[4]).toMatchObject({ noQueue: true });
    });

    // Regression (#462): a grading tab that scored the paper during the rebuild was overwritten by the rearranged scan.
    it('refuses to write when the scan got hand grading while it was rebuilt', async () => {
      await storeGap();
      const scan = await loadScanForRearrange(EXAM, 'sub-1', { key });
      const before = (await submissionRepository.getById(EXAM, 'sub-1', key))!.scanIv;
      const read = scoreRepository.getBySubmissionId.bind(scoreRepository);
      vi.spyOn(scoreRepository, 'getBySubmissionId')
        .mockImplementationOnce(read)
        .mockResolvedValueOnce([{ id: 'r', submissionId: 'sub-1', exerciseId: 'ex-1', score: 2 }]);
      await expect(rearrangeScan(EXAM, 'sub-1', movePage(arrangementOf(scan.placeholders, 3), 3, 1), { key })).rejects.toMatchObject({ key: 'scanning.rearrange.graded' });
      expect((await submissionRepository.getById(EXAM, 'sub-1', key))!.scanIv).toEqual(before);
    });

    it('refuses an arrangement that would lose a scanned page', async () => {
      await storeGap();
      const lost = { slots: arrangementOf([null, 2, null, null], 3).slots, tail: [] };
      await expect(rearrangeScan(EXAM, 'sub-1', lost, { key })).rejects.toMatchObject({ key: 'scanning.rearrange.stale' });
    });
  });
});

describe('straighten and restore as scanned', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.exerciseScores.clear(), db.examStudents.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    const doc = await PDFDocument.create();
    // Pages need content: pdf-lib cannot embed an empty page.
    for (const w of [300, 310]) doc.addPage([w, 400]).drawRectangle({ x: 0, y: 0, width: 1, height: 1 });
    const { ct, iv } = await sealScan('sub-1', await doc.save(), key);
    await submissionRepository.save({ id: 'sub-1', examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z' }, key, { tilt: 1 });
  });

  afterEach(() => vi.restoreAllMocks());

  const stored = async () => {
    const sub = await submissionRepository.getById(EXAM, 'sub-1', key);
    return { sub: sub!, doc: await PDFDocument.load(await openScan('sub-1', sub!.scanCt!, sub!.scanIv!, key)) };
  };
  const straighten = async () => straightenScanPages(EXAM, 'sub-1', [{ index: 1, deg: 2 }], bytesToHex((await stored()).sub.scanIv!), { key });

  // Regression (C2): a queued straighten landed later over whatever changed the scan meanwhile.
  it('never sends a straightened scan to the offline queue', async () => {
    const save = vi.spyOn(submissionRepository, 'save');
    await straighten();
    expect(save.mock.calls.every(([, , opts]) => opts?.noQueue === true)).toBe(true);
  });

  // C5: a straighten can be undone; the scan was embedded unchanged.
  it('restores a straightened page as scanned, keeps every page and its size, and clears the tilt count', async () => {
    await straighten();
    expect(straightenedOf(pdfLib, (await stored()).doc.getPage(1))).toBe(2);

    await expect(restoreScanPages(EXAM, 'sub-1', { key })).resolves.toEqual({ restored: 1, reread: false });
    const { sub, doc } = await stored();
    expect(doc.getPages().map((p) => [p.getWidth(), straightenedOf(pdfLib, p)])).toEqual([[300, null], [310, null]]);
    expect(sub.tiltedPages).toBeNull();
  });

  it('changes nothing when no page was straightened', async () => {
    const before = (await stored()).sub.scanIv;
    await expect(restoreScanPages(EXAM, 'sub-1', { key })).resolves.toEqual({ restored: 0, reread: false });
    expect((await stored()).sub.scanIv).toEqual(before);
  });

  it('refuses a scan with hand grading', async () => {
    await straighten();
    await scoreRepository.saveMany(EXAM, 'sub-1', [{ id: 'r', submissionId: 'sub-1', exerciseId: 'ex-1', score: 2 }], key);
    await expect(restoreScanPages(EXAM, 'sub-1', { key })).rejects.toMatchObject({ key: 'scanning.straighten.restoreGraded' });
  });
});

// Regression (C6): a server-mode list row has only `hasAnnotations`, so a graded scan still offered "straighten".
describe('hasInk', () => {
  it('counts the server list flag as well as the marks layer', () => {
    expect(hasInk({ hasAnnotations: true })).toBe(true);
    expect(hasInk({ annotationCt: new Uint8Array([1]) })).toBe(true);
    expect(hasInk({ hasAnnotations: false })).toBe(false);
  });
});

// Regression (C4): an upload saves a student before its submission; a cleanup in between deleted that student for good.
describe('removeOrphanedUnmatched', () => {
  let key: CryptoKey;
  const student = { examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, fallbackCode: 'ID-7', piiCt: new Uint8Array([0]), piiIv: new Uint8Array(12) } as StudentRecord;
  const sub = { id: 'sub-1', examId: EXAM, pseudonymHmac: HMAC, pseudonymVersion: 2, createdAt: '2026-11-01T00:00:00Z' } as SubmissionRecord;

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.exerciseScores.clear(), db.examStudents.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    await studentRepository.save(student, key);
  });

  afterEach(() => vi.restoreAllMocks());

  it('keeps a student whose submission was saved while the cleanup ran', async () => {
    vi.spyOn(submissionRepository, 'getByExamId').mockResolvedValueOnce([]).mockResolvedValueOnce([sub]);
    await removeOrphanedUnmatched(EXAM, key);
    expect(await studentRepository.getByExamId(EXAM, key)).toHaveLength(1);
  });

  it('removes an unmatched student no scan uses', async () => {
    await removeOrphanedUnmatched(EXAM, key);
    expect(await studentRepository.getByExamId(EXAM, key)).toHaveLength(0);
  });
});

describe('tiltCountToStore', () => {
  it('counts an unmeasured scan', () => {
    expect(tiltCountToStore(null, 2)).toBe(2);
    expect(tiltCountToStore(undefined, 0)).toBe(0);
  });

  // Regression: a marked scan whose pages now measure below the notice threshold kept its marker for good.
  it('follows a new reading of a marked scan, so a marker the dialog cannot act on goes away', () => {
    expect(tiltCountToStore(1, 0)).toBe(0);
    expect(tiltCountToStore(2, 2)).toBeUndefined();
  });

  it('keeps a reviewed scan reviewed', () => {
    expect(tiltCountToStore(0, 3)).toBeUndefined();
  });
});

describe('merge and assign', () => {
  let key: CryptoKey;
  const T = 'b'.repeat(64);
  const S = 'c'.repeat(64);
  const ref = (id: string, pseudonymHmac: string, fromList = false) => ({ id, pseudonymHmac, pseudonymVersion: 2 as const, createdAt: '2026-11-01T00:00:00Z', fromList });

  /** A scan whose pages are scanned pages of width 500 + n, or placeholders for `-n`. */
  async function store(id: string, pages: number[], pseudonymHmac: string, extra: Partial<SubmissionRecord> = {}, tilt?: number) {
    const doc = await PDFDocument.create();
    for (const p of pages) {
      if (p < 0) await addPlaceholderPage(pdfLib, doc, -p);
      else doc.addPage([500 + p, 842]);
    }
    const { ct, iv } = await sealScan(id, await doc.save(), key);
    await submissionRepository.save({ id, examId: EXAM, pseudonymHmac, pseudonymVersion: 2, scanCt: ct, scanIv: iv, createdAt: '2026-11-01T00:00:00Z', ...extra }, key, tilt === undefined ? {} : { tilt });
    await studentRepository.save({ examId: EXAM, pseudonymHmac, pseudonymVersion: 2, fallbackCode: id, piiCt: new Uint8Array([0]), piiIv: new Uint8Array(12) } as StudentRecord, key);
  }

  async function pagesOf(id: string): Promise<number[]> {
    const sub = await submissionRepository.getById(EXAM, id, key);
    const doc = await PDFDocument.load(await openScan(id, sub!.scanCt!, sub!.scanIv!, key));
    return doc.getPages().map((p) => {
      const missing = placeholderOf(pdfLib, p);
      return missing === null ? Math.round(p.getWidth()) - 500 : -missing;
    });
  }

  beforeEach(async () => {
    await Promise.all([db.submissions.clear(), db.exerciseScores.clear(), db.examStudents.clear(), db.trash.clear()]);
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  afterEach(() => vi.restoreAllMocks());

  it('fills the target\'s placeholder, moves the MC rows with their page and trashes the source', async () => {
    await store('target', [1, -2, 3, 4], T);
    await store('source', [-1, 2], S);
    await scoreRepository.saveMany(EXAM, 'source', [{ ...mcRow('ex-2', 1), submissionId: 'source' }], key);
    await expect(mergeScans(EXAM, ref('source', S), ref('target', T), { key })).resolves.toMatchObject({ filled: [2], appended: 0 });
    expect(await pagesOf('target')).toEqual([1, 2, 3, 4]);
    expect(await submissionRepository.getById(EXAM, 'source', key)).toBeNull();
    expect(await scoreRepository.getBySubmissionId(EXAM, 'target', key)).toMatchObject([{ exerciseId: 'ex-2', omrMeta: { detections: { pageIndex: 1 } } }]);
    expect((await studentRepository.getByExamId(EXAM, key)).map((st) => st.pseudonymHmac)).toEqual([T]);
  });

  it('keeps the target\'s row when both scans read the same question', async () => {
    await store('target', [1, -2], T);
    await store('source', [-1, 2], S);
    await scoreRepository.saveMany(EXAM, 'target', [{ ...mcRow('ex', 0), submissionId: 'target', score: 3 }], key);
    await scoreRepository.saveMany(EXAM, 'source', [{ ...mcRow('ex', 1), id: 'row-ex-source', submissionId: 'source', score: 0 }], key);
    await mergeScans(EXAM, ref('source', S), ref('target', T), { key });
    expect(await scoreRepository.getBySubmissionId(EXAM, 'target', key)).toMatchObject([{ exerciseId: 'ex', score: 3 }]);
  });

  it('refuses a hand-graded source, the same scan and another version, and changes nothing', async () => {
    await store('target', [1, -2], T);
    await store('source', [-1, 2], S, { annotationCt: new Uint8Array([1]), annotationIv: new Uint8Array(12) });
    await expect(mergeScans(EXAM, ref('source', S), ref('target', T), { key })).rejects.toMatchObject({ key: 'scanning.merge.sourceGraded' });
    await expect(mergeScans(EXAM, ref('target', T), ref('target', T), { key })).rejects.toBeInstanceOf(SplitRefused);
    await store('other', [-1, 2], S, { versionId: 'v-b' });
    await expect(mergeScans(EXAM, ref('other', S), ref('target', T), { key })).rejects.toMatchObject({ key: 'scanning.merge.otherVersion' });
    expect(await pagesOf('target')).toEqual([1, -2]);
  });

  // Regression (#462): a mark put on a placeholder while the merge was built would land on the scanned page that fills it.
  it('refuses when the target got a mark on a placeholder to fill during the merge', async () => {
    await store('target', [1, -2], T);
    await store('source', [-1, 2], S);
    const layer = new TextEncoder().encode(JSON.stringify([{ tool: 'pen', points: [{ x: 1, y: 1 }], pageNumber: 2 }]));
    const ink = await sealAnnotation('target', layer, key);
    const read = submissionRepository.getById.bind(submissionRepository);
    vi.spyOn(submissionRepository, 'getById').mockImplementation(async (examId, id, k, opts) => {
      const row = await read(examId, id, k, opts);
      return row && id === 'target' && opts?.scan === false ? { ...row, annotationCt: ink.ct, annotationIv: ink.iv } : row;
    });
    await expect(mergeScans(EXAM, ref('source', S), ref('target', T), { key })).rejects.toMatchObject({ key: 'scanning.merge.marksOnPlaceholder' });
    vi.restoreAllMocks();
    expect(await pagesOf('target')).toEqual([1, -2]);
    expect(await submissionRepository.getById(EXAM, 'source', key)).not.toBeNull();
  });

  it('adds both scans\' tilted pages, and treats an unset version as the default one', async () => {
    const exam = { id: EXAM, versions: [{ id: 'v-a', kind: 'group' as const, label: 'A', orderIndex: 0, pageBreaks: null }, { id: 'v-b', kind: 'group' as const, label: 'B', orderIndex: 1, pageBreaks: null }] };
    await store('target', [1, -2], T, {}, 1);
    await store('source', [-1, 2], S, { versionId: 'v-a' }, 2);
    await mergeScans(EXAM, ref('source', S), ref('target', T), { key, exam });
    expect(await pagesOf('target')).toEqual([1, 2]);
    expect((await submissionRepository.getById(EXAM, 'target', key))?.tiltedPages).toBe(3);
  });

  // Regression (C7): a merge cleared a graded target's total although moved rows never replace a target row.
  it('keeps a graded target\'s total', async () => {
    await store('target', [1, 2], T, { totalScore: 12 });
    await store('source', [3], S);
    await scoreRepository.saveMany(EXAM, 'target', [{ id: 'hand', submissionId: 'target', exerciseId: 'ex-1', score: 12 }], key);
    await scoreRepository.saveMany(EXAM, 'source', [{ ...mcRow('ex-extra', 0), submissionId: 'source' }], key);
    await mergeScans(EXAM, ref('source', S), ref('target', T), { key });
    expect((await submissionRepository.getById(EXAM, 'target', key))?.totalScore).toBe(12);
  });

  it('notes when the scan\'s version is not the student\'s planned one', async () => {
    const exam = { id: EXAM, versions: [{ id: 'v-a', kind: 'group' as const, label: 'A', orderIndex: 0, pageBreaks: null }, { id: 'v-b', kind: 'group' as const, label: 'B', orderIndex: 1, pageBreaks: null }] };
    await store('source', [1, 2], S, { versionId: 'v-b' });
    const student = { pseudonymHmac: T, pseudonymVersion: 2 as const, versionId: 'v-a', studentName: 'Muster, Anna' };
    await expect(assignScan(EXAM, ref('source', S), student, { key, exam })).resolves.toEqual({ student: 'Muster, Anna', scanned: 'B', planned: 'A' });
  });

  it('assigns a scan to a student without one and trashes the unmatched student', async () => {
    await store('source', [1, 2], S);
    const student = { pseudonymHmac: T, pseudonymVersion: 2 as const };
    await assignScan(EXAM, ref('source', S), student, { key });
    expect((await submissionRepository.getById(EXAM, 'source', key))?.pseudonymHmac).toBe(T);
    expect(await pagesOf('source')).toEqual([1, 2]);
    expect((await studentRepository.getByExamId(EXAM, key)).map((st) => st.pseudonymHmac)).not.toContain(S);
  });

  it('refuses to assign to a student who already has a scan', async () => {
    await store('target', [1, 2], T);
    await store('source', [1, 2], S);
    await expect(assignScan(EXAM, ref('source', S), { pseudonymHmac: T, pseudonymVersion: 2 }, { key })).rejects.toMatchObject({ key: 'scanning.merge.hasScan' });
  });
});
