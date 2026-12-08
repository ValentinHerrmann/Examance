import { describe, expect, it } from 'vitest';
import { fitLabel, recommendedOrientation, seatingSvg, type Measure } from '../src/lib/participation/seatingSvg';

const plan = (cols: number, rows: number, cells: string[], front: 'top' | 'bottom' = 'top') => ({ cols, rows, front, cells });
const viewBox = (svg: string) => (/viewBox="([^"]+)"/.exec(svg)?.[1].split(' ').map(Number) ?? []);
const options = { title: '10a · Plan 1', front: 'Board' };

describe('seatingSvg', () => {
  it('hugs the used tables: empty outer rows and columns are left out', () => {
    const small = viewBox(seatingSvg(plan(6, 5, ['1,1', '2,1']), {}, new Map(), { ...options, title: 'x' }));
    const big = viewBox(seatingSvg(plan(20, 20, ['1,1', '2,1']), {}, new Map(), { ...options, title: 'x' }));
    expect(big).toEqual(small);
    expect(small[0]).toBe(0);
    expect(small[1]).toBe(0);
  });

  it('follows the plan shape: wide rooms are landscape, deep rooms portrait', () => {
    const wide = seatingSvg(plan(10, 2, ['0,0', '9,1']), {}, new Map(), options);
    const deep = seatingSvg(plan(2, 10, ['0,0', '1,9']), {}, new Map(), options);
    expect(recommendedOrientation(wide)).toBe('landscape');
    expect(recommendedOrientation(deep)).toBe('portrait');
  });

  it('carries the title, the subtitle and seated names, escaped', () => {
    const svg = seatingSvg(plan(2, 1, ['0,0', '1,0']), { '0,0': 's1' }, new Map([['s1', 'Ada <Lovelace>'], ['s2', 'Bob']]), { ...options, title: 'R&D', subtitle: 'Room 101' });
    expect(svg).toContain('>R&amp;D</text>');
    expect(svg).toContain('>Room 101</text>');
    expect(svg).toContain('>Ada</text>');
    expect(svg).toContain('<rect x="0" y="0"');
  });

  it('puts the board on the front side', () => {
    const top = seatingSvg(plan(1, 1, ['0,0'], 'top'), {}, new Map(), options);
    const bottom = seatingSvg(plan(1, 1, ['0,0'], 'bottom'), {}, new Map(), options);
    expect(top.indexOf('>Board<')).toBeLessThan(top.lastIndexOf('<line'));
    expect(bottom.indexOf('>Board<')).toBeGreaterThan(bottom.lastIndexOf('<line'));
  });

  it('draws one outline per table: no line between two touching cells', () => {
    const svg = seatingSvg(plan(2, 1, ['0,0', '1,0']), {}, new Map(), options);
    expect(svg.match(/stroke-width="2"/g)).toHaveLength(6);
    expect(svg.match(/stroke-width="1"/g)).toHaveLength(1);
  });
});

describe('fitLabel', () => {
  const measure: Measure = (text, size) => text.length * size;
  it('shrinks before it cuts', () => {
    expect(fitLabel('abcd', 30, 10, 6, measure)).toEqual({ text: 'abcd', size: 7 });
    expect(fitLabel('abcdefgh', 30, 10, 6, measure)).toEqual({ text: 'abcd…', size: 6 });
  });
});
