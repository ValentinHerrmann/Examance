/** Exam overviews and the local exam mirror (issue #414, docs/dev/ui_shell.md "Home"): lists render from `GET /exams/summaries`; the encrypted mirror of the full exams is refreshed afterwards in the background. */
import { get } from 'svelte/store';
import { noteKnownExams } from '#lib/analytics/statisticsSync';
import { api } from '#lib/api/client';
import { EXAM_CODEC, EXERCISE_CODEC, type RecordCodec } from '#lib/crypto/recordCodec';
import { db } from '#lib/db/db';
import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import { decryptExam, decryptExercise, encryptExam, encryptExercise, trackExamMirrorRefresh } from '#lib/db/dbEncryption';
import { mapRemoteMcGroups } from '#lib/exam/examContext';
import { mapApiToExamRecord, type ExamSummary } from '#lib/exam/examMapping';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { examRepository } from '#lib/repositories/examRepository';
import { offlineQueue } from '#lib/services/offlineQueue';
import { examChanges } from '#lib/stores/examChanges';
import { whenIdle } from '#lib/utils/idle';
import { isAuthenticated } from '#lib/stores/session';

/** Another browser's edits reach the mirror at most this late; this tab's own writes mark it stale at once. */
const MIRROR_MAX_AGE_MS = 10 * 60 * 1000;

/** Exam ids whose creation sits in the offline queue and has not reached the server yet. */
function pendingExamIdsInQueue(): Set<string> {
  return new Set(
    get(offlineQueue)
      .filter((req) => req.url === '/exams' && req.method === 'POST' && req.body?.id)
      .map((req) => req.body.id)
  );
}

/** A record created offline: no results on the server yet. */
function asSummary(exam: ExamRecord): ExamSummary {
  return { ...exam, exerciseCount: 0, studentCount: 0, submissionCount: 0, gradedCount: 0, openObjectionCount: 0 };
}

async function decryptedLocalExams(key: CryptoKey | null, ids?: string[]): Promise<ExamRecord[]> {
  const rows = ids ? (await db.exams.bulkGet(ids)).filter((r): r is ExamRecord => !!r) : await db.exams.toArray();
  return Promise.all(rows.map((e) => decryptExam(e, key)));
}

export interface ExamOverview {
  exams: ExamSummary[];
  /** The server list failed: `exams` is this browser's last copy, with no counts. */
  failed: boolean;
}

/** The exam list for overviews (home, `/exams`): the server's summaries plus exams created offline and still queued. A failed read answers this browser's copy with `failed`, else a rejected request would read as "all my data is gone"; it never throws. */
export async function loadExamOverview(key: CryptoKey | null): Promise<ExamOverview> {
  if (!get(isAuthenticated)) return { exams: (await decryptedLocalExams(key)).map(asSummary), failed: false };
  const pending = [...pendingExamIdsInQueue()];
  // Only queued creations are read locally; in the common case nothing is decrypted at all.
  const localPending = pending.length ? decryptedLocalExams(key, pending).catch(() => []) : Promise.resolve([]);
  try {
    const remote = await examRepository.getSummaries();
    const known = new Set(remote.map((e) => e.id));
    noteKnownExams([...known]);
    return { exams: [...remote, ...(await localPending).filter((e) => !known.has(e.id)).map(asSummary)], failed: false };
  } catch (err) {
    console.warn('Failed to fetch exam summaries, falling back to IDB:', err);
    const local = await decryptedLocalExams(key).catch(() => []);
    return { exams: local.map(asSummary), failed: true };
  }
}

/** Every field a codec stores, in a fixed order: equal strings mean the stored row needs no rewrite. */
function fingerprint<T>(record: T, codec: RecordCodec<T>): string {
  return JSON.stringify([...codec.plain, ...codec.sealed].map((f) => record[f] ?? null));
}

/** The records whose stored copy differs (or is missing or unreadable); only these are sealed and written again. */
async function changedRecords<T extends { id: string; decryptFailed?: unknown }>(
  records: T[],
  stored: (T | undefined)[],
  codec: RecordCodec<T>,
  open: (row: T) => Promise<T>
): Promise<T[]> {
  const opened = await Promise.all(stored.map((row) => (row ? open(row) : Promise.resolve(undefined))));
  return records.filter((rec, i) => {
    const old = opened[i];
    return !old || old.decryptFailed || fingerprint(old, codec) !== fingerprint(rec, codec);
  });
}

/** Exercises, junction records and MC groups embedded in the server's exam list, as local rows. */
function flattenRemoteStructure(remoteExamsRaw: any[]) {
  const remoteExercises: ExerciseRecord[] = [];
  const junctionRecords: any[] = [];
  const mcGroupRecords: any[] = [];
  for (const e of remoteExamsRaw) {
    for (const g of mapRemoteMcGroups(Array.isArray(e.mc_groups) ? e.mc_groups : [])) {
      mcGroupRecords.push({ id: g.id, examId: e.id, versionId: g.versionId, title: g.title, scoringText: g.scoringText, orderIndex: g.orderIndex });
    }
    const exercises: any[] = Array.isArray(e.exercises) ? e.exercises : [];
    exercises.forEach((ex, idx) => {
      remoteExercises.push(mapApiToExerciseRecord(ex));
      junctionRecords.push({
        examId: e.id,
        versionId: ex.version_id,
        exerciseId: ex.id,
        orderIndex: ex.order_index ?? (idx + 1),
        // MC membership MUST be carried over: junctions are written with bulkPut on the [examId+exerciseId] key, so one rebuilt without mcGroupId/subIndex overwrites the stored one, erasing MC group membership (empty group, members shown as standalone exercises).
        mcGroupId: ex.mc_group_id ?? ex.mcGroupId ?? undefined,
        subIndex: ex.sub_index ?? ex.subIndex ?? undefined,
      });
    });
  }
  return { remoteExercises, junctionRecords, mcGroupRecords };
}

