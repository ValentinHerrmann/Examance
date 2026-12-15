/** Kept exam statistics (issue #238): the record carries no link to a student and reproduces the exam's statistics. */
import { describe, expect, it } from 'vitest';
import { computeExamResults } from '#lib/analytics/examResults';
import { mergeKeptStatistics } from '#lib/analytics/keptStatistics';
import { buildStatisticsSnapshot, remapSnapshot, snapshotRecords, type StatisticsSnapshot } from '#lib/analytics/statisticsSnapshot';
import { hasUnreadable, rebuildAction } from '#lib/analytics/statisticsRebuild';
import type { MaybeUndecryptable } from '#lib/db/decryptGuard';
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from '#lib/db/schema';

const exam = { id: 'exam-1', teacherId: 't', title: 'SA 1', lehrernachname: 'Muster', retentionUntil: '2027-01-01', compilationStatus: 'compiled', createdAt: '2026-01-01' } as ExamRecord;
const exercises = [
  { id: 'ex-a', name: 'A', maxPoints: 10, questionType: 'free_text', penalty: 0 },
  { id: 'ex-b', name: 'B', maxPoints: 4, questionType: 'mc', penalty: 0 },
] as ExerciseRecord[];
const submissions = [
  { id: 'sub-1', examId: 'exam-1', pseudonymHmac: 'p'.repeat(64), totalScore: 12, createdAt: '2026-02-01', scanCt: new Uint8Array([1]) },
  { id: 'sub-2', examId: 'exam-1', pseudonymHmac: 'q'.repeat(64), totalScore: 5, createdAt: '2026-02-02' },
  { id: 'sub-3', examId: 'exam-1', pseudonymHmac: 'r'.repeat(64), createdAt: '2026-02-03' },
] as SubmissionRecord[];
const scores = [
  { id: 's1', submissionId: 'sub-1', exerciseId: 'ex-a', score: 9 },
  { id: 's2', submissionId: 'sub-1', exerciseId: 'ex-b', score: 3, selectedOptions: [1], omrMeta: { confidence: 0.9 } },
  { id: 's3', submissionId: 'sub-2', exerciseId: 'ex-a', score: 5 },
] as ExerciseScoreRecord[];

describe('statistics snapshot', () => {
  it('holds no pseudonym, submission id, scan, OMR data or teacher name', () => {
    const snap = buildStatisticsSnapshot(exam, exercises, submissions, scores)!;
    const text = JSON.stringify(snap);
    for (const secret of ['p'.repeat(64), 'q'.repeat(64), 'sub-1', 'sub-2', 'confidence', 'Muster', 'scanCt']) {
      expect(text).not.toContain(secret);
    }
    expect(snap.rows).toHaveLength(2);
  });

  it('reproduces the exam statistics from the stand-in rows', () => {
    const live = computeExamResults(exam, exercises, submissions, scores).stats;
    const records = snapshotRecords(buildStatisticsSnapshot(exam, exercises, submissions, scores)!);
    const kept = computeExamResults(records.exam, records.exercises, records.submissions, records.scores).stats;
    expect(kept.summary).toEqual(live.summary);
    expect(kept.gradeBuckets).toEqual(live.gradeBuckets);
  });

  it('is null when nothing is graded, so it never replaces a kept record', () => {
    expect(buildStatisticsSnapshot(exam, exercises, [submissions[2]], [])).toBeNull();
  });

  it('follows an import id map', () => {
    const snap = remapSnapshot(buildStatisticsSnapshot(exam, exercises, submissions, scores)!, 'exam-2', (id) => `${id}-new`);
    expect(snap.exam.id).toBe('exam-2');
    expect(snap.exercises.map((ex) => ex.id)).toEqual(['ex-a-new', 'ex-b-new']);
    expect(snap.rows.every((row) => Object.keys(row.scores).every((id) => id.endsWith('-new')))).toBe(true);
  });

  it('counts a record only for exams without results here', () => {
    const snapshot = buildStatisticsSnapshot(exam, exercises, submissions, scores)!;
    const stored = [{ id: 'r1', examId: 'exam-1', keepAfterExamDelete: true, snapshot }];
    const input = { exams: [exam], exercises, examExercises: [], submissions, scores };
    expect(mergeKeptStatistics(input, stored).statsOnlyExamIds.size).toBe(0);
    const purged = mergeKeptStatistics({ ...input, exams: [], submissions: [], scores: [] }, stored);
    expect(purged.deletedExams).toHaveLength(1);
    expect(purged.submissions).toHaveLength(2);
  });

  it('drops ungraded live papers of a record-backed exam instead of counting them twice (regression #471)', () => {
    const snapshot = buildStatisticsSnapshot(exam, exercises, submissions, scores)!;
    const stored = [{ id: 'r1', examId: 'exam-1', keepAfterExamDelete: false, snapshot }];
    const fresh = [{ id: 'sub-new', examId: 'exam-1', pseudonymHmac: 's'.repeat(64), createdAt: '2026-03-01' }] as SubmissionRecord[];
    const merged = mergeKeptStatistics({ exams: [exam], exercises, examExercises: [], submissions: fresh, scores: [] }, stored);
    expect(merged.statsOnlyExamIds.has('exam-1')).toBe(true);
    expect(merged.submissions).toHaveLength(2);
    expect(merged.submissions.some((s) => s.id === 'sub-new')).toBe(false);
  });
});

