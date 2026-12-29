import { describe, expect, it } from 'vitest';
import type { ExamVersion } from '#lib/db/schema';
import { examExportOptions, hasExportPart, pickVersions } from '#lib/export/examExportOptions';

const versions = [
  { id: 'a', label: 'A', kind: 'group' },
  { id: 'n', label: 'N', kind: 'retake' },
] as ExamVersion[];
const tr = (key: string) => key;

describe('per-version export (#405)', () => {
  it('offers a tile per version only with several versions', () => {
    expect(examExportOptions(false, tr, versions).filter((o) => o.key.startsWith('version:')).map((o) => o.key)).toEqual(['version:a', 'version:n']);
    expect(examExportOptions(false, tr, versions.slice(0, 1)).some((o) => o.key.startsWith('version:'))).toBe(false);
  });

  it('exports only the ticked versions, all when none is ticked', () => {
    expect(pickVersions(versions, new Set(['pdf', 'version:n'])).map((v) => v.id)).toEqual(['n']);
    expect(pickVersions(versions, new Set(['pdf'])).map((v) => v.id)).toEqual(['a', 'n']);
  });

  it('does not count version tiles as an exported part', () => {
    expect(hasExportPart(new Set(['version:a']))).toBe(false);
    expect(hasExportPart(new Set(['version:a', 'csv']))).toBe(true);
  });
});

describe('order of the parts', () => {
  it('lists results first and sources last', () => {
    expect(examExportOptions(false, tr).map((o) => o.key)).toEqual(['graded', 'gradedCombined', 'summary', 'csv', 'pdf', 'latex']);
  });
});
