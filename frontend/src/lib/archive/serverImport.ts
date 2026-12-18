/** Creates an imported .bgproj archive's contents on the server by POSTing everything, never `examRepository.save()`: it PATCHes when a record has an id and the backend answers 401 (not 404) for another account's exam, so its create-fallback never fires. A taken archived id (409) is retried once under a fresh UUID kept in `idMap`; foreign exercises are copied (#65). */

import { rememberServerVersion } from '#lib/services/pseudonymRekey';
import { errorStatus, errorText } from '#lib/utils/errorText';
import { defaultRetentionUntil } from '#lib/exam/retention';
import { retentionWindow } from '#lib/stores/capabilities';
import { today } from '#lib/courses/enrolment';
import { stepChecksField } from '#lib/exam/examChecks';
import { examRepository } from '#lib/repositories/examRepository';
import { get } from 'svelte/store';
import { api } from '#lib/api/client';
import { isTransientError } from '#lib/services/offlineQueue';
import { sessionStore } from '#lib/stores/session';
import { mapExamRecordToApi, versionsToApi } from '#lib/exam/examMapping';
import { mapExerciseRecordToApi } from '#lib/exercise-library/exerciseMapping';
import type { ExamExerciseRecord, ExamMcGroupRecord, ExamRecord, ExerciseRecord, ExerciseResourceRecord } from '#lib/db/schema';
import { remapPageBreaks } from '#lib/exam/pageBreaks';
import { remapVersions } from '#lib/exam/versions';
import { addMissing, bump, type ArchiveReport } from './report';

export interface ServerImportResult {
  /** Archived id → id actually created on the server. Only differing ids are listed. */
  idMap: Map<string, string>;
  /** Archived MC group id → the fresh id it was created under. */
  mcGroupIdMap: Map<string, string>;
  /** Archived exam version id → the fresh id it was created under (server ids are global, so a copy never reuses them). */
  versionIdMap: Map<string, string>;
  /** Human-readable failures; import continues past each one. */
  errors: string[];
  /** Archived exam ids that were created successfully. */
  createdExamIds: Set<string>;
  /** Archived exercise ids that were created successfully. */
  createdExerciseIds: Set<string>;
  /** Archived exam id → archived exercise ids actually linked to it (created or reused). */
  linkedExercisesByExam: Map<string, Set<string>>;
}

export interface ServerImportOptions {
  report: ArchiveReport;
  /** Conflict decisions by payload id; a copy is counted as `copied`, not `created`. */
  decided?: Map<string, 'copied' | 'replaced'>;
}

/** A resource file as an archive carries it: the bytes inline as base64 (`dataB64`, empty in old archives). */
type ArchivedResource = Pick<ExerciseResourceRecord, 'exerciseId' | 'filename'> & { mimeType?: string; dataB64?: string };

/** The few fields of a created record the import reads back. */
interface CreatedRecord {
  id?: string;
  exercise_group_id?: string | null;
}

/** "HTTP <status> — <detail>" for a report line. */
function describeError(error: unknown): string {
  const status = errorStatus(error);
  const label = status ? 'HTTP ' + status : 'error';
  let detail = 'Unknown server error';
  if (error != null) detail = errorText(error) || detail;
  return `${label} — ${detail}`;
}

/** POST `body` to `path`, retrying once under a fresh UUID if the id is taken. Returns the created record or null. */
async function createWithIdFallback(
  path: string,
  body: { id?: string }
): Promise<{ created: CreatedRecord | null; error?: string }> {
  try {
    const res = await api.post<CreatedRecord>(path, body, { silentError: true });
    return { created: res ?? { ...body } };
  } catch (err) {
    if (errorStatus(err) !== 409) {
      return { created: null, error: describeError(err) };
    }
  }

  // 409 — the archived id belongs to a record that already exists on this backend (typically the account the archive was exported from).
  const retryBody = { ...body, id: crypto.randomUUID() };
  try {
    const res = await api.post<CreatedRecord>(path, retryBody, { silentError: true });
    return { created: res ?? { ...retryBody } };
  } catch (err) {
    return { created: null, error: describeError(err) };
  }
}

/** True when this account owns the exercise on the server and may link it. The server omits `teacher_id` on a shared row. A transient failure throws: read as "not owned" it would create a duplicate. */
async function exerciseOwned(id: string): Promise<boolean> {
  try {
    const res = await api.get<{ teacher_id?: string | null }>(`/exercises/${id}`, { silentError: true });
    const me = get(sessionStore).teacherId;
    return !!res?.teacher_id && (!me || res.teacher_id === me);
  } catch (err) {
    if (isTransientError(err)) throw err;
    return false;
  }
}

