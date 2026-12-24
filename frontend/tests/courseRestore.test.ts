import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/api/client', async () => (await import('./helpers/fakeServer')).clientModule);

import { fakeServer } from './helpers/fakeServer';
import { hkdfMasterKey } from './helpers/keys';
import { setArgon2Available } from './mocks/argon2Mock';
import { packProject } from '../src/lib/archive/packer';
import { decryptArchive } from '../src/lib/archive/unpacker';
import { importExamGradeItems, importRoster } from '../src/lib/archive/rosterImport';
import { newReport } from '../src/lib/archive/report';
import { db } from '../src/lib/db/db';
import type { CourseRecord } from '../src/lib/db/schema';
import { gradeEntryRepository, gradeItemRepository } from '../src/lib/repositories/gradebookRepository';
import { courseRepository, enrolmentRepository, rosterStudentRepository } from '../src/lib/repositories/rosterRepository';
import { sessionStore } from '../src/lib/stores/session';
import { storagePolicyStore } from '../src/lib/stores/storagePolicy';

const PASSWORD = 'SuperSecretTeacherPassword123!';
const uuid = (n: number) => `00000000-0000-4000-8000-0000000000${n}`;
const [COURSE, STUDENT, ITEM] = [uuid(10), uuid(20), uuid(40)];
const scheme = { categories: [{ id: 'cat', name: 'Oral', weight: 1 }], terms: [{ id: 'h1', name: '1' }] };
const plan = { id: 'plan', name: 'Room 1', cols: 1, rows: 1, front: 'top', cells: ['0,0'], seats: { '0,0': STUDENT } };
const details = { subject: 'Physics', schoolYear: '2025/26', grade: '10', gradingScheme: scheme, seatingPlans: [plan], activeSeatingPlanId: 'plan', seatNames: { [STUDENT]: 'Mia' } };

