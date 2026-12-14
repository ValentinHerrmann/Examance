/** The exercise editor's writes: `writeExercise` for a new exercise (explicit Save) and an edited one (autosave, issue #232), `writeNewVersion` for "Save as new version". */
import { get } from 'svelte/store';
import type { ExerciseRecord } from '#lib/db/schema';
import { saveExerciseEncrypted, loadExercisesEncrypted } from '#lib/db/dbEncryption';
import { api } from '#lib/api/client';
import { sessionStore, isAuthenticated } from '#lib/stores/session';
import { parseExerciseScore } from '#lib/latex/scoreParser';
import { draftPenaltyToStore, mcAnswerKey, type ExerciseDraft } from '#lib/exercise-library/exerciseDraft';
import { translate } from '#lib/i18n';
import { recordValue } from '#lib/utils/recentValues';

/** Typing LaTeX is bursty and each save encrypts and PATCHes the record: wait longer than the form default. */
export const EDITOR_AUTOSAVE_MS = 2000;

/** Writes *draft* onto *base* (or a new exercise when null) and returns the stored record. */
export async function writeExercise(
  base: ExerciseRecord | null,
  draft: ExerciseDraft,
  { key }: { key: CryptoKey | null }
): Promise<ExerciseRecord> {
  const answers = mcAnswerKey(draft);
  const isMc = answers !== null;
  const record: ExerciseRecord = {
    id: base?.id || crypto.randomUUID(),
    teacherId: base?.teacherId || get(sessionStore).email || 'local-teacher',
    name: draft.name,
    topicTag: draft.topicTag,
    grade: draft.grade.trim() || undefined,
    subject: draft.subject.trim() || undefined,
    latexBody: draft.latexBody,
    maxPoints: parseExerciseScore(draft.latexBody),
    version: base ? base.version : 1,
    questionType: draft.questionType,
    options: answers?.options,
    correctAnswers: answers?.correct,
    penalty: isMc ? draftPenaltyToStore(draft.penalty) : base?.penalty || 0,
    exerciseGroupId: base?.exerciseGroupId,
    variantKey: draft.variantKey.trim() || undefined,
    isCurrent: base?.isCurrent ?? true,
    updatedAt: new Date().toISOString(),
  };

  await saveExerciseEncrypted(record, key);

  // saveExerciseEncrypted() already created a new exercise on the server; a second POST is a 409 (create-only). The PATCH sends explicit nulls so cleared fields stick.
  if (get(isAuthenticated) && base) {
    try {
      await api.patch(`/exercises/${record.id}`, {
        name: record.name,
        topic_tag: record.topicTag,
        grade: record.grade || null,
        subject: record.subject || null,
        latex_body: record.latexBody,
        variant_key: record.variantKey || null,
        question_type: record.questionType || 'free_text',
        correct_answers: answers,
        penalty: record.penalty || 0,
      }, { silentError: true }); // the repository save already queued the write when offline
    } catch (apiErr) {
      console.warn('Failed to sync exercise to server:', apiErr);
    }
  }
  return record;
}

/** Copies name, topic, grade and subject of *record* onto its group's sister exercises. */
export async function cascadeGroupMetadata(record: ExerciseRecord, key: CryptoKey | null): Promise<void> {
  if (!record.exerciseGroupId) return;
  const allLocal = await loadExercisesEncrypted(key);
  const sisters = allLocal.filter((s) => s.exerciseGroupId === record.exerciseGroupId && s.id !== record.id);
  const updatedAt = new Date().toISOString();
  // Independent records: saved side by side.
  await Promise.all(
    sisters.map((sister) =>
      saveExerciseEncrypted({ ...sister, name: record.name, topicTag: record.topicTag, grade: record.grade, subject: record.subject, updatedAt }, key)
    )
  );
}

