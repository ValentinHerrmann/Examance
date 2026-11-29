/** The resource agents read before writing: the app's own exercise-writing guide (`latex/exercisePrompt.ts`, the copy-to-AI prompt) plus how to use the tools. */
import { buildExercisePrompt } from '#lib/latex/exercisePrompt';
import type { LatexPackageEntry } from '#lib/latex/packages';

const TOOL_RULES = `# Working with Examance

- Exercises and exams belong to the teacher. Change them only when asked, and say what you changed.
- Compile before saving: compile_exercise with latex_body shows LaTeX errors exactly as the app would.
- exercise_update always saves a new version; the teacher's earlier version stays in its history.
- exercise_delete moves an exercise to the trash (restorable for 7 days). Exams cannot be deleted from here.
- exam_set_exercises replaces the whole exercise list of one exam version, in print order; read it with exam_get first.
- Shared exercises are read-only: copy one with shared_copy before adding it to an exam.
- Print layout, students, scanning and grading happen in the app.`;

export function exerciseGuide(packages: readonly LatexPackageEntry[]): string {
  const prompt = buildExercisePrompt({
    task: 'Write or change exam exercises for Examance as the teacher asks.',
    latexBody: '',
    includeCode: false,
    meta: { name: '', subject: '', grade: '', topic: '' },
    questionType: 'free_text',
    resourceNames: null,
    accountPackages: packages,
    preloaded: [],
    engine: 'local',
    locale: 'en',
  });
  return `${TOOL_RULES}\n\n${prompt}`;
}
