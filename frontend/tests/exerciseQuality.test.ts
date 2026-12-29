import { describe, expect, it } from 'vitest';
import { aggregateExercises, type ExerciseQualityInput } from '#lib/analytics/exerciseQuality';
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord } from '#lib/db/schema';

const exercise = (id: string, extra: Partial<ExerciseRecord> = {}) => ({ id, name: id, maxPoints: 10, ...extra }) as ExerciseRecord;
const score = (exerciseId: string, value: number, submissionId = 's') => ({ exerciseId, submissionId, score: value }) as ExerciseScoreRecord;

function input(extra: Partial<ExerciseQualityInput>): ExerciseQualityInput {
  return {
    exams: [{ id: 'e1', title: 'Mechanik' }, { id: 'e2', title: 'Alt' }] as ExamRecord[],
    deletedExamIds: new Set(['e2']),
    exercises: [],
    examExercises: [],
    scores: [],
    gradedSubmissionIds: new Set(['s']),
    openable: new Set<string>(),
    ...extra,
  };
}

describe('exercise quality across exams', () => {
  it('lists the weakest exercise first and unscored ones last', () => {
    const exercises = ['strong', 'none', 'weak', 'middle'].map((id) => exercise(id));
    const { exerciseStats } = aggregateExercises(
      input({
        exercises,
        examExercises: exercises.map((e) => ({ examId: 'e1', exerciseId: e.id })),
        scores: [score('strong', 9), score('weak', 2), score('middle', 7), score('none', 1, 'ungraded')],
      }),
    );
    expect(exerciseStats.map((e) => e.name)).toEqual(['weak', 'middle', 'strong', 'none']);
    expect(exerciseStats.map((e) => e.flaggedProblematic)).toEqual([true, false, false, false]);
  });

  it('names the exams of a row, marks deleted ones and opens only real exercises', () => {
    const { exerciseStats } = aggregateExercises(
      input({
        exercises: [exercise('a', { name: 'Pendel' }), exercise('b', { name: 'Pendel' })],
        examExercises: [{ examId: 'e1', exerciseId: 'a' }, { examId: 'e2', exerciseId: 'b' }, { examId: 'gone', exerciseId: 'b' }],
        openable: new Set(['b']),
      }),
    );
    expect(exerciseStats[0].exams).toEqual([{ id: 'e2', title: 'Alt', deleted: true }, { id: 'e1', title: 'Mechanik', deleted: false }]);
    expect(exerciseStats[0].exerciseId).toBe('b');
  });
});
