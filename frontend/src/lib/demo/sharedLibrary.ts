/** The exercises of the demo's invented colleague (issue #608), from the library of the documentation's demo instance; the TeX pack compiles them too. */
import { yilmaz } from '../../../../docs/demo-instance/data/library.json';
import { buildMcOptionsLatex } from '#lib/latex/mcOptions';

/** The file's shape: an exercise has either its LaTeX or a multiple-choice question. */
interface Entry {
  name: string;
  topic: string;
  grade: string;
  subject: string;
  latex?: string;
  mc?: { question: string; options: [string, boolean][] };
}

export interface SharedExercise {
  name: string;
  topic: string;
  grade: string;
  subject: string;
  latex: string;
  /** The key as the API stores it; null for free text. */
  answers: { options: string[]; correct: number[] } | null;
}

export const SHARED_EXERCISES: SharedExercise[] = (yilmaz as Entry[]).map(({ name, topic, grade, subject, latex, mc }) => {
  const options = (mc?.options ?? []).map(([text, correct]) => ({ text, correct }));
  return {
    name, topic, grade, subject,
    latex: latex ?? buildMcOptionsLatex(mc?.question ?? '', options),
    answers: mc ? { options: options.map((o) => o.text), correct: options.flatMap((o, index) => (o.correct ? [index] : [])) } : null,
  };
});
