// Absence report import for collected grades (issue #443): synthetic rows in the report's shape, only relevant dates kept.
import { describe, expect, it } from 'vitest';
import type { CourseMember } from '../src/lib/courses/courseRoster';
import type { CollectedConfig } from '../src/lib/db/schema';
import { isoDate, parseAbsenceReport, planAbsences } from '../src/lib/gradebook/absenceImport';
import { newCollectedConfig } from '../src/lib/gradebook/collected';

const member = (id: string, name: string): CourseMember => ({ student: { id, studentName: name }, enrolment: { id: `e-${id}`, courseId: 'c', studentId: id } });
const members = [member('a', 'Muster, Max'), member('b', 'Berg, Anna')];

const report = [
  'Jahrgang;Klasse;Name;Vorname;"Datum von";"Datum bis";Tage;Stunden;Minuten;"Art der Absenz";entschuldigt;Grund',
  '10;10a;Muster;Max;13.10.2026;14.10.2026;2;0;0;krank;schriftlich;"private reason"',
  '10;10a;Berg;Anna;15.10.2026;15.10.2026;0;2;0;"befreit 1. bis 2. Stunde";schriftlich;x',
  '10;10a;Berg;Anna;20.10.2026;20.10.2026;0;3;0;"befreit 3. bis 5. Stunde";schriftlich;x',
  '10;10a;Other;Pupil;13.10.2026;13.10.2026;1;0;0;krank;schriftlich;x',
].join('\n');

// Tuesday period 3, Thursday periods 5–6; quizzes on Tuesdays.
const config: CollectedConfig = {
  ...newCollectedConfig(),
  lessons: [{ weekday: 2, periods: [3] }, { weekday: 4, periods: [5, 6] }],
  parts: [
    { id: 'q2', title: 'Quiz 2', date: '2026-10-13', maxPoints: 4 },
    { id: 'q3', title: 'Quiz 3', date: '2026-10-20', maxPoints: 4 },
  ],
};

describe('absence report', () => {
  it('reads dates and partial-day periods', () => {
    expect(isoDate('8.10.2026')).toBe('2026-10-08');
    const rows = parseAbsenceReport(report)!;
    expect(rows).toHaveLength(4);
    expect(rows[0]).toEqual({ name: 'Max Muster', from: '2026-10-13', to: '2026-10-14' });
    expect(rows[1].periods).toEqual([1, 2]);
  });

  it('is null for another file', () => {
    expect(parseAbsenceReport('Name;Note\nMax;2')).toBeNull();
  });

  it('keeps only relevant dates, and partial days only when they hit the lesson', () => {
    const plan = planAbsences(parseAbsenceReport(report)!, members, config);
    // 14.10. is no part date and no lesson before one; Anna's periods 1–2 on Thursday miss periods 5–6; periods 3–5 on Tuesday hit period 3.
    expect(plan.dates).toEqual(new Map([['a', ['2026-10-13']], ['b', ['2026-10-20']]]));
    expect(plan).toMatchObject({ matched: 2, unmatched: 1 });
    expect(plan.perPart.get('q2')).toEqual({ quizDay: 1, before: 0 });
  });
});
