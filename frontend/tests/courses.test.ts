import { describe, it, expect, vi } from 'vitest';
import type { CourseRecord, EnrolmentRecord, RosterStudentRecord, StudentRecord } from '#lib/db/schema';

vi.mock('#lib/repositories/rosterRepository', () => ({ courseRepository: {}, enrolmentRepository: {}, rosterStudentRepository: {} }));
vi.mock('#lib/repositories/studentRepository', () => ({ studentRepository: {} }));
vi.mock('#lib/students/classList', () => ({ listedStudent: vi.fn() }));
vi.mock('#lib/gdpr/rosterSubject', () => ({ eraseRosterStudent: vi.fn(async () => ({ unreadable: 0 })) }));

const { applyRollover, continueRollover, courseSectionYear, courseSpan, courseYearsText, newRolloverProgress, nextSchoolYear, nextTitle, rolloverSuccessor, schoolYearText } = await import('#lib/courses/rollover');
const { schemeFromTemplate } = await import('#lib/gradebook/schemes');
const { formerStudents } = await import('#lib/courses/retentionReminder');
const { applyExamSync, planExamSync, resetOverrides } = await import('#lib/courses/examSync');
const { asListRow, deleteStudents, isActive, newRosterStudent, runRosterAction } = await import('#lib/courses/courseRoster');
const { eraseRosterStudent } = await import('#lib/gdpr/rosterSubject');
const { courseExamFields, courseKlasse, courseLinkFields } = await import('#lib/courses/courseExamFields');
const rosterRepos = (await import('#lib/repositories/rosterRepository')) as unknown as Record<string, Record<string, unknown>>;
const examRows = (await import('#lib/repositories/studentRepository')).studentRepository as unknown as Record<string, unknown>;

const student = (id: string, extra: Partial<RosterStudentRecord> = {}): RosterStudentRecord => ({ id, studentName: `Muster, ${id}`, stickerRaw: `Muster, ${id}_${id}`, ...extra });
const enrolment = (studentId: string, extra: Partial<EnrolmentRecord> = {}): EnrolmentRecord => ({ id: `e-${studentId}`, courseId: 'c1', studentId, ...extra });
const row = (raw: string, extra: Partial<StudentRecord> = {}): StudentRecord => ({ examId: 'x', pseudonymHmac: `h:${raw}`, pseudonymVersion: 2, pseudonymRaw: raw, piiCt: new Uint8Array(0), piiIv: new Uint8Array(12), ...extra });

describe('rollover suggestions', () => {
  it('counts the title and the school year on', () => {
    expect(nextTitle('10a Mathe')).toBe('11a Mathe');
    expect(nextTitle('Q11')).toBe('Q12');
    expect(nextTitle('Wahlkurs')).toBe('Wahlkurs');
    expect(nextSchoolYear('2025/26')).toBe('2026/27');
    expect(nextSchoolYear('2099/2100')).toBe('2100/2101');
    expect(nextSchoolYear('2099/00')).toBe('2100/01');
  });

  it('counts the last number of the title on, the school year at its end (#468)', () => {
    expect(nextTitle('10a Mathe 2026')).toBe('10a Mathe 2027');
    expect(nextTitle('Mathe 10a 2025/26')).toBe('Mathe 10a 2026/27');
    expect(nextTitle('Q11 Physik 2025 - 2026')).toBe('Q11 Physik 2026 - 2027');
    expect(nextTitle('Mathe 2099/00 Gruppe')).toBe('Mathe 2100/01 Gruppe');
  });

  it('starts the school year on 1 August', () => {
    expect(schoolYearText(new Date(2026, 6, 31))).toBe('2025/26');
    expect(schoolYearText(new Date(2026, 7, 1))).toBe('2026/27');
  });
});

