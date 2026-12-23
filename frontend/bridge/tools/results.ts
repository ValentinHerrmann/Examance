/** `results:read`: totals, grades and per-exercise points, keyed by submission; names only with `students:read` (owner decision: as anonymous as grading and talking to the teacher allow). */
import { z } from 'zod';
import { computeExamResults, exercisesOfRecord, gradingState } from '#lib/analytics/examResults';
import { round2 } from '#lib/utils/decimals';
import { calculateGradeFromPercentage } from '#lib/analytics/gradingKey';
import { countUnconfirmedAgentScores, isAgentPartConfirmed, isAgentSuggestion, isHeldFromAgent, isScoreReviewed } from '#lib/grading/agentSuggestions';
import { exerciseParts, restMax } from '#lib/grading/partScores';
import { isMcQuestion } from '#lib/grading/mcScore';
import { findVersion, hasSeveralVersions, versionIdOf } from '#lib/exam/versions';
import { BYTES_AAD, openJson } from '#lib/crypto/recordCodec';
import { base64ToUint8Array } from '#lib/crypto/aesGcm';
import type { ExerciseRecord, ExerciseScoreRecord } from '#lib/db/schema';
import { loadExam, loadScores, loadStudents, loadSubmission, loadSubmissions, studentName, studentsBySubmission, submissionLabel } from '../results';
import { answer, idPart, READ_TOOL } from './common';
import { blockedExercise } from './scores';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';


/** Where a score came from, in the words the agent reads. */
function provenance(row: ExerciseScoreRecord | undefined): string | undefined {
  if (!row) return undefined;
  if (row.decryptFailed) return 'unreadable';
  if (isAgentSuggestion(row.omrMeta)) return row.omrMeta?.reviewedAt ? 'ai-confirmed' : 'ai-suggestion';
  if (row.omrMeta?.source === 'omr') return isScoreReviewed(row.omrMeta) ? 'scan-verified' : 'scan-unverified';
  return 'teacher';
}

/** Whether the exercise's points are settled (the teacher's, or a confirmed AI suggestion) and whether AI tools may still write it (never MC questions). */
export function lockState(ex: ExerciseRecord, row: ExerciseScoreRecord | undefined) {
  const blocked = blockedExercise(ex, row);
  const confirmed = !!row && !row.decryptFailed && (isAgentSuggestion(row.omrMeta) ? !!row.omrMeta?.reviewedAt : blocked !== null);
  return { confirmed, locked_for_ai: isMcQuestion(ex) || blocked !== null };
}

export function exerciseView(ex: ExerciseRecord, row: ExerciseScoreRecord | undefined) {
  const parts = exerciseParts(ex);
  const rest = parts.length ? restMax(ex) : 0;
  // A lock is per exercise; a part the teacher confirmed alone is locked on its own (issue #237).
  const lock = lockState(ex, row);
  const partLock = (key: string) => (isAgentSuggestion(row?.omrMeta) && isHeldFromAgent(row?.omrMeta, key) ? { confirmed: isAgentPartConfirmed(row?.omrMeta, key), locked_for_ai: true } : lock);
  return {
    exercise_id: ex.id,
    name: ex.title || ex.name,
    max_points: ex.maxPoints,
    mc: isMcQuestion(ex) || undefined,
    parts: parts.length ? [...parts.map((p) => ({ label: p.label, max: p.max, points: row?.partScores?.[p.label] ?? undefined, ...partLock(p.label) })), ...(rest > 0 ? [{ label: '_', max: rest, points: row?.partScores?._ ?? undefined, ...partLock('_') }] : [])] : undefined,
    points: row?.decryptFailed ? undefined : row?.score,
    source: provenance(row),
    ai_note: row?.omrMeta?.agentNote,
    ...lock,
  };
}

/** Ids of the free-text exercises AI tools may no longer write (MC questions are always locked and left out); undefined when none. */
function lockedExercises(own: ExerciseRecord[], rows: ExerciseScoreRecord[]): string[] | undefined {
  const byExercise = new Map(rows.map((r) => [r.exerciseId, r]));
  const ids = own.filter((ex) => !isMcQuestion(ex) && blockedExercise(ex, byExercise.get(ex.id)) !== null).map((ex) => ex.id);
  return ids.length ? ids : undefined;
}

/** Statistics are anonymised server records: in hybrid mode the server still hands them to `results:read` and decides the admin switch itself (issue #480). */
export function requireStatisticsScope(ctx: Pick<StudentContext, 'scopes' | 'storageMode' | 'requested'>): void {
  if (ctx.storageMode === 'hybrid' && ctx.requested.has('results:read')) return;
  requireStudentScope(ctx, 'results:read');
}

