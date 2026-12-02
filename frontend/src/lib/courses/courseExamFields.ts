/** What a linked course fills into an exam's details (issue #374): the printed class from its name, subject and grade where the course has them; the exam keeps them so it prints without the course details. */

import type { CourseRecord } from '#lib/db/schema';

export interface CourseExamFields {
  course: string;
  fach?: string;
  grade?: string;
}

export function courseExamFields(course: Pick<CourseRecord, 'title' | 'subject' | 'grade'>): CourseExamFields {
  return {
    course: course.title.slice(0, 50),
    ...(course.subject ? { fach: course.subject.slice(0, 100) } : {}),
    ...(course.grade ? { grade: course.grade.slice(0, 50) } : {}),
  };
}