/** Prune before writing: the server is authoritative for these tables in server-backed modes, so a link or group it no longer knows about must not survive locally and resurface as a phantom exercise/group. */
async function pruneStaleStructure(syncedExamIds: string[], junctionRecords: any[], mcGroupRecords: any[]): Promise<void> {
  const keyOf = (link: { examId: string; versionId: string; exerciseId: string }) => `${link.examId}\u0000${link.versionId}\u0000${link.exerciseId}`;
  const keptLinks = new Set(junctionRecords.map(keyOf));
  const staleLinks = (await db.examExercises.where('examId').anyOf(syncedExamIds).toArray()).filter((link) => !keptLinks.has(keyOf(link)));
  await db.examExercises.bulkDelete(staleLinks.map((link) => [link.examId, link.versionId, link.exerciseId]));

  const keptGroups = new Set(mcGroupRecords.map((g) => `${g.examId}\u0000${g.id}`));
  const staleGroups = (await db.examMcGroups.where('examId').anyOf(syncedExamIds).toArray()).filter(
    (group) => !keptGroups.has(`${group.examId}\u0000${group.id}`)
  );
  await db.examMcGroups.bulkDelete(staleGroups.map((group) => group.id));
}

/** Seals and writes the changed rows of these server exams (`GET /exams` or `GET /exams/{id}` items) and drops the links and MC groups they no longer have. */
async function writeMirrorRows(remoteExamsRaw: any[], key: CryptoKey | null): Promise<void> {
  const remoteExams: ExamRecord[] = remoteExamsRaw.map(mapApiToExamRecord);
  // Pending local exams are already stored (and may not decrypt): only the server's rows are written.
  const changedExams = await changedRecords(remoteExams, await db.exams.bulkGet(remoteExams.map((e) => e.id)), EXAM_CODEC, (row) => decryptExam(row, key));
  if (changedExams.length) await db.exams.bulkPut(await Promise.all(changedExams.map((ex) => encryptExam(ex, key))));

  // Nothing else writes these tables in all-server mode, so without this they stay empty.
  const { remoteExercises, junctionRecords, mcGroupRecords } = flattenRemoteStructure(remoteExamsRaw);
  // One row per exercise: the last link wins, as the former bulkPut stored it; diffing every link made the row flip each sync.
  const exercises = [...new Map(remoteExercises.map((ex) => [ex.id, ex])).values()];
  const changedExercises = await changedRecords(exercises, await db.exercises.bulkGet(exercises.map((e) => e.id)), EXERCISE_CODEC, (row) => decryptExercise(row, key));
  if (changedExercises.length) await db.exercises.bulkPut(await Promise.all(changedExercises.map((ex) => encryptExercise(ex, key))));
  await pruneStaleStructure(remoteExamsRaw.map((e: any) => e.id).filter(Boolean), junctionRecords, mcGroupRecords);
  if (junctionRecords.length > 0) await db.examExercises.bulkPut(junctionRecords);
  if (mcGroupRecords.length > 0) await db.examMcGroups.bulkPut(mcGroupRecords);
}

/** Mirrors the server's full exam list, exercises, links and MC groups into IndexedDB and purges what the server no longer knows (except exams in the offline queue). Only changed rows are sealed and written. The mirror serves offline and failed-read fallbacks, the analytics page's exercise links, archive conflict checks and MC groups for the MC check, the grading viewer and graded PDFs. */
export async function syncExamMirror(key: CryptoKey | null): Promise<void> {
  const remoteExamsRaw = (await api.get('/exams', { silentError: true })) as any[];
  const remoteIds = new Set(remoteExamsRaw.map((e) => e.id));
  const pendingExamIds = pendingExamIdsInQueue();

  const staleIds = ((await db.exams.toCollection().primaryKeys()) as string[]).filter((id) => !remoteIds.has(id) && !pendingExamIds.has(id));
  await db.exams.bulkDelete(staleIds);
  await db.exercises.where('examId').anyOf(staleIds).delete();
  await db.examExercises.where('examId').anyOf(staleIds).delete();

  await writeMirrorRows(remoteExamsRaw, key);
}

/** Refreshes one exam's mirror rows from a `GET /exams/{id}` response the caller already holds (opening an exam), so its MC groups and links are never another device's stale copy; registered before the response arrives, so `loadLocalMcGroups` waits for it. */
export function refreshExamMirror(examId: string, response: Promise<unknown>, key: CryptoKey | null): void {
  trackExamMirrorRefresh(
    examId,
    response.then((raw) => (raw ? writeMirrorRows([raw], key) : undefined)).catch((err) => console.warn('Exam mirror not refreshed:', err))
  );
}

let mirroredAt = 0;
let mirrorRun: Promise<void> | null = null;
let seenChange = get(examChanges).seq;
examChanges.subscribe((change) => {
  if (change.seq !== seenChange) mirroredAt = 0;
  seenChange = change.seq;
});

/** Refreshes the mirror once the page is idle, unless it is fresh (no exam write in this tab since, younger than `MIRROR_MAX_AGE_MS`) or a refresh runs; failures only warn. */
export function scheduleExamMirror(key: CryptoKey | null): () => void {
  if (!get(isAuthenticated)) return () => {};
  return whenIdle(() => {
    if (mirrorRun || Date.now() - mirroredAt < MIRROR_MAX_AGE_MS) return;
    const started = Date.now();
    mirrorRun = syncExamMirror(key)
      .then(() => {
        mirroredAt = started;
      })
      .catch((err) => console.warn('Exam mirror not refreshed:', err))
      .finally(() => (mirrorRun = null));
  }, { delayMs: 1000 });
}
