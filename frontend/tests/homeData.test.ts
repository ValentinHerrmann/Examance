import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { describe, expect, it, vi } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, GradingReviewRecord, RubricContent } from '../src/lib/db/schema';
import type { ExamSummary } from '../src/lib/exam/examMapping';
import { homeView, loadHome, objectionTasks, sheetUseTasks, type HomeParts } from '../src/lib/home/homeData';
import type { RosterData } from '../src/lib/courses/courseRoster';
import { api } from '../src/lib/api/client';
import { reviewRepository } from '../src/lib/repositories/reviewRepository';
import { loadReviewSources } from '../src/lib/sharing/reviewService';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/lib/stores/session', async (importOriginal) => ({ ...(await importOriginal<object>()), isAuthenticated: (await import('svelte/store')).readable(true) }));
vi.mock('../src/lib/stores/storagePolicy', async (importOriginal) => ({ ...(await importOriginal<object>()), resultsAreLocal: () => false }));
vi.mock('../src/lib/courses/courseRoster', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadRoster: vi.fn(async () => ({ courses: [], students: [], enrolments: [] })),
}));
// The Objections tab's real overview runs on these sources: no live link, one v2 submission "s1" whose student key is "k1".
vi.mock('../src/lib/sharing/reviewService', () => ({
  sessionKey: vi.fn(async () => null),
  loadReviewSources: vi.fn(async () => ({ shares: [], rows: [], students: [], items: [], itemKeys: new Set() })),
  openThread: vi.fn(),
}));
vi.mock('../src/lib/repositories/submissionRepository', () => ({
  submissionRepository: { getByExamId: vi.fn(async () => [{ id: 's1', examId: 'e1', pseudonymHmac: 'k1', pseudonymVersion: 2 }]) },
}));
vi.mock('../src/lib/repositories/reviewRepository', () => ({ reviewRepository: { listByExam: vi.fn(async () => []) } }));
vi.mock('../src/lib/repositories/gradebookRepository', () => ({
  gradeItemRepository: { getAll: vi.fn(async () => []) },
  gradeEntryRepository: { getAll: vi.fn(async () => []) },
}));

const content: RubricContent = { mode: 'points', levels: [0, 1, 2], grades: [{ id: 'g', title: 'Note', sections: [{ id: 's', title: 'A', rows: [{ id: 'r', kind: 'criterion', title: 'K' }] }] }] };
const roster: RosterData = {
  courses: [{ id: 'c', title: '10b' }, { id: 'old', title: '9a', archivedAt: '2026-01-01' }],
  students: ['a', 'b', 'c'].map((id) => ({ id, studentName: id })),
  enrolments: ['a', 'b', 'c'].map((id) => ({ id: `e${id}`, courseId: 'c', studentId: id })),
};
const item = (over: Partial<GradeItemRecord> = {}): GradeItemRecord => ({
  id: 'i',
  courseId: 'c',
  type: 'presentation',
  title: 'Referat',
  rubric: { sheetId: 's', sheetName: 'Referat', content, gradeId: 'g' },
  rubricGroup: 'u',
  ...over,
});
const graded = (sid: string): GradeEntryRecord => ({ id: `x${sid}`, itemId: 'i', studentId: sid, value: 2, criteria: { r: { value: 2 } } });
const TODAY = '2027-01-13'; // a Wednesday

describe('sheetUseTasks', () => {
  it('lists nothing for an untouched, unplanned presentation', () => {
    expect(sheetUseTasks([item()], [], roster, TODAY)).toEqual([]);
  });
  it('lists a partly graded presentation with its open students', () => {
    const [task] = sheetUseTasks([item()], [graded('a')], roster, TODAY);
    expect(task).toMatchObject({ kind: 'partlyGraded', count: 2, href: '/courses/c/sheets/u?tab=grade' });
  });
  it('lists a criterion sheet used for another kind of work, but not a plain one', () => {
    expect(sheetUseTasks([item({ type: 'practical' })], [graded('a')], roster, TODAY)).toMatchObject([{ kind: 'partlyGraded', count: 2 }]);
    expect(sheetUseTasks([item({ type: 'practical', rubric: undefined, rubricGroup: undefined })], [graded('a')], roster, TODAY)).toEqual([]);
  });
  it('drops a fully graded one and one of an archived course', () => {
    expect(sheetUseTasks([item()], ['a', 'b', 'c'].map(graded), roster, TODAY)).toEqual([]);
    expect(sheetUseTasks([item({ courseId: 'old' })], [graded('a')], roster, TODAY)).toEqual([]);
  });
  it('lists today first, else talks later this week', () => {
    const schedule = [{ id: 'student:a', studentId: 'a', date: TODAY }, { id: 'student:b', studentId: 'b', date: '2027-01-15' }, { id: 'student:c', studentId: 'c', date: '2027-01-18' }];
    expect(sheetUseTasks([item({ schedule })], [graded('a')], roster, TODAY)).toMatchObject([{ kind: 'today', count: 1 }]);
    const later = schedule.slice(1);
    expect(sheetUseTasks([item({ schedule: later })], [], roster, TODAY)).toMatchObject([{ kind: 'week', count: 1, date: '2027-01-15', href: '/courses/c/sheets/u?tab=plan' }]);
  });
});

