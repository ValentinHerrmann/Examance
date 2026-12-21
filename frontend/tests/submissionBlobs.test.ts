import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { clearAllTables, db, examResultTables, vaultTables } from '../src/lib/db/db';
import type { SubmissionRecord } from '../src/lib/db/schema';
import { getSubmissionRow, putSubmissionRows } from '../src/lib/db/submissionRows';
import { encryptSubmission } from '../src/lib/db/dbEncryption';
import { localResultCount, workspaceIsEmpty } from '../src/lib/db/workspace';
import { api } from '../src/lib/api/client';
import { examRepository } from '../src/lib/repositories/examRepository';
import { submissionRepository } from '../src/lib/repositories/submissionRepository';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { restoreLocalGroup } from '../src/lib/trash/localTrash';

vi.mock('../src/lib/api/client', () => ({
  api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), patch: vi.fn(), delete: vi.fn() },
}));

const EXAM = 'exam-1';
const bytes = (fill: number, length = 64) => new Uint8Array(length).fill(fill);

const graded = (id = 'sub-1'): SubmissionRecord => ({
  id,
  examId: EXAM,
  pseudonymHmac: 'a'.repeat(64),
  pseudonymVersion: 2,
  scanCt: bytes(1, 4096),
  scanIv: bytes(2, 12),
  annotationCt: bytes(3),
  annotationIv: bytes(4, 12),
  totalScore: 12,
  createdAt: '2026-12-01T00:00:00Z',
});

const blobFields = (sub: SubmissionRecord | null | undefined) =>
  sub && { scanCt: sub.scanCt, scanIv: sub.scanIv, annotationCt: sub.annotationCt, annotationIv: sub.annotationIv };

