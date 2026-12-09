import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { describe, expect, it, vi } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, RubricContent } from '../src/lib/db/schema';
import type { ExamSummary } from '../src/lib/exam/examMapping';
import { homeView, loadHome, objectionTasks, sheetUseTasks, type HomeParts } from '../src/lib/home/homeData';
import type { RosterData } from '../src/lib/courses/courseRoster';
import { api } from '../src/lib/api/client';

vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn() } }));
vi.mock('../src/lib/utils/serverBacked', () => ({ isServerBacked: () => true }));
vi.mock('../src/lib/stores/storagePolicy', async (importOriginal) => ({ ...(await importOriginal<object>()), resultsAreLocal: () => false }));
vi.mock('../src/lib/courses/courseRoster', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  loadRoster: vi.fn(async () => ({ courses: [], students: [], enrolments: [] })),
}));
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
    expect(task).toMatchObject({ kind: 'partlyGraded', count: 2, href: '/courses/c/grades/sheets/u?tab=grade' });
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
    expect(sheetUseTasks([item({ schedule: later })], [], roster, TODAY)).toMatchObject([{ kind: 'week', count: 1, date: '2027-01-15', href: '/courses/c/grades/sheets/u?tab=plan' }]);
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

describe('objectionTasks', () => {
  it('comes from the summaries open_objection_count of live exams, every exam, not only the newest four', () => {
    const exams = ['a', 'b', 'c', 'd', 'e', 'f'].map((id) => summary(id, { openObjectionCount: 1 }));
    exams.push(summary('none'), summary('old', { openObjectionCount: 3, archivedAt: '2026-01-01' }));
    expect(objectionTasks(exams).map((t) => t.title)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
    expect(objectionTasks([summary('x', { openObjectionCount: 2 })])).toEqual([{ kind: 'objections', count: 2, href: '/exam/x/review/objections', title: 'x' }]);
  });
});

describe('loadHome (issue #414)', () => {
  it('reads /exams/summaries once and never the full exam list, per-exam students, submissions or review threads', async () => {
    const urls: string[] = [];
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      urls.push(url);
      if (url === '/exams/summaries') return [
        { id: 'e1', teacher_id: 't', title: 'Mathe', created_at: '2026-02-01', retention_until: '2099-01-01', compilation_status: 'ok', student_count: 25, submission_count: 20, graded_count: 15, open_objection_count: 2 },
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
    const view = homeView(parts, null);
    expect(view.loading).toBe(false);
    expect(view.studentCounts?.get('e1')).toBe(25);
    expect(view.stats?.get('e1')).toMatchObject({ submissionCount: 20, count: 15 });
    expect(view.tasks.map((t) => [t.kind, t.count])).toEqual([['ungraded', 5], ['objections', 2]]);
  });

  it('marks pending parts as loading instead of zero', () => {
    const view = homeView({ exams: { exams: [summary('e1', { submissionCount: 3 })], failed: false } }, null);
    expect(view).toMatchObject({ loading: true, examsLoading: false, countsLoading: true, rosterLoading: true, stats: null, empty: false });
    expect(view.tasks.some((t) => t.kind === 'ungraded')).toBe(false);
  });
});
