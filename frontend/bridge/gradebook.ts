/** Read and write side of the gradebook tools (issue #387): courses, their students and criterion sheet uses, opened and sealed with the app's pure mappers and codecs, so the connector reads and writes exactly what the browser does in `all-server` mode. */
import { COURSE_CODEC, ENROLMENT_CODEC, GRADE_ENTRY_CODEC, GRADE_ITEM_CODEC, openRecord, ROSTER_STUDENT_CODEC, sealRecord, type RecordCodec, type SealedPayload } from '#lib/crypto/recordCodec';
import type { CourseRecord, EnrolmentRecord, GradeEntryRecord, GradeItemRecord, GradingScheme, RosterStudentRecord } from '#lib/db/schema';
import type { MaybeUndecryptable } from '#lib/db/decryptGuard';
import {
  mapApiToCourse,
  mapApiToEnrolment,
  mapApiToGradeEntry,
  mapApiToGradeItem,
  mapApiToRosterStudent,
  sealedApiWith,
  type CourseApi,
  type EnrolmentApi,
  type EntryApi,
  type ItemApi,
  type StudentApi,
} from '#lib/repositories/sealedMapping';
import { openedAgentEntry } from '#lib/db/agentWritten';
import { planRows, type PlanRow, type SheetPlan } from '#lib/gradebook/sheetPlan';
import { isActive } from '#lib/courses/enrolment';
import type { KeyRing } from './keys';
import { idPart, type ToolContext } from './tools/common';

/** Grade types a criterion sheet use can have, as in "New grade". */
export const RUBRIC_TYPES = ['presentation', 'project', 'practical', 'abfrage', 'other'] as const;

export interface Member {
  student: RosterStudentRecord;
  enrolment: EnrolmentRecord;
}

export interface CourseBook {
  course: CourseRecord;
  /** Every member, those who left included (`active` says who is in the course today). */
  members: Member[];
  items: GradeItemRecord[];
  entries: GradeEntryRecord[];
}

/** In the course today. */
export const isMember = (m: Member): boolean => isActive(m.enrolment);

export const activeIds = (book: Pick<CourseBook, 'members'>): string[] => book.members.filter(isMember).map((m) => m.student.id);

async function opened<T extends MaybeUndecryptable & SealedPayload>(rows: T[], keys: KeyRing, codec: RecordCodec<T>): Promise<T[]> {
  const k = await keys.get();
  return Promise.all(rows.map((row) => openRecord(row, k.key, codec, { fallbackKeys: k.fallbackKeys })));
}

export async function loadCourses(ctx: ToolContext, keys: KeyRing): Promise<CourseRecord[]> {
  return opened((await ctx.api.get<CourseApi[]>('/courses')).map(mapApiToCourse), keys, COURSE_CODEC);
}

/** The course's members with their opened student and enrolment rows, in class-list order. */
export async function loadMembers(ctx: ToolContext, keys: KeyRing, courseId: string): Promise<Member[]> {
  const [students, enrolments] = await Promise.all([ctx.api.get<StudentApi[]>('/roster/students'), ctx.api.get<EnrolmentApi[]>('/roster/enrolments')]);
  const own = enrolments.map(mapApiToEnrolment).filter((e) => e.courseId === courseId);
  const wanted = new Set(own.map((e) => e.studentId));
  const [openStudents, openEnrolments] = await Promise.all([
    opened(students.map(mapApiToRosterStudent).filter((s) => wanted.has(s.id)), keys, ROSTER_STUDENT_CODEC),
    opened(own, keys, ENROLMENT_CODEC),
  ]);
  const byId = new Map(openStudents.map((s) => [s.id, s]));
  const members = openEnrolments.flatMap((enrolment) => {
    const student = byId.get(enrolment.studentId);
    return student ? [{ student, enrolment }] : [];
  });
  return members.sort((a, b) => (a.enrolment.classPosition ?? 1e9) - (b.enrolment.classPosition ?? 1e9) || (a.student.studentName ?? '').localeCompare(b.student.studentName ?? ''));
}

