/** The resource agents read before writing: the app's own exercise-writing guide (`latex/exercisePrompt.ts`, the copy-to-AI prompt) plus how to use the tools. */
import { buildExercisePrompt } from '#lib/latex/exercisePrompt';
import type { LatexPackageEntry } from '#lib/latex/packages';

const TOOL_RULES = `# Working with Examance

- Exercises and exams belong to the teacher. Change them only when asked, and say what you changed.
- Compile before saving: compile_exercise with latex_body shows LaTeX errors exactly as the app would.
- An exercise group holds parallel variants (e.g. A/B with other numbers). Add one with exercise_create_variant, not exercise_create; give it the same points, so exam_add_version can swap it in.
- exercise_update always saves a new version; the teacher's earlier version stays in its history. exercise_group_update changes name and details of every variant at once.
- exercise_delete moves an exercise to the trash (restorable for 7 days). Exams cannot be deleted from here.
- exam_add_items and exam_remove_items change single positions of one exam version; exam_set_exercises replaces the whole list. Read the exam with exam_get first.
- exam_add_version adds group B–D or a retake, filled with equal-points variants; check its structure warnings.
- Files: exercise_resource_add uploads PNG/JPG/PDF and compile/pdf_path writes PDFs, both only under the working directory.
- Shared exercises are read-only: copy one with shared_copy before adding it to an exam.
- Use exercises_get for several exercises at once instead of many exercise_get calls.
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
