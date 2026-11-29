import { describe, expect, it } from 'vitest';
import { copyRuns, unplannedStudents } from '#lib/exam/versionPrint';
import type { StickerEntry } from '#lib/qr/stickerSheet';

const exam = {
  id: 'e1',
  versions: [
    { id: 'a', kind: 'group' as const, label: 'A', orderIndex: 0 },
    { id: 'b', kind: 'group' as const, label: 'B', orderIndex: 1 },
  ],
};
const entry = (label: string, versionId?: string): StickerEntry => ({ label, payload: label, ...(versionId ? { versionId } : {}) });

describe('versionPrint', () => {
  it('lists students without a planned version', () => {
    expect(unplannedStudents([entry('x', 'a'), entry('y'), entry('z', 'gone')], exam)).toEqual(['y', 'z']);
  });
  it('needs no plan with a single version', () => {
    expect(unplannedStudents([entry('y')], { id: 'e1', versions: [exam.versions[0]] })).toEqual([]);
  });
  it('keeps roster order in one run, or splits per version', () => {
    const list = [entry('1', 'a'), entry('2', 'b'), entry('3', 'a')];
    expect(copyRuns(list, exam, 'roster')).toHaveLength(1);
    expect(copyRuns(list, exam, 'perVersion').map((r) => r.entries.map((e) => e.label))).toEqual([['1', '3'], ['2']]);
  });
});