/** Stores *draft* as the next version of *base*: a new exercise row in base's group, with base marked not current. */
export async function writeNewVersion(base: ExerciseRecord, draft: ExerciseDraft, key: CryptoKey | null): Promise<ExerciseRecord> {
  const answers = mcAnswerKey(draft);
  const grade = draft.grade.trim() || undefined;
  const subject = draft.subject.trim() || undefined;
  const variantKey = draft.variantKey.trim() || undefined;
  const penalty = answers ? draftPenaltyToStore(draft.penalty) : base.penalty || 0;
  const nextVersion = (base.version || 1) + 1;
  if (get(isAuthenticated)) {
    const res = (await api.post(`/exercises/${base.id}/new-version`, {
      name: draft.name,
      topic_tag: draft.topicTag,
      grade: grade ?? null,
      subject: subject ?? null,
      latex_body: draft.latexBody,
      question_type: draft.questionType,
      correct_answers: answers,
      penalty,
      // Null keeps the old version's key: the server cannot clear it here.
      variant_key: variantKey ?? null,
    })) as any;
    const saved: ExerciseRecord = {
      id: res.id || crypto.randomUUID(),
      teacherId: res.teacher_id || get(sessionStore).email || 'local-teacher',
      name: res.name || draft.name,
      topicTag: res.topic_tag || draft.topicTag,
      grade: res.grade || grade,
      subject: res.subject || subject,
      latexBody: res.latex_body || draft.latexBody,
      maxPoints: res.max_points || parseExerciseScore(draft.latexBody),
      version: res.version || nextVersion,
      questionType: res.question_type || draft.questionType,
      options: answers?.options,
      correctAnswers: answers?.correct,
      penalty: res.penalty ?? penalty,
      exerciseGroupId: res.exercise_group_id || base.exerciseGroupId,
      variantKey: res.variant_key || variantKey,
      isCurrent: res.is_current ?? true,
      updatedAt: new Date().toISOString(),
    };
    await saveExerciseEncrypted(saved, key);
    return saved;
  }
  const groupId = base.exerciseGroupId || crypto.randomUUID();
  if (!base.exerciseGroupId) {
    base.exerciseGroupId = groupId;
    await saveExerciseEncrypted(base, key);
  }
  const saved: ExerciseRecord = {
    ...base,
    id: crypto.randomUUID(),
    name: draft.name,
    topicTag: draft.topicTag,
    grade,
    subject,
    latexBody: draft.latexBody,
    maxPoints: parseExerciseScore(draft.latexBody),
    version: nextVersion,
    questionType: draft.questionType,
    options: answers?.options,
    correctAnswers: answers?.correct,
    penalty,
    exerciseGroupId: groupId,
    variantKey,
    isCurrent: true,
    updatedAt: new Date().toISOString(),
  };
  await saveExerciseEncrypted({ ...base, isCurrent: false }, key);
  await saveExerciseEncrypted(saved, key);
  return saved;
}

/** Files that did not reach the server although the exercise was saved (issue #298): they stay in this browser, flagged for upload, and go with the exercise's next save. */
export class ResourceSyncError extends Error {
  constructor(readonly files: string[], readonly status: number) {
    super(translate('exercises.editor.filesNotSynced', { files: files.join('; ') }));
    this.name = 'ResourceSyncError';
  }
}

/** The error for a resource commit's upload failures, or null when every file arrived (a failed file list alone is no upload failure); without an HTTP status (no response) it reports 503. */
export function resourceSyncError(result: { errors: string[]; status?: number; listFailed?: boolean }): ResourceSyncError | null {
  return result.errors.length ? new ResourceSyncError(result.errors, result.status ?? 503) : null;
}

/** Runs an explicit save's file commit, which follows an exercise already stored: it never rejects (a retry would write the exercise again, or a second version), and any failure goes to `report` as an HTTP status and message. */
export async function reportAfterSave(commit: () => Promise<void>, report: (status: number, message: string) => void): Promise<void> {
  try {
    await commit();
  } catch (err) {
    if (err instanceof ResourceSyncError) {
      report(err.status, err.message);
      return;
    }
    console.warn('Failed to store resource files:', err);
    report(500, translate('exercises.editor.filesNotStored'));
  }
}

/** Offers the draft's topic, grade and subject in the suggestion lists of later forms. */
export function rememberDraftSuggestions(draft: Pick<ExerciseDraft, 'topicTag' | 'grade' | 'subject'>): void {
  if (draft.topicTag) recordValue('exercise.topic', draft.topicTag);
  if (draft.grade) recordValue('exercise.grade', draft.grade);
  if (draft.subject) recordValue('exercise.subject', draft.subject);
}
