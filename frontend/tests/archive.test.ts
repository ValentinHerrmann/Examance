import 'fake-indexeddb/auto'; // In-memory IndexedDB mock for Vitest — must be imported before Dexie db module
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { get } from 'svelte/store';

// Exams and exercises always live on the server (issue #47): the archive round-trips run against an in-memory fake of the API. Results stay in IndexedDB because the tests run in hybrid mode.
vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { setArgon2Available } from './mocks/argon2Mock';
import { packProject } from '../src/lib/archive/packer';
import { applyArchive, decryptArchive } from '../src/lib/archive/unpacker';
import { unpackProject } from './helpers/archive';
import { applyResolutions, detectConflicts } from '../src/lib/archive/conflicts';
import { count, newReport } from '../src/lib/archive/report';
import { readZipExport } from '../src/lib/archive/zipImport';
import { asList, type ArchiveRow } from '../src/lib/archive/format';
import { strToU8, zipSync } from 'fflate';
import { db } from '../src/lib/db/db';
import { getSubmissionRow } from '../src/lib/db/submissionRows';
import { decryptAuditEntry,
  saveExamEncrypted,
  saveStudentEncrypted,
  saveExerciseEncrypted,
  saveSubmissionEncrypted,
  loadExamsEncrypted,
  loadStudentsEncrypted,
  loadExamExercisesEncrypted,
  openScan,
} from '../src/lib/db/dbEncryption';
import { encrypt } from '../src/lib/crypto/aesGcm';
import { sessionStore } from '../src/lib/stores/session';
import { scoreRepository } from '../src/lib/repositories/scoreRepository';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { eraseStudent } from '../src/lib/gdpr/erasure';
import { logExportAction } from '../src/lib/gdpr/exportAudit';
import { sealAuditEntry } from '../src/lib/gdpr/audit';
import { sha256Hex } from '../src/lib/crypto/hex';
import { keyFromRaw, pseudonymBase } from '../src/lib/crypto/pseudonymKey';
import { checkRetention } from '../src/lib/gdpr/retention';
import { hkdfMasterKey } from './helpers/keys';

const packBlob = async (...args: Parameters<typeof packProject>) => (await packProject(...args)).blob;

const exam = (id: string, title: string) => ({
  id,
  teacherId: 'teacher-1',
  title,
  retentionUntil: '2028-01-01',
  compilationStatus: 'compiled' as const,
  createdAt: new Date().toISOString(),
});

