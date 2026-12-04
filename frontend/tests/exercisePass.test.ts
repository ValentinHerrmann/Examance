import { describe, expect, it } from 'vitest';
import { examOrder, examRank, gradingPassOrder, nextOpenIndex, nextOpenUnit, objectionPassOrder, passUnits, studentNeedsGrading, unitKeeps, unitOpen, type PassStudent } from '../src/lib/grading/exercisePass';
import { REST_KEY } from '../src/lib/grading/partScores';

const body = String.raw`\begin{Teilaufgabe}{Eins}\BE\BE\end{Teilaufgabe}
\begin{Teilaufgabe}{Zwei}\BE\BE\BE\end{Teilaufgabe}`;
const plain = { id: 'ex-1', maxPoints: 4 };
const parted = { id: 'ex-2', maxPoints: 5, latexBody: body };
const whole = { exerciseId: 'ex-1', partKey: null };

const student = (id: string, rows: PassStudent['rows'] = [], hasExercise = true): PassStudent => ({ id, hasExercise, rows });
const scored = (exerciseId: string, score: number) => ({ exerciseId, score });
const ai = (exerciseId: string, reviewedAt?: string) => ({ exerciseId, score: 2, omrMeta: { source: 'agent' as const, ...(reviewedAt ? { reviewedAt } : {}) } as never });

describe('exercise pass units (issue #236)', () => {
  it('has one unit per exercise, or one per part when graded part by part', () => {
    expect(passUnits(plain, true)).toEqual([whole]);
    expect(passUnits(parted, false)).toEqual([{ exerciseId: 'ex-2', partKey: null }]);
    expect(passUnits(parted, true).map((u) => u.partKey)).toEqual(['a', 'b']);
  });

  it('adds the rest when it carries points and skips MC questions', () => {
    expect(passUnits({ ...parted, maxPoints: 6 }, true).map((u) => u.partKey)).toEqual(['a', 'b', REST_KEY]);
    expect(passUnits({ id: 'mc', maxPoints: 1, questionType: 'mc' }, false)).toEqual([]);
  });

  it('counts a stored 0 as graded and a missing part as open', () => {
    expect(unitOpen(plain, whole, scored('ex-1', 0) as never)).toBe(false);
    expect(unitOpen(plain, whole, undefined)).toBe(true);
    const half = { exerciseId: 'ex-2', partScores: { a: 1 } };
    expect(unitOpen(parted, { exerciseId: 'ex-2', partKey: 'a' }, half)).toBe(false);
    expect(unitOpen(parted, { exerciseId: 'ex-2', partKey: 'b' }, half)).toBe(true);
    expect(unitOpen(parted, { exerciseId: 'ex-2', partKey: null }, half)).toBe(true);
  });

  it('treats a typed total of an exercise with parts as grading its parts', () => {
    expect(unitOpen(parted, { exerciseId: 'ex-2', partKey: 'b' }, scored('ex-2', 3) as never)).toBe(false);
  });
});

describe('grading pass order', () => {
  const students = [
    student('s1', [scored('ex-1', 3) as never]),
    student('s2'),
    student('s3', [ai('ex-1')]),
    student('s4', [ai('ex-1', '2026-01-01')]),
    student('s5', [], false),
    student('s6'),
  ];

  it('walks every student with the exercise, graded or not, and marks the open AI suggestions and ungraded ones', () => {
    const { order, open, aiOpen } = gradingPassOrder('exam', plain, whole, students);
    expect(new Set(order)).toEqual(new Set(['s1', 's2', 's3', 's4', 's6']));
    expect(new Set(open)).toEqual(new Set(['s2', 's3', 's6']));
    expect(open).toEqual(order.filter((id) => open.includes(id)));
    expect(aiOpen).toBe(1);
  });

  it('uses one stable exam-wide order: the same for every exercise and after a reload', () => {
    const many = Array.from({ length: 30 }, (_, i) => student(`s${i}`));
    const a = gradingPassOrder('exam', plain, whole, many).order;
    expect(gradingPassOrder('exam', plain, whole, many).order).toEqual(a);
    expect(gradingPassOrder('exam', { ...plain, id: 'ex-9' }, { exerciseId: 'ex-9', partKey: null }, many).order).toEqual(a);
    expect(a).toEqual(examOrder('exam', many.map((st) => st.id)));
    expect(examRank('exam', 's1')).toBe(examRank('exam', 's1'));
  });

  it('keeps the exam order when a view skips students without the exercise', () => {
    const many = Array.from({ length: 10 }, (_, i) => student(`s${i}`, [], i % 3 !== 0));
    const all = examOrder('exam', many.map((st) => st.id));
    expect(gradingPassOrder('exam', plain, whole, many).order).toEqual(all.filter((id) => !['s0', 's3', 's6', 's9'].includes(id)));
  });

  it('finds the next open student after a position without wrapping around', () => {
    const order = ['a', 'b', 'c', 'd'];
    const open = new Set(['a', 'c']);
    expect(nextOpenIndex(order, open, -1)).toBe(0);
    expect(nextOpenIndex(order, open, 0)).toBe(2);
    expect(nextOpenIndex(order, open, 2)).toBe(-1);
  });

  it('counts a student of the full review as open while any non-MC exercise is open', () => {
    const mc = { id: 'mc', maxPoints: 1, questionType: 'mc' };
    expect(studentNeedsGrading([plain, mc], [scored('ex-1', 2) as never])).toBe(false);
    expect(studentNeedsGrading([plain, mc], [ai('ex-1')])).toBe(true);
    expect(studentNeedsGrading([plain, parted], [scored('ex-1', 2) as never])).toBe(true);
  });
});

