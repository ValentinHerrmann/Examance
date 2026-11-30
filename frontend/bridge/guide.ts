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

/** The resource agents read before grading scans (issue #361): how to mark so the teacher can check quickly and nothing of the student's work is hidden. */
export function gradingGuide(): string {
  return `# Grading scans in Examance

Your marks and points are suggestions. The teacher checks every exercise in the app and confirms it; only then do they count.

## Before you start
- Call results_get: skip every exercise with locked_for_ai: true (the teacher graded or confirmed it, or it is an MC question). Your writes to it fail with already_confirmed.
- Call scan_layout for the submission: exercise areas, answer fields (gap, line, box), printed exercise text and code, and free_zones, all as page fractions. Check each page's aligned value; on uncertain or mismatch pages trust only what you see on the scan.

## Never hide the submission
- Never put a mark on the student's writing. Not one stamp, not one letter. This is a legal requirement: the graded sheet must still show everything the student wrote.
- Avoid covering the printed exercise text and code too. annotations_set warns when a mark covers them and suggests the nearest free spot; move the mark there.
- Place marks in free_zones, next to the answer: right after the end of a gap line, in the margin beside a lined or boxed field, above or below a line of code. Students also write outside the fields, so look at the scan before you place a mark.
- A thin line directly under the student's writing (underlining an error) is fine; it must not cross the writing.
- Keep the link obvious: each mark sits right beside the answer it grades, so the teacher and the student see at once what it refers to.

## How to mark
- Ticks and minus stamps give the points: check_full +1, check_half +0.5, check_quarter +0.25, minus_full -1, minus_half -0.5, minus_quarter -0.25. Their sum is your point suggestion for the exercise (per part, when you give part). Do not call scores_suggest for exercises you mark with stamps.
- Put a wrong stamp ("f") on each error, and always a short text correction next to it: the correct value or the missing element, e.g. "0.47" or "missing: return". Only when the answer is complete nonsense does the wrong stamp stand alone.
- Struck-through answers are not graded: no marks, no points.
- Code: forgive syntax errors generously, but never give full points when the syntax is wrong.
- missing marks a missing part of the answer; wf a repeated error; ff a follow-up error from an earlier mistake.
- Use confidence "unsure" for borderline cases and say why in note.

## Check your work
- Mark ONE submission first. Check every page with scan_preview (crop with region to the exercise): no mark on the writing, none on the exercise text, each one clearly beside its answer. Fix what is off with annotations_set (it replaces your marks on that exercise or part), then do the rest.
- annotations_get lists your marks as stored.
- annotations_set with marks: [] removes your unconfirmed marks of that exercise or part. Teacher marks and confirmed marks are never changed.
`;
}
