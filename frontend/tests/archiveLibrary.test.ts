// Archive import of the criterion sheet library: grade items follow a sheet that got a fresh id, and keep their snapshot otherwise.
import { describe, expect, it } from 'vitest';
import type { GradeItemRecord, RubricContent } from '../src/lib/db/schema';
import { remapSheetUses } from '../src/lib/archive/libraryImport';

const content = {} as RubricContent;
const item = (id: string, sheetId?: string): GradeItemRecord =>
  ({ id, courseId: 'c', ...(sheetId ? { rubric: { sheetId, sheetName: 'Referat', content, gradeId: 'g' } } : {}) }) as GradeItemRecord;

describe('remapSheetUses', () => {
  it('points a sheet use at the id the import gave the sheet', () => {
    const items = [item('a', 's1'), item('b', 's2'), item('c')];
    remapSheetUses(items, new Map([['s1', 'fresh'], ['s2', 's2']]));
    expect(items.map((i) => i.rubric?.sheetId)).toEqual(['fresh', 's2', undefined]);
    expect(items[0].rubric?.content).toBe(content);
  });

  it('keeps a use whose sheet did not arrive', () => {
    const items = [item('a', 'gone')];
    remapSheetUses(items, new Map());
    expect(items[0].rubric?.sheetId).toBe('gone');
  });
});
