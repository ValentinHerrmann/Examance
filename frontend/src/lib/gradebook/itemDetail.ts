import type { GradeItemRecord } from '#lib/db/schema';
import { collectedHref, courseParticipationHref, examHref, sheetUseHref } from '#lib/utils/links';

/** Where a grade column's details live: its own page, or `info` for plain grades that are edited only in the table. */
export type GradeItemDetail = { kind: 'page'; href: string; label: 'openPage' | 'openExam' | 'openParticipation' | 'openCollected' } | { kind: 'info' };

/** The one place that decides what a column header's title opens (criterion sheet, collected grade, participation, exam, else plain). */
export function gradeItemDetail(item: Pick<GradeItemRecord, 'id' | 'type' | 'rubric' | 'rubricGroup' | 'examId'>, courseId: string): GradeItemDetail {
  if (item.rubric) return { kind: 'page', href: sheetUseHref(courseId, item.rubricGroup ?? item.id), label: 'openPage' };
  if (item.type === 'collected') return { kind: 'page', href: collectedHref(courseId, item.id), label: 'openCollected' };
  if (item.type === 'exam' && item.examId) return { kind: 'page', href: examHref(item.examId), label: 'openExam' };
  if (item.type === 'oral') return { kind: 'page', href: courseParticipationHref(courseId, { item: item.id }), label: 'openParticipation' };
  return { kind: 'info' };
}