describe('rebuildAction', () => {
  const base = { local: true, purged: false, hasRows: true, graded: true, hadRows: true, clearWhenEmpty: true, unreadable: false };

  it('never touches the record from a hybrid browser without results (regression: it was overwritten or deleted)', () => {
    expect(rebuildAction({ ...base, hasRows: false, graded: false, hadRows: false })).toBe('skip');
  });

  it('never touches the record of a server exam whose results retention erased (regression)', () => {
    expect(rebuildAction({ ...base, local: false, purged: true })).toBe('skip');
    expect(rebuildAction({ ...base, local: false, purged: true, hasRows: false, graded: false })).toBe('skip');
  });

  it('a hybrid purge stamp does not freeze the browser that still holds the results', () => {
    expect(rebuildAction({ ...base, purged: true })).toBe('put');
  });

  it('clears only after the teacher emptied the exam', () => {
    expect(rebuildAction({ ...base, hasRows: false, graded: false })).toBe('delete');
    expect(rebuildAction({ ...base, local: false, hasRows: false, graded: false, hadRows: false })).toBe('delete');
    expect(rebuildAction({ ...base, graded: false })).toBe('skip');
    expect(rebuildAction({ ...base, hasRows: false, graded: false, clearWhenEmpty: false })).toBe('skip');
  });

  it('never rebuilds from results that did not all decrypt (regression #290: the record lost papers)', () => {
    expect(rebuildAction({ ...base, unreadable: true })).toBe('skip');
    expect(rebuildAction({ ...base, local: false, unreadable: true })).toBe('skip');
    expect(rebuildAction({ ...base, hasRows: false, graded: false, unreadable: true })).toBe('skip');
  });
});

describe('hasUnreadable', () => {
  type Row = MaybeUndecryptable;
  interface View { exam: Row; exercises: (Row & { id: string })[]; submissions: Row[]; scores: (Row & { exerciseId: string })[] }
  const ok: View = { exam: {}, exercises: [{ id: 'ex-a' }], submissions: [{}], scores: [{ exerciseId: 'ex-a' }] };
  const check = (v: Partial<View>) => {
    const m = { ...ok, ...v };
    return hasUnreadable(m.exam, m.exercises, m.submissions, m.scores);
  };

  it('flags an unreadable exam, exercise, submission or score of the exam', () => {
    expect(check({})).toBe(false);
    expect(check({ exam: { decryptFailed: 'error' } })).toBe(true);
    expect(check({ exercises: [{ id: 'ex-a', decryptFailed: 'error' }] })).toBe(true);
    expect(check({ submissions: [{ decryptFailed: 'locked' }] })).toBe(true);
    expect(check({ scores: [{ exerciseId: 'ex-a', decryptFailed: 'error' }] })).toBe(true);
  });

  it('ignores an unreadable score of an exercise no longer in the exam', () => {
    expect(check({ scores: [{ exerciseId: 'gone', decryptFailed: 'error' }] })).toBe(false);
  });
});

