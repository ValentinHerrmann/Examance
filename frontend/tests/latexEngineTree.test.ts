import { describe, expect, it } from 'vitest';
import { LazyTree } from '../src/lib/latex/engine/tree';

const source = { manifest: async () => ({ version: 'v1', files: {} }), file: async () => new Uint8Array() };

describe('LazyTree added files (#470)', () => {
  // The engine host drops formats no session uses; it needs the formats it added, oldest first.
  it('lists added files under a prefix and forgets removed ones', async () => {
    const tree = await LazyTree.open(source, false);
    tree.add('/fmt/a.fmt', new Uint8Array([1]));
    tree.add('/work/x.tex', new Uint8Array([2]));
    tree.add('/fmt/b.fmt', new Uint8Array([3]));
    expect(tree.added('/fmt/')).toEqual(['/fmt/a.fmt', '/fmt/b.fmt']);
    tree.remove('/fmt/a.fmt');
    expect(tree.added('/fmt/')).toEqual(['/fmt/b.fmt']);
    expect(tree.cached('/fmt/a.fmt')).toBeNull();
  });
});
