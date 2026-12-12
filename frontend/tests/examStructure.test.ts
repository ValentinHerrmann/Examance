import { describe, expect, it } from 'vitest';
import { compareStructures, structureFromExam } from '../src/lib/exam/examStructure';

const exam = (exercises: any[]) => ({
  versions: [{ id: 'v1', label: 'A', order_index: 0, page_breaks: [] }],
  mc_groups: [],
  exercises: exercises.map((e, i) => ({ version_id: 'v1', order_index: i, ...e })),
});

describe('compareStructures', () => {
  it('tells same-named exercises apart by variant, version and points, and marks changed content', () => {
    const current = structureFromExam(exam([
      { id: 'x', name: 'Arrays', latex_body: 'old', variant_key: 'Double', version: 2, max_points: 4 },
      { id: 'y', name: 'Arrays', latex_body: 'same', variant_key: 'Int', version: 1, max_points: 3 },
    ]));
    const proposed = structureFromExam(exam([
      { id: 'x', name: 'Arrays', latex_body: 'new', variant_key: 'Double', version: 3, max_points: 4 },
      { id: 'y', name: 'Arrays', latex_body: 'same', variant_key: 'Int', version: 1, max_points: 3 },
    ]));
    const [row] = compareStructures(current, proposed);
    expect(row.current?.map((e) => e.exercise)).toEqual([
      { key: 'x', name: 'Arrays', variant: 'Double', version: 2, points: 4, changed: true },
      { key: 'y', name: 'Arrays', variant: 'Int', version: 1, points: 3, changed: false },
    ]);
    expect(row.proposed?.[0].exercise?.version).toBe(3);
    expect(row.proposed?.every((e) => e.mark === 'same')).toBe(true);
  });

  it('never marks content as changed when one side has no LaTeX', () => {
    const current = structureFromExam(exam([{ id: 'x', name: 'A', latex_body: 'body' }]));
    const proposed = structureFromExam(exam([{ id: 'x', name: 'A', latex_body: '' }]));
    expect(compareStructures(current, proposed)[0].current?.[0].exercise?.changed).toBe(false);
  });
});
