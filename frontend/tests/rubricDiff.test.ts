import { describe, expect, it } from 'vitest';
import type { GradeEntryRecord, GradeItemRecord, RubricContent } from '#lib/db/schema';
import { defaultSelection, diffRubric, mergeRubric, resyncImpact, withRowWeights } from '#lib/gradebook/rubricDiff';
import { rubricValue } from '#lib/gradebook/rubrics';
import { resheetItems } from '#lib/gradebook/sheetUse';

const snapshot: RubricContent = {
  mode: 'points',
  levels: [0, 1, 2, 3],
  grades: [
    {
      id: 'g',
      title: 'Note',
      sections: [
        { id: 's1', title: 'Inhalt', rows: [{ id: 'a', kind: 'criterion', title: 'Struktur' }, { id: 'b', kind: 'criterion', title: 'Wissen', factor: 2 }] },
        { id: 's2', title: 'Vortrag', rows: [{ id: 'c', kind: 'criterion', title: 'Sprache' }] },
      ],
    },
  ],
};

const library: RubricContent = {
  mode: 'points',
  levels: [0, 1, 2],
  grades: [
    {
      id: 'g',
      title: 'Note',
      sections: [
        { id: 's1', title: 'Inhalt', rows: [{ id: 'a', kind: 'criterion', title: 'Aufbau' }, { id: 'b', kind: 'criterion', title: 'Wissen', factor: 3 }, { id: 'd', kind: 'criterion', title: 'Quellen' }] },
      ],
    },
  ],
};

const item = (content: RubricContent, adjusted?: string[]): GradeItemRecord => ({ id: 'i', courseId: 'c', rubric: { sheetId: 'sheet', sheetName: 'Bogen', content, gradeId: 'g', adjusted }, rubricGroup: 'grp', scale: 'raw', maxPoints: 12 });
const entry = (criteria: GradeEntryRecord['criteria'], value?: number): GradeEntryRecord => ({ id: 'e', itemId: 'i', studentId: 'st', criteria, value });

describe('selective resync (#437)', () => {
  it('lists each change on its own', () => {
    const keys = diffRubric(snapshot, library).map((c) => c.key).sort((x, y) => x.localeCompare(y));
    expect(keys).toEqual(['levels:', 'rowAdded:d', 'rowChanged:a', 'rowRemoved:c', 'rowWeight:b', 'sectionRemoved:s2'].sort((x, y) => x.localeCompare(y)));
  });

  it('sees reordered grades as a change and takes the order when chosen', () => {
    const g = (id: string) => ({ id, title: id, sections: [] });
    const a: RubricContent = { mode: 'points', levels: [0, 1], grades: [g('x'), g('y'), g('z')] };
    const b: RubricContent = { ...a, grades: [g('z'), g('x'), g('y')] };
    const changes = diffRubric(a, b);
    expect(changes.map((c) => c.key)).toEqual(['gradeMoved:z']);
    expect(mergeRubric(a, b, new Set(['gradeMoved:z'])).grades.map((x) => x.id)).toEqual(['z', 'x', 'y']);
    expect(mergeRubric(a, b, new Set()).grades.map((x) => x.id)).toEqual(['x', 'y', 'z']);
  });

  it('takes over only the chosen changes', () => {
    const merged = mergeRubric(snapshot, library, new Set(['rowChanged:a', 'rowAdded:d']));
    const rows = merged.grades[0].sections.flatMap((s) => s.rows);
    expect(rows.map((r) => [r.id, r.title, r.factor])).toEqual([['a', 'Aufbau', undefined], ['b', 'Wissen', 2], ['d', 'Quellen', undefined], ['c', 'Sprache', undefined]]);
    expect(merged.levels).toEqual([0, 1, 2, 3]);
    expect(diffRubric(merged, library).map((c) => c.key).sort((x, y) => x.localeCompare(y))).toEqual(['levels:', 'rowRemoved:c', 'rowWeight:b', 'sectionRemoved:s2'].sort((x, y) => x.localeCompare(y)));
  });

  it('leaves weights set for the use unticked', () => {
    const changes = diffRubric(snapshot, library, ['b']);
    expect(changes.find((c) => c.key === 'rowWeight:b')?.adjusted).toBe(true);
    expect(defaultSelection(changes).has('rowWeight:b')).toBe(false);
  });

  it('reports lost grading and keeps it dormant', () => {
    const merged = mergeRubric(snapshot, library, defaultSelection(diffRubric(snapshot, library)));
    const impact = resyncImpact([item(snapshot)], [entry({ a: { value: 3 }, b: { value: 1 }, c: { value: 2 } }, 7)], merged, "grades");
    expect(impact.lost.map((l) => [l.reason, l.rowIds])).toEqual([['level', ['a']], ['row', ['c']]]);
    expect(impact.dormant.get('i')?.get('st')).toEqual(['a']);
    expect(impact.changed).toEqual([{ itemId: 'i', studentId: 'st', from: 7, to: 3 }]);
    expect(rubricValue(merged, 'g', { a: { value: 3, dormant: true }, b: { value: 1 } })).toBe(3);
  });

  it('matches columns of the same sheet by grade and keeps adjusted rows', () => {
    const scheme = { scale: 'points', terms: [], categories: [], symbols: [] } as never;
    const { items, removed } = resheetItems([item(snapshot, ['b', 'c'])], { id: 'sheet', name: 'Bogen', content: library }, scheme);
    expect(removed).toEqual([]);
    expect(items[0].id).toBe('i');
    expect(items[0].rubric?.adjusted).toEqual(['b']);
  });

  it('sets weights for one use only', () => {
    const [next] = withRowWeights([item(snapshot)], { b: 4 });
    expect(next.rubric?.adjusted).toEqual(['b']);
    expect(next.maxPoints).toBe(18);
    const [back] = withRowWeights([next], {}, ['b'], snapshot);
    expect(back.rubric?.adjusted).toBeUndefined();
    expect(back.rubric?.content.grades[0].sections[0].rows[1].factor).toBe(2);
  });

  it('offers the print setting for group/individual tags and a changed full-marks level', () => {
    const lib = structuredClone(snapshot);
    lib.showTeamModes = false;
    lib.grades[0].sections[0].rows[0].maxLevel = 2;
    const changes = diffRubric(snapshot, lib);
    expect(changes.find((c) => c.kind === 'showTeamModes')).toBeTruthy();
    expect(changes.find((c) => c.kind === 'rowChanged')?.fields).toEqual(['maxLevel']);
    const merged = mergeRubric(snapshot, lib, new Set(changes.map((c) => c.key)));
    expect(merged.showTeamModes).toBe(false);
    expect(merged.grades[0].sections[0].rows[0].maxLevel).toBe(2);
  });
});