/** Everything the import phases share; the phases run in order because later ones read what earlier ones recorded. */
interface ImportContext {
  report: ArchiveReport;
  decided: Map<string, 'copied' | 'replaced'>;
  idMap: Map<string, string>;
  errors: string[];
  createdExamIds: Set<string>;
  createdExerciseIds: Set<string>;
  /** Archived exercise ids that exist on the server already and are linked as they are. */
  reusedExerciseIds: Set<string>;
  linkedExercisesByExam: Map<string, Set<string>>;
  exerciseName: Map<string, string>;
  versionIdMap: Map<string, string>;
}

/** One archived exercise: linked when this account owns it already, else created, re-using the group id its group's first member got. */
async function importExercise(ctx: ImportContext, ex: ExerciseRecord, groupIdMap: Map<string, string>): Promise<void> {
  const { report, decided, idMap, errors, createdExerciseIds, reusedExerciseIds } = ctx;
  const label = ex.title || ex.name || ex.id;

  // Already on the server and owned by this account: link it.
  let owned: boolean;
  try {
    owned = !!ex.id && (await exerciseOwned(ex.id));
  } catch (err) {
    errors.push(`Exercise "${label}": ${describeError(err)}`);
    bump(report, 'exercises', 'failed');
    return;
  }
  if (owned) {
    reusedExerciseIds.add(ex.id);
    bump(report, 'exercises', 'linked');
    return;
  }

  const body = mapExerciseRecordToApi(ex);
  const archivedGroupId = ex.exerciseGroupId;
  const groupId = archivedGroupId ? groupIdMap.get(archivedGroupId) : undefined;
  if (groupId) {
    body.exercise_group_id = groupId;
  } else {
    delete body.exercise_group_id;
  }

  const { created, error } = await createWithIdFallback('/exercises', body);
  if (!created?.id) {
    errors.push(`Exercise "${label}": ${error}`);
    bump(report, 'exercises', 'failed');
    return;
  }

  if (archivedGroupId && !groupIdMap.has(archivedGroupId) && created.exercise_group_id) {
    groupIdMap.set(archivedGroupId, created.exercise_group_id);
  }
  if (ex.id) {
    createdExerciseIds.add(ex.id);
    if (created.id !== ex.id) idMap.set(ex.id, created.id);
  }
  const exerciseOutcome = ex.id && created.id !== ex.id ? 'newId' : 'created';
  bump(report, 'exercises', decided.get(ex.id) ?? exerciseOutcome);
}

/** 1. Exercises first (exams link to them by id). Archived group ids belong to the exporting account and create_exercise 404s on a group the caller doesn't own, so groups are re-created: the first member is sent without one (backend mints it) and the returned id is reused for the rest. */
async function importExercises(ctx: ImportContext, exercises: ExerciseRecord[]): Promise<void> {
  const groupIdMap = new Map<string, string>();
  for (const ex of exercises) {
    await importExercise(ctx, ex, groupIdMap); // NOSONAR: sequential, group ids are built as we go
  }
}

/** 1b. Resource files of those exercises. They follow the same id remapping; a rejection is reported but never aborts the rest of the import, since a missing figure is far less costly than a lost exercise. */
async function importResources(ctx: ImportContext, resources: ArchivedResource[]): Promise<void> {
  const { report, idMap, errors, createdExerciseIds, exerciseName } = ctx;
  for (const res of resources) {
    if (!res?.exerciseId || !createdExerciseIds.has(res.exerciseId)) continue;
    const exerciseId = idMap.get(res.exerciseId) ?? res.exerciseId;
    // Older archives packed unread cache rows as empty files, which the server refuses.
    if (!res.dataB64) {
      addMissing(report, {
        reason: 'resourceUnavailable',
        exam: exerciseName.get(res.exerciseId) ?? res.exerciseId,
        item: res.filename,
      });
      continue;
    }
    try {
      await api.post( // NOSONAR: sequential, one upload at a time keeps the server's rate limit
        `/exercises/${exerciseId}/resources`,
        {
          filename: res.filename,
          mime_type: res.mimeType ?? 'application/octet-stream',
          content_b64: res.dataB64 ?? '',
        },
        { silentError: true }
      );
      bump(report, 'resources', 'created');
    } catch (err) {
      errors.push(`Resource "${res.filename}": ${describeError(err)}`);
      bump(report, 'resources', 'failed');
    }
  }
}

