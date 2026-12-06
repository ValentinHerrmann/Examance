// Participation notes (issue #389): ranges, counts, the suggested grade, edits with history, fresh-erase and the CSV of the legal log.
import { describe, expect, it } from 'vitest';
import type { GradingScheme, ParticipationNoteRecord } from '../src/lib/db/schema';
import { schemeFromTemplate } from '../src/lib/gradebook/schemes';
import { editNote, entryCount, FRESH_MINUTES, isFresh, isLive, notesCsvRows, notesInRange, noteValue, restoreNote, studentStats, suggestion, tombstone } from '../src/lib/participation/notes';

const sek1 = schemeFromTemplate('bavaria_sek1', (k) => k);
const points: GradingScheme = {
  ...sek1,
  participation: {
    calc: 'points',
    thresholds: [
      { minPoints: 0, value: 4 },
      { minPoints: 3, value: 2 },
      { minPoints: 5, value: 1 },
    ],
  },
};
const range = { from: '2026-09-01', to: '2026-12-31' };
let seq = 0;
const note = (over: Partial<ParticipationNoteRecord>): ParticipationNoteRecord => ({
  id: `n${++seq}`,
  courseId: 'c',
  studentId: 's1',
  date: '2026-10-01',
  recordedAt: '2026-10-01T08:00:00.000Z',
  ...over,
});

describe('ranges and counts', () => {
  it('keeps notes dated inside the range, both ends included, and unreadable notes', () => {
    const notes = [note({ date: '2026-09-01' }), note({ date: '2026-12-31' }), note({ date: '2027-01-01' }), note({ date: undefined, decryptFailed: 'error' })];
    expect(notesInRange(notes, range).map((n) => n.date)).toEqual(['2026-09-01', '2026-12-31', undefined]);
  });

  it('counts live notes, notes worth nothing included, never tombstones, and unreadable ones apart', () => {
    const notes = [note({ symbol: '++' }), note({ comment: 'asked a good question' }), note({ symbol: '+', deletedAt: '2026-10-02T00:00:00Z' }), note({ decryptFailed: 'error' })];
    expect(entryCount(notes)).toEqual({ count: 2, unreadable: 1 });
    expect(notes.map(isLive)).toEqual([true, true, false, false]);
  });
});

describe('suggestion', () => {
  it('reads a symbol value first, else the direct grade', () => {
    expect(noteValue({ symbol: '++' }, sek1)).toBe(1);
    expect(noteValue({ value: 3 }, sek1)).toBe(3);
    expect(noteValue({ symbol: 'gone', value: 2 }, sek1)).toBe(2);
    expect(noteValue({}, sek1)).toBeNull();
    expect(noteValue({ symbol: 'n' }, { symbols: [{ symbol: 'n', value: null }] })).toBeNull();
  });

  it('averages the valued notes in mean mode and flags too few entries', () => {
    const notes = [note({ symbol: '++' }), note({ symbol: 'o' }), note({ value: 2 }), note({ comment: 'only a comment' }), note({ symbol: '--', deletedAt: '2026-10-05T00:00:00Z' }), note({ symbol: '--', date: '2027-02-01' })];
    expect(suggestion(notes, sek1, { ...range, minEntries: 5 })).toEqual({ value: 2, count: 4, belowMin: true, points: null });
    expect(suggestion(notes, sek1, { ...range, minEntries: 4 }).belowMin).toBe(false);
    expect(suggestion([], sek1, range)).toEqual({ value: null, count: 0, belowMin: false, points: null });
  });

  it('rounds a mean to two decimals', () => {
    const notes = [note({ value: 1 }), note({ value: 2 }), note({ value: 2 })];
    expect(suggestion(notes, sek1, range).value).toBeCloseTo(1.67, 5);
  });

  it('sums symbol points in points mode, ignores direct grades and maps the sum through the highest threshold reached', () => {
    const notes = [note({ symbol: '++' }), note({ symbol: '+' }), note({ value: 1 }), note({ symbol: 'o' })];
    expect(suggestion(notes, points, range)).toEqual({ value: 2, count: 4, belowMin: false, points: 3 });
    expect(suggestion([note({ symbol: '--' })], points, range)).toEqual({ value: null, count: 1, belowMin: false, points: -2 });
    expect(suggestion([note({ value: 1 })], points, range).value).toBeNull();
  });
});

