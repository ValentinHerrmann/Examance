/** Grades of a course's written exams (issue #375): computed live from the exam's results and grading key, keyed by the exam rows' link to a persistent student; never copied into the gradebook. Pure. */
import type { GradeRow } from '#lib/analytics/examResults';
import type { CourseScale, GradingKeyConfig, StudentRecord } from '#lib/db/schema';
import { convert } from './scales';

export interface ExamGrade {
  /** In the course's scale. */
  value: number;
  /** The grade as the exam's key names it. */
  label: string;
  /** Some exercises are still ungraded. */
  provisional: boolean;
}

export interface ExamGrades {
  byStudent: Map<string, ExamGrade>;
  /** Graded exam rows without a course student (taken in before the course or added by hand). */
  unlinked: number;
}

/** A grade label's leading number; a custom key may write "1,5" (tendencies like "2+" keep their digit). */
const labelNumber = (label: string): number => Number.parseFloat(label.trim().replace(',', '.'));

/** The scale an exam key grades in: points when any grade is a number above 6. */
export function keyScale(key: GradingKeyConfig | undefined): CourseScale {
  return (key?.cutoffs ?? []).some((c) => labelNumber(c.grade) > 6) ? 'points15' : 'grades';
}

/** Each linked student's exam grade in *courseScale*; ungraded rows and grades that are no number are skipped. */
export function examGradeValues(rows: readonly GradeRow[], students: readonly StudentRecord[], key: GradingKeyConfig | undefined, courseScale: CourseScale): ExamGrades {
  const roster = new Map(students.map((s) => [s.pseudonymHmac, s.rosterStudentId]));
  const from = keyScale(key);
  const byStudent = new Map<string, ExamGrade>();
  let unlinked = 0;
  for (const row of rows) {
    if (row.state === 'ungraded') continue;
    const grade = labelNumber(String(row.grade));
    if (!Number.isFinite(grade)) continue;
    const studentId = roster.get(row.studentPseudonymId);
    if (!studentId) {
      unlinked++;
      continue;
    }
    byStudent.set(studentId, { value: convert(grade, from, courseScale), label: String(row.grade), provisional: row.state === 'partial' });
  }
  return { byStudent, unlinked };
}
