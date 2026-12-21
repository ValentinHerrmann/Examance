/** Grades of a course's written exams (issue #375): computed live from the exam's results and grading key, keyed by the exam rows' link to a persistent student; never copied into the gradebook. Pure. */
import type { GradeRow } from '#lib/analytics/examResults';
import { keyScale } from '#lib/analytics/gradingKey';
import type { CourseScale, GradeItemRecord, GradingKeyConfig, StudentRecord } from '#lib/db/schema';
import { labelToScale } from './scales';

export interface ExamGrade {
  /** In the course's scale. */
  value: number;
  /** The grade as the exam's key names it. */
  label: string;
  /** Some exercises are still ungraded. */
  provisional: boolean;
}

/** One of several graded exam rows linked to the same course student. */
export interface ExamGradeChoice {
  /** The exam row's pseudonym key (`studentPseudonymId`). */
  pseudonym: string;
  /** The row's name and fallback code, so the teacher can tell the papers apart. */
  name: string;
  code: string;
  grade: ExamGrade;
}

export interface ExamGrades {
  byStudent: Map<string, ExamGrade>;
  /** Students with several graded rows in the exam (re-sit, double scan): none counts until the teacher picks one (`examGradeFor`, #467). */
  conflicts: Map<string, ExamGradeChoice[]>;
  /** Graded exam rows without a course student (taken in before the course or added by hand). */
  unlinked: number;
}

/** Each linked student's exam grade in *courseScale*, a whole grade (`labelToScale`); ungraded rows and grades that are no number are skipped, and a student with several graded rows goes to `conflicts` instead. */
export function examGradeValues(rows: readonly GradeRow[], students: readonly StudentRecord[], key: GradingKeyConfig | undefined, courseScale: CourseScale): ExamGrades {
  const roster = new Map(students.map((s) => [s.pseudonymHmac, s.rosterStudentId]));
  const from = keyScale(key);
  const found = new Map<string, ExamGradeChoice[]>();
  let unlinked = 0;
  for (const row of rows) {
    if (row.state === 'ungraded') continue;
    const grade = labelToScale(String(row.grade), from, courseScale);
    if (!Number.isFinite(grade)) continue;
    const studentId = roster.get(row.studentPseudonymId);
    if (!studentId) {
      unlinked++;
      continue;
    }
    const choice = { pseudonym: row.studentPseudonymId, name: row.studentName, code: row.fallbackCode, grade: { value: grade, label: String(row.grade), provisional: row.state === 'partial' } };
    found.set(studentId, [...(found.get(studentId) ?? []), choice]);
  }
  const byStudent = new Map<string, ExamGrade>();
  const conflicts = new Map<string, ExamGradeChoice[]>();
  for (const [studentId, choices] of found) {
    if (choices.length === 1) byStudent.set(studentId, choices[0].grade);
    else conflicts.set(studentId, choices);
  }
  return { byStudent, conflicts, unlinked };
}

/** A student's grade on an exam item: the only graded row, else the row the teacher picked (`examRowPicks`); undefined while several rows wait for a pick. */
export function examGradeFor(grades: ExamGrades | undefined, item: Pick<GradeItemRecord, 'examRowPicks'>, studentId: string): ExamGrade | undefined {
  const own = grades?.byStudent.get(studentId);
  if (own) return own;
  const pick = item.examRowPicks?.[studentId];
  return pick ? grades?.conflicts.get(studentId)?.find((c) => c.pseudonym === pick)?.grade : undefined;
}

/** The conflicts of a course's exam items that still wait for the teacher's pick. */
export function openConflicts(items: readonly GradeItemRecord[], examGrades: ReadonlyMap<string, ExamGrades>): number {
  let open = 0;
  for (const item of items) {
    const grades = item.type === 'exam' && item.examId ? examGrades.get(item.examId) : undefined;
    for (const sid of grades?.conflicts.keys() ?? []) if (!examGradeFor(grades, item, sid)) open++;
  }
  return open;
}
