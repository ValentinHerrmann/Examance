import { describe, expect, it, vi } from 'vitest';
import { copyRuns, singleSheetLoader, unplannedStudents } from '#lib/exam/versionPrint';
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

/** Regression (issue #484): personalised copies of a single-version exam with only a version plan ended with no file and no error. */
describe('singleSheetLoader', () => {
  it("falls back to the version plan's one version", async () => {
    const loadPdf = vi.fn(async (_id: string) => new Uint8Array([1]));
    const load = singleSheetLoader(undefined, { exam: { id: 'e1', versions: [{ id: 'only', kind: 'group' as const, label: 'A', orderIndex: 0 }] }, loadPdf });
    expect(await load?.()).toEqual(new Uint8Array([1]));
    expect(loadPdf).toHaveBeenCalledWith('only');
  });

  it("prefers the caller's own loader", () => {
    const own = async () => new Uint8Array();
    expect(singleSheetLoader(own, { exam, loadPdf: vi.fn() })).toBe(own);
    expect(singleSheetLoader(undefined, undefined)).toBeNull();
  });
});
