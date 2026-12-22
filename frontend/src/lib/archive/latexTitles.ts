/** The `latexTitles` switch (#470) for exams from archives made before it; the same rule migration 0096 applied to stored exams. */
import { escapeLatex } from '#lib/latex/scoreParser';
import { asList, type ArchivePayload } from './format';

const HEADER_FIELDS = ['fach', 'lehrernachname', 'testart', 'grade', 'klasse', 'course', 'datum', 'nr'] as const;

/** The archived fields this rule reads; old archives may lack any of them. */
type ArchivedExam = Partial<Record<(typeof HEADER_FIELDS)[number], unknown>> & {
  id?: string;
  latexTitles?: unknown;
  versions?: { datum?: unknown }[];
  extraNotes?: { title?: unknown; description?: unknown } | null;
};
type ExamLinked = { examId?: string; exerciseId?: string; title?: unknown };
// Header fields printed raw before #470; one holding this syntax was written as LaTeX.
const LATEX_MARK = /[\\$~^]/;

const usesLatex = (value: unknown): boolean => typeof value === 'string' && LATEX_MARK.test(value);
// Titles were always escaped before #470; one escapeLatex leaves alone prints the same as LaTeX.
const printsSame = (value: unknown): boolean => typeof value !== 'string' || escapeLatex(value) === value;

/** Sets `latexTitles` on every archived exam that lacks it: on when a header field or version date uses LaTeX and every title and writing-space text the switch also affects prints the same. */
export function inferLatexTitles(payload: ArchivePayload): void {
  const exercises = new Map(asList<{ id?: string; name?: unknown }>(payload.exercises).map((ex) => [ex.id, ex]));
  for (const exam of asList<ArchivedExam>(payload.exams)) {
    if (typeof exam.latexTitles === 'boolean') continue;
    const header = HEADER_FIELDS.some((f) => usesLatex(exam[f])) || (exam.versions ?? []).some((v) => usesLatex(v.datum));
    const titles = [
      exam.extraNotes?.title,
      exam.extraNotes?.description,
      ...asList<ExamLinked>(payload.exerciseExams).filter((l) => l.examId === exam.id).map((l) => exercises.get(l.exerciseId)?.name),
      ...asList<ExamLinked>(payload.examMcGroups).filter((g) => g.examId === exam.id).map((g) => g.title),
    ];
    exam.latexTitles = header && titles.every(printsSame);
  }
}