describe('objection pass order', () => {
  const item = (key: string, extra: Record<string, unknown> = {}) => ({ key, objection: 'Why?', reply: '', pointsBefore: 2, pointsAfter: 2, ...extra });
  const rows = [
    { submissionId: 's2', submittedAt: '2026-02-02', items: [item('ex-2#a')] },
    { submissionId: 's1', submittedAt: '2026-02-01', items: [item('ex-2#b'), item('ex-1')] },
    { submissionId: 's3', submittedAt: '2026-01-01', items: [item('ex-2#a', { draft: 'Held reply' })] },
    { submissionId: 's4', submittedAt: '2026-01-02', items: [item('ex-2#a', { pointsAfter: 3 })] },
    { submissionId: null, submittedAt: '2026-01-01', items: [item('ex-2')] },
  ];

  it('walks unanswered objections of the unit, oldest first; a held reply or a points change answers', () => {
    expect(objectionPassOrder({ exerciseId: 'ex-2', partKey: null }, rows)).toEqual(['s1', 's2']);
    expect(objectionPassOrder({ exerciseId: 'ex-2', partKey: 'a' }, rows)).toEqual(['s2']);
    expect(objectionPassOrder(whole, rows)).toEqual(['s1']);
  });
});

describe('next open unit and the stepper filter', () => {
  const units = [{ exerciseId: 'a', partKey: null }, { exerciseId: 'b', partKey: null }, { exerciseId: 'c', partKey: null }];

  it('finds the next unit with open students, wrapping around', () => {
    const open = new Map([['a', 2], ['b', 0], ['c', 0]]);
    expect(nextOpenUnit(units, units[0], (u) => open.get(u.exerciseId) ?? 0)).toBeNull();
    expect(nextOpenUnit(units, units[1], (u) => open.get(u.exerciseId) ?? 0)).toEqual(units[0]);
  });

  it('keeps only the unit exercise, and for a part only that part', () => {
    expect(unitKeeps(whole)({ id: 'ex-1' }, 'a')).toBe(true);
    expect(unitKeeps(whole)({ id: 'ex-2' }, null)).toBe(false);
    expect(unitKeeps({ exerciseId: 'ex-2', partKey: 'a' })({ id: 'ex-2' }, 'b')).toBe(false);
  });
});

// Issue #237: a part pass counts a student as open while the suggestion for that part is unconfirmed.
describe('part passes and AI suggestions', () => {
  it('counts a suggestion as open for a part until that part is confirmed', () => {
    const partA = { exerciseId: 'ex-2', partKey: 'a' };
    const row = (partsReviewedAt?: Record<string, string>) => [{ exerciseId: 'ex-2', partScores: { a: 1, b: 2 }, omrMeta: { source: 'agent' as const, confidence: 'high', ...(partsReviewedAt ? { partsReviewedAt } : {}) } as never }];
    const { open, aiOpen } = gradingPassOrder('exam', parted, partA, [student('open', row()), student('done', row({ a: 't' }))]);
    expect(aiOpen).toBe(1);
    expect(open).toEqual(['open']);
    expect(gradingPassOrder('exam', parted, { exerciseId: 'ex-2', partKey: 'b' }, [student('done', row({ a: 't' }))]).aiOpen).toBe(1);
  });
});