export function registerResultTools(ctx: StudentContext): void {
  if (!ctx.requested.has('results:read')) return;

  ctx.server.registerTool(
    'results_list',
    {
      title: 'List results of an exam',
      description: `Per submission: points, maximum, percentage, grade, grading state, open AI suggestions and locked_for_ai (free-text exercises the teacher already graded or confirmed: AI tools can no longer write them). Students appear by name only with the students:read permission, otherwise as "Submission <id>". ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'results_list', async () => {
        requireStudentScope(ctx, 'results:read');
        const [{ exam, exercises }, submissions, scores, students] = await Promise.all([loadExam(ctx, args.exam_id), loadSubmissions(ctx, args.exam_id), loadScores(ctx, ctx.keys, args.exam_id), loadStudents(ctx, ctx.keys, args.exam_id)]);
        const computed = computeExamResults(exam, exercises, submissions, scores);
        const bySub = new Map(computed.stats.results.map((r) => [r.submissionId, r]));
        const who = await studentsBySubmission(ctx.keys, submissions, students);
        const several = hasSeveralVersions(exam);
        return {
          exam: { id: exam.id, title: exam.title, max_points: computed.totalMaxPoints, mean_points: computed.stats.meanPoints, grade_average: computed.stats.gradeAverage },
          submissions: submissions.map((sub) => {
            const result = bySub.get(sub.id);
            const own = scores.filter((s) => s.submissionId === sub.id);
            return {
              submission_id: sub.id,
              student: studentName(who.get(sub.id)) ?? submissionLabel(sub.id),
              version: several ? findVersion(exam, versionIdOf(sub, exam)).label : undefined,
              points: result ? round2(result.gradedPoints) : undefined,
              max_points: result ? round2(result.gradedMaxPoints) : undefined,
              percentage: result ? round2(result.percentage) : undefined,
              grade: result ? calculateGradeFromPercentage(result.percentage, exam.gradingKey)?.grade : undefined,
              state: gradingState(result),
              open_ai_suggestions: countUnconfirmedAgentScores(own) || undefined,
              unreadable_rows: own.filter((s) => s.decryptFailed).length || undefined,
              locked_for_ai: lockedExercises(exercisesOfRecord(exam, exercises, sub), own),
            };
          }),
        };
      }),
  );

  ctx.server.registerTool(
    'results_get',
    {
      title: 'Get one submission\'s points',
      description: `Per exercise of the submission's version: maximum, parts with their maxima, points, where the points came from (teacher, scan, ai-suggestion, ai-confirmed), the AI note, confirmed (the points are settled) and locked_for_ai (annotations_set and scores_suggest refuse it; MC questions are always locked). Check both before grading. With latex: true also each exercise's LaTeX, whose \\Loesung… parts are the rubric. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string(), latex: z.boolean().optional().describe("Also return each exercise's LaTeX (task and sample solution with the BE per part).") },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'results_get', async () => {
        requireStudentScope(ctx, 'results:read');
        const [{ exam, exercises }, sub, scores, students] = await Promise.all([loadExam(ctx, args.exam_id), loadSubmission(ctx, args.exam_id, args.submission_id), loadScores(ctx, ctx.keys, args.exam_id, args.submission_id), loadStudents(ctx, ctx.keys, args.exam_id)]);
        const who = await studentsBySubmission(ctx.keys, [sub], students);
        const byExercise = new Map(scores.map((s) => [s.exerciseId, s]));
        return {
          submission_id: sub.id,
          student: studentName(who.get(sub.id)) ?? submissionLabel(sub.id),
          version: hasSeveralVersions(exam) ? findVersion(exam, versionIdOf(sub, exam)).label : undefined,
          has_scan: sub.hasScan,
          // The rubric for a results:read token, which may read exam LaTeX but may lack exams:read and exercises:read.
          exercises: exercisesOfRecord(exam, exercises, sub).map((ex) => ({ ...exerciseView(ex, byExercise.get(ex.id)), latex_body: args.latex ? ex.latexBody : undefined })),
        };
      }),
  );

  ctx.server.registerTool(
    'statistics_get',
    {
      title: 'Get an exam\'s anonymised statistics',
      description: 'The exam\'s sealed statistics record (anonymous, shuffled rows; kept after results are deleted), opened locally.',
      inputSchema: { exam_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'statistics_get', async () => {
        requireStatisticsScope(ctx);
        const [row, k] = await Promise.all([ctx.api.get<{ payload_ciphertext_b64: string; payload_iv_b64: string; computed_at: string }>(`/exams/${idPart(args.exam_id)}/statistics`), ctx.keys.get()]);
        return openJson(k.key, base64ToUint8Array(row.payload_ciphertext_b64), base64ToUint8Array(row.payload_iv_b64), BYTES_AAD.examStats(args.exam_id), k.fallbackKeys);
      }),
  );
}