export async function loadCourseBook(ctx: ToolContext, keys: KeyRing, courseId: string): Promise<CourseBook> {
  const query = `?course_id=${idPart(courseId)}`;
  const [courses, members, items, entries] = await Promise.all([
    loadCourses(ctx, keys),
    loadMembers(ctx, keys, courseId),
    ctx.api.get<ItemApi[]>(`/gradebook/items${query}`),
    ctx.api.get<EntryApi[]>(`/gradebook/entries${query}`),
  ]);
  const course = courses.find((c) => c.id === courseId);
  if (!course) throw new Error(`No course ${courseId}. Call courses_list.`);
  return {
    course,
    members,
    items: await opened(items.map(mapApiToGradeItem), keys, GRADE_ITEM_CODEC),
    entries: (await opened(entries.map(mapApiToGradeEntry), keys, GRADE_ENTRY_CODEC)).map(openedAgentEntry),
  };
}

export function schemeOf(course: CourseRecord): GradingScheme {
  if (course.decryptFailed) throw new Error('The course details could not be opened.');
  if (!course.gradingScheme) throw new Error('This course has no grading scheme yet. Ask the teacher to open the course\'s Grades page in Examance once and choose one.');
  return course.gradingScheme;
}

/** The columns of one sheet use (`rubricGroup`), as the app orders them. */
export function useItems(book: CourseBook, useId: string): GradeItemRecord[] {
  const items = book.items.filter((i) => i.rubricGroup === useId && i.rubric);
  if (!items.length) throw new Error(`No criterion sheet use ${useId} in this course. Call sheet_uses_list.`);
  if (items.some((i) => i.decryptFailed)) throw new Error('A column of this sheet use could not be opened.');
  return items;
}

export const planOf = (item: GradeItemRecord): SheetPlan => ({ teams: item.teams ?? [], schedule: item.schedule ?? [] });

export const useRows = (book: CourseBook, items: readonly GradeItemRecord[]): PlanRow[] => planRows(planOf(items[0]), activeIds(book));

export const entryOf = (book: Pick<CourseBook, 'entries'>, itemId: string, studentId: string): GradeEntryRecord | undefined =>
  book.entries.find((e) => e.itemId === itemId && e.studentId === studentId);

/** Stores a grade item; *expected* is the `updated_at` it was read with (412 when it changed since). */
export async function putItem(ctx: ToolContext, keys: KeyRing, item: GradeItemRecord, expected?: string): Promise<void> {
  if (item.decryptFailed) throw new Error('refusing to write an item that could not be opened');
  const k = await keys.get();
  const sealed = await sealRecord(item, k.key, GRADE_ITEM_CODEC);
  await ctx.api.put(`/gradebook/items/${idPart(item.id)}`, { ...sealedApiWith(sealed, k.keyId), course_id: item.courseId, ...(expected ? { expected_updated_at: expected } : {}) });
}

/** Stores a grade; *expected* as in `putItem`. */
export async function putEntry(ctx: ToolContext, keys: KeyRing, entry: GradeEntryRecord, expected?: string): Promise<GradeEntryRecord> {
  if (entry.decryptFailed) throw new Error('refusing to write a grade that could not be opened');
  const k = await keys.get();
  const sealed = await sealRecord(entry, k.key, GRADE_ENTRY_CODEC);
  const stored = await ctx.api.put<{ updated_at?: string }>(`/gradebook/entries/${idPart(entry.id)}`, {
    ...sealedApiWith(sealed, k.keyId),
    item_id: entry.itemId,
    student_id: entry.studentId,
    ...(expected ? { expected_updated_at: expected } : {}),
  });
  // The next write of this grade in the same call must expect the new `updated_at`, or it is refused as stale.
  return { ...entry, updatedAt: stored?.updated_at ?? entry.updatedAt };
}
