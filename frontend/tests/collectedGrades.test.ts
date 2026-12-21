import { describe, expect, it } from 'vitest';
import type { CollectedConfig, CollectedPart, GradeItemRecord } from '../src/lib/db/schema';
import { COLLECTED_PRESETS, collectedGrade, collectedResult, collectedValues, defaultPreviousLesson, formatPeriods, lateJoiners, newCollectedConfig, parsePeriods, partCheck, partStatus, patchAbsences, patchParts, presetOf, relevantDates } from '../src/lib/gradebook/collected';

// Four quizzes with 4 points each, Tuesdays and Thursdays (issue #443).
const parts: CollectedPart[] = [
  { id: 'q1', title: 'Quiz 1', date: '2026-10-06', maxPoints: 4 },
  { id: 'q2', title: 'Quiz 2', date: '2026-10-13', maxPoints: 4 },
  { id: 'q3', title: 'Quiz 3', date: '2026-10-20', maxPoints: 4 },
  { id: 'q4', title: 'Quiz 4', date: '2026-10-27', maxPoints: 4 },
];
const lessons = [{ weekday: 2, periods: [3] }, { weekday: 4, periods: [5, 6] }];

function config(lessonBefore = COLLECTED_PRESETS.count, quizDay = COLLECTED_PRESETS.drop): CollectedConfig {
  return { parts, lessons, rules: { quizDay, lessonBefore } };
}

const scores = (q1?: number, q2?: number, q3?: number, q4?: number) => ({ parts: Object.fromEntries(Object.entries({ q1, q2, q3, q4 }).filter(([, v]) => v !== undefined).map(([k, v]) => [k, { points: v }])) });

describe('previous lesson', () => {
  it('is the latest lesson weekday before the part', () => {
    // 2026-10-13 is a Tuesday: the Thursday before.
    expect(defaultPreviousLesson('2026-10-13', lessons)).toBe('2026-10-08');
    expect(defaultPreviousLesson('2026-10-15', lessons)).toBe('2026-10-13');
    expect(defaultPreviousLesson('2026-10-15', [])).toBeUndefined();
  });

  it('takes a part\'s own date first', () => {
    const own = { ...parts[1], previousLesson: '2026-10-06' };
    expect(partStatus(own, lessons, { absences: ['2026-10-06'] })).toBe('absentBefore');
    expect(partStatus(parts[1], lessons, { absences: ['2026-10-06'] })).toBe('missing');
  });
});

describe('collectedResult', () => {
  it('counts every part and a missing score as 0', () => {
    const r = collectedResult(config(), scores(4, 2, 3));
    expect(r).toMatchObject({ achieved: 9, possible: 16 });
    expect(r.parts.map((p) => p.status)).toEqual(['present', 'present', 'present', 'missing']);
  });

  it('a: absent on quiz day drops the part', () => {
    const r = collectedResult(config(), { ...scores(4, 2, 3), absences: ['2026-10-27'] });
    expect(r).toMatchObject({ achieved: 9, possible: 12 });
    expect(r.parts[3]).toMatchObject({ status: 'absentQuizDay', maxCounted: 0 });
  });

  // Absent on Thursday 2026-10-15, the lesson before quiz 3 (2026-10-20 is a Tuesday).
  const before = { absences: ['2026-10-15'] };

  it('b: absent before drops the part', () => {
    expect(collectedResult(config(COLLECTED_PRESETS.drop), { ...scores(4, 2, 3, 2), ...before })).toMatchObject({ achieved: 8, possible: 12 });
  });

  it('c: absent before drops the maximum but keeps the points as bonus', () => {
    const r = collectedResult(config(COLLECTED_PRESETS.dropBonus), { ...scores(4, 2, 3, 2), ...before });
    expect(r).toMatchObject({ achieved: 11, possible: 12 });
    expect(r.parts[2].bonus).toBe(true);
  });

  it('d: absent before counts half the maximum with the points', () => {
    expect(collectedResult(config(COLLECTED_PRESETS.halfBonus), { ...scores(4, 2, 3, 2), ...before })).toMatchObject({ achieved: 11, possible: 14 });
  });

  it('e: absent before counts only when it beats the own average', () => {
    // Others: 8 of 12 = 66.7 %; 3 of 4 = 75 % helps, 2 of 4 = 50 % does not.
    expect(collectedResult(config(COLLECTED_PRESETS.ifBetter), { ...scores(4, 2, 3, 2), ...before })).toMatchObject({ achieved: 11, possible: 16 });
    expect(collectedResult(config(COLLECTED_PRESETS.ifBetter), { ...scores(4, 2, 2, 2), ...before })).toMatchObject({ achieved: 8, possible: 12 });
  });

  it('compares conditional parts only with the parts that count without condition', () => {
    const r = collectedResult(config(COLLECTED_PRESETS.ifBetter), { ...scores(2, 4, 4, 2), absences: ['2026-10-15', '2026-10-08'] });
    // Base: q1 + q4 = 4 of 8 = 50 %; q2 and q3 at 100 % both count.
    expect(r).toMatchObject({ achieved: 12, possible: 16 });
  });

  it('absence on the quiz day wins over the lesson before', () => {
    const r = collectedResult(config(COLLECTED_PRESETS.count), { ...scores(4, 2), absences: ['2026-10-15', '2026-10-20'] });
    expect(r.parts[2].status).toBe('absentQuizDay');
  });

  it('has no percentage while nothing counts', () => {
    expect(collectedResult({ ...newCollectedConfig(), parts: [parts[0]] }, { absences: [parts[0].date] }).percent).toBeNull();
  });
});

