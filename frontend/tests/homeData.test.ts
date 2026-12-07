import { describe, expect, it, vi } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, RubricContent } from '../src/lib/db/schema';
import { objectionTasks, sheetUseTasks } from '../src/lib/home/homeData';
import type { RosterData } from '../src/lib/courses/courseRoster';

vi.mock('../src/lib/sharing/reviewOverview', () => ({
  loadReviewOverview: vi.fn(async (id: string) => (id === 'bad' ? Promise.reject(new Error('x')) : [{ status: 'open' }, { status: 'answered' }])),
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

describe('objectionTasks', () => {
  it('scans every given exam, not only the newest four, and skips one whose read fails', async () => {
    const exams = ['a', 'b', 'c', 'd', 'e', 'bad', 'f'].map((id) => ({ id, title: id }) as never);
    const tasks = await objectionTasks(exams);
    expect(tasks.map((t) => t.title)).toEqual(['a', 'b', 'c', 'd', 'e', 'f']);
  });
});
