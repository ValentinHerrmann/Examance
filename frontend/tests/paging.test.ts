import { describe, expect, it } from 'vitest';
import { readAllPages } from '../src/lib/api/paging';

type Row = { id: string };
const rows = (n: number, prefix = 'r') => Array.from({ length: n }, (_, i) => ({ id: `${prefix}${i}` }));

/** A newest-first list served by offset; `between` runs once after the first page, like a row added meanwhile. */
function server(list: Row[], between?: (list: Row[]) => void) {
  let calls = 0;
  return async (offset: number, limit: number) => {
    if (calls++ === 1) between?.(list);
    return { items: list.slice(offset, offset + limit), total: list.length };
  };
}

describe('readAllPages (#472)', () => {
  it('reads every row once across pages', async () => {
    const list = rows(5);
    const { items } = await readAllPages(server(list), 2);
    expect(items.map((r) => r.id)).toEqual(list.map((r) => r.id));
  });

  it('starts over when a row was added in front meanwhile, so nothing is listed twice', async () => {
    const list = rows(5);
    const { items } = await readAllPages(server(list, (l) => l.unshift({ id: 'new' })), 2);
    expect(items.map((r) => r.id)).toEqual(['new', ...rows(5).map((r) => r.id)]);
  });

  it('starts over when a row was removed in front meanwhile, so nothing is skipped', async () => {
    const list = rows(5);
    const { items } = await readAllPages(server(list, (l) => l.splice(0, 1)), 2);
    expect(items.map((r) => r.id)).toEqual(['r1', 'r2', 'r3', 'r4']);
  });
});
