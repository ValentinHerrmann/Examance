/** The one API <-> ExerciseRecord mappers, pure so the agent bridge (issue #361) can use them. */
import type { ExerciseRecord } from '#lib/db/schema';
import { normalizeMcExercise, serializeMcAnswers } from '#lib/grading/mcExerciseHash';

/** The one API -> ExerciseRecord mapper; use it for every exercise payload. Hand-rolled copies dropped variantKey/exerciseGroupId/isCurrent, making variants indistinguishable and overwriting the full IndexedDB record. */
export function mapApiToExerciseRecord(raw: any): ExerciseRecord {
  const baseRecord: ExerciseRecord = {
    id: raw.id,
    teacherId: raw.teacher_id || raw.teacherId,
    examId: raw.exam_id || raw.examId,
    orderIndex: raw.order_index ?? raw.orderIndex ?? 0,
    subIndex: raw.sub_index ?? raw.subIndex,
    mcGroupId: raw.mc_group_id || raw.mcGroupId,
    versionId: raw.version_id ?? raw.versionId,
    title: raw.name || raw.title || 'Exercise',
    name: raw.name || raw.title,
    latexBody: raw.latex_body || raw.latexBody || '',
    codeWithheld: raw.code_withheld ?? raw.codeWithheld ?? undefined,
    maxPoints: raw.max_points ?? raw.maxPoints ?? 0,
    topicTag: raw.topic_tag || raw.topicTag,
    grade: raw.grade,
    subject: raw.subject,
    version: raw.version || 1,
    exerciseGroupId: raw.exercise_group_id || raw.exerciseGroupId,
    variantKey: raw.variant_key || raw.variantKey,
    isCurrent: raw.is_current ?? raw.isCurrent ?? true,
    createdAt: raw.created_at || raw.createdAt,
    updatedAt: raw.updated_at || raw.updatedAt,
    questionType: raw.question_type || raw.questionType || 'free_text',
    options: raw.options || [],
    correctAnswers: raw.correct_answers || raw.correctAnswers || [],
    penalty: raw.penalty || 0,
    latexTitle: (raw.latex_title ?? raw.latexTitle) === true,
    isShared: raw.is_shared ?? raw.isShared ?? false,
    groupCopied: raw.group_copied ?? raw.groupCopied ?? false,
    groupFavorite: raw.group_favorite ?? raw.groupFavorite ?? false,
    groupArchivedAt: raw.group_archived_at ?? raw.groupArchivedAt ?? undefined,
    groupShareAsked: raw.group_share_asked ?? raw.groupShareAsked ?? false,
  };

  return normalizeMcExercise(baseRecord);
}

export function mapExerciseRecordToApi(ex: ExerciseRecord): any {
  return {
    id: ex.id,
    name: ex.title || ex.name || 'Exercise',
    // Withheld code stays withheld (null body); the server then keeps max_points as sent.
    latex_body: ex.codeWithheld ? null : ex.latexBody || '',
    code_withheld: ex.codeWithheld ?? false,
    max_points: ex.maxPoints,
    topic_tag: ex.topicTag,
    grade: ex.grade,
    subject: ex.subject,
    question_type: ex.questionType || 'free_text',
    // The backend stores the answer key as a JSON object; sending the raw `correctAnswers` array is rejected with a 422. `options` is not a field on ExerciseCreate at all — it travels inside correct_answers.
    correct_answers: serializeMcAnswers(ex),
    penalty: ex.penalty || 0,
    latex_title: ex.latexTitle === true,
    exercise_group_id: ex.exerciseGroupId,
    variant_key: ex.variantKey,
  };
}
