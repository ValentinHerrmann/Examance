/** Printing an exam with several versions (issues #339, #348): which version each student writes, the order of personalised copies, and the unbound exam a print-step save needs. */

import type { ExamRecord, ExamVersion } from '#lib/db/schema';
import type { CopiesOrder } from '#lib/exam/examChecks';
import type { CopyVersion } from '#lib/qr/examCopies';
import type { StickerEntry } from '#lib/qr/stickerSheet';
import { defaultVersion, findVersion, hasSeveralVersions, pageCodeLabel, versionsOf } from '#lib/exam/versions';

type WithVersions = Pick<ExamRecord, 'id' | 'versions'>;

/** The exam as stored, without the version a context bound it to (`bindVersion`): the only form that may be saved. */
export function unbindVersion(exam: ExamRecord): ExamRecord {
  const { boundVersionId: _id, versionLabel: _label, versionDatum: _datum, ...rest } = exam;
  return { ...rest, pageBreaks: exam.versions?.length ? undefined : exam.pageBreaks };
}

/** Labels of the students who have no planned version (none set, or one that no longer exists); empty while the exam has a single version. Personalised copies need every student assigned. */
export function unplannedStudents(entries: readonly StickerEntry[], exam: WithVersions): string[] {
  if (!hasSeveralVersions(exam)) return [];
  const known = new Set(versionsOf(exam).map((v) => v.id));
  return entries.filter((e) => !e.versionId || !known.has(e.versionId)).map((e) => e.label);
}

/** The version a student's copy is printed as: id for the sheet, label for the page codes (none for A). */
export function copyVersionOf(exam: WithVersions): (entry: StickerEntry) => CopyVersion {
  return (entry) => {
    const version = findVersion(exam, entry.versionId);
    return { id: version.id, label: pageCodeLabel(version) };
  };
}

/** The PDFs personalised copies are made as: one run in roster order, or one run per version holding students (in version order). */
export function copyRuns(entries: readonly StickerEntry[], exam: WithVersions, order: CopiesOrder): { version: ExamVersion | null; entries: StickerEntry[] }[] {
  if (order === 'roster' || !hasSeveralVersions(exam)) return [{ version: null, entries: [...entries] }];
  const versionOf = copyVersionOf(exam);
  return versionsOf(exam)
    .map((version) => ({ version, entries: entries.filter((e) => versionOf(e).id === version.id) }))
    .filter((run) => run.entries.length > 0);
}

/** The versions whose sheets a set of students needs, in version order. */
export function versionsInUse(entries: readonly StickerEntry[], exam: WithVersions): ExamVersion[] {
  const versionOf = copyVersionOf(exam);
  const used = new Set(entries.map((e) => versionOf(e).id));
  return versionsOf(exam).filter((v) => used.has(v.id));
}

/** The exam sheet of a single-version print: the caller's own loader, else the version plan's for its one version; null when neither is given. */
export function singleSheetLoader(loadExamPdf: (() => Promise<Uint8Array>) | undefined, versionPlan: { exam: WithVersions; loadPdf: (versionId: string) => Promise<Uint8Array> } | undefined): (() => Promise<Uint8Array>) | null {
  if (loadExamPdf) return loadExamPdf;
  if (versionPlan) return () => versionPlan.loadPdf(defaultVersion(versionPlan.exam).id);
  return null;
}
