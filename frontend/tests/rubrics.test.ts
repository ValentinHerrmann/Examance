import { describe, expect, it } from 'vitest';
import type { RubricContent } from '#lib/db/schema';
import { rubricEntryValue } from '#lib/gradebook/sheetUse';
import type { GradeItemRecord } from '#lib/db/schema';
import { effectiveTeamMode, rowMaxLevel, usableLevels, rubricMax, rubricProgress, rubricValue, teamCells, validateRubric } from '#lib/gradebook/rubrics';

const points: RubricContent = {
  mode: 'points',
  levels: [0, 1, 2, 3],
  grades: [
    {
      id: 'g',
      title: 'Note',
      sections: [
        {
          id: 's',
          title: 'Inhalt',
          rows: [
            { id: 'a', kind: 'criterion', title: 'Struktur' },
            { id: 'b', kind: 'criterion', title: 'Fachwissen', factor: 2 },
            { id: 'late', kind: 'criterion', title: 'Pünktlichkeit', factor: -5 },
            { id: 'c', kind: 'comment', title: 'Kommentar' },
          ],
        },
      ],
    },
  ],
};

describe('criterion sheets', () => {
  it('counts only positive factors in the maximum and deducts negative ones', () => {
    expect(rubricMax(points, 'g')).toBe(9);
    expect(rubricValue(points, 'g', { a: { value: 3 }, b: { value: 2 }, late: { value: 1 } })).toBe(2);
    expect(rubricValue(points, 'g', { a: { value: 0 }, late: { value: 1 } })).toBe(0);
    expect(rubricValue(points, 'g', { c: { text: 'gut' } })).toBeNull();
  });

  it('takes full marks from the highest filled level, an explicit maxLevel, or the top level', () => {
    const levels = { levels: [0, 1, 2, 3] };
    expect(rowMaxLevel(levels, { kind: 'criterion', levelTexts: ['Fehlt', 'Lücken', 'Vollständig', ''] })).toBe(2);
    expect(rowMaxLevel(levels, { kind: 'criterion', levelTexts: ['Fehlt', 'Gut', 'Sehr gut', 'Bonus: 3NF'], maxLevel: 2 })).toBe(2);
    expect(rowMaxLevel(levels, { kind: 'criterion', maxLevel: 7 })).toBe(3);
    expect(rowMaxLevel(levels, { kind: 'criterion' })).toBe(3);
    expect(usableLevels(levels, { kind: 'criterion', levelTexts: ['a', 'b', 'c', ''] })).toEqual([0, 1, 2]);
    expect(usableLevels(levels, { kind: 'criterion', levelTexts: ['a', 'b', 'c', 'Bonus'], maxLevel: 2 })).toEqual([0, 1, 2, 3]);
    expect(usableLevels(levels, { kind: 'criterion', levelTexts: ['a', 'b', '', ''], maxLevel: 1 })).toEqual([0, 1]);
    const short = structuredClone(points);
    short.grades[0].sections[0].rows[0].levelTexts = ['nein', 'ja'];
    expect(rubricMax(short, 'g')).toBe(7);
  });

  it('takes the weighted mean on a grades sheet', () => {
    const grades: RubricContent = { mode: 'grades', grades: [{ id: 'g', title: 'N', sections: [{ id: 's', title: '', rows: [{ id: 'x', kind: 'criterion', title: 'X', weight: 2 }, { id: 'y', kind: 'criterion', title: 'Y' }] }] }] };
    expect(rubricValue(grades, 'g', { x: { value: 1 }, y: { value: 4 } })).toBe(2);
  });

  it('stores a grades sheet result as a whole grade, a half to the better one (#467)', () => {
    const content: RubricContent = { mode: 'grades', grades: [{ id: 'g', title: 'N', sections: [{ id: 's', title: '', rows: [{ id: 'x', kind: 'criterion', title: 'X' }, { id: 'y', kind: 'criterion', title: 'Y' }] }] }] };
    const item = { id: 'i', courseId: 'c', type: 'oral', rubric: { sheetId: 'l', sheetName: 'L', content, gradeId: 'g' } } as GradeItemRecord;
    expect(rubricEntryValue(item, { x: { value: 2 }, y: { value: 3 } }, undefined, 'grades')).toBe(2);
    expect(rubricEntryValue(item, { x: { value: 10 }, y: { value: 11 } }, undefined, 'points15')).toBe(11);
    expect(rubricEntryValue(item, { x: { value: 2 }, y: { value: 3 } }, undefined, undefined)).toBe(2.5);
  });

  it('refuses duplicate ids and levels that do not ascend', () => {
    expect(validateRubric(points)).toBeNull();
    expect(validateRubric({ ...points, levels: [0, 2, 1] })).toBe('levels');
    const dup = structuredClone(points);
    dup.grades[0].sections[0].rows[1].id = 'a';
    expect(validateRubric(dup)).toBe('duplicateId');
  });

  it('refuses a weight of 0 or below on a grades sheet, never a negative factor (#467)', () => {
    const grades = (weight: number): RubricContent => ({ mode: 'grades', grades: [{ id: 'g', title: 'N', sections: [{ id: 's', title: '', rows: [{ id: 'x', kind: 'criterion', title: 'X', weight }] }] }] });
    expect(validateRubric(grades(0.5))).toBeNull();
    expect(validateRubric(grades(0))).toBe('weight');
    expect(validateRubric(grades(-1))).toBe('weight');
    expect(validateRubric(points)).toBeNull();
  });

  it('copies team values to members by mode', () => {
    const modes = new Map([['common', 'common'], ['dev', 'commonDeviation'], ['ind', 'individual']] as const);
    const patch = { common: { value: 2 }, dev: { value: 2 }, ind: { value: 2 } };
    expect(teamCells('t', modes, patch, { dev: { value: 1 } })).toEqual({ common: { value: 2, fromTeam: 't' }, dev: { value: 1 } });
    expect(teamCells('t', modes, patch, { dev: { value: 1, fromTeam: 't' } })).toEqual({ common: { value: 2, fromTeam: 't' }, dev: { value: 2, fromTeam: 't' } });
    expect(teamCells('t', modes, { ind: { value: 3 } }, undefined)).toBeNull();
  });

  it('grades rows of a group together unless the sheet says otherwise', () => {
    expect(effectiveTeamMode({}, {})).toBe('commonDeviation');
    expect(effectiveTeamMode({}, { teamMode: 'individual' })).toBe('individual');
    expect(effectiveTeamMode({ teamMode: 'common' }, { teamMode: 'individual' })).toBe('common');
  });

  it('reports progress over the counting rows, a typed result as done', () => {
    const items = [{ id: 'i', rubric: { content: points, gradeId: 'g' } }];
    expect(rubricProgress(items, () => undefined)).toBe('open');
    expect(rubricProgress(items, () => ({ a: { value: 1 }, c: { text: 'gut' } }))).toBe('partly');
    expect(rubricProgress(items, () => ({ a: { value: 1 }, b: { value: 0 }, late: { value: 0 } }))).toBe('done');
    expect(rubricProgress(items, () => null)).toBe('done');
    // A group counts only its shared rows: here none, so nothing to report.
    expect(rubricProgress(items, () => undefined, (mode) => mode === 'common')).toBeNull();
  });
});
