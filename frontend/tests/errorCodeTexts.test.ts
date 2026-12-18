import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from '#lib/i18n/de';
import { en } from '#lib/i18n/en';

const BACKEND_APP = resolve(__dirname, '../../backend/app');
/** Raised client-side only, so the backend never sends it. */
const CLIENT_ONLY = new Set(['ERR_NETWORK']);

function pyFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) return name === '__pycache__' ? [] : pyFiles(path);
    return name.endsWith('.py') ? [path] : [];
  });
}

const backendCodes = new Set(pyFiles(BACKEND_APP).flatMap((f) => readFileSync(f, 'utf8').match(/\bERR_[A-Z0-9_]+\b/g) ?? []));

describe('errors.code texts', () => {
  it.each([['de', de], ['en', en]] as const)('%s has no text for a code the backend never sends', (_lang, catalog) => {
    const stale = Object.keys(catalog.errors.code).filter((c) => !backendCodes.has(c) && !CLIENT_ONLY.has(c));
    expect(stale).toEqual([]);
  });

  it('de and en translate the same codes', () => {
    expect(Object.keys(en.errors.code).sort((a, b) => a.localeCompare(b))).toEqual(Object.keys(de.errors.code).sort((a, b) => a.localeCompare(b)));
  });
});