describe('statistics snapshot with exam versions (issues #339, #348)', () => {
  const versions = [
    { id: 'v-a', kind: 'group', label: 'A', orderIndex: 0 },
    { id: 'v-b', kind: 'group', label: 'B', orderIndex: 1 },
  ] as ExamRecord['versions'];
  const versioned = { ...exam, versions } as ExamRecord;
  // ex-a is linked in both versions; ex-b only in A, ex-c only in B.
  const links = [
    { ...exercises[0], versionId: 'v-a' },
    { ...exercises[1], versionId: 'v-a' },
    { ...exercises[0], versionId: 'v-b' },
    { id: 'ex-c', name: 'C', maxPoints: 6, questionType: 'free_text', penalty: 0, versionId: 'v-b' },
  ] as ExerciseRecord[];
  const subs = [
    { id: 'sub-a', examId: 'exam-1', pseudonymHmac: 'a'.repeat(64), totalScore: 12, createdAt: '2026-02-01', versionId: 'v-a' },
    { id: 'sub-b', examId: 'exam-1', pseudonymHmac: 'b'.repeat(64), totalScore: 13, createdAt: '2026-02-01', versionId: 'v-b' },
  ] as SubmissionRecord[];
  const subScores = [
    { id: 'x1', submissionId: 'sub-a', exerciseId: 'ex-a', score: 8 },
    { id: 'x2', submissionId: 'sub-a', exerciseId: 'ex-b', score: 4 },
    { id: 'x3', submissionId: 'sub-b', exerciseId: 'ex-a', score: 10 },
    { id: 'x4', submissionId: 'sub-b', exerciseId: 'ex-c', score: 3 },
  ] as ExerciseScoreRecord[];

  it('writes v2 with versions, row labels and each exercise once with its versions', () => {
    const snap = buildStatisticsSnapshot(versioned, links, subs, subScores)!;
    expect(snap.v).toBe(2);
    expect(snap.versions).toEqual([{ id: 'v-a', label: 'A', kind: 'group' }, { id: 'v-b', label: 'B', kind: 'group' }]);
    expect(snap.exercises.map((ex) => [ex.id, ex.versionIds])).toEqual([['ex-a', ['v-a', 'v-b']], ['ex-b', ['v-a']], ['ex-c', ['v-b']]]);
    expect(snap.rows.map((row) => row.version).sort((a, b) => String(a).localeCompare(String(b)))).toEqual(['A', 'B']);
  });

  it('leaves out rows a paper kept from another version', () => {
    // sub-b was moved from A to B: its checked answer to ex-b (A only) stays stored but must not reach the statistics.
    const snap = buildStatisticsSnapshot(versioned, links, subs, [...subScores, { id: 'x5', submissionId: 'sub-b', exerciseId: 'ex-b', score: 2 } as ExerciseScoreRecord])!;
    expect(snap.rows.find((row) => row.version === 'B')?.scores).toEqual({ 'ex-a': 10, 'ex-c': 3 });
  });

  it('keeps the v1 shape for a single-version exam', () => {
    const snap = buildStatisticsSnapshot(exam, exercises, submissions, scores)!;
    expect(snap.versions).toBeUndefined();
    expect(snap.rows.every((row) => row.version === undefined)).toBe(true);
    expect(snap.exercises.every((ex) => ex.versionIds === undefined)).toBe(true);
  });

  it('reads v2 back with each paper scored against its own version', () => {
    const live = computeExamResults(versioned, links, subs, subScores);
    const records = snapshotRecords(buildStatisticsSnapshot(versioned, links, subs, subScores)!);
    const kept = computeExamResults(records.exam, records.exercises, records.submissions, records.scores);
    expect(kept.stats.summary).toEqual(live.stats.summary);
    expect([...(kept.maxPointsByVersion ?? new Map())]).toEqual([['v-a', 14], ['v-b', 16]]);
  });

  it('reads a v1 record written before versions', () => {
    const v1 = { v: 1, computedAt: '2026-03-01T00:00:00.000Z', exam: { id: 'exam-1', title: 'SA 1' }, exercises: [{ id: 'ex-a', maxPoints: 10 }], rows: [{ total: 7, scores: { 'ex-a': 7 } }] } as unknown as StatisticsSnapshot;
    const records = snapshotRecords(v1);
    expect(records.exam.versions).toBeUndefined();
    expect(records.submissions[0].versionId).toBeUndefined();
    expect(computeExamResults(records.exam, records.exercises, records.submissions, records.scores).stats.results[0].percentage).toBe(70);
  });

  it('remaps version ids on import', () => {
    const snap = remapSnapshot(buildStatisticsSnapshot(versioned, links, subs, subScores)!, 'exam-2', (id) => `${id}-new`);
    expect(snap.versions?.map((v) => v.id)).toEqual(['v-a-new', 'v-b-new']);
    expect(snap.exercises.find((ex) => ex.id === 'ex-a-new')?.versionIds).toEqual(['v-a-new', 'v-b-new']);
  });
});
