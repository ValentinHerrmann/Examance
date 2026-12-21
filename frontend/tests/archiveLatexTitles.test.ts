/** Regression (#470): exams from archives made before the LaTeX title switch printed their LaTeX header fields escaped after import. */
import { describe, expect, it } from 'vitest';
import { inferLatexTitles } from '../src/lib/archive/latexTitles';

type Row = Record<string, any>;

function payload(exam: Row, names: string[] = [], groups: string[] = []): Row {
  const exercises = names.map((name, i) => ({ id: `ex-${i}`, name }));
  return {
    exams: [{ id: 'exam', ...exam }],
    exercises,
    exerciseExams: exercises.map((ex) => ({ examId: 'exam', exerciseId: ex.id })),
    examMcGroups: groups.map((title) => ({ examId: 'exam', title })),
  };
}

const latexOf = (p: Row) => {
  inferLatexTitles(p);
  return p.exams[0].latexTitles;
};

describe('inferLatexTitles', () => {
  it('switches on an exam whose header uses LaTeX and whose titles print the same', () => {
    expect(latexOf(payload({ fach: String.raw`\textbf{Informatik}` }, ['Aufgabe 1'], ['Grundlagen']))).toBe(true);
    expect(latexOf(payload({ versions: [{ datum: '1.~Mai' }] }))).toBe(true);
  });

  it('leaves it off for a plain header or titles LaTeX would change', () => {
    expect(latexOf(payload({ fach: 'Physik & Chemie' }))).toBe(false);
    expect(latexOf(payload({ fach: '$x$' }, ['New_Exercise']))).toBe(false);
    expect(latexOf(payload({ fach: '$x$' }, [], ['Tabellen & Diagramme']))).toBe(false);
    expect(latexOf(payload({ fach: '$x$', extraNotes: { title: '50 % mehr', description: '' } }))).toBe(false);
  });

  it('keeps a switch the archive carries', () => {
    expect(latexOf(payload({ fach: 'Informatik', latexTitles: true }))).toBe(true);
    expect(latexOf(payload({ fach: '$x$', latexTitles: false }))).toBe(false);
  });
});
