import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/repositories/studentRepository', () => ({
  studentRepository: { getByExamId: vi.fn(async () => { throw new Error('offline'); }) },
}));

import { chosenEntries, copiesUnavailable, loadStickerEntries, pickerRows, stickerEntries } from '../src/lib/sharing/stickerEntries';
import { printedLabel } from '../src/lib/qr/stickerSheet';
import type { StudentRecord } from '../src/lib/db/schema';

describe('sticker printing', () => {
  it('reports a failed student read instead of showing "no students yet"', async () => {
    await expect(loadStickerEntries('exam-1', null)).rejects.toThrow('offline');
  });

  it('prints the class-list number before the name, in list order (issue #266)', () => {
    const row = (name: string, extra: Partial<StudentRecord> = {}): StudentRecord => ({ examId: 'e', pseudonymHmac: name, studentName: name, pseudonymRaw: `${name}_1`, piiCt: new Uint8Array(0), piiIv: new Uint8Array(12), ...extra });
    const rows = [row('Berg, Max', { classPosition: 12 }), row('Adam, Lena', { classPosition: 3 })];
    expect(stickerEntries(rows).map((e) => printedLabel(e))).toEqual(['03  Adam, Lena', '12  Berg, Max']);
  });

  it('prints the time extension after the name, a share with its minutes (issue #265)', () => {
    const row = (name: string, extra: Partial<StudentRecord> = {}): StudentRecord => ({ examId: 'e', pseudonymHmac: name, studentName: name, pseudonymRaw: `${name}_1`, piiCt: new Uint8Array(0), piiIv: new Uint8Array(12), ...extra });
    const rows = [row('Adam, Lena', { classPosition: 1, timeExtension: { value: 25, unit: '%' } }), row('Berg, Max', { classPosition: 2, timeExtension: { value: 10, unit: 'min' } }), row('Cem, Ali', { classPosition: 3 })];
    expect(stickerEntries(rows, 30).map((e) => printedLabel(e))).toEqual(['1  Adam, Lena  +25 % (+7,5 Min)', '2  Berg, Max  +10 Min', '3  Cem, Ali']);
    expect(printedLabel(stickerEntries(rows)[0])).toBe('1  Adam, Lena  +25 %');
  });

  it('offers no exam copies for a results-only exam', () => {
    expect(copiesUnavailable([{ codeWithheld: false }])).toBeNull();
    expect(copiesUnavailable([{ codeWithheld: false }, { codeWithheld: true }])).toBeTypeOf('string');
  });

  it('prints stickers or copies for chosen students only, e.g. a sticker for extra paper', () => {
    const entries = [
      { label: 'Anna Berg', number: '01', payload: 'a' },
      { label: 'Ben Cole', number: '02', payload: 'b' },
      { label: 'Cleo Dorn', number: '03', payload: 'c' },
    ];
    expect(chosenEntries(entries, new Set(['2', '0'])).map((e) => e.payload)).toEqual(['a', 'c']);
    expect(pickerRows(entries, ' ben ').map((r) => r.id)).toEqual(['1']);
    expect(pickerRows(entries, '03').map((r) => r.entry.label)).toEqual(['Cleo Dorn']);
    expect(pickerRows(entries, '')).toHaveLength(3);
  });
});