describe('.bgproj Archive Packer and Unpacker', () => {
  const testPassword = 'SuperSecretTeacherPassword123!';
  let testKey: CryptoKey;

  beforeEach(async () => {
    setArgon2Available(true);
    fakeServer.reset();
    await db.exams.clear();
    await db.exercises.clear();
    await db.examExercises.clear();
    await db.examStudents.clear();
    await db.submissions.clear();
    await db.exerciseScores.clear();
    await db.auditLog.clear();
    await db.exerciseResources.clear();
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });

    const rawKey = new Uint8Array(32).fill(7);
    testKey = await crypto.subtle.importKey(
      'raw',
      rawKey,
      { name: 'AES-GCM', length: 256 },
      true,
      ['encrypt', 'decrypt']
    );
    sessionStore.unlock({
      masterKey: await hkdfMasterKey(),
      sessionKey: testKey,
      sessionNonce: new Uint8Array(12),
    });
  });

  it('performs full pack and unpack round-trip correctly', async () => {
    const examId = 'exam-uuid-1';
    await saveExamEncrypted(exam(examId, 'Mathematics Final Exam'), testKey);
    await saveStudentEncrypted({
      pseudonymHmac: 'student-uuid-99',
      examId,
      fallbackCode: 'A-X7K2M9',
      piiCt: new Uint8Array([1, 2, 3, 4]),
      piiIv: new Uint8Array(12).fill(1),
    }, testKey);

    const packedBytes = await packBlob(testPassword);
    expect(packedBytes.size).toBeGreaterThan(41); // Larger than header

    // A fresh account on an empty server, and a browser without results.
    fakeServer.reset();
    await db.exams.clear();
    await db.examStudents.clear();

    const result = await unpackProject(packedBytes, testPassword);
    expect(result.errors).toEqual([]);
    expect(result.examCount).toBe(1);
    expect(result.studentCount).toBe(1);

    const currentKey = get(sessionStore).sessionKey!;
    const restoredExams = await loadExamsEncrypted(currentKey);
    expect(restoredExams).toHaveLength(1);
    expect(restoredExams[0].title).toBe('Mathematics Final Exam');

    const restoredStudents = await loadStudentsEncrypted(currentKey);
    expect(restoredStudents).toHaveLength(1);
    expect(restoredStudents[0].fallbackCode).toBe('A-X7K2M9');
  });

  // Regression (#476): a passed retention date was sent as is (the server refuses it), and ticks, favourite and archived state were dropped.
  it('imports an old archive with a new retention date and keeps ticks and flags', async () => {
    const examId = 'exam-old';
    await saveExamEncrypted({ ...exam(examId, 'Old Exam'), retentionUntil: '2020-01-01' }, testKey);
    const tick = { at: '2020-01-01T10:00:00Z', stamp: 's1' };
    Object.assign(fakeServer.state.exams.get(examId)!, {
      retention_until: '2020-01-01',
      is_favorite: true,
      archived_at: '2020-02-01T00:00:00Z',
      step_checks: { print: { exam: tick } },
    });

    const packedBytes = await packBlob(testPassword);
    fakeServer.reset();
    expect((await unpackProject(packedBytes, testPassword)).errors).toEqual([]);

    const restored = fakeServer.state.exams.get(examId)!;
    expect(checkRetention(restored.retention_until).isExpired).toBe(false);
    expect(restored.is_favorite).toBe(true);
    expect(restored.archived_at).toBeTruthy();
    expect(restored.step_checks.print.exam).toEqual(tick);
  });

  it('preserves exercise-exam junction links on pack and unpack round-trip', async () => {
    const examId = 'exam-uuid-2';
    const exerciseId = 'exercise-uuid-1';
    await saveExamEncrypted(exam(examId, 'Physics Exam'), testKey);
    await saveExerciseEncrypted({
      id: exerciseId,
      name: 'Kinematics Problem',
      maxPoints: 10,
      questionType: 'free_text',
      penalty: 0,
    }, testKey);
    fakeServer.state.links.set(examId, [{ exercise_id: exerciseId, order_index: 1 }]);

    const packedBytes = await packBlob(testPassword);
    fakeServer.reset();

    const result = await unpackProject(packedBytes, testPassword);
    expect(result.examCount).toBe(1);

    const currentKey = get(sessionStore).sessionKey!;
    const restoredExercises = await loadExamExercisesEncrypted(examId, currentKey);
    expect(restoredExercises).toHaveLength(1);
    expect(restoredExercises[0].id).toBe(exerciseId);
    expect(restoredExercises[0].name).toBe('Kinematics Problem');
    expect(restoredExercises[0].orderIndex).toBe(1);
  });

  it('carries scans through the archive and re-seals them under the live key', async () => {
    // Archives used to turn every Uint8Array into a {"0":…} object: scans never survived.
    const examId = 'exam-scan';
    await saveExamEncrypted(exam(examId, 'Scanned Exam'), testKey);
    const scanBytes = new TextEncoder().encode('%PDF-1.7 fake scan');
    const sealed = await encrypt(testKey, scanBytes);
    await saveSubmissionEncrypted({
      id: 'sub-scan-1',
      examId,
      pseudonymHmac: 'pseudo-1',
      totalScore: 12,
      createdAt: new Date().toISOString(),
      scanCt: sealed.ciphertext,
      scanIv: sealed.iv,
    }, testKey);

    const packed = await packBlob(testPassword);
    fakeServer.reset();
    await db.submissions.clear();

    const result = await unpackProject(packed, testPassword);
    expect(result.errors).toEqual([]);

    const restored = await getSubmissionRow('sub-scan-1');
    expect(restored?.scanCt).toBeInstanceOf(Uint8Array);
    const opened = await openScan(restored!.id, restored!.scanCt!, restored!.scanIv!, get(sessionStore).sessionKey!);
    expect(new TextDecoder().decode(opened)).toBe('%PDF-1.7 fake scan');
    // Re-sealed bound to its submission (issue #178): it does not open as another one.
    await expect(openScan('other-sub', restored!.scanCt!, restored!.scanIv!, get(sessionStore).sessionKey!)).rejects.toThrow();
  });

  it('withholds exercise code from a results-only archive', async () => {
    const examId = 'exam-shared';
    const exerciseId = 'exercise-shared';
    await saveExamEncrypted(exam(examId, 'Shared Exam'), testKey);
    await saveExerciseEncrypted({
      id: exerciseId,
      name: 'Secret Exercise',
      latexBody: '\\begin{Aufgabe}[4] secret \\end{Aufgabe}',
      maxPoints: 4,
      questionType: 'free_text',
      penalty: 0,
    }, testKey);
    fakeServer.state.links.set(examId, [{ exercise_id: exerciseId, order_index: 1 }]);

    const packed = await packBlob(testPassword, undefined, { includeExerciseCode: false });
    fakeServer.reset();

    const result = await unpackProject(packed, testPassword);
    expect(result.errors).toEqual([]);

    const imported = [...fakeServer.state.exercises.values()];
    expect(imported).toHaveLength(1);
    expect(imported[0].name).toBe('Secret Exercise');
    expect(imported[0].code_withheld).toBe(true);
    expect(imported[0].latex_body).toBeNull();
    expect(imported[0].max_points).toBe(4);
  });

  it('guarantees nonce and salt freshness on every pack operation', async () => {
    await saveExamEncrypted(exam('exam-1', 'Physics Midterm'), testKey);

    // Export twice with identical data & password
    const pack1Blob = await packBlob(testPassword);
    const pack2Blob = await packBlob(testPassword);
    const pack1 = new Uint8Array(await pack1Blob.arrayBuffer());
    const pack2 = new Uint8Array(await pack2Blob.arrayBuffer());

    // Salt (bytes 7..22) must be different
    expect(pack1.subarray(7, 23)).not.toEqual(pack2.subarray(7, 23));
    // Nonce (bytes 23..34) must be different
    expect(pack1.subarray(23, 35)).not.toEqual(pack2.subarray(23, 35));
    // Ciphertext bytes must be completely different
    expect(pack1).not.toEqual(pack2);
  });

  it('rejects unpack if password is wrong or ciphertext is tampered', async () => {
    await saveExamEncrypted(exam('e1', 'Chemistry'), testKey);
    const packed = await packBlob(testPassword);

    // Wrong password
    await expect(unpackProject(packed, 'WrongPassword')).rejects.toThrow();

    // Tampered payload byte
    const packedBytes = new Uint8Array(await packed.arrayBuffer());
    packedBytes[packedBytes.length - 5] ^= 0xff;
    await expect(unpackProject(packedBytes, testPassword)).rejects.toThrow();
  });

  it('refuses to export without Argon2 instead of sealing with another KDF (S14)', async () => {
    await saveExamEncrypted(exam('e1', 'Chemistry'), testKey);
    setArgon2Available(false);
    await expect(packBlob(testPassword)).rejects.toThrow(/Argon2/);
  });

  it('refuses a ZIP with more entries than any export has (S13)', () => {
    const files: Record<string, Uint8Array> = {};
    for (let i = 0; i <= 20_000; i++) files[`f${i}`] = new Uint8Array(0);
    expect(() => readZipExport(zipSync(files))).toThrow();
  });

  it('merges into the existing workspace instead of wiping it', async () => {
    // Importing used to clear every table first — and, in archiveService, to do so *before* the password had even been checked. An import now adds to what is there; replacing is opt-in and happens after decryption.
    await saveExamEncrypted(exam('new-exam-id', 'New Biology Exam'), testKey);
    const newProjectPacked = await packBlob(testPassword);

    fakeServer.reset();
    await saveExamEncrypted(exam('old-exam-id', 'Old History Exam'), testKey);

    const result = await unpackProject(newProjectPacked, testPassword);
    expect(result.examCount).toBe(1);

    const currentKey = get(sessionStore).sessionKey!;
    const currentExams = await loadExamsEncrypted(currentKey);
    expect(currentExams.map((e) => e.id).sort()).toEqual(['new-exam-id', 'old-exam-id']);
  });

  it('leaves the workspace untouched when the password is wrong', async () => {
    await saveExamEncrypted(exam('precious-exam', 'Do not lose me'), testKey);
    const packed = await packBlob(testPassword);

    await expect(decryptArchive(packed, 'the-wrong-password')).rejects.toThrow();

    // The decrypt step touches nothing, so a typo costs nothing.
    const currentKey = get(sessionStore).sessionKey!;
    expect(await loadExamsEncrypted(currentKey)).toHaveLength(1);
  });

  it('does not replace the live session key with the archive key', async () => {
    // The importer used to call sessionStore.unlock() with a key derived from the archive's own random salt, which the vault cannot re-derive: every record written afterwards was sealed under a key that died with the tab.
    await saveExamEncrypted(exam('keyed-exam', 'Key check'), testKey);
    const packed = await packBlob(testPassword);
    const keyBefore = get(sessionStore).sessionKey;

    await unpackProject(packed, testPassword);

    expect(get(sessionStore).sessionKey).toBe(keyBefore);
  });

  it('reports what a results-only export holds and withholds', async () => {
    const examId = 'exam-report';
    await saveExamEncrypted(exam(examId, 'Report Exam'), testKey);
    await saveExerciseEncrypted({ id: 'ex-linked', name: 'Linked', maxPoints: 3, questionType: 'free_text', penalty: 0 }, testKey);
    await saveExerciseEncrypted({ id: 'ex-unrelated', name: 'Unrelated', maxPoints: 1, questionType: 'free_text', penalty: 0 }, testKey);
    fakeServer.state.links.set(examId, [{ exercise_id: 'ex-linked', order_index: 1 }]);
    await saveStudentEncrypted({ pseudonymHmac: 'stu-r', examId, fallbackCode: 'A-1', piiCt: new Uint8Array([1]), piiIv: new Uint8Array(12) }, testKey);

    const { report } = await packProject(testPassword, undefined, { includeExerciseCode: false });

    expect(report.direction).toBe('export');
    expect(report.codeWithheld).toBe(true);
    expect(count(report, 'exams', 'included')).toBe(1);
    // Only the exercises the exams link, never the rest of the library.
    expect(count(report, 'exercises', 'included')).toBe(1);
    expect(count(report, 'students', 'included')).toBe(1);
    expect(report.withheld).toEqual(expect.arrayContaining(['exerciseCode', 'resourceFiles']));
    expect(report.missing).toEqual([]);
  });

  it('carries resource files that only the server holds (issue #145)', async () => {
    // All-server mode or another browser: the local cache has no rows, yet the figure must travel.
    await saveExerciseEncrypted({ id: 'ex-fig', name: 'Figure', maxPoints: 1, questionType: 'free_text', penalty: 0 }, testKey);
    fakeServer.state.resources.push({
      id: 'res-fig',
      exercise_id: 'ex-fig',
      filename: 'fig.png',
      mime_type: 'image/png',
      byte_size: 3,
      content_b64: btoa('png'),
      created_at: new Date().toISOString(),
    });
    expect(await db.exerciseResources.count()).toBe(0);

    const { blob, report: exportReport } = await packProject(testPassword);
    expect(count(exportReport, 'resources', 'included')).toBe(1);
    expect(exportReport.missing).toEqual([]);

    fakeServer.reset();
    const { report } = await unpackProject(blob, testPassword);
    expect(count(report, 'resources', 'created')).toBe(1);
    const uploaded = fakeServer.state.resources.filter((r) => r.exercise_id === 'ex-fig');
    expect(uploaded.map((r) => [r.filename, atob(r.content_b64)])).toEqual([['fig.png', 'png']]);
    // The server is the only home of resource files; a local copy would hide its set.
    expect(await db.exerciseResources.count()).toBe(0);
  });

  it('packs only the chosen exam with its exercises and results', async () => {
    await saveExamEncrypted(exam('exam-a', 'A'), testKey);
    await saveExamEncrypted(exam('exam-b', 'B'), testKey);
    await saveExerciseEncrypted({ id: 'ex-a', name: 'A1', maxPoints: 1, questionType: 'free_text', penalty: 0 }, testKey);
    await saveExerciseEncrypted({ id: 'ex-b', name: 'B1', maxPoints: 1, questionType: 'free_text', penalty: 0 }, testKey);
    fakeServer.state.links.set('exam-a', [{ exercise_id: 'ex-a', order_index: 1 }]);
    fakeServer.state.links.set('exam-b', [{ exercise_id: 'ex-b', order_index: 1 }]);
    await saveStudentEncrypted({ pseudonymHmac: 'stu-a', examId: 'exam-a', fallbackCode: 'A-1', piiCt: new Uint8Array([1]), piiIv: new Uint8Array(12) }, testKey);
    await saveStudentEncrypted({ pseudonymHmac: 'stu-b', examId: 'exam-b', fallbackCode: 'B-1', piiCt: new Uint8Array([1]), piiIv: new Uint8Array(12) }, testKey);
    for (const x of ['a', 'b']) {
      await saveSubmissionEncrypted({ id: `sub-${x}`, examId: `exam-${x}`, pseudonymHmac: `stu-${x}`, createdAt: '' }, testKey);
      await scoreRepository.saveOne(`exam-${x}`, { id: `sc-${x}`, submissionId: `sub-${x}`, exerciseId: `ex-${x}`, score: 1 }, testKey);
    }

    const { blob, report } = await packProject(testPassword, undefined, { examIds: ['exam-a'] });
    expect(count(report, 'exams', 'included')).toBe(1);
    expect(count(report, 'exercises', 'included')).toBe(1);
    expect(count(report, 'students', 'included')).toBe(1);
    expect(count(report, 'scores', 'included')).toBe(1);

    const payload = await decryptArchive(new Uint8Array(await blob.arrayBuffer()), testPassword);
    expect(asList<ArchiveRow>(payload.exams).map((e) => e.id)).toEqual(['exam-a']);
    expect(asList<ArchiveRow>(payload.exercises).map((e) => e.id)).toEqual(['ex-a']);
    // Keyed per exam in the archive (payload v5); the raw id travels sealed inside it.
    expect(asList<ArchiveRow>(payload.students).map((s) => s.pseudonymRaw)).toEqual(['stu-a']);
    expect(asList<ArchiveRow>(payload.exerciseScores).map((s) => s.submissionId)).toEqual(['sub-a']);
  });

  it('packs the points of sheets whose exam the server no longer lists', async () => {
    await saveExamEncrypted(exam('exam-a', 'A'), testKey);
    for (const x of ['a', 'gone']) {
      await saveSubmissionEncrypted({ id: `sub-${x}`, examId: `exam-${x}`, pseudonymHmac: `stu-${x}`, createdAt: '' }, testKey);
      await scoreRepository.saveOne(`exam-${x}`, { id: `sc-${x}`, submissionId: `sub-${x}`, exerciseId: 'ex-a', score: 1 }, testKey);
    }

    const payload = await decryptArchive(new Uint8Array(await (await packBlob(testPassword)).arrayBuffer()), testPassword);
    for (const [rows, field] of [[payload.submissions, 'id'], [payload.exerciseScores, 'submissionId']] as const) {
      expect(asList<ArchiveRow>(rows).map((r) => String(r[field])).sort((a, b) => a.localeCompare(b))).toEqual(['sub-a', 'sub-gone']);
    }
  });

  it('keeps the chosen exam\'s export log entries, new and from before #473, in its archive', async () => {
    await saveExamEncrypted(exam('exam-a', 'A'), testKey);
    await saveExamEncrypted(exam('exam-b', 'B'), testKey);
    await logExportAction('exam-a', 'CSV', testKey);
    await logExportAction('exam-b', 'CSV', testKey);
    // Regression (#473): exports used to log the exam by its SHA-256, which a scoped archive never matched.
    await db.auditLog.add(await sealAuditEntry('EXPORT', await sha256Hex('exam-a'), 'Grade export in format: PDF', testKey));

    const { blob } = await packProject(testPassword, undefined, { examIds: ['exam-a'] });
    const payload = await decryptArchive(new Uint8Array(await blob.arrayBuffer()), testPassword);
    expect(asList<{ note: string; targetId: string }>(payload.auditLogs).map((a) => a.note).sort((a, b) => a.localeCompare(b))).toEqual(['Grade export in format: CSV', 'Grade export in format: PDF']);
    expect(asList<{ note: string; targetId: string }>(payload.auditLogs).find((a) => a.note.endsWith('CSV'))?.targetId).toBe('exam-a');
  });

  it('adds an archive\'s log entries marked as imported and never replaces an entry this browser holds', async () => {
    const own = await sealAuditEntry('DELETE', 'someone', 'GDPR Art. 17 student erasure', testKey, 'own');
    await db.auditLog.add(own);
    const otherKey = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(3), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    const plain = { action: 'EXPORT', targetId: 'exam-a', timestamp: '2026-01-01T10:00:00.000Z', note: 'Grade export' };
    const auditLogs = [
      { ...plain, id: 'own', action: 'VIEW' },
      { ...plain, id: 'new' },
      { ...plain, id: 'again', note: 'Imported: Grade export' },
      { ...(await sealAuditEntry('EXPORT', 'exam-a', 'Older archive', testKey)), id: 'sealed-moved' },
      await sealAuditEntry('EXPORT', 'exam-a', 'Older archive', testKey, 'sealed'),
      await sealAuditEntry('EXPORT', 'exam-a', 'Other account', otherKey, 'other-key'),
      { ...plain, id: 'unknown-action', action: 'SOMETHING' },
      { ...plain, id: 'no-date', timestamp: 'yesterday' },
      { ...plain, id: 'future', timestamp: '2999-01-01T00:00:00.000Z' },
    ];
    const { report } = await applyArchive({ auditLogs } as never);
    const rows = await db.auditLog.toArray();
    expect(rows.find((r) => r.id === 'own')).toEqual(own);
    const opened = await Promise.all(rows.filter((r) => r.id !== 'own').map((r) => decryptAuditEntry(r, testKey)));
    expect(Object.fromEntries(opened.map((r) => [r.id, r.note]))).toEqual({ new: 'Imported: Grade export', again: 'Imported: Grade export', sealed: 'Imported: Older archive' });
    expect(count(report, 'auditLogs', 'created')).toBe(3);
  });

  it('links an exercise the account already owns on the server instead of copying it', async () => {
    // Only own rows are linked; another account's exercise, shared or not, is copied (issue #65).
    const examId = 'exam-linking';
    await saveExamEncrypted(exam(examId, 'Linking Exam'), testKey);
    await saveExerciseEncrypted({ id: 'ex-shared', name: 'Shared', maxPoints: 2, questionType: 'free_text', penalty: 0 }, testKey);
    fakeServer.state.links.set(examId, [{ exercise_id: 'ex-shared', order_index: 1 }]);
    const packed = await packBlob(testPassword, undefined, { includeExerciseCode: false });

    // The exam is new; the exercise still exists on the server and belongs to this account.
    fakeServer.state.exams.clear();
    fakeServer.state.links.clear();
    const report = (await unpackProject(packed, testPassword)).report;

    expect(count(report, 'exercises', 'linked')).toBe(1);
    expect(count(report, 'exercises', 'created')).toBe(0);
    expect(fakeServer.state.exercises.size).toBe(1);
    expect(fakeServer.state.links.get(examId)?.map((l) => l.exercise_id)).toEqual(['ex-shared']);
  });

  it('reports a linked exercise that is neither in the archive nor available', async () => {
    const examId = 'exam-gap';
    const payload = {
      exams: [exam(examId, 'Gap Exam')],
      exercises: [],
      exerciseExams: [{ examId, exerciseId: 'ex-foreign', orderIndex: 1 }],
      students: [],
      submissions: [],
      exerciseScores: [],
    };
    fakeServer.state.exercises.set('ex-foreign', { id: 'ex-foreign', name: 'Foreign' });
    fakeServer.state.hiddenExerciseIds.add('ex-foreign');

    const { report } = await applyArchive(payload);

    expect(count(report, 'exams', 'created')).toBe(1);
    expect(report.missing).toEqual([
      expect.objectContaining({ reason: 'exerciseUnavailable', exam: 'Gap Exam', item: 'ex-foreign' }),
    ]);
    expect(fakeServer.state.links.get(examId)).toEqual([]);
  });

  it('does not probe the results of exams this account does not own', async () => {
    // Each probe used to answer 401 (an error pop-up and a token refresh) for a foreign exam.
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    const payload = {
      exams: [exam('foreign-exam', 'Foreign')],
      students: [{ pseudonymId: 'stu-f', examId: 'foreign-exam', fallbackCode: 'A-2' }],
      submissions: [{ id: 'sub-f', examId: 'foreign-exam', pseudonymHash: 'p', totalScore: 1, createdAt: '' }],
    };

    const scan = await detectConflicts(payload, testKey);

    expect(scan.ownExamIds.has('foreign-exam')).toBe(false);
    expect(fakeServer.state.requests.filter((r) => r.includes('/exams/foreign-exam/'))).toEqual([]);
  });

  it('carries the extra-notes block of an exam through the archive (issue #156)', async () => {
    const extraNotes = { title: 'Platz für weitere Lösungen', description: 'Aufgabe angeben.', minHeightCm: 5, maxHeightCm: 10 };
    await saveExamEncrypted({ ...exam('exam-notes', 'Notes Exam'), nameLine: true, extraNotes }, testKey);
    const packed = await packBlob(testPassword);

    fakeServer.reset();
    await db.exams.clear();
    await unpackProject(packed, testPassword);

    const [restored] = await loadExamsEncrypted(get(sessionStore).sessionKey!);
    expect(restored.extraNotes).toEqual(extraNotes);
    expect(restored.nameLine).toBe(true);
  });

  it('treats an exam that differs only in its extra-notes block as a conflict, not as identical', async () => {
    await saveExamEncrypted(exam('exam-layout', 'Layout Exam'), testKey);
    const payload = await decryptArchive(await packBlob(testPassword), testPassword);
    asList<ArchiveRow>(payload.exams)[0].extraNotes = { title: 'Mehr Platz', description: '', minHeightCm: 4, maxHeightCm: 12 };

    const scan = await detectConflicts(payload, testKey);
    expect(scan.identical.map((i) => i.id)).not.toContain('exam-layout');
    const conflict = scan.conflicts.find((c) => c.id === 'exam-layout');
    expect(conflict?.fields.find((f) => f.key === 'extraNotes')).toMatchObject({ existing: null, differs: true });
  });

  it('imports an old archive with exam-level LaTeX packages and ignores them (issue #272)', async () => {
    await saveExamEncrypted(exam('exam-old-packages', 'Old Packages Exam'), testKey);
    const payload = await decryptArchive(await packBlob(testPassword), testPassword);
    const entries = [{ kind: 'package', name: 'siunitx', options: '' }];
    const [archived] = asList<ArchiveRow>(payload.exams);
    archived.latexPackages = entries;
    archived.accountLatexPackages = entries;

    fakeServer.reset();
    await db.exams.clear();
    const result = await applyArchive(payload);
    expect(result.errors).toEqual([]);
    expect(result.examCount).toBe(1);

    const [restored] = await loadExamsEncrypted(get(sessionStore).sessionKey!);
    expect(restored.title).toBe('Old Packages Exam');
    expect(restored).not.toHaveProperty('latexPackages');
    expect(restored).not.toHaveProperty('accountLatexPackages');
  });

  it('treats an exam whose page breaks moved as a conflict', async () => {
    await saveExamEncrypted(exam('exam-breaks', 'Breaks Exam'), testKey);
    // Breaks live on the version (issues #339, #348) and are written with the links, not with the exam record.
    fakeServer.state.exams.get('exam-breaks').versions[0].page_breaks = ['ex-a'];
    const payload = await decryptArchive(await packBlob(testPassword), testPassword);
    asList<{ versions: ArchiveRow[] }>(payload.exams)[0].versions[0].pageBreaks = ['ex-b'];

    const scan = await detectConflicts(payload, testKey);
    const field = scan.conflicts.find((c) => c.id === 'exam-breaks')?.fields.find((f) => f.key === 'versions');
    // Same count, different place: shown as the count, compared by the ids.
    expect(field).toMatchObject({ existing: 'A ·1', imported: 'A ·1', differs: true });
  });

  it('imports an exam ZIP with its exercise and file, and finds a second import identical', async () => {
    const manifest = {
      generator: 'Examance',
      kind: 'exam',
      formatVersion: 1,
      exportedAt: new Date().toISOString(),
      exam: { id: 'exam-zip', title: 'ZIP Exam', nameLine: false, extraNotes: null, versions: [] },
      exercises: [{
        id: 'ex-zip', exerciseGroupId: null, variantKey: null, name: 'Zip', topic: null, grade: null, subject: null,
        questionType: 'free_text', options: [], correctAnswers: [], penalty: 0, maxPoints: 2, version: 1,
        path: 'exercises/Zip', texFile: 'exercises/Zip/exercise.tex', resources: ['fig.png'], pdfs: [],
      }],
      links: [{ exerciseId: 'ex-zip', orderIndex: 1, mcGroupId: null, subIndex: null }],
      mcGroups: [],
    };
    const bytes = zipSync({
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'exercises/Zip/exercise.tex': strToU8('Text'),
      'exercises/Zip/fig.png': new Uint8Array([1, 2, 3]),
    });

    const first = readZipExport(bytes);
    const firstScan = await detectConflicts(first, testKey);
    const { report } = await applyArchive(applyResolutions(first, new Map(), firstScan.identical).payload, undefined, {
      report: newReport('import'),
      ownExamIds: firstScan.ownExamIds,
    });
    expect(count(report, 'exams', 'created')).toBe(1);
    expect(count(report, 'exercises', 'created')).toBe(1);
    expect(count(report, 'resources', 'created')).toBe(1);
    expect(fakeServer.state.links.get('exam-zip')?.map((l) => l.exercise_id)).toEqual(['ex-zip']);
    // No retention in the ZIP: the import gave the exam a new exam's default.
    expect(fakeServer.state.exams.get('exam-zip')?.retention_until).toBeTruthy();

    const again = await detectConflicts(readZipExport(bytes), testKey);
    expect(again.conflicts.filter((c) => c.kind === 'exam')).toEqual([]);
    expect(again.identical.map((i) => i.id)).toContain('exam-zip');
  });

  it('skips identical records and reports them as already present', async () => {
    await saveExamEncrypted(exam('exam-same', 'Same Exam'), testKey);
    await saveExerciseEncrypted({ id: 'ex-same', name: 'Same', maxPoints: 2, questionType: 'free_text', penalty: 0 }, testKey);
    const payload = await decryptArchive(await packBlob(testPassword), testPassword);

    const scan = await detectConflicts(payload, testKey);
    expect(scan.conflicts).toEqual([]);
    expect(scan.identical.map((i) => i.id)).toEqual(expect.arrayContaining(['exam-same', 'ex-same']));

    const before = fakeServer.state.requests.length;
    const { payload: next } = applyResolutions(payload, new Map(), scan.identical);
    const { report } = await applyArchive(next, undefined, { report: newReport('import'), ownExamIds: scan.ownExamIds });

    expect(report.problems).toEqual([]);
    expect(fakeServer.state.requests.slice(before).filter((r) => r.startsWith('POST'))).toEqual([]);
    expect(fakeServer.state.exams.size).toBe(1);
    expect(fakeServer.state.exercises.size).toBe(1);
  });
});

