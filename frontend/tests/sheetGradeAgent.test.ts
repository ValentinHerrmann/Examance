import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, GradingScheme, RubricContent } from '../src/lib/db/schema';
import { agentEntryBlocked, confirmedAgent, countedEntries, isUnconfirmedAgentEntry, teacherTouched } from '../src/lib/gradebook/agentGrades';
import { studentDone, entryLookup } from '../src/lib/gradebook/openSets';
import { isoFromDatum, moveOntoStored, valueLookup } from '../src/lib/gradebook/gradebookData';
import { planRows } from '../src/lib/gradebook/sheetPlan';
import { applyOp, planSuggestion } from '../bridge/tools/gradebook';
import type { CourseBook } from '../bridge/gradebook';

const content: RubricContent = {
  mode: 'points',
  levels: [0, 1, 2, 3],
  grades: [
    {
      id: 'g',
      title: 'Referat',
      sections: [
        { id: 's1', title: 'Gruppe', teamMode: 'common', rows: [{ id: 'shared', kind: 'criterion', title: 'Gliederung' }] },
        { id: 's2', title: 'Einzeln', teamMode: 'individual', rows: [{ id: 'own', kind: 'criterion', title: 'Vortrag' }, { id: 'remark', kind: 'comment', title: 'Bemerkung' }] },
      ],
    },
  ],
};
const scheme = { scale: 'grades', categories: [], terms: [], symbols: [], tendencies: false } as unknown as GradingScheme;
const team = { id: 't', name: 'Gruppe 1', memberIds: ['a', 'b'] };
const item: GradeItemRecord = { id: 'i', courseId: 'c', type: 'presentation', scale: 'raw', maxPoints: 6, rubric: { sheetId: 's', sheetName: 'Referat', content, gradeId: 'g' }, rubricGroup: 'u', teams: [team], schedule: [] };
const member = (id: string) => ({ student: { id, studentName: id.toUpperCase() }, enrolment: { id: `e${id}`, courseId: 'c', studentId: id } });
const book = (entries: GradeEntryRecord[] = []): CourseBook => ({ course: { id: 'c', title: '10a', gradingScheme: scheme }, members: ['a', 'b', 'c'].map(member), items: [item], entries });
const rows = planRows({ teams: [team], schedule: [] }, ['a', 'b', 'c']);
const now = '2026-12-07T10:00:00.000Z';

describe('agent grades', () => {
  const open: GradeEntryRecord = { id: 'e', itemId: 'i', studentId: 'a', value: 3, criteria: { own: { value: 3 } }, agent: { note: 'gut', at: now } };

  it('counts an AI suggestion only once confirmed', () => {
    expect(isUnconfirmedAgentEntry(open)).toBe(true);
    expect(countedEntries([open])).toEqual([]);
    const confirmed = { ...open, agent: confirmedAgent(open.agent!, now) };
    expect(isUnconfirmedAgentEntry(confirmed)).toBe(false);
    expect(countedEntries([confirmed])).toEqual([confirmed]);
  });

  it('keeps open suggestions out of averages and done counts', () => {
    const full: GradeEntryRecord = { ...open, criteria: { shared: { value: 3 }, own: { value: 3 } } };
    expect(valueLookup({ items: [item], entries: [full] }, scheme, new Map())('i', 'a')).toBeNull();
    expect(studentDone([item], entryLookup([full]), 'a')).toBe(false);
    const confirmed = { ...full, agent: confirmedAgent(full.agent!, now) };
    expect(studentDone([item], entryLookup([confirmed]), 'a')).toBe(true);
  });

  it('never lets the agent write over the teacher or a confirmed suggestion', () => {
    expect(agentEntryBlocked(undefined)).toBeNull();
    expect(agentEntryBlocked(open)).toBeNull();
    expect(agentEntryBlocked({ ...open, agent: undefined })).toMatch(/^teacher_grade/);
    expect(agentEntryBlocked({ ...open, agent: confirmedAgent(open.agent!, now) })).toMatch(/^already_confirmed/);
    // The teacher corrected rows but has not confirmed yet: still open, but no longer the agent's to change.
    const edited = { ...open, agent: teacherTouched(open.agent, now) };
    expect(isUnconfirmedAgentEntry(edited)).toBe(true);
    expect(agentEntryBlocked(edited)).toMatch(/^teacher_edited/);
  });

  it('keeps an AI suggestion open, and the agent out, when a typed grade lands on it unseen', () => {
    const typed: GradeEntryRecord = { id: 'new', itemId: 'i', studentId: 'a', value: 2, override: true };
    const moved = moveOntoStored(typed, open, { note: undefined, criteria: undefined });
    expect(moved.id).toBe('e');
    expect(moved.agent?.editedAt).toBeTruthy();
    expect(agentEntryBlocked(moved)).toMatch(/^teacher_edited/);
  });
});