describe('hybrid submissions keep scans and annotations in submissionBlobs (issue #414)', () => {
  let key: CryptoKey;

  beforeEach(async () => {
    vi.mocked(api.get).mockReset();
    await clearAllTables();
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    await submissionRepository.save(graded(), key);
  });

  it('stores the blobs apart from the row, byte for byte', async () => {
    const row = await db.submissions.get('sub-1');
    expect(row).toMatchObject({ hasScan: true, hasAnnotations: true });
    expect(blobFields(row)).toEqual({ scanCt: undefined, scanIv: undefined, annotationCt: undefined, annotationIv: undefined });
    expect(await db.submissionBlobs.get('sub-1')).toEqual({ id: 'sub-1', ...blobFields(graded()) });
  });

  it('list reads carry flags but no blobs; getById carries both', async () => {
    for (const list of [await submissionRepository.getByExamId(EXAM, key), await submissionRepository.getAll(key)]) {
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({ id: 'sub-1', totalScore: 12, hasScan: true, hasAnnotations: true });
      expect(list[0].scanCt).toBeUndefined();
      expect(list[0].annotationCt).toBeUndefined();
    }
    const full = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(full).toMatchObject({ totalScore: 12, hasScan: true, hasAnnotations: true });
    expect(blobFields(full)).toEqual(blobFields(graded()));
  });

  it('list options join exactly the asked parts', async () => {
    const [scans] = await submissionRepository.getByExamId(EXAM, key, { includeScans: true });
    expect(blobFields(scans)).toEqual({ scanCt: graded().scanCt, scanIv: graded().scanIv, annotationCt: undefined, annotationIv: undefined });
    const [ink] = await submissionRepository.getByExamId(EXAM, key, { includeAnnotations: true });
    expect(blobFields(ink)).toEqual({ scanCt: undefined, scanIv: undefined, annotationCt: graded().annotationCt, annotationIv: graded().annotationIv });
    const [both] = await submissionRepository.getAll(key, undefined, { includeScans: true, includeAnnotations: true });
    expect(blobFields(both)).toEqual(blobFields(graded()));
  });

  it('saving a list-read record keeps the stored blobs', async () => {
    const [listed] = await submissionRepository.getByExamId(EXAM, key);
    await submissionRepository.save({ ...listed, totalScore: 7 }, key);
    const full = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(full?.totalScore).toBe(7);
    expect(blobFields(full)).toEqual(blobFields(graded()));
  });

  it('refuses to write a stored row that was read without its blobs', async () => {
    const listed = await db.submissions.get('sub-1');
    await expect(putSubmissionRows([listed!])).rejects.toThrow();
    expect(blobFields(await getSubmissionRow('sub-1'))).toEqual(blobFields(graded()));
  });

  it('refuses a decrypted list row sealed again: its flags survive the codec, so the stored scan stays', async () => {
    const [listed] = await submissionRepository.getByExamId(EXAM, key);
    expect(listed).toMatchObject({ hasScan: true, scanCt: undefined });
    await expect(putSubmissionRows([await encryptSubmission(listed, key)])).rejects.toThrow();
    expect(blobFields(await getSubmissionRow('sub-1'))).toEqual(blobFields(graded()));
  });

  it('clearing the grading drops the annotations and keeps the scan', async () => {
    await submissionRepository.clearGrading(EXAM, 'sub-1', key, { group: 'g-clear' });
    const full = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(full).toMatchObject({ hasScan: true, hasAnnotations: false, totalScore: undefined });
    expect(blobFields(full)).toEqual({ scanCt: graded().scanCt, scanIv: graded().scanIv, annotationCt: undefined, annotationIv: undefined });
    // The trash puts the layer back.
    await restoreLocalGroup('g-clear', key, async () => true);
    expect(blobFields(await submissionRepository.getById(EXAM, 'sub-1', key))).toEqual(blobFields(graded()));
  });

  it('restoring a cleared grading keeps a scan replaced since (issue #475)', async () => {
    await submissionRepository.clearGrading(EXAM, 'sub-1', key, { group: 'g-rescan' });
    const cleared = await submissionRepository.getById(EXAM, 'sub-1', key);
    await submissionRepository.save({ ...cleared!, scanCt: bytes(9, 4096) }, key);
    expect(await restoreLocalGroup('g-rescan', key, async () => true)).toEqual({ restored: { scan_submissions: 1 }, skipped: [] });
    const full = await submissionRepository.getById(EXAM, 'sub-1', key);
    expect(full).toMatchObject({ totalScore: 12, hasAnnotations: true });
    expect(blobFields(full)).toEqual({ ...blobFields(graded()), scanCt: bytes(9, 4096) });
  });

  it('a cleared grading that cannot be decrypted now stays in the trash (issue #475)', async () => {
    await submissionRepository.clearGrading(EXAM, 'sub-1', key, { group: 'g-locked' });
    const other = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    expect(await restoreLocalGroup('g-locked', other, async () => true)).toEqual({ restored: {}, skipped: [{ table: 'scan_submissions', id: 'sub-1', reason: 'locked' }] });
    expect(await db.trash.where('groupId').equals('g-locked').count()).toBe(1);
    // Once the key is back, the annotation layer still comes back.
    expect(await restoreLocalGroup('g-locked', key, async () => true)).toEqual({ restored: { scan_submissions: 1 }, skipped: [] });
    expect(blobFields(await submissionRepository.getById(EXAM, 'sub-1', key))).toEqual(blobFields(graded()));
    expect(await db.trash.count()).toBe(0);
  });

  it('a delete removes both rows, and a restore brings both back', async () => {
    await submissionRepository.delete(EXAM, 'sub-1', { group: 'g-del' });
    expect(await db.submissions.count()).toBe(0);
    expect(await db.submissionBlobs.count()).toBe(0);
    await restoreLocalGroup('g-del', key, async () => true);
    expect(blobFields(await submissionRepository.getById(EXAM, 'sub-1', key))).toEqual(blobFields(graded()));

    await submissionRepository.delete(EXAM, 'sub-1', { permanent: true });
    expect(await db.submissions.count()).toBe(0);
    expect(await db.submissionBlobs.count()).toBe(0);
  });

  it("deleting an exam removes its submissions' blobs and the trash keeps them", async () => {
    await submissionRepository.save({ ...graded('sub-2'), examId: 'exam-2' }, key);
    await examRepository.deleteLocalCascade(EXAM, { group: 'g-exam' });
    expect((await db.submissionBlobs.toArray()).map((b) => b.id)).toEqual(['sub-2']);
    const [entry] = await db.trash.where('groupId').equals('g-exam').toArray();
    expect(blobFields(entry.rows.submissions?.[0])).toEqual(blobFields(graded()));
  });

  it('every table list and wipe covers the blob table', async () => {
    expect(vaultTables()).toContain(db.submissionBlobs);
    expect(examResultTables()).toContain(db.submissionBlobs);
    // A blob is part of its submission's entry, not an entry of its own.
    expect(await localResultCount()).toBe(1);
    await db.submissions.clear();
    expect(await workspaceIsEmpty()).toBe(false);
    await clearAllTables();
    expect(await db.submissionBlobs.count()).toBe(0);
    expect(await workspaceIsEmpty()).toBe(true);
  });
});

describe('server list reads ask for blobs only when told (issue #414)', () => {
  beforeEach(() => {
    vi.mocked(api.get).mockReset();
    vi.mocked(api.get).mockResolvedValue([]);
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
  });

  it.each([
    [{}, `/exams/${EXAM}/submissions`],
    // Scans never travel inside the JSON: they come one by one from the binary endpoint.
    [{ includeScans: true }, `/exams/${EXAM}/submissions`],
    [{ includeAnnotations: true }, `/exams/${EXAM}/submissions?include_annotations=true`],
    [{ includeScans: true, includeAnnotations: true }, `/exams/${EXAM}/submissions?include_annotations=true`],
  ])('%o reads %s', async (opts, url) => {
    await submissionRepository.getByExamId(EXAM, null, opts);
    expect(api.get).toHaveBeenCalledWith(url, { silentError: true });
  });
});
