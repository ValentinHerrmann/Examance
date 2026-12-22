/** The share questions (issues #263, #251): after saving an exercise each own, unshared group is asked once; an exercise added to a shared exam is asked each time; a new exam is asked once. The account can remember each answer. Online only, like all sharing (`lib/api/exerciseSharing.ts`, `lib/api/examSharing.ts`). */
import { get, writable } from 'svelte/store';
import { api } from '#lib/api/client';
import type { ExerciseApi } from '#lib/api/schemas';
import { markShareAsked, setExerciseSharing, setShareDefault } from '#lib/api/exerciseSharing';
import { markExamShareAsked, setExamSharing, setShareNewExamsDefault } from '#lib/api/examSharing';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { capabilitiesStore, featureEnabled, markShareDefault, type Capabilities } from '#lib/stores/capabilities';
import { emitExamChanged } from '#lib/stores/examChanges';
import { isAuthenticated } from '#lib/stores/session';

export type ShareQuestion =
  | { kind: 'exercise'; exerciseId: string; groupId: string; name: string }
  | { kind: 'exam'; examId: string; name: string };

/** The open question; `exercise-library/ShareQuestionHost` (root layout) shows it, so it outlives the editor. */
export const shareQuestion = writable<ShareQuestion | null>(null);

/** Bumped whenever a group was shared from here, so an open library reloads its badges. */
export const sharedFromQuestion = writable(0);

/** Questions waiting behind the open one (several exercises added to a shared exam at once). */
let waiting: ShareQuestion[] = [];

const sameQuestion = (a: ShareQuestion, b: ShareQuestion) =>
  a.kind === b.kind && (a.kind === 'exam' ? a.examId === (b as typeof a).examId : a.groupId === (b as typeof a).groupId);

function ask(question: ShareQuestion): void {
  const open = get(shareQuestion);
  if (open && sameQuestion(open, question)) return;
  if (waiting.some((q) => sameQuestion(q, question))) return;
  if (open) waiting = [...waiting, question];
  else shareQuestion.set(question);
}

// Answering or dismissing one question shows the next waiting one.
shareQuestion.subscribe((open) => {
  if (open || waiting.length === 0) return;
  const [next, ...rest] = waiting;
  waiting = rest;
  queueMicrotask(() => shareQuestion.set(next));
});

/** The account may share right now (admin switch on, sharing not paused, server-backed session). */
function sharingCaps(): Capabilities | null {
  const caps = get(capabilitiesStore);
  if (!caps || caps.sharingPaused || !featureEnabled('exercise_sharing') || !get(isAuthenticated)) return null;
  return caps;
}

/**
 * Called after every successful editor save; decides from the server's view of the group, since exam pages hold rows without share state.
 * `force` asks again even when the group was answered before (an exercise added to a shared exam, issue #251).
 */
export async function askToShare(exerciseId: string, opts: { force?: boolean } = {}): Promise<void> {
  const caps = sharingCaps();
  if (!caps) return;
  try {
    const saved = mapApiToExerciseRecord(await api.get<ExerciseApi>(`/exercises/${exerciseId}`, { silentError: true }));
    const groupId = saved.exerciseGroupId;
    if (!groupId || saved.codeWithheld) return;
    const rows = (await api.get<ExerciseApi[]>(`/exercises?group_id=${encodeURIComponent(groupId)}`, { silentError: true })).map(mapApiToExerciseRecord);
    // Forks may be shared like originals (issue #251); a shared group is never asked, an answered one only when forced.
    if (!rows.length || rows.some((r) => r.isShared || (!opts.force && r.groupShareAsked))) return;
    if (caps.shareNewExercises === true) {
      await setExerciseSharing(exerciseId, true);
      sharedFromQuestion.update((n) => n + 1);
    } else if (caps.shareNewExercises === false) {
      if (!opts.force) await markShareAsked(groupId);
    } else {
      ask({ kind: 'exercise', exerciseId, groupId, name: saved.name ?? '' });
    }
  } catch (err) {
    // A courtesy question: a failed probe simply asks again after the next save.
    console.warn('Share question skipped:', err);
  }
}

/** Exercises newly linked into a shared exam are asked about each time, following the exercise default (issue #251). */
export async function askToShareAdded(examShared: boolean | undefined, exerciseIds: string[]): Promise<void> {
  if (!examShared) return;
  for (const id of exerciseIds) await askToShare(id, { force: true }); // NOSONAR: one probe at a time keeps the questions in order
}

/** Asked once after creating an exam, following the account's default for new exams. */
export async function askToShareExam(examId: string, name: string): Promise<void> {
  const caps = sharingCaps();
  if (!caps) return;
  try {
    if (caps.shareNewExams === true) {
      await setExamSharing(examId, true);
      await markExamShareAsked(examId);
      emitExamChanged(examId);
    } else if (caps.shareNewExams === false) {
      await markExamShareAsked(examId);
    } else {
      ask({ kind: 'exam', examId, name });
    }
  } catch (err) {
    // Courtesy only: the exam list still offers "Share…".
    console.warn('Exam share question skipped:', err);
  }
}

/** Yes shares, No marks the item as asked; `remember` stores the answer for the account (changeable in Settings). */
export async function answerShareQuestion(question: ShareQuestion, share: boolean, remember: boolean): Promise<void> {
  if (question.kind === 'exam') {
    if (share) await setExamSharing(question.examId, true);
    await markExamShareAsked(question.examId);
    if (share) emitExamChanged(question.examId);
  } else {
    if (share) await setExerciseSharing(question.exerciseId, true);
    else await markShareAsked(question.groupId);
    if (share) sharedFromQuestion.update((n) => n + 1);
  }
  if (remember) {
    await (question.kind === 'exam' ? setShareNewExamsDefault(share) : setShareDefault(share));
    markShareDefault(share, question.kind);
  }
  shareQuestion.set(null);
}