/** 1c. Links to exercises the archive does not carry: reuse them only when this account owns them on the server. Another teacher's exercise, shared or not, is never linked (copy it in the library). */
async function linkOwnedExercises(ctx: ImportContext, exercises: ExerciseRecord[], junctions: ExamExerciseRecord[]): Promise<void> {
  const archivedExerciseIds = new Set(exercises.map((ex) => ex.id));
  for (const id of new Set(junctions.map((j) => j.exerciseId as string))) {
    if (archivedExerciseIds.has(id) || ctx.reusedExerciseIds.has(id)) continue;
    try {
      if (await exerciseOwned(id)) { // NOSONAR: sequential, server reads in archive order
        ctx.reusedExerciseIds.add(id);
        bump(ctx.report, 'exercises', 'linked');
      }
    } catch (err) {
      ctx.errors.push(`Exercise ${id}: ${describeError(err)}`);
      bump(ctx.report, 'exercises', 'failed');
    }
  }
}

/** The POST /exams body of one archived exam, with links and MC groups on their (re-minted) ids. */
function examBody(
  ctx: ImportContext,
  exam: ExamRecord,
  links: ExamExerciseRecord[],
  groups: ExamMcGroupRecord[],
  mcGroupIdMap: Map<string, string>
): ReturnType<typeof mapExamRecordToApi> & Record<string, unknown> {
  const { idMap } = ctx;
  const { versionIdMap } = ctx;
  // Each version's breaks name exercises and MC groups, whose ids may have changed. An archive from before versions holds its breaks on the exam: they become version A.
  let versions = remapVersions(exam.versions, versionIdMap, idMap, mcGroupIdMap);
  let legacyVersionId: string | undefined;
  if (!versions?.length && exam.pageBreaks?.length) {
    legacyVersionId = crypto.randomUUID();
    versions = [{ id: legacyVersionId, kind: 'group', label: 'A', orderIndex: 0, datum: null, pageBreaks: remapPageBreaks(exam.pageBreaks, idMap, mcGroupIdMap) ?? null }];
  }
  const versionOf = (id: string | undefined) => (id ? (versionIdMap.get(id) ?? id) : legacyVersionId);
  const exercise_links = links.map((j) => ({
    exercise_id: idMap.get(j.exerciseId) ?? j.exerciseId,
    version_id: versionOf(j.versionId),
    order_index: j.orderIndex ?? 1,
    mc_group_id: j.mcGroupId ? (mcGroupIdMap.get(j.mcGroupId) ?? j.mcGroupId) : undefined,
    sub_index: j.subIndex,
  }));
  const mc_groups = groups.map((g) => ({
    id: mcGroupIdMap.get(g.id) ?? g.id,
    version_id: versionOf(g.versionId),
    title: g.title,
    scoring_text: g.scoringText,
    order_index: g.orderIndex ?? 1,
  }));
  // An imported exam keys its pseudonyms from the start; the importer re-keys the archived ones into it (issue #177).
  // The ticks travel with the create (the mapper leaves them to their own write); the flags follow in `importExam`.
  const stepChecks = stepChecksField(exam.stepChecks);
  const body = { ...mapExamRecordToApi(exam), ...(versions?.length ? { versions: versionsToApi(versions) } : {}), ...(stepChecks ? { step_checks: stepChecks } : {}), exercise_links, mc_groups, pseudonym_version: 2 };
  // ZIP exports carry no retention date and an old archive's date may have passed (the server refuses it): both get a new exam's default.
  if (!body.retention_until || body.retention_until < today()) {
    body.retention_until = defaultRetentionUntil(Date.now(), retentionWindow());
    exam.retentionUntil = body.retention_until; // the local mirror (`applyArchive`) writes the same date
  }
  return body;
}

