// Example data: every account gets its own course and student ids, so a second account's import never collides with the first.
import { describe, expect, it } from 'vitest';
import { withFreshRosterIds } from '../src/lib/services/exampleData';

const C = '11111111-1111-4111-8111-111111111111';
const S = '22222222-2222-4222-8222-222222222222';
const payload = JSON.stringify({ courses: [{ id: C, seatingPlans: [{ seats: { '0,0': S } }] }], rosterStudents: [{ id: S }], courseEnrolments: [{ id: 'e', courseId: C, studentId: S }], exams: [{ id: 'x', courseId: C }] });

describe('withFreshRosterIds', () => {
  it('replaces course and student ids everywhere they are linked', () => {
    const out = JSON.parse(withFreshRosterIds(payload));
    const course = out.courses[0].id;
    const student = out.rosterStudents[0].id;
    expect(course).not.toBe(C);
    expect(student).not.toBe(S);
    expect(out.courseEnrolments[0]).toMatchObject({ id: 'e', courseId: course, studentId: student });
    expect(out.courses[0].seatingPlans[0].seats['0,0']).toBe(student);
    expect(out.exams[0].courseId).toBe(course);
  });

  it('gives each call new ids', () => {
    expect(JSON.parse(withFreshRosterIds(payload)).courses[0].id).not.toBe(JSON.parse(withFreshRosterIds(payload)).courses[0].id);
  });
});