describe('importing a backup into an account that already has the course', () => {
  let key: CryptoKey;
  let archive: Uint8Array;

  const course = async () => (await courseRepository.getById(COURSE, key))!;
  const clearBrowser = () => Promise.all(db.tables.map((t) => t.clear()));
  async function restore() {
    const report = newReport('import');
    const errors: string[] = [];
    await importRoster(await decryptArchive(archive, PASSWORD), key, report, errors);
    expect(errors).toEqual([]);
    return report.counts;
  }
  const mode = (storageMode: 'hybrid' | 'all-server') => storagePolicyStore.setPolicy({ storageMode, latexCompilation: 'local' });

  async function setup(storageMode: 'hybrid' | 'all-server') {
    mode(storageMode);
    await courseRepository.save({ id: COURSE, title: '10a', ...details } as unknown as CourseRecord, key, { isNew: true });
    await rosterStudentRepository.save({ id: STUDENT, studentName: 'Mia M.' }, key);
    await enrolmentRepository.save({ id: uuid(30), courseId: COURSE, studentId: STUDENT }, key);
    await gradeItemRepository.save({ id: ITEM, courseId: COURSE, type: 'oral', title: 'Quiz', categoryId: 'cat', scale: 'grades' } as never, key);
    await gradeEntryRepository.save({ id: uuid(50), itemId: ITEM, studentId: STUDENT, value: 2 }, key);
    archive = new Uint8Array(await (await packProject(PASSWORD)).blob.arrayBuffer());
  }

  beforeEach(async () => {
    setArgon2Available(true);
    fakeServer.reset();
    await clearBrowser();
    key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(7), { name: 'AES-GCM', length: 256 }, true, ['encrypt', 'decrypt']);
    await sessionStore.unlock({ masterKey: await hkdfMasterKey(), sessionKey: key, sessionNonce: new Uint8Array(12) });
  });

  it('hybrid, browser data cleared: every detail comes back and the report says so', async () => {
    await setup('hybrid');
    await clearBrowser();
    expect((await course()).schoolYear).toBeUndefined();
    const counts = await restore();
    expect(await course()).toMatchObject({ title: '10a', ...details });
    expect(counts.courses).toEqual({ completed: 1 });
  });

  it('hybrid: fills only what is missing and never touches a detail that is here', async () => {
    await setup('hybrid');
    await clearBrowser();
    const own = { ...scheme, categories: [{ id: 'new', name: 'Mine', weight: 1 }] };
    // The teacher chose a new scheme and removed the plans here; the title was changed on the server.
    await courseRepository.save({ id: COURSE, title: '10a new', gradingScheme: own, seatingPlans: [] } as unknown as CourseRecord, key);
    const counts = await restore();
    const now = await course();
    expect(now).toMatchObject({ title: '10a new', subject: 'Physics', schoolYear: '2025/26', gradingScheme: own, seatingPlans: [] });
    expect(now.activeSeatingPlanId).toBeUndefined();
    expect(counts.courses).toEqual({ completed: 1 });
    // Complete now, but with an own scheme: the report names it as kept.
    expect((await restore()).courses).toEqual({ keptExisting: 1 });
    expect((await course()).gradingScheme).toEqual(own);
  });

  it('hybrid: seats of a student who did not arrive stay empty', async () => {
    await setup('hybrid');
    await clearBrowser();
    vi.spyOn(rosterStudentRepository, 'save').mockRejectedValueOnce(new Error('refused'));
    const report = newReport('import');
    await importRoster(await decryptArchive(archive, PASSWORD), key, report, []);
    const now = await course();
    expect(now.seatingPlans?.[0].seats).toEqual({});
    expect(now.seatNames).toBeUndefined();
  });

  it.each(['hybrid', 'all-server'] as const)('%s: a second import changes nothing, not even the grade columns', async (storageMode) => {
    await setup(storageMode);
    if (storageMode === 'hybrid') await clearBrowser();
    await restore();
    const state = async () => ({ course: await course(), items: await gradeItemRepository.getAll(key), entries: await gradeEntryRepository.getAll(key), members: await enrolmentRepository.getAll(key) });
    const before = await state();
    const counts = await restore();
    expect(await state()).toEqual(before);
    expect(before.items).toHaveLength(1);
    expect(counts.courses).toEqual({ alreadyPresent: 1 });
    expect(counts.gradeColumns).toEqual({ alreadyPresent: 1 });
    expect(counts.grades).toEqual({ alreadyPresent: 1 });
  });

  it('all-server: details lost before the switch from hybrid come back, one entered since stays', async () => {
    await setup('hybrid');
    await clearBrowser();
    mode('all-server');
    await courseRepository.save({ id: COURSE, title: '10a', subject: 'Chemistry' }, key);
    expect((await restore()).courses).toEqual({ completed: 1 });
    expect(await course()).toMatchObject({ ...details, subject: 'Chemistry' });
  });

  it.each(['hybrid', 'all-server'] as const)('%s: a grade and a column that differ here stay and are reported as kept', async (storageMode) => {
    await setup(storageMode);
    const [item] = await gradeItemRepository.getAll(key);
    const [entry] = await gradeEntryRepository.getAll(key);
    await gradeItemRepository.save({ ...item, title: 'Quiz 1' }, key);
    await gradeEntryRepository.save({ ...entry, value: 5 }, key);
    const counts = await restore();
    expect(counts.gradeColumns).toEqual({ keptExisting: 1 });
    expect(counts.grades).toEqual({ keptExisting: 1 });
    expect(await gradeItemRepository.getAll(key)).toEqual([expect.objectContaining({ id: ITEM, title: 'Quiz 1' })]);
    expect(await gradeEntryRepository.getAll(key)).toEqual([expect.objectContaining({ value: 5 })]);
  });

  it('an exam column whose settings differ here stays and is reported as kept', async () => {
    await setup('hybrid');
    const pending = [{ courseId: COURSE, item: { id: uuid(60), courseId: COURSE, type: 'exam', examId: uuid(70), title: '', weight: 2 } as never }];
    const run = async () => {
      const report = newReport('import');
      await importExamGradeItems(pending, key, (examId) => examId, () => undefined, report, []);
      return report.counts.gradeColumns;
    };
    expect(await run()).toEqual({ newId: 1 });
    expect(await run()).toEqual({ alreadyPresent: 1 });
    const exam = (await gradeItemRepository.getAll(key)).find((i) => i.type === 'exam')!;
    await gradeItemRepository.save({ ...exam, weight: 1 }, key);
    expect(await run()).toEqual({ keptExisting: 1 });
    expect((await gradeItemRepository.getAll(key)).find((i) => i.type === 'exam')?.weight).toBe(1);
  });

  it('another account: the course arrives as a new one with everything', async () => {
    await setup('hybrid');
    await clearBrowser();
    fakeServer.reset();
    mode('hybrid');
    expect((await restore()).courses).toEqual({ created: 1 });
    expect(await course()).toMatchObject(details);
  });
});
