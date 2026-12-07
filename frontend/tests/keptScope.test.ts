import { describe, expect, it } from 'vitest';
import { keptScope } from '../src/lib/gradebook/averages';

const terms = [
  { id: 't1', name: '1', start: '09-01' },
  { id: 't2', name: '2', start: '02-01' },
];

describe('keptScope', () => {
  it('keeps a valid term and the year while the year average is on', () => {
    expect(keptScope('t2', { terms, yearAverage: false }, '2026-10-01')).toBe('t2');
    expect(keptScope('year', { terms, yearAverage: true }, '2026-10-01')).toBe('year');
  });
  it('drops a stale year scope once the year average is off', () => {
    expect(keptScope('year', { terms, yearAverage: false }, '2026-10-01')).toBe('t1');
  });
  it('drops a removed term', () => {
    expect(keptScope('gone', { terms, yearAverage: true }, '2027-03-01')).toBe('t2');
  });
});
