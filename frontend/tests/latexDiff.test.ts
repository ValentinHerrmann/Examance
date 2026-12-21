import { describe, expect, it } from 'vitest';
import { computeSideBySideDiff } from '../src/lib/latex/diff';

const types = (left: string, right: string) => {
  const { leftLines, rightLines } = computeSideBySideDiff(left, right);
  return { left: leftLines.map((l) => l.type), right: rightLines.map((l) => l.type) };
};

// The backtrace follows directions recorded in the forward pass instead of re-comparing float sums (issue #244); these pin its output.
describe('computeSideBySideDiff alignment', () => {
  it('matches identical texts line by line', () => {
    expect(types('a\nb\nc', 'a\nb\nc')).toEqual({ left: ['unchanged', 'unchanged', 'unchanged'], right: ['unchanged', 'unchanged', 'unchanged'] });
  });

  it('aligns an inserted line against an empty slot', () => {
    const { leftLines, rightLines } = computeSideBySideDiff('a\nc', 'a\nb\nc');
    expect(rightLines.map((l) => l.text)).toEqual(['a', 'b', 'c']);
    expect(leftLines.map((l) => l.type)[1]).toBe('empty');
    expect(rightLines[1].type).toBe('added');
  });

  it('aligns a deleted line against an empty slot', () => {
    const { leftLines, rightLines } = computeSideBySideDiff('a\nb\nc', 'a\nc');
    expect(leftLines.map((l) => l.text)).toEqual(['a', 'b', 'c']);
    expect(leftLines[1].type).toBe('removed');
    expect(rightLines[1].type).toBe('empty');
  });

  it('pairs a slightly edited line as one modification', () => {
    const { leftLines, rightLines } = computeSideBySideDiff('\\item foo bar baz', '\\item foo bar qux');
    expect(leftLines.map((l) => l.type)).toEqual(['modified']);
    expect(rightLines.map((l) => l.type)).toEqual(['modified']);
    expect(rightLines[0].text).toBe('\\item foo bar qux');
  });

  it('replaces an unrelated line by a deletion and an insertion', () => {
    const { leftLines, rightLines } = computeSideBySideDiff('x', 'completely different line');
    expect(leftLines.map((l) => l.type)).toEqual(['empty', 'removed']);
    expect(rightLines.map((l) => l.type)).toEqual(['added', 'empty']);
  });
});

// Regression (#470): every line pair ran a full edit distance, so a 400-line exercise froze the dialog.
describe('computeSideBySideDiff on long exercises', () => {
  it('diffs a 400-line exercise with one edited line quickly', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `\\item Zeile ${i}: ${'x'.repeat(150)} ${i * 7919}`);
    const edited = [...lines];
    edited[200] = edited[200].replace('Zeile', 'Reihe');
    const started = performance.now();
    const { left } = types(lines.join('\n'), edited.join('\n'));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(left.filter((t) => t === 'modified')).toHaveLength(1);
    expect(left.filter((t) => t === 'unchanged')).toHaveLength(399);
  });

  it('diffs a 400-line exercise edited at both ends quickly', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `\\item Zeile ${i}: ${'x'.repeat(150)} ${i * 7919}`);
    const edited = [...lines];
    edited[0] = edited[0].replace('Zeile', 'Reihe');
    edited[399] = edited[399].replace('Zeile', 'Reihe');
    const started = performance.now();
    const { left } = types(lines.join('\n'), edited.join('\n'));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(left.filter((t) => t === 'modified')).toHaveLength(2);
    expect(left.filter((t) => t === 'unchanged')).toHaveLength(398);
  });

  it('shows a fully rewritten long exercise as deletions and insertions without freezing', () => {
    const lines = Array.from({ length: 400 }, (_, i) => `\\item Zeile ${i}: ${'x'.repeat(150)}`);
    const rewritten = lines.map((_, i) => `\\item Reihe ${i}: ${'y'.repeat(150)}`);
    const started = performance.now();
    const { left, right } = types(lines.join('\n'), rewritten.join('\n'));
    expect(performance.now() - started).toBeLessThan(1000);
    expect(left.filter((t) => t === 'removed')).toHaveLength(400);
    expect(right.filter((t) => t === 'added')).toHaveLength(400);
  });

  it('keeps pairing edited lines between unchanged ones', () => {
    expect(types('a\nold line one\nz', 'a\nold line 1\nnew\nz')).toEqual({
      left: ['unchanged', 'modified', 'empty', 'unchanged'],
      right: ['unchanged', 'modified', 'added', 'unchanged'],
    });
  });
});
