import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnrolmentRecord, RosterStudentRecord } from '#lib/db/schema';
import type { Contact } from '#lib/lms/contacts';

const store = vi.hoisted(() => ({ students: new Map<string, unknown>(), enrolments: new Map<string, unknown>(), writes: 0, failAt: 0 }));
const save = (table: 'students' | 'enrolments') => async (row: { id: string }) => {
  if (++store.writes === store.failAt) throw new Error('refused');
  store[table].set(row.id, row);
};
vi.mock('#lib/repositories/rosterRepository', () => ({ courseRepository: {}, rosterStudentRepository: { save: save('students') }, enrolmentRepository: { save: save('enrolments') } }));
vi.mock('#lib/repositories/studentRepository', () => ({ studentRepository: {} }));
vi.mock('#lib/gdpr/rosterSubject', () => ({ eraseRosterStudent: vi.fn() }));

const { applyCourseImport, asListRow, importMismatches, membersOf, newImportProgress, planCourseImport, restartProgress } = await import('#lib/courses/courseRoster');
const { planImport, resolveImport } = await import('#lib/students/classList');

const row = (name: string, extra: Partial<Contact> = {}): Contact => ({ name, id: null, email: null, source: 'list', ...extra });
const members = () => membersOf('c1', { students: [...store.students.values()] as RosterStudentRecord[], enrolments: [...store.enrolments.values()] as EnrolmentRecord[] });
const rows = () => members().map(asListRow);
const names = () => members().sort((a, b) => a.enrolment.classPosition! - b.enrolment.classPosition!).map((m) => m.student.studentName);
const failOn = (write: number) => Object.assign(store, { writes: 0, failAt: write });

/** Imports *contacts*, failing at write *failAt*, then applies the rest; *reloaded* false keeps the members from before the failure. */
async function importTwice(contacts: Contact[], failAt: number, { reloaded = true, picks = [] as (string | null)[] } = {}) {
  const before = members();
  const progress = newImportProgress();
  const plan = planImport(rows(), contacts);
  plan.ambiguous.forEach(({ contact }, i) => progress.picks.set(contact, picks[i]));
  failOn(failAt);
  await expect(applyCourseImport('c1', resolveImport(plan, picks), before, null, progress)).rejects.toThrow('refused');
  const saved = progress.added.size + progress.updated.size;
  const now = reloaded ? members() : before;
  const rest = planCourseImport(contacts, now.map(asListRow), progress);
  failOn(0);
  await applyCourseImport('c1', rest, now, null, progress);
  return { saved, rest, progress };
}

beforeEach(() => {
  store.students.clear();
  store.enrolments.clear();
  failOn(0);
});

describe('a class-list import repeated after a partial failure', () => {
  const list = [row('Berg, Anna'), row('Muster, Max'), row('Zett, Zoe')];

  // Every new student is two writes: the person, then the enrolment.
  it.each([1, 2, 3, 4, 5, 6])('creates nobody twice when write %i fails', async (failAt) => {
    const { saved, rest, progress } = await importTwice(list, failAt);
    expect(saved).toBe(Math.floor((failAt - 1) / 2));
    expect(rest.add).toHaveLength(3 - saved);
    expect(names()).toEqual(['Berg, Anna', 'Muster, Max', 'Zett, Zoe']);
    expect(store.students.size).toBe(3);
    expect(progress.added.size).toBe(3);
    expect(members().map((m) => m.enrolment.classPosition).sort((a, b) => (a ?? 0) - (b ?? 0))).toEqual([1, 2, 3]);
  });

  it('creates nobody twice when the members could not be reloaded either', async () => {
    await importTwice(list, 4, { reloaded: false });
    expect(names()).toEqual(['Berg, Anna', 'Muster, Max', 'Zett, Zoe']);
    expect(store.students.size).toBe(3);
    expect(store.enrolments.size).toBe(3);
  });

  it('keeps two new students of one name apart without asking who is who', async () => {
    const { rest } = await importTwice([row('Muster, Max', { email: 'a@x.de' }), row('Muster, Max', { email: 'b@x.de' })], 3);
    expect(rest.ambiguous).toEqual([]);
    expect(members().map((m) => m.student.email ?? '').sort((a, b) => a.localeCompare(b))).toEqual(['a@x.de', 'b@x.de']);
  });

  it('keeps the picks for same-name rows', async () => {
    await applyCourseImport('c1', planImport([], [row('Muster, Max'), row('Muster, Max')]), [], null);
    const [one, two] = members();
    const contacts = [row('Muster, Max', { email: 'b@x.de' }), row('Muster, Max', { email: 'a@x.de' }), row('Zett, Zoe')];
    const { saved, rest } = await importTwice(contacts, 2, { picks: [two.student.id, one.student.id] });
    expect(saved).toBe(1);
    expect(rest.ambiguous).toEqual([]);
    expect(members().find((m) => m.student.id === two.student.id)?.student.email).toBe('b@x.de');
    expect(members().find((m) => m.student.id === one.student.id)?.student.email).toBe('a@x.de');
    expect(store.students.size).toBe(3);
  });

  it('takes up a student saved without a course entry when the list is read again', async () => {
    const progress = newImportProgress();
    failOn(2);
    await expect(applyCourseImport('c1', planCourseImport(list, [], progress), [], null, progress)).rejects.toThrow('refused');
    failOn(0);
    const again = list.map((c) => ({ ...c }));
    const next = restartProgress(progress, again);
    await applyCourseImport('c1', planCourseImport(again, rows(), next), members(), null, next);
    expect(store.students.size).toBe(3);
    expect(names()).toEqual(['Berg, Anna', 'Muster, Max', 'Zett, Zoe']);
  });

  it('does not turn the second row of one id into a new student', async () => {
    const twice = row('Berg, Anna', { id: '4711', source: 'mebis' });
    await importTwice([twice, { ...twice }, row('Zett, Zoe', { source: 'mebis' })], 3);
    expect(names()).toEqual(['Berg, Anna', 'Zett, Zoe']);
  });
});

describe('importMismatches', () => {
  it('counts same-name students as missing only once their row is decided', async () => {
    const both = [row('Muster, Max'), row('Muster, Max')];
    await applyCourseImport('c1', planImport([], both), [], null);
    const [one, two] = members();
    const plan = planImport(rows(), [row('Muster, Max')]);
    expect(importMismatches(plan, members(), [''])).toEqual({ missing: [], left: [] });
    expect(importMismatches(plan, members(), [one.student.id]).missing).toEqual([two]);
    expect(importMismatches(plan, members(), ['new']).missing).toHaveLength(2);
  });
});