describe('applyRollover (#468)', () => {
  it('numbers the new course in the old class order, not in repository order', async () => {
    const saved: EnrolmentRecord[] = [];
    rosterRepos.courseRepository.save = vi.fn(async () => undefined);
    rosterRepos.enrolmentRepository.save = vi.fn(async (e: EnrolmentRecord) => {
      saved.push(e);
    });
    const members = [
      { student: student('c'), enrolment: enrolment('c', { classPosition: 3 }) },
      { student: student('a'), enrolment: enrolment('a', { classPosition: 1 }) },
      { student: student('b'), enrolment: enrolment('b', { classPosition: 2 }) },
    ];
    const course = { id: 'c1', title: '10a' } as CourseRecord;
    await applyRollover(course, members, { title: '11a', schoolYear: '', studentIds: ['c', 'b', 'a'], archiveOld: false }, null);
    expect(saved.map((e) => [e.studentId, e.classPosition])).toEqual([['a', 1], ['b', 2], ['c', 3]]);
  });

  it('resumes a failed run on the same course and enrols only the missing students', async () => {
    const saved: EnrolmentRecord[] = [];
    const courses: CourseRecord[] = [];
    let failOnce = true;
    rosterRepos.courseRepository.save = vi.fn(async (c: CourseRecord) => {
      courses.push(c);
    });
    rosterRepos.courseRepository.getById = vi.fn(async (id: string) => courses.find((c) => c.id === id));
    rosterRepos.enrolmentRepository.getAll = vi.fn(async () => saved);
    rosterRepos.enrolmentRepository.save = vi.fn(async (e: EnrolmentRecord) => {
      if (e.studentId === 'b' && failOnce) {
        failOnce = false;
        throw new Error('offline');
      }
      saved.push(e);
    });
    const members = ['a', 'b', 'c'].map((id, i) => ({ student: student(id), enrolment: enrolment(id, { classPosition: i + 1 }) }));
    const choice = { title: '11a', schoolYear: '', studentIds: ['a', 'b', 'c'], archiveOld: false };
    const progress = newRolloverProgress();
    await expect(applyRollover({ id: 'c1', title: '10a' } as CourseRecord, members, choice, null, progress)).rejects.toThrow('offline');
    const next = await applyRollover({ id: 'c1', title: '10a' } as CourseRecord, members, { ...choice, title: 'changed' }, null, progress);
    expect(new Set(courses.map((c) => c.id))).toEqual(new Set([next.id]));
    expect(rosterRepos.courseRepository.save).toHaveBeenLastCalledWith(next, null, {});
    expect(next.title).toBe('11a');
    expect(saved.map((e) => [e.courseId, e.studentId, e.classPosition])).toEqual([[next.id, 'a', 1], [next.id, 'b', 2], [next.id, 'c', 3]]);
  });
});

describe('applyRollover after a refused create', () => {
  it('keeps the form editable and retries with the changed name under the reserved id', async () => {
    // Regression: a refused create marked the course as existing, so the dialog locked name, year and students.
    const courses: CourseRecord[] = [];
    let refuse = true;
    rosterRepos.courseRepository.save = vi.fn(async (c: CourseRecord) => {
      if (refuse) {
        refuse = false;
        throw new Error('refused');
      }
      courses.push(c);
    });
    rosterRepos.courseRepository.getById = vi.fn(async (id: string) => courses.find((c) => c.id === id));
    rosterRepos.enrolmentRepository.getAll = vi.fn(async () => []);
    rosterRepos.enrolmentRepository.save = vi.fn(async () => undefined);
    const choice = { title: 'bad', schoolYear: '', studentIds: [], archiveOld: false };
    const progress = newRolloverProgress();
    await expect(applyRollover({ id: 'c1', title: '10a' } as CourseRecord, [], choice, null, progress)).rejects.toThrow('refused');
    expect(progress.stored).toBe(false);
    const reserved = progress.course?.id;
    const next = await applyRollover({ id: 'c1', title: '10a' } as CourseRecord, [], { ...choice, title: '11a' }, null, progress);
    expect(next).toMatchObject({ id: reserved, title: '11a' });
    expect(rosterRepos.courseRepository.save).toHaveBeenLastCalledWith(next, null, { isNew: true });
    expect(progress.stored).toBe(true);
  });
});

describe('continuing an earlier rollover', () => {
  it('finds the running follow-up course and enrols only the students it misses', async () => {
    const old = { id: 'c1', title: '10a' } as CourseRecord;
    const successor = { id: 'c2', title: '11a', predecessorId: 'c1' } as CourseRecord;
    expect(rolloverSuccessor([old, { ...successor, archivedAt: '2026-01-01' }], old)).toBeUndefined();
    expect(rolloverSuccessor([old, successor], old)).toBe(successor);
    const saved: EnrolmentRecord[] = [{ id: 'e', courseId: 'c2', studentId: 'a' }];
    rosterRepos.courseRepository.save = vi.fn(async () => undefined);
    rosterRepos.courseRepository.getById = vi.fn(async () => successor);
    rosterRepos.enrolmentRepository.getAll = vi.fn(async () => saved);
    rosterRepos.enrolmentRepository.save = vi.fn(async (e: EnrolmentRecord) => {
      saved.push(e);
    });
    const members = ['a', 'b'].map((id, i) => ({ student: student(id), enrolment: enrolment(id, { classPosition: i + 1 }) }));
    const next = await applyRollover(old, members, { title: 'ignored', schoolYear: '', studentIds: ['a', 'b'], archiveOld: false }, null, continueRollover(successor));
    expect(next).toBe(successor);
    expect(rosterRepos.courseRepository.save).toHaveBeenCalledWith(successor, null, {});
    expect(saved.map((e) => [e.courseId, e.studentId, e.classPosition])).toEqual([['c2', 'a', undefined], ['c2', 'b', 2]]);
  });
});

