import { describe, expect, it } from 'vitest';
import { arrangementOf, missingPagesOf, movePage, orderOf, sameArrangement, scannedSources, slotCountOf } from '../src/lib/scan/pageArrangement';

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
