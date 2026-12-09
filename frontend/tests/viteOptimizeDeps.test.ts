import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = join(import.meta.dirname, '..');

/** Every dnd-kit module `@dnd-kit/svelte` imports, read from its shipped files. */
function dndImports(): string[] {
  const found = new Set<string>();
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = join(dir, entry.name);
      if (entry.isDirectory()) walk(path);
      else if (entry.name.endsWith('.js') || entry.name.endsWith('.svelte')) {
        for (const m of readFileSync(path, 'utf-8').matchAll(/from\s+['"](@dnd-kit\/[^'"]+)['"]/g)) found.add(m[1]);
      }
    }
  };
  walk(join(root, 'node_modules/@dnd-kit/svelte/dist'));
  return [...found];
}

describe('dev server pre-bundles dnd-kit (#430)', () => {
  it('lists every dnd-kit module of @dnd-kit/svelte in optimizeDeps, so dev never reloads open pages', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf-8');
    const missing = dndImports().filter((m) => !config.includes(`'${m}'`) && !config.includes(`'@dnd-kit/svelte > ${m}'`));
    expect(missing).toEqual([]);
  });
});
