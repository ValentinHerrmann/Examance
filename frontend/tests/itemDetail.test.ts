import { describe, expect, it } from 'vitest';
import { gradeItemDetail } from '../src/lib/gradebook/itemDetail';

const rubric = { sheetId: 's', sheetName: 'S', content: { mode: 'points' as const, levels: [0, 1], grades: [] }, gradeId: 'g' };

describe('gradeItemDetail', () => {
  it('sends a sheet column to its sheet use page', () => {
    expect(gradeItemDetail({ id: 'i', type: 'presentation', rubric, rubricGroup: 'u' }, 'c')).toEqual({ kind: 'page', href: '/courses/c/grades/sheets/u', label: 'openPage' });
  });
  it('sends an exam to its overview and oral grades to participation', () => {
    expect(gradeItemDetail({ id: 'i', type: 'exam', examId: 'e' }, 'c')).toMatchObject({ href: '/exam/e', label: 'openExam' });
    expect(gradeItemDetail({ id: 'i', type: 'oral' }, 'c')).toMatchObject({ href: '/courses/c/participation?item=i', label: 'openParticipation' });
  });
  it('keeps plain grades in the table', () => {
    expect(gradeItemDetail({ id: 'i', type: 'abfrage' }, 'c')).toEqual({ kind: 'info' });
    expect(gradeItemDetail({ id: 'i', type: 'presentation' }, 'c')).toEqual({ kind: 'info' });
  });
});
