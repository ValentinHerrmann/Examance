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

/** Bare imports of the web workers, which the dev scanner does not follow. */
function workerImports(): string[] {
  const dir = join(root, 'src/lib/workers');
  const found = new Set<string>();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.ts'))) {
    for (const m of readFileSync(join(dir, name), 'utf-8').matchAll(/from\s+['"]([^.#/'"][^'"?]*)['"]/g)) {
      if (!m[1].endsWith('.wasm')) found.add(m[1]);
    }
  }
  return [...found];
}

describe('dev server pre-bundles what its scanner misses (#430)', () => {
  it('lists every dnd-kit module of @dnd-kit/svelte in optimizeDeps, so dev never reloads open pages', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf-8');
    const missing = dndImports().filter((m) => !config.includes(`'${m}'`) && !config.includes(`'@dnd-kit/svelte > ${m}'`));
    expect(missing).toEqual([]);
  });
  it('lists every bare import of a web worker, so the scan page does not reload in dev', () => {
    const config = readFileSync(join(root, 'vite.config.ts'), 'utf-8');
    expect(workerImports().filter((m) => !config.includes(`'${m}'`))).toEqual([]);
  });
});