describe('edits', () => {
  const now = '2026-10-01T09:00:00.000Z';

  it('keeps the previous version in the history and marks the edit', () => {
    const first = note({ symbol: '+', comment: 'good' });
    const edited = editNote(first, { symbol: '++' }, now);
    expect(edited.symbol).toBe('++');
    expect(edited.editedAt).toBe(now);
    expect(edited.history).toEqual([{ at: now, date: '2026-10-01', symbol: '+', value: undefined, tendency: undefined, comment: 'good', deletedAt: undefined }]);
    expect(editNote(edited, { comment: undefined }, now).history).toHaveLength(2);
  });

  it('returns the note itself when the patch changes nothing', () => {
    const first = note({ symbol: '+' });
    expect(editNote(first, { symbol: '+' }, now)).toBe(first);
  });

  it('tombstones and restores as a new edit that remembers the deletion', () => {
    const dead = tombstone(note({ symbol: '+' }), now);
    expect(isLive(dead)).toBe(false);
    const back = restoreNote(dead, '2026-10-02T00:00:00.000Z');
    expect(back.deletedAt).toBeUndefined();
    expect(back.history?.[0].deletedAt).toBe(now);
    expect(back.editedAt).toBe('2026-10-02T00:00:00.000Z');
  });

  it('is fresh within 100 minutes of recording and only while never edited', () => {
    const fresh = note({ recordedAt: '2026-10-01T08:00:00.000Z' });
    expect(FRESH_MINUTES).toBe(100);
    expect(isFresh(fresh, '2026-10-01T09:40:00.000Z')).toBe(true);
    expect(isFresh(fresh, '2026-10-01T09:40:01.000Z')).toBe(false);
    expect(isFresh(editNote(fresh, { symbol: '+' }, now), now)).toBe(false);
    expect(isFresh(note({ recordedAt: undefined }), now)).toBe(false);
    // A clock running ahead must not keep a note erasable.
    expect(isFresh(fresh, '2026-10-01T07:59:00.000Z')).toBe(false);
  });
});

describe('notesCsvRows', () => {
  it('lists every version and every tombstone, sorted by name and recording time', () => {
    const anna = note({ studentId: 'a', symbol: '+', recordedAt: '2026-10-01T08:00:00.000Z' });
    const edited = editNote(anna, { symbol: '++' }, '2026-10-01T08:30:00.000Z');
    const ben = tombstone(note({ studentId: 'b', value: 2, tendency: '-', comment: '=SUM(A1)', recordedAt: '2026-09-01T08:00:00.000Z' }), '2026-09-02T00:00:00.000Z');
    const unreadable = note({ studentId: 'a', decryptFailed: 'error', recordedAt: '2026-11-01T08:00:00.000Z' });
    const names: Record<string, string> = { a: 'Anna', b: 'Ben' };
    const { header, rows } = notesCsvRows([ben, unreadable, edited], (id) => names[id], sek1);
    expect(header).toHaveLength(8);
    expect(rows).toEqual([
      ['Anna', '2026-10-01', '+', '', '2026-10-01T08:00:00.000Z', '2026-10-01T08:00:00.000Z', 'superseded', ''],
      ['Anna', '2026-10-01', '++', '', '2026-10-01T08:00:00.000Z', '2026-10-01T08:30:00.000Z', 'current', ''],
      ['Anna', '', '', '', '', '', 'unreadable', ''],
      ['Ben', '2026-10-01', '2-', '=SUM(A1)', '2026-09-01T08:00:00.000Z', '2026-09-01T08:00:00.000Z', 'deleted', '2026-09-02T00:00:00.000Z'],
    ]);
  });
});

describe('student stats for the list and the seats', () => {
  it('lists the live marks in lesson date order, leaves comment-only notes out and flags a comment', () => {
    const own = [
      note({ date: '2026-10-03', symbol: '-' }),
      note({ date: '2026-10-01', value: 2, tendency: '+' }),
      note({ date: '2026-10-02', comment: 'good question' }),
      note({ date: '2026-10-01', symbol: '+', deletedAt: '2026-10-01T09:00:00.000Z', comment: 'gone' }),
    ];
    const stats = studentStats(own, { ...sek1, tendencies: true });
    expect(stats.marks).toEqual(['2+', '-']);
    expect(stats.commented).toBe(true);
    expect(stats.count).toBe(3);
    expect(studentStats([note({ symbol: '+', comment: '  ' })], sek1).commented).toBe(false);
  });
});
