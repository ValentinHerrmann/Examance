/** The final participation grade dropdown (issue #389): options per scale and the stored grade among them. */
import { describe, expect, it } from 'vitest';
import { gradeOptions, markKey, withStored } from '../src/lib/participation/finalGrade';

const grades = { scale: 'grades' as const, tendencies: true, symbols: [] };

describe('final grade options', () => {
  it('offers whole grades with tendencies, never 1+ or 6-', () => {
    const labels = gradeOptions({}, grades).map((o) => o.label);
    expect(labels.slice(0, 4)).toEqual(['1', '1-', '2+', '2']);
    expect(labels.at(-1)).toBe('6');
    expect(labels).not.toContain('1+');
    expect(labels).not.toContain('6-');
    expect(gradeOptions({}, { ...grades, tendencies: false }).map((o) => o.label)).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('offers 15 to 0 points on the points scale and nothing for symbol items', () => {
    expect(gradeOptions({}, { ...grades, scale: 'points15' }).map((o) => o.label)).toEqual(['15', '14', '13', '12', '11', '10', '9', '8', '7', '6', '5', '4', '3', '2', '1', '0']);
    expect(gradeOptions({ scale: 'symbols' }, grades)).toEqual([]);
  });

  it('puts a taken-over decimal first and keeps a whole grade in its place', () => {
    const options = gradeOptions({}, grades);
    expect(withStored(options, { value: 2.33 })[0]).toEqual({ key: '2.33', label: '2.33', mark: { value: 2.33, tendency: undefined } });
    expect(withStored(options, { value: 2, tendency: '+' })).toHaveLength(options.length);
    expect(markKey({ value: 2, tendency: '-' })).toBe('2-');
    expect(markKey({})).toBe('');
  });
});