describe('grade and edits', () => {
  it('reads the percentage through the item key, above 100 % as 100 %', () => {
    expect(collectedGrade(120, {}, { scale: 'grades' })).toBe(1);
    expect(collectedGrade(null, {}, { scale: 'grades' })).toBeUndefined();
  });

  it('counts a decimal key label as a whole grade (#467)', () => {
    const key = (grade: string) => ({ preset: 'custom' as const, cutoffs: [{ grade, label: grade, minPercentage: 90 }, { grade: '6', label: '6', minPercentage: 0 }] });
    expect(collectedGrade(95, { gradingKey: key('1,5') }, { scale: 'grades' })).toBe(1);
    expect(collectedGrade(95, { gradingKey: key('2,7') }, { scale: 'grades' })).toBe(3);
  });

  it('names presets and custom actions', () => {
    expect(presetOf(COLLECTED_PRESETS.halfBonus)).toBe('halfBonus');
    expect(presetOf({ maxShare: 0.5, keepPoints: false, onlyIfBetter: false })).toBe('custom');
  });

  it('patches points and absences', () => {
    expect(patchParts({ q1: { points: 1 } }, { q1: null, q2: 3 })).toEqual({ q2: { points: 3 } });
    expect(patchParts({ q1: { points: 1 } }, { q1: null })).toBeUndefined();
    expect(patchAbsences(['2026-10-20'], ['2026-10-06'], ['2026-10-20'])).toEqual(['2026-10-06']);
  });

  it('lists the dates absences matter on', () => {
    expect([...relevantDates({ ...config(), parts: [parts[1]] })].sort((a, b) => a.localeCompare(b))).toEqual(['2026-10-08', '2026-10-13']);
  });

  it('reads and writes lesson periods', () => {
    expect(parsePeriods('5-6, 8')).toEqual([5, 6, 8]);
    expect(parsePeriods('5–6 x')).toEqual([5, 6]);
    expect(formatPeriods([1, 3, 4, 5])).toBe('1, 3–5');
  });
});

describe('collected values follow the date (issue #443 review)', () => {
  it('leaves parts dated after today out', () => {
    const item: GradeItemRecord = { id: 'i', courseId: 'c', type: 'collected', title: 'S', weight: 1, collected: config() };
    const data = scores(4, 4);
    expect(collectedValues(item, { scale: 'grades' }, data, '2026-10-13').percent).toBe(100);
    expect(collectedValues(item, { scale: 'grades' }, data, '2026-10-27').percent).toBe(50);
  });
});

describe('entries to check (issue #443 manual test)', () => {
  // Quiz 2 on 2026-10-13; its lesson before is 2026-10-08.
  const check = (data: Parameters<typeof collectedResult>[1]) => partCheck(collectedResult(config(), data, '2026-12-01').parts.find((p) => p.partId === 'q2'));

  it('flags points despite missing the quiz day, 0 included', () => {
    expect(check({ ...scores(4, 3, 4, 4), absences: ['2026-10-13'] })).toBe('absentWithPoints');
    expect(check({ ...scores(4, 0, 4, 4), absences: ['2026-10-13'] })).toBe('absentWithPoints');
    expect(check({ ...scores(4, undefined, 4, 4), absences: ['2026-10-13'] })).toBeUndefined();
  });

  it('flags a present student without points or with 0, also after missing the lesson before', () => {
    expect(check(scores(4, undefined, 4, 4))).toBe('noPoints');
    expect(check(scores(4, 0, 4, 4))).toBe('zeroPoints');
    expect(check({ ...scores(4, undefined, 4, 4), absences: ['2026-10-08'] })).toBe('noPoints');
    expect(check(scores(4, 3, 4, 4))).toBeUndefined();
  });

  it('leaves a part that does not count yet alone', () => {
    expect(partCheck(collectedResult(config(), scores(4), '2026-10-07').parts.find((p) => p.partId === 'q2'))).toBeUndefined();
  });
});

describe('late joiners (review of #443)', () => {
  it('only students added after the first roster join late', () => {
    const joined = lateJoiners([{ studentId: 'a', joinedOn: '2026-12-01' }, { studentId: 'b', joinedOn: '2026-12-01' }, { studentId: 'c', joinedOn: '2026-12-10' }, { studentId: 'd' }]);
    // A course set up in December keeps its October quizzes for the first roster.
    expect([...joined]).toEqual([['c', '2026-12-10']]);
    expect(lateJoiners([]).size).toBe(0);
  });

  it('parts before a late join neither count nor get flagged', () => {
    const r = collectedResult(config(), scores(undefined, undefined, 3, 4), '2026-12-01', '2026-10-20');
    expect(r.parts.map((p) => p.partId)).toEqual(['q3', 'q4']);
    expect(r.percent).toBe(87.5);
    expect(r.parts.filter((p) => partCheck(p))).toEqual([]);
  });
});
