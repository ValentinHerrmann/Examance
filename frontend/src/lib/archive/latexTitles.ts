/** The `latexTitles` switch (#470) for exams from archives made before it; the same rule migration 0096 applied to stored exams. */
import { escapeLatex } from '#lib/latex/scoreParser';

type Row = Record<string, any>;

const HEADER_FIELDS = ['fach', 'lehrernachname', 'testart', 'grade', 'klasse', 'course', 'datum', 'nr'] as const;
// Header fields printed raw before #470; one holding this syntax was written as LaTeX.
const LATEX_MARK = /[\\$~^]/;

const usesLatex = (value: unknown): boolean => typeof value === 'string' && LATEX_MARK.test(value);
// Titles were always escaped before #470; one escapeLatex leaves alone prints the same as LaTeX.
const printsSame = (value: unknown): boolean => typeof value !== 'string' || escapeLatex(value) === value;

/** Sets `latexTitles` on every archived exam that lacks it: on when a header field or version date uses LaTeX and every title and writing-space text the switch also affects prints the same. */
export function inferLatexTitles(payload: Row): void {
  const exercises = new Map<string, Row>((payload.exercises ?? []).map((ex: Row) => [ex.id, ex]));
  for (const exam of payload.exams ?? []) {
    if (typeof exam.latexTitles === 'boolean') continue;
    const header = HEADER_FIELDS.some((f) => usesLatex(exam[f])) || (exam.versions ?? []).some((v: Row) => usesLatex(v.datum));
    const titles = [
      exam.extraNotes?.title,
      exam.extraNotes?.description,
      ...(payload.exerciseExams ?? []).filter((l: Row) => l.examId === exam.id).map((l: Row) => exercises.get(l.exerciseId)?.name),
      ...(payload.examMcGroups ?? []).filter((g: Row) => g.examId === exam.id).map((g: Row) => g.title),
    ];
    exam.latexTitles = header && titles.every(printsSame);
  }
}
