/** The participation log as a CSV download (issue #389): audit-logged first, every version and tombstone included (`notesCsvRows`). */
import { csvBytes } from '#lib/analytics/csvExport';
import type { GradingScheme, ParticipationNoteRecord } from '#lib/db/schema';
import { slug } from '#lib/export/zip';
import { logExportAction } from '#lib/gdpr/exportAudit';
import { downloadBlob } from '#lib/utils/download';
import { notesCsvRows } from './notes';

/** Downloads *notes* of course *courseId* as CSV named after the course (and the student, for one student's log). */
export async function exportNotesCsv(
  courseId: string,
  courseTitle: string,
  notes: readonly ParticipationNoteRecord[],
  nameOf: (studentId: string) => string,
  scheme: Pick<GradingScheme, 'scale' | 'tendencies'>,
  key: CryptoKey | null,
  studentName?: string
): Promise<void> {
  const { header, rows } = notesCsvRows(notes, nameOf, scheme);
  await logExportAction(courseId, 'CSV', key, 'Participation log export');
  const parts = [slug(courseTitle, 'course'), ...(studentName ? [slug(studentName, 'student')] : []), 'participation'];
  downloadBlob(new Blob([csvBytes(header, rows) as BlobPart], { type: 'text/csv;charset=utf-8;' }), `${parts.join('_')}.csv`);
}
