import { readFileSync } from 'node:fs';
import { globSync } from 'node:fs';
import { expect, it } from 'vitest';

/** A table ignores the 1px size of `sr-only`: it kept its full height and pushed the footer into the middle of the analytics page. */
it('hides no table with sr-only on the table itself', () => {
  const hidden = globSync('src/**/*.svelte').filter((file) => /<table[^>]*\bsr-only\b/.test(readFileSync(file, 'utf8')));
  expect(hidden).toEqual([]);
});
