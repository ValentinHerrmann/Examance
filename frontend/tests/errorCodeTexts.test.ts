import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { de } from '#lib/i18n/de';
import { en } from '#lib/i18n/en';

const BACKEND_APP = resolve(__dirname, '../../backend/app');
/** Raised client-side only, so the backend never sends it. */
const CLIENT_ONLY = new Set(['ERR_NETWORK']);
/** The server's own detail is the useful message here (TeX log, rejected file, field errors), so they keep it. */
const SERVER_DETAIL = new Set(['ERR_COMPILE_FAILED', 'ERR_EXAM_SHARE_WITHHELD', 'ERR_LOGO_INVALID', 'ERR_PSEUDONYM_PAIRS', 'ERR_RESOURCE_INVALID', 'ERR_VALIDATION']);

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

  it('every code the backend sends has a text, unless its server detail is the message', () => {
    const missing = [...backendCodes].filter((c) => !(c in en.errors.code) && !SERVER_DETAIL.has(c));
    expect(missing).toEqual([]);
  });

  it('de and en translate the same codes', () => {
    expect(Object.keys(en.errors.code).sort((a, b) => a.localeCompare(b))).toEqual(Object.keys(de.errors.code).sort((a, b) => a.localeCompare(b)));
  });
});
