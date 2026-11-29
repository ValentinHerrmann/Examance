/** Exam versions (issues #339, #348, docs/dev/exam_versions.md): A–D groups against copying and retakes N, N2… inside one exam. Every version has its own exercises, MC groups and page breaks; header, layout, grading key, students and results stay on the exam. The one place that picks, labels, binds and compares versions. */

import type { ExamRecord, ExamVersion, ExamVersionKind, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import type { ExamItemRef } from '#lib/grading/omrTemplatePrep';
import { variantPoints } from '#lib/exercise-library/groupExercises';
import { remapPageBreaks } from '#lib/exam/pageBreaks';

export const GROUP_LABELS = ['A', 'B', 'C', 'D'] as const;
export const RETAKE_LABELS = ['N', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'N8', 'N9'] as const;
/** The version whose page codes and OMR template keep the pre-version form, so older prints stay readable. */
export const BASE_LABEL = 'A';

type WithVersions = Pick<ExamRecord, 'id' | 'versions'> & { pageBreaks?: string[] | null };

/** The exam's versions in print order; an exam without any (an old local copy) reads as one version A. */
export function versionsOf(exam: WithVersions): ExamVersion[] {
  if (exam.versions && exam.versions.length > 0) {
    return [...exam.versions].sort((a, b) => a.orderIndex - b.orderIndex || a.label.localeCompare(b.label));
  }
  return [{ id: exam.id, kind: 'group', label: BASE_LABEL, orderIndex: 0, pageBreaks: exam.pageBreaks ?? null }];
}

/** The version older clients and unassigned records belong to: the first in print order. */
export function defaultVersion(exam: WithVersions): ExamVersion {
  return versionsOf(exam)[0];
}

export function hasSeveralVersions(exam: WithVersions): boolean {
  return versionsOf(exam).length >= 2;
}

/** The version with this id or label, else the default one. */
export function findVersion(exam: WithVersions, idOrLabel: string | null | undefined): ExamVersion {
  const all = versionsOf(exam);
  return all.find((v) => v.id === idOrLabel) ?? all.find((v) => v.label === idOrLabel) ?? all[0];
}

/** The version id a link, group, submission or student belongs to; missing means the default version. */
export function versionIdOf(record: { versionId?: string | null }, exam: WithVersions): string {
  const id = record.versionId;
  return id && versionsOf(exam).some((v) => v.id === id) ? id : defaultVersion(exam).id;
}

/** The label printed in the title line ("… – B"); null while the exam has a single version, so its print stays as it was. */
export function printedVersionLabel(exam: WithVersions, version: ExamVersion): string | null {
  return hasSeveralVersions(exam) ? version.label : null;
}

/** The label carried in the page codes: none for A, so prints from before versions keep their codes. */
export function pageCodeLabel(version: Pick<ExamVersion, 'label'> | null | undefined): string | null {
  return version && version.label !== BASE_LABEL ? version.label : null;
}

/** A copy of *exam* printed as one version: its page breaks, date and label. Never save the result. */
export function bindVersion(exam: ExamRecord, versionId?: string | null): ExamRecord {
  const version = findVersion(exam, versionId);
  return {
    ...exam,
    boundVersionId: version.id,
    versionLabel: printedVersionLabel(exam, version),
    versionDatum: version.datum || null,
    pageBreaks: version.pageBreaks ?? null,
  };
}

/** The version a bound exam is printed as (the default for an unbound one). */
export function boundVersion(exam: ExamRecord): ExamVersion {
  return findVersion(exam, exam.boundVersionId);
}

/** The compile cache id of a bound exam: the exam id for A, so its cached PDFs stay valid; `invalidateOwner('exam', id)` still drops every version. */
export function examCacheId(exam: ExamRecord): string {
  const label = pageCodeLabel(boundVersion(exam));
  return label ? `${exam.id}:${label}` : exam.id;
}

/** The OMR template key of a version: the exam id for A, so templates captured before versions stay valid. */
export function omrTemplateKey(examId: string, version: Pick<ExamVersion, 'label'> | null | undefined): string {
  const label = pageCodeLabel(version);
  return label ? `${examId}:${label}` : examId;
}

/** The exercises linked to one version, in exam order. */
export function exercisesOfVersion<T extends Pick<ExerciseRecord, 'versionId'>>(exercises: T[], exam: WithVersions, versionId?: string | null): T[] {
  const wanted = findVersion(exam, versionId).id;
  return exercises.filter((ex) => versionIdOf(ex, exam) === wanted);
}

/** The MC groups of one version. */
export function mcGroupsOfVersion(groups: McGroup[], exam: WithVersions, versionId?: string | null): McGroup[] {
  const wanted = findVersion(exam, versionId).id;
  return groups.filter((g) => versionIdOf(g, exam) === wanted);
}

/** Each exercise once, whichever versions link it: for per-exercise statistics and lookups by id. */
export function uniqueExercises<T extends { id: string }>(exercises: T[]): T[] {
  const seen = new Set<string>();
  return exercises.filter((ex) => !seen.has(ex.id) && seen.add(ex.id));
}

/** The exercises a submission was graded on: those of the version its page codes named. */
export function exercisesForSubmission<T extends Pick<ExerciseRecord, 'versionId'>>(exercises: T[], exam: WithVersions, submission: { versionId?: string | null }): T[] {
  return exercisesOfVersion(exercises, exam, submission.versionId);
}

function nextLabel(taken: ExamVersion[], labels: readonly string[]): string | null {
  const used = new Set(taken.map((v) => v.label));
  return labels.find((l) => !used.has(l)) ?? null;
}

/** The next free group label (A–D), or null at four groups. */
export function nextGroupLabel(exam: WithVersions): string | null {
  return nextLabel(versionsOf(exam), GROUP_LABELS);
}

/** The next free retake label (N, N2…N9), or null at nine retakes; a label is never reused while its version exists. */
export function nextRetakeLabel(exam: WithVersions): string | null {
  return nextLabel(versionsOf(exam), RETAKE_LABELS);
}

/** A new version after the existing ones, or null when its kind is full. */
export function newVersion(exam: WithVersions, kind: ExamVersionKind, datum?: string | null): ExamVersion | null {
  const label = kind === 'group' ? nextGroupLabel(exam) : nextRetakeLabel(exam);
  if (!label) return null;
  const all = versionsOf(exam);
  const orderIndex = all.reduce((max, v) => Math.max(max, v.orderIndex), -1) + 1;
  return { id: crypto.randomUUID(), kind, label, orderIndex, datum: datum || null, pageBreaks: null };
}

/** What one version prints: its item order, exercises and MC groups. */
export interface VersionContent {
  items: ExamItemRef[];
  exercises: ExerciseRecord[];
  mcGroups: McGroup[];
}

/** Per position: the points and, for an MC block, the points of each member. */
export interface PositionShape {
  points: number;
  members?: number[];
}

function pointsOf(id: string, exercises: ExerciseRecord[]): number {
  const ex = exercises.find((e) => e.id === id);
  return ex ? variantPoints(ex) : 0;
}

/** The structure a version prints, position by position. */
export function versionShape(content: VersionContent): PositionShape[] {
  return content.items.map((item) => {
    if (item.type === 'exercise') return { points: pointsOf(item.id, content.exercises) };
    const group = content.mcGroups.find((g) => g.id === item.id);
    const members = (group?.memberIds ?? []).map((id) => pointsOf(id, content.exercises));
    return { points: members.reduce((a, b) => a + b, 0), members };
  });
}

export type StructureIssue =
  | { kind: 'count'; base: number; other: number }
  | { kind: 'points'; position: number; base: number; other: number }
  | { kind: 'mc'; position: number };

/** Where a version differs from the base version: number of positions, points per position, MC block shape. A warning only; nothing is blocked. */
export function structureIssues(base: PositionShape[], other: PositionShape[]): StructureIssue[] {
  const issues: StructureIssue[] = [];
  if (base.length !== other.length) issues.push({ kind: 'count', base: base.length, other: other.length });
  const n = Math.min(base.length, other.length);
  for (let i = 0; i < n; i++) {
    const a = base[i];
    const b = other[i];
    if (Math.abs(a.points - b.points) > 1e-9) issues.push({ kind: 'points', position: i + 1, base: a.points, other: b.points });
    else if (JSON.stringify(a.members ?? null) !== JSON.stringify(b.members ?? null)) issues.push({ kind: 'mc', position: i + 1 });
  }
  return issues;
}

/** For each exercise of the source version, an unused current variant of the same library group with equal points; exercises without one map to themselves. */
export function pickAlternateVariants(sourceIds: string[], library: ExerciseRecord[], usedIds: Iterable<string>): Map<string, string> {
  const used = new Set(usedIds);
  const result = new Map<string, string>();
  for (const id of sourceIds) {
    const source = library.find((ex) => ex.id === id);
    const groupId = source?.exerciseGroupId;
    const points = source ? variantPoints(source) : 0;
    const alternate = groupId
      ? library.find((ex) => ex.exerciseGroupId === groupId && ex.isCurrent !== false && !used.has(ex.id) && ex.id !== id && Math.abs(variantPoints(ex) - points) < 1e-9)
      : undefined;
    const chosen = alternate?.id ?? id;
    used.add(chosen);
    result.set(id, chosen);
  }
  return result;
}

/** The versions after an import: fresh ids from *versionIds* (a copy must not reuse another exam's version ids) and page breaks following the exercise and MC group ids of *breakMaps*. */
export function remapVersions(
  versions: ExamVersion[] | undefined,
  versionIds: ReadonlyMap<string, string>,
  ...breakMaps: ReadonlyMap<string, string>[]
): ExamVersion[] | undefined {
  return versions?.map((v) => ({ ...v, id: versionIds.get(v.id) ?? v.id, pageBreaks: remapPageBreaks(v.pageBreaks, ...breakMaps) ?? null }));
}

/** A summary of the versions for comparing two copies of an exam: labels, dates and break counts. */
export function versionsSummary(exam: WithVersions): string {
  return versionsOf(exam)
    .map((v) => {
      const date = v.datum ? ' ' + v.datum : '';
      const breaks = v.pageBreaks?.length ? ' ·' + v.pageBreaks.length : '';
      return v.label + date + breaks;
    })
    .join(', ');
}
