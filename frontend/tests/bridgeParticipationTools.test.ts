import { describe, expect, it } from 'vitest';
import type { GradingScheme, ParticipationNoteRecord } from '../src/lib/db/schema';
import type { PeriodItem } from '../src/lib/participation/periods';
import { summaryOf } from '../bridge/tools/participation';
import type { Member } from '../bridge/gradebook';

const member = (id: string, name: string, leftOn?: string): Member => ({
  student: { id, studentName: name },
  enrolment: { id: `e-${id}`, courseId: 'c', studentId: id, ...(leftOn ? { leftOn } : {}) },
}) as Member;
const note = (studentId: string, date: string, value: number, over: Partial<ParticipationNoteRecord> = {}): ParticipationNoteRecord => ({ id: `${studentId}-${date}`, courseId: 'c', studentId, date, value, recordedAt: `${date}T08:00:00Z`, ...over });
const scheme = { scale: 'grades', symbols: [], tendencies: false } as unknown as GradingScheme;
const period = { id: 'i1', title: 'Term 1', participation: { from: '2026-09-01', to: '2026-12-31', minEntries: 2 } } as PeriodItem;

describe('participation_summary', () => {
  it('suggests the mean of the period, flags too few notes and leaves out students who left', () => {
    const notes = [note('a', '2026-10-01', 2), note('a', '2026-10-08', 3), note('b', '2026-10-01', 1), note('a', '2025-01-01', 6), note('b', '2026-10-02', 5, { deletedAt: '2026-10-03T00:00:00Z' })];
    const out = summaryOf({ scheme, members: [member('a', 'Ada'), member('b', 'Bob'), member('c', 'Cem', '2026-01-01')], notes }, period);
    expect(out.map((s) => s.name)).toEqual(['Ada', 'Bob']);
    expect(out[0]).toMatchObject({ count: 2, suggested_grade: '2.5' });
    expect(out[0].below_minimum).toBeUndefined();
    expect(out[1]).toMatchObject({ count: 1, suggested_grade: '1', below_minimum: true });
  });
});
