import { describe, expect, it } from 'vitest';
import type { RubricContent } from '#lib/db/schema';
import { applyRubricOps, RubricEditError } from '#lib/gradebook/rubricEdit';
import { validateRubric } from '#lib/gradebook/rubrics';

const sheet = (): RubricContent => ({
  mode: 'points',
  levels: [0, 1, 2],
  grades: [
    {
      id: 'g1',
      title: '1. Note',
      sections: [
        { id: 's1', title: 'Inhalt', rows: [{ id: 'r1', kind: 'criterion', title: 'Richtigkeit', factor: 2 }, { id: 'r2', kind: 'criterion', title: 'Tiefe' }] },
        { id: 's2', title: 'Vortrag', teamMode: 'individual', rows: [{ id: 'r3', kind: 'comment', title: 'Bemerkung', scored: true }] },
      ],
    },
  ],
});

let n = 0;
const ids = () => `new${++n}`;

describe('applyRubricOps', () => {
  it('never changes its input', () => {
    const before = sheet();
    applyRubricOps(before, [{ op: 'removeRow', rowId: 'r1' }], ids);
    expect(before).toEqual(sheet());
  });

  it('adds a grade with a section and a row in one call', () => {
    const out = applyRubricOps(sheet(), [
      { op: 'addGrade', title: '2. Note', id: 'g2' },
      { op: 'addSection', gradeId: 'g2', title: 'Form', id: 's3' },
      { op: 'addRow', sectionId: 's3', row: { kind: 'criterion', title: 'Gliederung' } },
    ], ids);
    expect(out.grades[1].sections[0].rows[0]).toMatchObject({ kind: 'criterion', title: 'Gliederung' });
    expect(validateRubric(out)).toBeNull();
  });

  it('updates a row and clears optional fields with null', () => {
    const out = applyRubricOps(sheet(), [{ op: 'updateRow', rowId: 'r1', fields: { title: 'Korrektheit', factor: null, description: 'Fachlich' } }], ids);
    expect(out.grades[0].sections[0].rows[0]).toEqual({ id: 'r1', kind: 'criterion', title: 'Korrektheit', description: 'Fachlich' });
  });

  it('drops scored when a comment row becomes a criterion', () => {
    const out = applyRubricOps(sheet(), [{ op: 'updateRow', rowId: 'r3', fields: { kind: 'criterion' } }], ids);
    expect(out.grades[0].sections[1].rows[0].scored).toBeUndefined();
  });

  it('refuses to clear a title', () => {
    expect(() => applyRubricOps(sheet(), [{ op: 'updateRow', rowId: 'r1', fields: { title: null } }], ids)).toThrow(RubricEditError);
  });

  it('clears a section team mode with null', () => {
    const out = applyRubricOps(sheet(), [{ op: 'updateSection', sectionId: 's2', teamMode: null }], ids);
    expect(out.grades[0].sections[1].teamMode).toBeUndefined();
  });

  it('moves rows within and across sections, and sections and grades', () => {
    const within = applyRubricOps(sheet(), [{ op: 'move', id: 'r2', index: 0 }], ids);
    expect(within.grades[0].sections[0].rows.map((r) => r.id)).toEqual(['r2', 'r1']);
    const across = applyRubricOps(sheet(), [{ op: 'move', id: 'r1', index: 0, toParentId: 's2' }], ids);
    expect(across.grades[0].sections[1].rows.map((r) => r.id)).toEqual(['r1', 'r3']);
    const section = applyRubricOps(sheet(), [{ op: 'move', id: 's2', index: 0 }], ids);
    expect(section.grades[0].sections.map((s) => s.id)).toEqual(['s2', 's1']);
    expect(() => applyRubricOps(sheet(), [{ op: 'move', id: 'g1', index: 0, toParentId: 's1' }], ids)).toThrow(RubricEditError);
  });

  it('switches mode: grades drop the levels, points take 0–3 back', () => {
    const grades = applyRubricOps(sheet(), [{ op: 'setMode', mode: 'grades' }], ids);
    expect(grades.levels).toBeUndefined();
    expect(() => applyRubricOps(grades, [{ op: 'setLevels', levels: [0, 1] }], ids)).toThrow(RubricEditError);
    expect(applyRubricOps(grades, [{ op: 'setMode', mode: 'points' }], ids).levels).toEqual([0, 1, 2, 3]);
  });

  it('removes an intro set to blank', () => {
    const out = applyRubricOps({ ...sheet(), intro: 'Hinweis' }, [{ op: 'setIntro', intro: ' ' }], ids);
    expect(out.intro).toBeUndefined();
  });

  it('names the failing op and the unknown id', () => {
    expect(() => applyRubricOps(sheet(), [{ op: 'setIntro', intro: 'x' }, { op: 'removeSection', sectionId: 'nope' }], ids)).toThrow('op 2 (removeSection): no section with id "nope"');
  });

  it('leaves invalid results to validateRubric', () => {
    const out = applyRubricOps(sheet(), [{ op: 'addRow', sectionId: 's1', row: { id: 'r1', kind: 'criterion', title: 'Doppelt' } }], ids);
    expect(validateRubric(out)).toBe('duplicateId');
  });
});
