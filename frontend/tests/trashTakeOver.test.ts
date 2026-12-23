import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { hkdfMasterKey } from './helpers/keys';
import { uint8ArrayToBase64 as b64 } from '../src/lib/crypto/aesGcm';
import { keyFromRaw, pseudonymBase } from '../src/lib/crypto/pseudonymKey';
import { clearAllTables, db } from '../src/lib/db/db';
import { decryptScore, decryptStudent, decryptSubmission, encryptScore, encryptStudent, encryptSubmission } from '../src/lib/db/dbEncryption';
import type { StudentRecord } from '../src/lib/db/schema';
import { getSubmissionRow } from '../src/lib/db/submissionRows';
import { deleteOldCopy, serverCopyLeft } from '../src/lib/services/resultsMover';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';
import { restoreLocalGroup } from '../src/lib/trash/localTrash';
import { takeOverServerTrash } from '../src/lib/trash/takeOver';

const EXAM = 'exam-1';
const PURGE = 'POST /user/purge-server-student-data';
const SCAN = new Uint8Array([1, 2, 3, 4]);
const inDays = (n: number) => new Date(Date.now() + n * 86_400_000).toISOString();

describe('taking the server trash over into this browser', () => {
  let key: CryptoKey;
  let anna: string;

  /** A server trash entry as `GET /trash/results/{id}` answers it. */
  const entry = (id: string, over: Record<string, unknown> = {}) => ({
    id, group_id: `g-${id}`, kind: 'submission', exam_id: EXAM, pseudonym_hmac: anna, pseudonym_version: 2, course_title: null, exercise_name: null,
    deleted_at: inDays(-5), purge_after: inDays(2),
    students: [], submissions: [], scores: [], reviews: [], cleared: [], course_details: [], roster_students: [], enrolments: [], grade_items: [], grade_entries: [], participation_notes: [],
    ...over,
  });
  const paper = (id: string, over: Record<string, unknown> = {}) => ({ id, exam_id: EXAM, pseudonym_hmac: anna, pseudonym_version: 2, total_score: 4, created_at: inDays(-9), has_scan: true, has_annotations: false, ...over });
  const scans = (...ids: string[]) => Object.fromEntries(ids.map((id) => [id, { bytes: SCAN, iv: b64(new Uint8Array(12)) }]));
  const studentWire = async (record: Partial<StudentRecord>) => {
    const sealed = await encryptStudent({ examId: EXAM, piiCt: new Uint8Array(), piiIv: new Uint8Array(12), studentName: 'Anna', ...record } as StudentRecord, key);
    return { exam_id: EXAM, pseudonym_hmac: sealed.pseudonymHmac, pseudonym_version: sealed.pseudonymVersion ?? 1, pii_ciphertext_b64: b64(sealed.payloadCt!), iv_b64: b64(sealed.payloadIv!) };
  };
  const scoreWire = async (submissionId: string) => {
    const sealed = await encryptScore({ id: `score-${submissionId}`, submissionId, exerciseId: 'ex-1', score: 4 }, key);
    return { id: sealed.id, submission_id: submissionId, exercise_id: 'ex-1', payload_ciphertext_b64: b64(sealed.payloadCt!), payload_iv_b64: b64(sealed.payloadIv!) };
  };
  const purges = () => fakeServer.state.requests.filter((r) => r === PURGE).length;

  beforeEach(async () => {
    vi.restoreAllMocks();
    await clearAllTables();
    fakeServer.reset();
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(9), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
    storagePolicyStore.setPolicy({ storageMode: 'hybrid', latexCompilation: 'local' });
    anna = await keyFromRaw(EXAM, 'anna');
  });

  it('keeps a deleted student with paper, scan and scores for the remaining days, then clears the server', async () => {
    // Deleted before the exam's names were keyed: stored here under the keyed value, so a later erasure finds it.
    const hash = await pseudonymBase('anna');
    fakeServer.state.trashResults = [
      { ...entry('t1', { kind: 'student', pseudonym_hmac: hash, pseudonym_version: 1, students: [await studentWire({ pseudonymHmac: hash })], submissions: [paper('s1', { pseudonym_hmac: hash, pseudonym_version: 1 })], scores: [await scoreWire('s1')] }), scans: scans('s1') },
    ];
    const deleted = await deleteOldCopy('to-browser', []);
    expect(deleted).toMatchObject({ trashTaken: 1, trashLeft: 0 });
    expect(fakeServer.state.trashResults).toEqual([]);

    const [kept] = await db.trash.toArray();
    expect(kept).toMatchObject({ id: 't1', groupId: 'g-t1', kind: 'student', examId: EXAM, pseudonymHmac: anna });
    expect(Date.parse(kept.purgeAfter) - Date.now()).toBeLessThan(2 * 86_400_000 + 1000);
    expect(Date.parse(kept.purgeAfter) - Date.now()).toBeGreaterThan(2 * 86_400_000 - 60_000);

    expect((await restoreLocalGroup('g-t1', key, async () => true)).skipped).toEqual([]);
    const student = await decryptStudent((await db.examStudents.get([EXAM, anna]))!, key);
    expect(student).toMatchObject({ studentName: 'Anna', pseudonymVersion: 2 });
    const row = await getSubmissionRow('s1');
    expect(row?.scanCt).toEqual(SCAN);
    expect((await decryptSubmission(row!, key)).totalScore).toBe(4);
    expect((await decryptScore((await db.exerciseScores.toArray())[0], key)).score).toBe(4);
  });

  it('leaves on the server what this browser could not store or read, and clears only the rest', async () => {
    const foreign = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(1), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
    const own = key;
    key = foreign;
    const unreadable = await studentWire({ pseudonymHmac: anna, pseudonymVersion: 2 });
    key = own;
    fakeServer.state.trashResults = [
      { ...entry('ok', { submissions: [paper('s1')] }), scans: scans('s1') },
      entry('no-scan', { submissions: [paper('s2')] }),
      entry('unreadable', { students: [unreadable] }),
      { ...entry('full', { submissions: [paper('s3')] }), scans: scans('s3') },
    ];
    const put = db.trash.put.bind(db.trash);
    vi.spyOn(db.trash, 'put').mockImplementation(((e: { id: string }) => (e.id === 'full' ? Promise.reject(new DOMException('no space', 'QuotaExceededError')) : put(e as never))) as never);
    vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(await deleteOldCopy('to-browser', [])).toMatchObject({ trashTaken: 1, trashLeft: 3 });
    expect(fakeServer.state.trashResults.map((e) => e.id)).toEqual(['no-scan', 'unreadable', 'full']);
    expect((await db.trash.toArray()).map((e) => e.id)).toEqual(['ok']);
  });

  it('names an entry only after reading it back', async () => {
    fakeServer.state.trashResults = [{ ...entry('t1', { submissions: [paper('s1')] }), scans: scans('s1') }];
    vi.spyOn(db.trash, 'put').mockResolvedValue('t1' as never);
    expect(await takeOverServerTrash()).toEqual({ taken: [], left: 1 });
  });

  it('can be repeated after an interruption without doubling an entry or its days', async () => {
    fakeServer.state.trashResults = [{ ...entry('t1', { submissions: [paper('s1')] }), scans: scans('s1') }];
    await takeOverServerTrash();
    const [first] = await db.trash.toArray();
    // The tab closed before the server was asked to erase: the entry is in both places.
    expect(fakeServer.state.trashResults).toHaveLength(1);
    await deleteOldCopy('to-browser', []);
    const [again, ...more] = await db.trash.toArray();
    expect(more).toEqual([]);
    expect([again.id, again.groupId, again.purgeAfter]).toEqual([first.id, first.groupId, first.purgeAfter]);
    expect(fakeServer.state.trashResults).toEqual([]);
  });

  it('erases nothing at all when the list cannot be read', async () => {
    const { clientModule } = await import('./helpers/fakeServer');
    vi.spyOn(clientModule.api, 'get').mockRejectedValue(new Error('offline'));
    await expect(deleteOldCopy('to-browser', [])).rejects.toThrow('offline');
    expect(purges()).toBe(0);
  });

  it('offers the choice also when only the trash on the server holds results', async () => {
    const nothing = { rosterStudents: 0, movedCourseRows: {} };
    expect(await serverCopyLeft('to-browser', nothing)).toBe(false);
    expect(await serverCopyLeft('to-browser', { rosterStudents: 0, movedCourseRows: { courseDetails: ['c1'] } })).toBe(true);
    fakeServer.state.trashResults = [entry('t1', { submissions: [paper('s1')] })];
    expect(await serverCopyLeft('to-browser', nothing)).toBe(true);
    expect(await serverCopyLeft('to-server', nothing)).toBe(false);
    const { clientModule } = await import('./helpers/fakeServer');
    vi.spyOn(clientModule.api, 'get').mockRejectedValue(new Error('offline'));
    expect(await serverCopyLeft('to-browser', nothing)).toBe(true);
  });

  it('skips an entry restored on another device meanwhile', async () => {
    const { clientModule } = await import('./helpers/fakeServer');
    const get = clientModule.api.get;
    vi.spyOn(clientModule.api, 'get').mockImplementation((path: string) => (path === '/trash/results' ? Promise.resolve(['gone']) : get(path)));
    expect(await takeOverServerTrash()).toEqual({ taken: [], left: 0 });
  });

  it('puts deleted annotations back beside the total the paper kept', async () => {
    const ink = new Uint8Array([7, 7]);
    fakeServer.state.trashResults = [entry('t1', { kind: 'annotations', cleared: [paper('s1', { total_score: null, has_scan: false, has_annotations: true, annotation_ciphertext_b64: b64(ink), annotation_iv_b64: b64(new Uint8Array(12)) })] })];
    await takeOverServerTrash();
    await db.submissions.put(await encryptSubmission({ id: 's1', examId: EXAM, pseudonymHmac: anna, pseudonymVersion: 2, totalScore: 3, createdAt: '' }, key));
    expect((await restoreLocalGroup('g-t1', key, async () => true)).skipped).toEqual([]);
    const row = (await getSubmissionRow('s1'))!;
    expect(row.annotationCt).toEqual(ink);
    expect((await decryptSubmission(row, key)).totalScore).toBe(3);
  });

  it('takes course rows as sealed and an exercise with everyone\'s scores', async () => {
    const sealed = { payload_ciphertext_b64: b64(new Uint8Array([5])), payload_iv_b64: b64(new Uint8Array(12)), key_id_b64: '' };
    fakeServer.state.trashResults = [
      entry('course', { kind: 'course', exam_id: null, pseudonym_hmac: null, course_title: '10a', course_details: [{ id: 'c1', ...sealed }], enrolments: [{ id: 'e1', course_id: 'c1', student_id: 'p1', ...sealed }], grade_items: [{ id: 'i1', course_id: 'c1', ...sealed }], grade_entries: [{ id: 'g1', item_id: 'i1', student_id: 'p1', ...sealed }], participation_notes: [{ id: 'n1', course_id: 'c1', student_id: 'p1', ...sealed }] }),
      entry('exercise', { kind: 'exercise', exam_id: null, pseudonym_hmac: null, exercise_name: 'Kräfte', scores: [await scoreWire('s1'), await scoreWire('s2')] }),
    ];
    expect((await takeOverServerTrash()).taken).toEqual(['course', 'exercise']);
    const course = (await db.trash.get('course'))!;
    expect(course).toMatchObject({ courseTitle: '10a', rows: { courseDetails: [{ id: 'c1' }], courseEnrolments: [{ studentId: 'p1' }], gradeItems: [{ courseId: 'c1' }], gradeEntries: [{ itemId: 'i1' }], participationNotes: [{ studentId: 'p1' }] } });
    expect(course.rows.gradeItems?.[0].payloadCt).toEqual(new Uint8Array([5]));
    expect(await db.trash.get('exercise')).toMatchObject({ exerciseName: 'Kräfte', rows: { exerciseScores: [{ submissionId: 's1' }, { submissionId: 's2' }] } });
  });
});
