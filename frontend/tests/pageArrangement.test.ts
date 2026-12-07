import { describe, expect, it } from 'vitest';
import { arrangementOf, mergePlan, missingPagesOf, movePage, orderOf, sameArrangement, scannedSources, slotCountOf } from '../src/lib/scan/pageArrangement';

// A 4-page exam whose page 2 was not recognised: slot 2 holds a placeholder, the page itself sits at the end (issue #381).
const stored = [null, 2, null, null, null];

describe('page arrangement (issue #381)', () => {
  it('counts slots from the template, at least up to the highest placeholder', () => {
    expect(slotCountOf(4, stored)).toBe(4);
    expect(slotCountOf(0, [null, null, 5])).toBe(5);
    expect(slotCountOf(0, [null, null, null])).toBe(3);
  });

  it('reads slots and loose pages', () => {
    expect(arrangementOf(stored, 4)).toEqual({
      slots: [{ kind: 'scan', source: 0 }, { kind: 'missing', page: 2 }, { kind: 'scan', source: 2 }, { kind: 'scan', source: 3 }],
      tail: [4],
    });
  });

  it('fills a placeholder with a loose page', () => {
    const arr = movePage(arrangementOf(stored, 4), 4, 1);
    expect(orderOf(arr).map((p) => (p.kind === 'scan' ? p.source : `m${p.page}`))).toEqual([0, 4, 2, 3]);
    expect(missingPagesOf(arr)).toEqual([]);
  });

  it('swaps two slotted pages and sends a displaced page to the end when the moved one was loose', () => {
    const start = arrangementOf(stored, 4);
    const swapped = movePage(start, 3, 0);
    expect(swapped.slots[0]).toEqual({ kind: 'scan', source: 3 });
    expect(swapped.slots[3]).toEqual({ kind: 'scan', source: 0 });
    const displaced = movePage(start, 4, 2);
    expect(displaced.slots[2]).toEqual({ kind: 'scan', source: 4 });
    expect(displaced.tail).toEqual([2]);
  });

  it('leaves a placeholder where a slotted page moved into a gap', () => {
    const arr = movePage(arrangementOf(stored, 4), 3, 1);
    expect(arr.slots[1]).toEqual({ kind: 'scan', source: 3 });
    expect(arr.slots[3]).toEqual({ kind: 'missing', page: 4 });
  });

  it('never drops a scanned page, whatever the moves', () => {
    let arr = arrangementOf(stored, 4);
    const before = scannedSources(arr);
    for (const [source, slot] of [[4, 1], [0, 3], [2, 0], [3, 2], [4, 3]] as const) arr = movePage(arr, source, slot);
    expect(scannedSources(arr)).toEqual(before);
  });

  it('tells an unchanged arrangement apart', () => {
    const start = arrangementOf(stored, 4);
    expect(sameArrangement(start, start)).toBe(true);
    expect(sameArrangement(movePage(start, 4, 1), start)).toBe(false);
  });
});

describe('merge plan', () => {
  it('fills the target\'s placeholder with the source page in that slot and appends the rest', () => {
    // Target: p1, placeholder 2, extra, extra; source: placeholder 1, p2 (a split-off "ID-x" scan).
    const plan = mergePlan([null, 2, null, null], [1, null], 2);
    expect(plan.pages).toEqual([
      { from: 'target', index: 0 },
      { from: 'source', index: 1 },
      { from: 'target', index: 2 },
      { from: 'target', index: 3 },
    ]);
    expect(plan).toMatchObject({ filled: [2], appended: 0 });
  });

  it('never moves a target page and keeps every scanned source page', () => {
    const plan = mergePlan([null, null], [null, null, null], 2);
    expect(plan.pages.slice(0, 2)).toEqual([{ from: 'target', index: 0 }, { from: 'target', index: 1 }]);
    expect(plan.pages.filter((p) => p.from === 'source')).toHaveLength(3);
    expect(plan).toMatchObject({ filled: [], appended: 3 });
  });

  it('only appends a source without slots (a split-off tail)', () => {
    expect(mergePlan([null, 2, 3, null], [null], 4)).toMatchObject({ filled: [], appended: 1 });
  });

  // Regression (C3): a split-off part keeps placeholder 2 at index 0; filling by position put printed page 1 there.
  it('fills a placeholder with the source page of its printed page number, wherever the placeholder sits', () => {
    const plan = mergePlan([2, null, null], [null, null], 2);
    expect(plan.pages).toEqual([
      { from: 'source', index: 1 },
      { from: 'target', index: 1 },
      { from: 'target', index: 2 },
      { from: 'source', index: 0 },
    ]);
    expect(plan).toMatchObject({ filled: [2], appended: 1 });
  });
});
