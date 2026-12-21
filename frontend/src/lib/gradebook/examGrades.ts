/** Grades of a course's written exams (issue #375): computed live from the exam's results and grading key, keyed by the exam rows' link to a persistent student; never copied into the gradebook. Pure. */
import type { GradeRow } from '#lib/analytics/examResults';
import { keyScale } from '#lib/analytics/gradingKey';
import type { CourseScale, GradingKeyConfig, StudentRecord } from '#lib/db/schema';
import { labelToScale } from './scales';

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

/** Each linked student's exam grade in *courseScale*, a whole grade (`labelToScale`); ungraded rows and grades that are no number are skipped. */
export function examGradeValues(rows: readonly GradeRow[], students: readonly StudentRecord[], key: GradingKeyConfig | undefined, courseScale: CourseScale): ExamGrades {
  const roster = new Map(students.map((s) => [s.pseudonymHmac, s.rosterStudentId]));
  const from = keyScale(key);
  const byStudent = new Map<string, ExamGrade>();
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
    byStudent.set(studentId, { value: grade, label: String(row.grade), provisional: row.state === 'partial' });
  }
  return { byStudent, unlinked };
}