describe('newRosterStudent (#468)', () => {
  it('gives two students with one name and no LMS id different stickers', () => {
    const one = newRosterStudent({ name: 'Muster, Max', id: null, email: null, source: 'list' });
    const two = newRosterStudent({ name: 'Muster, Max', id: null, email: null, source: 'list' });
    expect(one.stickerRaw).not.toBe(two.stickerRaw);
    expect(one.stickerRaw).toMatch(/^Muster, Max_[A-Z2-9]{6}$/);
  });

  it('keeps the LMS id as the sticker id', () => {
    expect(newRosterStudent({ name: 'Muster, Max', id: '6028356', email: null, source: 'mebis' }).stickerRaw).toBe('Muster, Max_6028356');
  });
});

describe('courses over two school years (issue #408)', () => {
  const label = (k: string) => k;
  const q12: CourseRecord = { id: 'q', title: 'Q12', schoolYear: '2025/26', gradingScheme: schemeFromTemplate('bavaria_oberstufe', label) };
  const sek1: CourseRecord = { id: 's', title: '9a', schoolYear: '2025/26', gradingScheme: schemeFromTemplate('bavaria_sek1', label) };

  it('shows both school years', () => {
    expect(courseSpan(q12)).toBe(2);
    expect(courseYearsText(q12)).toBe('2025/26–2026/27');
    expect(courseYearsText(sek1)).toBe('2025/26');
    expect(courseYearsText({})).toBeUndefined();
  });

  it('lists the course under the current school year while it runs', () => {
    expect(courseSectionYear(q12, new Date(2025, 9, 1))).toBe(2025);
    expect(courseSectionYear(q12, new Date(2026, 9, 1))).toBe(2026);
    expect(courseSectionYear(q12, new Date(2028, 9, 1))).toBe(2026);
    expect(courseSectionYear(sek1, new Date(2026, 9, 1))).toBe(2025);
    expect(courseSectionYear({})).toBeNull();
    expect(courseSectionYear({ createdAt: '2025-09-15T10:00:00Z', gradingScheme: q12.gradingScheme }, new Date(2026, 9, 1))).toBe(2026);
  });
});

describe('isActive', () => {
  it('treats a leaving date still ahead as active', () => {
    expect(isActive({ leftOn: '2026-12-10' }, '2026-12-02')).toBe(true);
    expect(isActive({ leftOn: '2026-12-02' }, '2026-12-02')).toBe(false);
    expect(isActive({}, '2026-12-02')).toBe(true);
  });
});

describe('formerStudents', () => {
  const courses: CourseRecord[] = [
    { id: 'c1', title: '10a', archivedAt: '2024-07-31T10:00:00Z' },
    { id: 'c2', title: '11a', archivedAt: null },
  ];
  it('offers students whose last course ended longer ago than the reminder time', () => {
    const students = [student('old'), student('active'), student('left')];
    const enrolments = [enrolment('old'), enrolment('active'), { ...enrolment('active'), id: 'e2', courseId: 'c2' }, { ...enrolment('left'), courseId: 'c2', leftOn: '2026-01-15' }];
    expect(formerStudents(students, enrolments, courses, 24, '2026-12-02').map((s) => s.id)).toEqual(['old']);
    expect(formerStudents(students, enrolments, courses, 6, '2026-12-02').map((s) => s.id)).toEqual(['old', 'left']);
  });
});