describe('connector suggestions', () => {
  it('copies a group row to every member and marks each grade as an AI suggestion', () => {
    const { writes, skipped } = planSuggestion(book(), [item], rows, scheme, { slot_id: 'team:t', rows: [{ row_id: 'shared', value: 2 }], note: 'klar gegliedert' }, now);
    expect(skipped).toEqual([]);
    expect(writes.map((w) => w.entry.studentId)).toEqual(['a', 'b']);
    expect(writes[0].entry.criteria).toEqual({ shared: { value: 2, fromTeam: 't' } });
    expect(writes[0].entry.agent).toEqual({ note: 'klar gegliedert', at: now });
    expect(writes[0].entry.value).toBe(2);
  });

  it("skips a member the teacher already graded and refuses rows that don't fit", () => {
    const teacher: GradeEntryRecord = { id: 'x', itemId: 'i', studentId: 'b', value: 1, criteria: { own: { value: 1 } }, updatedAt: now };
    const { writes, skipped } = planSuggestion(book([teacher]), [item], rows, scheme, { slot_id: 'team:t', rows: [{ row_id: 'shared', value: 3 }], note: 'n' }, now);
    expect(writes.map((w) => w.entry.studentId)).toEqual(['a']);
    expect(skipped[0].reason).toMatch(/^teacher_grade/);
    const s = (over: object) => planSuggestion(book(), [item], rows, scheme, { rows: [], note: 'n', ...over }, now);
    expect(() => s({ slot_id: 'team:t', rows: [{ row_id: 'own', value: 1 }] })).toThrow(/per student/);
    expect(() => s({ student_id: 'a', rows: [{ row_id: 'shared', value: 1 }] })).toThrow(/whole group/);
    expect(() => s({ student_id: 'a', rows: [{ row_id: 'own', value: 5 }] })).toThrow(/levels/);
    expect(() => s({ student_id: 'a', rows: [{ row_id: 'own', text: 'x' }] })).toThrow(/comment rows/);
    expect(s({ student_id: 'c', rows: [{ row_id: 'remark', text: 'Gut vorgetragen' }] }).writes[0].entry.criteria).toEqual({ remark: { text: 'Gut vorgetragen' } });
  });

  it("writes a solo student's slot for that student", () => {
    const { writes } = planSuggestion(book(), [item], rows, scheme, { slot_id: 'student:c', rows: [{ row_id: 'own', value: 1 }], note: 'n' }, now);
    expect(writes.map((w) => w.entry.studentId)).toEqual(['c']);
  });

  it('edits the plan with the app\'s plan functions and refuses unknown students', () => {
    const plan = applyOp({ teams: [team], schedule: [] }, ['a', 'b', 'c'], { op: 'move_student', student_id: 'c', group_id: 't' });
    expect(plan.teams[0].memberIds).toEqual(['a', 'b', 'c']);
    expect(() => applyOp(plan, ['a', 'b', 'c'], { op: 'move_student', student_id: 'z', group_id: null })).toThrow(/not an active student/);
  });
});

describe('isoFromDatum', () => {
  it('reads the printed exam date and rejects days that do not exist (#467)', () => {
    expect(isoFromDatum('Datum: 3.5.2026')).toBe('2026-05-03');
    expect(isoFromDatum('29.02.2028')).toBe('2028-02-29');
    // Regression: "31.02.2026" became the ISO string 2026-02-31, which no date parser accepts.
    expect(isoFromDatum('31.02.2026')).toBeNull();
    expect(isoFromDatum('12.13.2026')).toBeNull();
    expect(isoFromDatum(undefined)).toBeNull();
  });
});
