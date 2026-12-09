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
  if (g && t.toLowerCase().startsWith(g.toLowerCase())) return t.slice(g.length).trim().slice(0, 50);
  return t.replace(/^\d+/, '').trim().slice(0, 50);
}

export function courseExamFields(course: Pick<CourseRecord, 'title' | 'subject' | 'grade'>): CourseExamFields {
  return {
    course: course.title.slice(0, 50),
    klasse: courseKlasse(course.title, course.grade),
    ...(course.subject ? { fach: course.subject.slice(0, 100) } : {}),
    ...(course.grade ? { grade: course.grade.slice(0, 50) } : {}),
  };
}
