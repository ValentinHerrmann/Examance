/** Which exam version a scanned booklet is (issues #339, #348, docs/dev/exam_versions.md): its first page code decides; pure, so ingest and tests share it. */
import type { ExamRecord } from "#lib/db/schema";
import { BASE_LABEL, findVersion, hasSeveralVersions, versionsOf } from "#lib/exam/versions";
import type { IngestWarning } from "./ingestTypes";

export type VersionedExam = Pick<ExamRecord, "id" | "versions">;

/** The label a page code names: absent means version A. */
export const codeVersionLabel = (version: string | undefined): string => version ?? BASE_LABEL;

/** Whether two page-code labels name different versions of *exam*; never without an exam or with a single version. */
export function versionsDiffer(exam: VersionedExam | undefined, a: string, b: string): boolean {
  if (!exam || !hasSeveralVersions(exam)) return false;
  return findVersion(exam, a).id !== findVersion(exam, b).id;
}

/** The version id a booklet's page codes name; undefined (the default version) while the exam has one version or no code was read. */
export function bookletVersionId(exam: VersionedExam | undefined, label: string | undefined): string | undefined {
  if (!exam || label === undefined || !hasSeveralVersions(exam)) return undefined;
  return findVersion(exam, label).id;
}

/** The warning when the scan names another version than the student's planned one; the scan wins. Null without a valid planned version. */
export function versionMismatch(exam: VersionedExam | undefined, planned: string | null | undefined, scanned: string | undefined, student: string): IngestWarning | null {
  if (!exam || !planned || !scanned || planned === scanned) return null;
  const all = versionsOf(exam);
  const plannedVersion = all.find((v) => v.id === planned);
  if (!plannedVersion) return null;
  return { kind: "versionMismatch", student, scanned: findVersion(exam, scanned).label, planned: plannedVersion.label };
}
