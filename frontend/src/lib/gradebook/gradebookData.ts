/** Loading and writing one course's gradebook (issue #375, docs/dev/gradebook.md): stored items, grades, the course's exams as generated items with their live grades, and the writes the gradebook page makes. */
import type { CourseRecord, ExamRecord, GradeEntryRecord, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import { loadRoster, membersOf, type CourseMember, type RosterData } from '#lib/courses/courseRoster';
import { loadResults } from '#lib/export/examExport';
import { loadExamCompileContext } from '#lib/grading/omrTemplatePrep';
import { examRepository } from '#lib/repositories/examRepository';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { courseRepository } from '#lib/repositories/rosterRepository';
import { newTrashGroup } from '#lib/trash/group';
import { examGradeValues, type ExamGrades } from './examGrades';
import { examItemId, finalItemId } from './itemIds';
import { entryValue } from './scales';
import type { ValueOf } from './averages';

export interface GradebookData {
  course: CourseRecord;
  roster: RosterData;
  members: CourseMember[];
  /** Stored items plus one generated item per linked exam (stored once its settings change). */
  items: GradeItemRecord[];
  /** Ids of items that exist in storage; the others are generated. */
  stored: ReadonlySet<string>;
  entries: GradeEntryRecord[];
  exams: ExamRecord[];
}

/** "20.05.2026" (the printed date) as ISO; null when it is no such date. */
export function isoFromDatum(datum: string | undefined): string | null {
  const m = /(\d{1,2})\.(\d{1,2})\.(\d{4})/.exec(datum ?? '');
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : null;
}

/** The item of a linked exam: its stored settings, else defaults; title and date always come from the exam. */
async function examItem(courseId: string, exam: ExamRecord, stored: Map<string, GradeItemRecord>): Promise<GradeItemRecord> {
  const id = await examItemId(courseId, exam.id);
  const own = stored.get(id);
  return {
    ...(own ?? { id, courseId }),
    type: 'exam',
    examId: exam.id,
    title: exam.title,
    date: own?.date ?? isoFromDatum(exam.datum) ?? exam.createdAt?.slice(0, 10),
  };
}

/** Everything the gradebook page shows except the exam grades (`loadExamGrades`). */
export async function loadGradebook(courseId: string, key: CryptoKey | null): Promise<GradebookData | null> {
  const [roster, allExams, storedItems, entries] = await Promise.all([
    loadRoster(key),
    examRepository.getAll(key),
    gradeItemRepository.getByCourse(courseId, key),
    gradeEntryRepository.getByCourse(courseId, key),
  ]);
  const course = roster.courses.find((c) => c.id === courseId);
  if (!course) return null;
  const exams = allExams.filter((e) => e.courseId === courseId);
  const byId = new Map(storedItems.map((i) => [i.id, i]));
  const examItems = await Promise.all(exams.map((exam) => examItem(courseId, exam, byId)));
  const generated = new Set(examItems.map((i) => i.id));
  // An exam item whose exam left the course stays stored but out of sight.
  const rest = storedItems.filter((i) => !generated.has(i.id) && i.type !== 'exam');
  return { course, roster, members: membersOf(courseId, roster), items: [...examItems, ...rest], stored: new Set(byId.keys()), entries, exams };
}

/** The live grades of each exam in the course's scale; an exam that fails to load is reported by id, the rest still show. */
export async function loadExamGrades(exams: readonly ExamRecord[], scheme: GradingScheme, key: CryptoKey | null): Promise<{ grades: Map<string, ExamGrades>; failed: string[] }> {
  const grades = new Map<string, ExamGrades>();
  const failed: string[] = [];
  await Promise.all(
    exams.map(async (exam) => {
      try {
        const ctx = await loadExamCompileContext(exam.id, key);
        if (!ctx) throw new Error('exam not found');
        const results = await loadResults({ ...ctx, key });
        grades.set(exam.id, examGradeValues(results.rows, results.students, ctx.exam.gradingKey, scheme.scale));
      } catch {
        failed.push(exam.id);
      }
    })
  );
  return { grades, failed };
}

/** Each student's value on each item in the course's scale: stored grades through the scale, exam items from the exam's live grades (provisional ones do not count). */
export function valueLookup(data: Pick<GradebookData, 'items' | 'entries'>, scheme: GradingScheme, examGrades: ReadonlyMap<string, ExamGrades>): ValueOf {
  const items = new Map(data.items.map((i) => [i.id, i]));
  const values = new Map<string, number | null>();
  for (const entry of data.entries) {
    const item = items.get(entry.itemId);
    if (item && item.type !== 'exam') values.set(`${entry.itemId}|${entry.studentId}`, entryValue(entry, item, scheme));
  }
  return (itemId, studentId) => {
    const item = items.get(itemId);
    if (item?.type === 'exam' && item.examId) {
      const grade = examGrades.get(item.examId)?.byStudent.get(studentId);
      return grade && !grade.provisional ? grade.value : null;
    }
    return values.get(`${itemId}|${studentId}`) ?? null;
  };
}

/** Saves the course's scheme onto its stored details (a course save replaces the whole sealed record). */
export async function saveScheme(course: CourseRecord, scheme: GradingScheme, key: CryptoKey | null): Promise<CourseRecord> {
  const next = { ...course, gradingScheme: scheme };
  await courseRepository.save(next, key);
  return next;
}

/** The final-grade item of a term, generated until its first grade. */
export async function finalItem(courseId: string, termId: string, name: string, items: readonly GradeItemRecord[]): Promise<GradeItemRecord> {
  const id = await finalItemId(courseId, termId);
  return items.find((i) => i.id === id) ?? { id, courseId, type: 'final', termId, title: name };
}

/** Writes a grade (and its item first while it is only generated); an empty mark deletes the stored grade. Returns the grade as stored, or null when removed. */
export async function saveMark(
  item: GradeItemRecord,
  stored: ReadonlySet<string>,
  studentId: string,
  mark: Pick<GradeEntryRecord, 'value' | 'symbol' | 'note'>,
  current: GradeEntryRecord | undefined,
  key: CryptoKey | null
): Promise<GradeEntryRecord | null> {
  const empty = mark.value === undefined && !mark.symbol && !mark.note;
  if (empty) {
    if (current) await gradeEntryRepository.delete(current.id, { group: newTrashGroup() });
    return null;
  }
  if (!stored.has(item.id)) await gradeItemRepository.save(item, key);
  const entry: GradeEntryRecord = { ...(current ?? { id: crypto.randomUUID(), itemId: item.id, studentId }), value: mark.value, symbol: mark.symbol, note: mark.note, fromTeam: undefined };
  await gradeEntryRepository.save(entry, key);
  return entry;
}