describe('planExamSync', () => {
  const members = [
    { student: student('a', { timeExtension: { value: 25, unit: '%' as const } }), enrolment: enrolment('a', { classPosition: 1 }) },
    { student: student('b'), enrolment: enrolment('b', { classPosition: 2 }) },
    { student: student('c'), enrolment: enrolment('c', { classPosition: 3, leftOn: '2026-11-01' }) },
  ];

  it('adds missing active students, carries the time extension and lists left ones', () => {
    const rows = [row('Muster, a_a', { studentName: 'Muster, a', classPosition: 1 }), row('Muster, c_c', { studentName: 'Muster, c' })];
    const plan = planExamSync(rows, members, (r) => r.pseudonymRaw === 'Muster, c_c', '2026-12-02');
    expect(plan.add.map((m) => m.student.id)).toEqual(['b']);
    expect(plan.update).toHaveLength(1);
    expect(plan.update[0].fields).toEqual(expect.arrayContaining(['timeExtension', 'link']));
    expect(plan.update[0].next.rosterStudentId).toBe('a');
    expect(plan.left).toEqual([expect.objectContaining({ scanned: true })]);
  });

  it('matches a row imported before the link by its name', () => {
    const rows = [row('other-sticker', { studentName: 'b Muster' })];
    const plan = planExamSync(rows, members.slice(1, 2), () => false, '2026-12-02');
    expect(plan.add).toEqual([]);
    expect(plan.update[0].member.student.id).toBe('b');
  });

  it('leaves a linked, unchanged row alone', () => {
    const rows = [row('Muster, b_b', { studentName: 'Muster, b', classPosition: 2, rosterStudentId: 'b', fromList: true })];
    const plan = planExamSync(rows, members.slice(1, 2), () => false, '2026-12-02');
    expect(plan.unchanged).toBe(1);
    expect(plan.update).toEqual([]);
  });

  /** Rows as stored when the sync is applied; returns what it saved. */
  async function apply(stored: StudentRecord[], plan: ReturnType<typeof planExamSync>, reset: string[] = []): Promise<StudentRecord[]> {
    const saved: StudentRecord[] = [];
    examRows.getByExamId = vi.fn(async () => stored);
    examRows.save = vi.fn(async (r: StudentRecord) => {
      saved.push(r);
    });
    examRows.delete = vi.fn(async () => undefined);
    await applyExamSync('x', plan, { add: new Set(), reset: new Set(reset), removeLeft: new Set() }, null);
    return saved;
  }

  it('keeps exam-only changes and offers their reset', async () => {
    const rows = [row('Muster, a_a', { studentName: 'Muster, a', classPosition: 1, rosterStudentId: 'a', fromList: true, examOverrides: ['timeExtension'] })];
    const plan = planExamSync(rows, members.slice(0, 1), () => false, '2026-12-02');
    expect(plan.update).toEqual([]);
    expect(plan.kept[0].fields).toEqual(['timeExtension']);
    const [reset] = await apply(rows, plan, ['h:Muster, a_a']);
    expect(reset.timeExtension).toEqual({ value: 25, unit: '%' });
    expect(reset.examOverrides).toBeUndefined();
  });

  it('merges updates onto the row as stored now, not the copy the preview read (#465)', async () => {
    const rows = [row('Muster, a_a', { studentName: 'Muster, a', classPosition: 1 })];
    const plan = planExamSync(rows, members.slice(0, 1), () => false, '2026-12-02');
    const edited = { ...rows[0], versionId: 'v2' };
    const [saved] = await apply([edited], plan);
    expect(saved).toMatchObject({ versionId: 'v2', rosterStudentId: 'a', timeExtension: { value: 25, unit: '%' } });
    expect(await apply([], plan)).toEqual([]);
  });

  it('resets one exam-only field to the course value and keeps the others', () => {
    const r = row('Muster, a_a', { studentName: 'Muster, a', email: 'x@y', rosterStudentId: 'a', examOverrides: ['timeExtension', 'email'] });
    const next = resetOverrides(r, members[0], ['timeExtension']);
    expect(next.timeExtension).toEqual({ value: 25, unit: '%' });
    expect(next.examOverrides).toEqual(['email']);
    expect(resetOverrides(next, undefined, ['email']).examOverrides).toBeUndefined();
  });

  it('keeps the exam number when the course has none', () => {
    const r = row('Muster, b_b', { studentName: 'Muster, b', classPosition: 7, rosterStudentId: 'b', examOverrides: ['classPosition'] });
    const member = { ...members[1], enrolment: { ...members[1].enrolment, classPosition: undefined } };
    const next = resetOverrides(r, member, ['classPosition']);
    expect(next.classPosition).toBe(7);
    expect(next.examOverrides).toBeUndefined();
  });

  it('ticks missing students only at the first take-over or when they joined after the exam', () => {
    const joined = [{ ...members[1], enrolment: { ...members[1].enrolment, joinedOn: '2026-11-20' } }, { ...members[0], enrolment: { ...members[0].enrolment, joinedOn: '2026-09-01' } }];
    expect(planExamSync([], joined, () => false, '2026-12-02', '2026-10-01T08:00:00Z').addTicked).toEqual(['b', 'a']);
    const linked = [row('x', { studentName: 'Other, x', rosterStudentId: 'x' })];
    expect(planExamSync(linked, joined, () => false, '2026-12-02', '2026-10-01T08:00:00Z').addTicked).toEqual(['b']);
    expect(planExamSync(linked, joined, () => false, '2026-12-02', '2026-11-20T08:00:00Z').addTicked).toEqual(['b']);
  });
});