describe('GDPR Erasure & Retention', () => {
  beforeEach(async () => {
    await db.examStudents.clear();
    await db.submissions.clear();
    await db.auditLog.clear();
  });

  it('erases student record and associated submissions, writing an audit log', async () => {
    const studentId = 'student-to-erase';
    const examId = 'exam-gdpr-1';

    await db.examStudents.add({
      pseudonymHmac: studentId,
      examId,
      fallbackCode: 'F-123456',
      piiCt: new Uint8Array([5, 5, 5]),
      piiIv: new Uint8Array(12),
    });

    await db.submissions.add({
      id: 'sub-1',
      examId,
      pseudonymHmac: 'some-hash',
      createdAt: new Date().toISOString(),
    });

    const result = await eraseStudent({ examId, pseudonymHmac: studentId });
    expect(result.pseudonymHmac).toBe(await keyFromRaw(examId, studentId));

    // Verify student is absent from IDB
    const student = await db.examStudents.get([examId, studentId]);
    expect(student).toBeUndefined();

    // Verify audit entry exists
    const logs = await db.auditLog.toArray();
    expect(logs).toHaveLength(1);
    expect(logs[0].action).toBe('DELETE');
  });

  it('erases a student held only on the server (all-server)', async () => {
    // The old erasure required a local student row, which all-server never has.
    fakeServer.reset();
    storagePolicyStore.setPolicy({ storageMode: 'all-server', latexCompilation: 'local' });
    const examId = 'exam-gdpr-2';
    const hmac = await pseudonymBase('student-on-server');
    fakeServer.state.exams.set(examId, { id: examId, title: 'GDPR', created_at: new Date().toISOString() });
    fakeServer.state.students.set(examId, [{ pseudonym_hmac: hmac, exam_id: examId }]);
    fakeServer.state.submissions.set(examId, [{ id: 'sub-s', exam_id: examId, pseudonym_hmac: hmac }]);

    const result = await eraseStudent({ examId, pseudonymHmac: hmac, pseudonymVersion: 1 });

    expect(result.submissionsErased).toBe(1);
    expect(fakeServer.state.students.get(examId)).toEqual([]);
    expect(fakeServer.state.submissions.get(examId) ?? []).toEqual([]);
    expect(await db.auditLog.count()).toBe(1);
  });

  it('checks retention period correctly', () => {
    const futureDate = new Date(Date.now() + 864000000).toISOString();
    const pastDate = new Date(Date.now() - 864000000).toISOString();

    const futureCheck = checkRetention(futureDate);
    expect(futureCheck.isExpired).toBe(false);
    expect(futureCheck.daysRemaining).toBeGreaterThan(0);

    const pastCheck = checkRetention(pastDate);
    expect(pastCheck.isExpired).toBe(true);
    expect(pastCheck.daysRemaining).toBeLessThanOrEqual(0);
  });
});
