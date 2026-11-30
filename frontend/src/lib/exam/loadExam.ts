/** Data loading of the exam page: the exam with its exercises and MC groups (server first, Dexie as fallback), the library and the submissions. Results follow the account's mode via the repositories. */
import { browser } from "$app/env";
import { api } from "#lib/api/client";
import { db } from "#lib/db/db";
import type { ExamExerciseRecord, ExamRecord, ExerciseRecord, SubmissionRecord } from "#lib/db/schema";
import {
  encryptExercise,
  loadExamEncrypted,
  loadExamExercisesEncrypted,
  loadExercisesEncrypted,
  loadLocalMcGroups,
  type McGroup,
} from "#lib/db/dbEncryption";
import { mapRemoteMcGroups } from "#lib/exam/examContext";
import { translate } from "#lib/i18n";
import { examRepository } from "#lib/repositories/examRepository";
import { mapApiToExamRecord } from "#lib/exam/examMapping";
import { mapApiToExerciseRecord } from "#lib/exercise-library/exerciseMapping";
import { submissionRepository } from "#lib/repositories/submissionRepository";

/** What `loadExamData` fills as it goes, so a load that fails midway keeps what it had already set. */
export interface ExamLoadTarget {
  exam: ExamRecord | null;
  /** Every version's links: an exercise appears once per version that uses it, so never render this list; split it with `splitByVersion` (issues #339, #348). */
  allExercises: ExerciseRecord[];
  allMcGroups: McGroup[];
  isLocalFallback: boolean;
  /** Set when the exam exists neither on the server nor locally. */
  errorMsg: string;
}

export interface ExamLoadContext {
  key: CryptoKey | null;
  /** Server-account session: the server copy is read first and mirrored into Dexie. */
  authenticated: boolean;
  /** True once a newer load has started; a stale run must stop writing. */
  isStale: () => boolean;
}

/** Loads the exam, its exercises and MC groups into `target`. Returns false when the run went stale. */
export async function loadExamData(id: string, ctx: ExamLoadContext, target: ExamLoadTarget): Promise<boolean> {
  const { key, authenticated, isStale } = ctx;
  if (authenticated) {
    let current: boolean;
    try {
      current = await loadFromServer(id, ctx, target);
    } catch (serverErr) {
      current = await loadLocalFallback(id, ctx, target, serverErr);
    }
    if (!current) return false;
  } else {
    target.isLocalFallback = false;
    const localExam = (await loadExamEncrypted(id, key)) || null;
    const localExercises = await loadExamExercisesEncrypted(id, key);
    const localGroups = await loadLocalMcGroups(id);
    if (isStale()) return false;
    target.exam = localExam;
    target.allExercises = localExercises;
    target.allMcGroups = localGroups;
  }
  return true;
}

/** The server copy, mirrored into Dexie. False when the run went stale; throws when the server cannot answer. */
async function loadFromServer(id: string, ctx: ExamLoadContext, target: ExamLoadTarget): Promise<boolean> {
  const { key, isStale } = ctx;
  const remoteExam = (await api.get(`/exams/${id}`)) as any;
  if (isStale()) return false;
  target.exam = mapApiToExamRecord(remoteExam);
  const remoteExercises: ExerciseRecord[] = remoteExam.exercises.map(mapApiToExerciseRecord);
  target.allExercises = remoteExercises;
  // Only a response that actually carries `mc_groups` may rewrite local grouping — otherwise this would replace every junction's mcGroupId with undefined and dissolve the groups.
  const groupsAreAuthoritative = Array.isArray(remoteExam.mc_groups);
  if (groupsAreAuthoritative) {
    target.allMcGroups = mapRemoteMcGroups(remoteExam.mc_groups);
    if (isStale()) return false;
    await mirrorMcGroups(id, target.allMcGroups);
  } else {
    target.allMcGroups = await loadLocalMcGroups(id);
    if (isStale()) return false;
  }
  if (remoteExercises.length > 0) {
    if (!(await mirrorExercises(id, remoteExercises, groupsAreAuthoritative, ctx))) return false;
  } else {
    const localExs = await loadExamExercisesEncrypted(id, key);
    if (isStale()) return false;
    if (localExs.length > 0) target.allExercises = localExs;
  }
  target.isLocalFallback = false;
  return true;
}