describe('asListRow', () => {
  it('keys a course row by the student and carries the course number', () => {
    const r = asListRow({ student: student('a'), enrolment: enrolment('a', { classPosition: 4 }) });
    expect(r.pseudonymHmac).toBe('a');
    expect(r.classPosition).toBe(4);
    expect(r.pseudonymRaw).toBe('Muster, a_a');
  });
});

describe('deleteStudents', () => {
  it('reports a done delete whose seat cleanup failed as done, with the seats left', async () => {
    const deleted: string[] = [];
    rosterRepos.rosterStudentRepository.delete = vi.fn(async (id: string) => {
      deleted.push(id);
    });
    rosterRepos.courseRepository.dropFromSeats = vi.fn(async () => { throw new Error('offline'); });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    await expect(deleteStudents([student('a'), student('b')], null)).resolves.toBe(false);
    expect(deleted).toEqual(['a', 'b']);
    rosterRepos.courseRepository.dropFromSeats = vi.fn(async () => undefined);
    await expect(deleteStudents([student('c')], null)).resolves.toBe(true);
    warn.mockRestore();
  });
});

describe('runRosterAction (#448)', () => {
  const members = [{ student: student('a'), enrolment: enrolment('a') }, { student: student('b'), enrolment: enrolment('b') }];

  it('trashes on delete and never erases', async () => {
    vi.mocked(eraseRosterStudent).mockClear();
    const trashed: string[] = [];
    rosterRepos.rosterStudentRepository.delete = vi.fn(async (id: string) => {
      trashed.push(id);
    });
    rosterRepos.courseRepository.dropFromSeats = vi.fn(async () => undefined);
    await expect(runRosterAction('delete', members, null)).resolves.toEqual({});
    expect(trashed).toEqual(['a', 'b']);
    expect(eraseRosterStudent).not.toHaveBeenCalled();
  });

  it('removes from the course without deleting or erasing', async () => {
    vi.mocked(eraseRosterStudent).mockClear();
    const removed: string[] = [];
    rosterRepos.enrolmentRepository.delete = vi.fn(async (id: string) => {
      removed.push(id);
    });
    rosterRepos.rosterStudentRepository.delete = vi.fn(async () => undefined);
    await expect(runRosterAction('remove', members, null)).resolves.toEqual({});
    expect(removed).toEqual(['e-a', 'e-b']);
    expect(rosterRepos.rosterStudentRepository.delete).not.toHaveBeenCalled();
    expect(eraseRosterStudent).not.toHaveBeenCalled();
  });

  it('erases only on erase', async () => {
    vi.mocked(eraseRosterStudent).mockClear();
    rosterRepos.rosterStudentRepository.delete = vi.fn(async () => undefined);
    await expect(runRosterAction('erase', members.slice(0, 1), null)).resolves.toEqual({});
    expect(eraseRosterStudent).toHaveBeenCalledWith('a');
    vi.mocked(eraseRosterStudent).mockResolvedValueOnce({ unreadable: 2 });
    await expect(runRosterAction('erase', members, null)).resolves.toEqual({ unreadable: 2 });
    expect(rosterRepos.rosterStudentRepository.delete).not.toHaveBeenCalled();
  });
});

describe('courseExamFields', () => {
  it('derives the class from the course title, never keeping a default (#418)', () => {
    expect(courseKlasse('10b', '10')).toBe('b');
    expect(courseKlasse('10b', null)).toBe('b');
    expect(courseKlasse('Q11 Inf')).toBe('Q11 Inf');
    expect(courseKlasse('10', '10')).toBe('');
    expect(courseKlasse('10b', '1')).toBe('b');
    expect(courseKlasse('11a', '1')).toBe('a');
    expect(courseExamFields({ title: '10b', subject: 'Informatik', grade: '10' })).toEqual({ course: '10b', klasse: 'b', fach: 'Informatik', grade: '10' });
  });

  it('keeps a class the teacher set when an existing exam is linked (#418 review)', () => {
    const course = { title: '10b', subject: 'Informatik', grade: '10' };
    expect(courseLinkFields(course, 'c').klasse).toBe('c');
    expect(courseLinkFields(course, 'a').klasse).toBe('b');
    expect(courseLinkFields(course, '').klasse).toBe('b');
    expect(courseLinkFields(course).klasse).toBe('b');
  });
});