/** One archived exam: reports links to exercises that did not make it, then creates the exam with the rest. */
async function importExam(
  ctx: ImportContext,
  exam: ExamRecord,
  junctions: ExamExerciseRecord[],
  mcGroups: ExamMcGroupRecord[],
  mcGroupIdMap: Map<string, string>
): Promise<void> {
  const { report, decided, idMap, errors, createdExamIds, createdExerciseIds, reusedExerciseIds, linkedExercisesByExam, exerciseName } = ctx;
  const linkable = (id: string) => createdExerciseIds.has(id) || reusedExerciseIds.has(id);
  const label = exam.title || exam.id;
  const examLinks = junctions.filter((j) => j.examId === exam.id);
  for (const j of examLinks.filter((link) => !linkable(link.exerciseId))) {
    addMissing(report, { reason: 'exerciseUnavailable', exam: label, item: exerciseName.get(j.exerciseId) ?? j.exerciseId });
  }
  const links = examLinks.filter((j) => linkable(j.exerciseId));
  const groups = mcGroups.filter((g) => g.examId === exam.id);

  const { created, error } = await createWithIdFallback('/exams', examBody(ctx, exam, links, groups, mcGroupIdMap));
  if (!created?.id) {
    errors.push(`Exam "${label}": ${error}`);
    bump(report, 'exams', 'failed');
    return;
  }
  rememberServerVersion(created.id, 2);
  if (exam.isFavorite || exam.archivedAt) await restoreFlags(created.id, exam, label, errors);
  if (exam.id) {
    createdExamIds.add(exam.id);
    if (created.id !== exam.id) idMap.set(exam.id, created.id);
    linkedExercisesByExam.set(exam.id, new Set(links.map((j) => j.exerciseId)));
  }
  const examOutcome = exam.id && created.id !== exam.id ? 'newId' : 'created';
  bump(report, 'exams', decided.get(exam.id) ?? examOutcome);
  for (const g of groups) bump(report, 'mcGroups', decided.get(g.id) ?? 'created');
}

/** The overview flags, which a create does not take; a failure is reported and the exam kept. */
async function restoreFlags(id: string, exam: ExamRecord, label: string, errors: string[]): Promise<void> {
  try {
    await examRepository.saveFlags(id, { isFavorite: exam.isFavorite === true, archived: !!exam.archivedAt });
  } catch (err) {
    errors.push(`Exam "${label}": ${describeError(err)}`);
  }
}

/** 2. Exams with exercise links and MC groups inline (POST /exams persists all three). MC group ids are re-minted per import (see `mcGroupIdMap`) to avoid 409s on re-import. */
async function importExams(
  ctx: ImportContext,
  exams: ExamRecord[],
  junctions: ExamExerciseRecord[],
  mcGroups: ExamMcGroupRecord[],
  mcGroupIdMap: Map<string, string>
): Promise<void> {
  for (const exam of exams) {
    await importExam(ctx, exam, junctions, mcGroups, mcGroupIdMap); // NOSONAR: sequential, exams are created in archive order
  }
}

export async function importPayloadToServer(
  payload: Record<string, unknown>,
  { report, decided = new Map() }: ServerImportOptions
): Promise<ServerImportResult> {
  const exercises: ExerciseRecord[] = Array.isArray(payload.exercises) ? payload.exercises : [];
  const exams: ExamRecord[] = Array.isArray(payload.exams) ? payload.exams : [];
  const junctions: ExamExerciseRecord[] = Array.isArray(payload.exerciseExams) ? payload.exerciseExams : [];
  const mcGroups: ExamMcGroupRecord[] = Array.isArray(payload.examMcGroups) ? payload.examMcGroups : [];
  const resources: ArchivedResource[] = Array.isArray(payload.exerciseResources)
    ? payload.exerciseResources
    : [];

  const ctx: ImportContext = {
    report,
    decided,
    idMap: new Map<string, string>(),
    errors: [],
    createdExamIds: new Set<string>(),
    createdExerciseIds: new Set<string>(),
    reusedExerciseIds: new Set<string>(),
    linkedExercisesByExam: new Map<string, Set<string>>(),
    exerciseName: new Map(exercises.map((ex) => [ex.id, ex.name || ex.title || ex.id])),
    versionIdMap: new Map(exams.flatMap((exam) => (exam.versions ?? []).map((v) => [v.id, crypto.randomUUID()] as const))),
  };

  await importExercises(ctx, exercises);
  await importResources(ctx, resources);
  await linkOwnedExercises(ctx, exercises, junctions);

  // MC group ids are client-chosen and meaningless beyond linking, so they're re-minted per import; members follow through this map.
  const mcGroupIdMap = new Map<string, string>();
  for (const group of mcGroups) {
    mcGroupIdMap.set(group.id, crypto.randomUUID());
  }
  await importExams(ctx, exams, junctions, mcGroups, mcGroupIdMap);

  const { idMap, errors, createdExamIds, createdExerciseIds, linkedExercisesByExam } = ctx;
  return { idMap, mcGroupIdMap, versionIdMap: ctx.versionIdMap, errors, createdExamIds, createdExerciseIds, linkedExercisesByExam };
}