async function mirrorMcGroups(id: string, groups: McGroup[]): Promise<void> {
  const records = groups.map((g, idx) => ({
    id: g.id,
    examId: id,
    versionId: g.versionId ?? "",
    title: g.title,
    scoringText: g.scoringText,
    orderIndex: g.orderIndex ?? idx + 1,
  }));
  await db.transaction("rw", db.examMcGroups, async () => {
    await db.examMcGroups.where("examId").equals(id).delete();
    if (records.length > 0) await db.examMcGroups.bulkPut(records);
  });
}

/** Mirrors the server's exercises and their links. False when the run went stale. */
async function mirrorExercises(
  id: string,
  remoteExercises: ExerciseRecord[],
  groupsAreAuthoritative: boolean,
  { key, isStale }: ExamLoadContext,
): Promise<boolean> {
  const encExs = await Promise.all(remoteExercises.map((ex: any) => encryptExercise(ex, key)));
  // When the response said nothing about groups, membership comes from the rows we already hold rather than from the response's silence.
  const storedLinks = groupsAreAuthoritative
    ? new Map<string, ExamExerciseRecord>()
    : new Map((await db.examExercises.where("examId").equals(id).toArray()).map((link) => [`${link.versionId}:${link.exerciseId}`, link]));
  const junctions = remoteExercises.map((ex: any, idx: number) => {
    const stored = storedLinks.get(`${ex.versionId ?? ""}:${ex.id}`);
    return {
      examId: id,
      versionId: ex.versionId ?? "",
      exerciseId: ex.id,
      orderIndex: ex.orderIndex || idx + 1,
      mcGroupId: ex.mcGroupId ?? stored?.mcGroupId,
      subIndex: ex.subIndex ?? stored?.subIndex,
    };
  });
  if (isStale()) return false;
  await db.transaction("rw", [db.exercises, db.examExercises], async () => {
    await db.exercises.bulkPut(encExs);
    // Replace, don't merge: a link the server dropped must not survive locally and reappear as a phantom exercise on the next open.
    await db.examExercises.where("examId").equals(id).delete();
    await db.examExercises.bulkPut(junctions);
  });
  return true;
}

/** The server could not answer: show the local copy, if any. False when the run went stale. */
async function loadLocalFallback(
  id: string,
  { key, isStale }: ExamLoadContext,
  target: ExamLoadTarget,
  serverErr: unknown,
): Promise<boolean> {
  const localExam = (await examRepository.getLocalById(id, key)) || null;
  if (isStale()) return false;
  target.exam = localExam;
  if (!localExam) {
    target.errorMsg = translate("exam.page.examNotFoundOrDeleted");
    console.error("Exam not found on server or locally:", serverErr);
    return true;
  }
  target.isLocalFallback = true;
  target.allExercises = await loadExamExercisesEncrypted(id, key);
  target.allMcGroups = await loadLocalMcGroups(id);
  return !isStale();
}

/** The account's exercise library, or null when it cannot be read (the caller keeps what it has). */
export async function loadLibraryExercises(key: CryptoKey | null): Promise<ExerciseRecord[] | null> {
  if (!browser || !key) return null;
  try {
    return await loadExercisesEncrypted(key);
  } catch {
    return null;
  }
}

/** Submissions of the exam, or null when the run went stale. A failed read is `error`, never an empty list. */
export async function loadExamSubmissions(
  id: string,
  key: CryptoKey | null,
  isStale: () => boolean,
): Promise<{ submissions: SubmissionRecord[]; error: string } | null> {
  try {
    const submissions = await submissionRepository.getByExamId(id, key);
    if (isStale()) return null;
    return { submissions, error: "" };
  } catch (err) {
    if (isStale()) return null;
    return {
      submissions: [],
      error: translate("exam.page.submissions.loadFailed", {
        message: err instanceof Error ? err.message : String(err),
      }),
    };
  }
}