const summary = (id: string, over: Partial<ExamSummary> = {}): ExamSummary => ({
  id,
  teacherId: 't',
  title: id,
  retentionUntil: '2099-01-01',
  compilationStatus: 'pending',
  createdAt: '2026-01-01T00:00:00.000Z',
  exerciseCount: 0,
  studentCount: 0,
  submissionCount: 0,
  gradedCount: 0,
  openObjectionCount: 0,
  ...over,
});

const kept = (over: Partial<GradingReviewRecord> = {}): GradingReviewRecord => ({
  id: 'r1',
  submissionId: 's1',
  items: [{ key: 'x1', label: '1', objection: 'Bitte nachsehen', reply: '', pointsBefore: 3, pointsAfter: 3 }],
  submittedAt: '2026-03-01T00:00:00.000Z',
  repliedAt: null,
  ...over,
});

describe('objectionTasks', () => {
  it('comes from the summaries open_objection_count of live exams, every exam, not only the newest four', async () => {
    const exams = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => summary(id, { openObjectionCount: 1 }));
    exams.push(summary('none'), summary('old', { openObjectionCount: 3, archivedAt: '2026-01-01' }));
    expect((await objectionTasks(exams, null)).map((t) => t.title)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(await objectionTasks([summary('x', { openObjectionCount: 2 })], null)).toEqual([{ kind: 'objections', count: 2, href: '/exam/x/review/objections', title: 'x' }]);
    expect(reviewRepository.listByExam).not.toHaveBeenCalled();
  });

  // Regression (#414 review): the summaries' count covers live links only; an objection kept after its link expired was dropped.
  it('counts an objection whose link expired before the teacher replied', async () => {
    vi.mocked(reviewRepository.listByExam).mockResolvedValueOnce([kept()]);
    expect(await objectionTasks([summary('e1', { reviewRecordCount: 1 })], null)).toEqual([{ kind: 'objections', count: 1, href: '/exam/e1/review/objections', title: 'e1' }]);
  });

  it('drops it once the reply answered every objected item, without opening the exam', async () => {
    vi.mocked(loadReviewSources).mockClear();
    vi.mocked(reviewRepository.listByExam).mockResolvedValueOnce([kept({ repliedAt: '2026-03-02T00:00:00.000Z', items: [{ ...kept().items[0], reply: 'Passt so' }] })]);
    expect(await objectionTasks([summary('e1', { reviewRecordCount: 1 })], null)).toEqual([]);
    expect(loadReviewSources).not.toHaveBeenCalled();
  });

  it('keeps a kept reply open while an objected item is unanswered', async () => {
    const items = [kept().items[0], { key: 'x2', label: '2', objection: 'Und hier', reply: 'Ja', pointsBefore: 1, pointsAfter: 1 }];
    vi.mocked(reviewRepository.listByExam).mockResolvedValueOnce([kept({ repliedAt: '2026-03-02T00:00:00.000Z', items })]);
    expect(await objectionTasks([summary('e1', { reviewRecordCount: 1 })], null)).toMatchObject([{ count: 1 }]);
  });

  it('opens the threads of a reply made before the completeness flag, and falls back to the server count when that fails', async () => {
    vi.mocked(loadReviewSources).mockRejectedValueOnce(new Error('offline'));
    expect(await objectionTasks([summary('e1', { openObjectionCount: 2, unflaggedReplyCount: 1 })], null)).toMatchObject([{ count: 2 }]);
    expect(loadReviewSources).toHaveBeenCalledWith('e1', null);
  });
});

describe('loadHome (issue #414)', () => {
  it('reads /exams/summaries once and never the full exam list, per-exam students, submissions or review threads', async () => {
    const urls: string[] = [];
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      urls.push(url);
      if (url === '/exams/summaries') return [
        { id: 'e1', teacher_id: 't', title: 'Mathe', created_at: '2026-02-01', retention_until: '2099-01-01', compilation_status: 'ok', student_count: 25, submission_count: 20, graded_count: 15, avg_score: 12.345, open_objection_count: 2 },
      ];
      throw new Error(`unexpected ${url}`);
    });
    const seen: (keyof HomeParts)[] = [];
    let parts: HomeParts = {};
    await loadHome(null, (patch) => {
      seen.push(...(Object.keys(patch) as (keyof HomeParts)[]));
      parts = { ...parts, ...patch };
    });

    expect(urls).toEqual(['/exams/summaries']);
    expect(seen.indexOf('exams')).toBeLessThan(seen.indexOf('counts'));
    expect(seen).toContain('objections');
    const view = homeView(parts, null);
    expect(view.loading).toBe(false);
    expect(view.studentCounts?.get('e1')).toBe(25);
    // Regression (#414 review): the all-server list card lost its average; rounded like local rows.
    expect(view.stats?.get('e1')).toEqual({ submissionCount: 20, count: 15, avgScore: 12.3 });
    expect(view.tasks.map((t) => [t.kind, t.count])).toEqual([['ungraded', 5], ['objections', 2]]);
  });

  it('marks pending parts as loading instead of zero', () => {
    const view = homeView({ exams: { exams: [summary('e1', { submissionCount: 3 })], failed: false } }, null);
    expect(view).toMatchObject({ loading: true, examsLoading: false, countsLoading: true, rosterLoading: true, stats: null, empty: false });
    expect(view.tasks.some((t) => t.kind === 'ungraded')).toBe(false);
  });
});
