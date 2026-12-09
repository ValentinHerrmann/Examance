/** What a linked course fills into an exam's details (issue #374): the printed class from its name, subject and grade where the course has them; the exam keeps them so it prints without the course details. */

import type { CourseRecord } from '#lib/db/schema';

export interface CourseExamFields {
  course: string;
  /** Always set, possibly empty, so the new-exam default "a" never survives a course pick (#418). */
  klasse: string;
  fach?: string;
  grade?: string;
}

/** The class letter(s) of a course title: "10b" with grade "10" -> "b"; without a grade the leading digits go ("Q11 Inf" stays whole). */
export function courseKlasse(title: string, grade?: string | null): string {
  const t = title.trim();
  const g = (grade ?? '').trim();
  const rest = t.slice(g.length);
  // A grade "1" must not cut "10b" to "0b": the grade counts only when no digit follows it.
  if (g && t.toLowerCase().startsWith(g.toLowerCase()) && !/^\d/.test(rest)) return rest.trim().slice(0, 50);
  return t.replace(/^\d+/, '').trim().slice(0, 50);
}

/** The class a new exam starts with; a course link replaces only this or an empty class. */
export const DEFAULT_KLASSE = 'a';

export function courseExamFields(course: Pick<CourseRecord, 'title' | 'subject' | 'grade'>): CourseExamFields {
  return {
    course: course.title.slice(0, 50),
    klasse: courseKlasse(course.title, course.grade),
    ...(course.subject ? { fach: course.subject.slice(0, 100) } : {}),
    ...(course.grade ? { grade: course.grade.slice(0, 50) } : {}),
  };
}

/** The fields a course link writes into an existing exam: a class the teacher set stays, so a printed exam keeps its stamp (#418). */
export function courseLinkFields(course: Pick<CourseRecord, 'title' | 'subject' | 'grade'>, currentKlasse?: string | null): CourseExamFields {
  const fields = courseExamFields(course);
  const own = (currentKlasse ?? '').trim();
  return own && own !== DEFAULT_KLASSE ? { ...fields, klasse: own } : fields;
}
