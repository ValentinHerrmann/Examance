/** URL builders for cross-links (`CrossLink`), so deep-link parameters stay in one place. */

const q = encodeURIComponent;

export const examHref = (examId: string) => `/exam/${q(examId)}`;
export const contentHref = (examId: string) => `/exam/${q(examId)}/content`;
export const archiveHref = (examId: string) => `/exam/${q(examId)}/export`;
export const shareHref = (examId: string) => `/exam/${q(examId)}/review`;
export const reviewsHref = (examId: string) => `/exam/${q(examId)}/review/objections`;
/** Settings → Pen input (issue #233): where pen detection is reset. */
export const penInputSettingsHref = "/settings#pen-input";
/** Settings → Examtimer address (issue #265). */
export const examTimerSettingsHref = "/settings#examtimer";
export const studentsHref = (examId: string) => `/exam/${q(examId)}/students`;

/** Parameters are read by `routes/exam/[id]/grade/+page.svelte`. */
export function gradeHref(examId: string, opts: { submissionId?: string; exerciseId?: string; view?: "full" } = {}): string {
  const params = new URLSearchParams();
  if (opts.submissionId) params.set("submissionId", opts.submissionId);
  if (opts.exerciseId) params.set("exerciseId", opts.exerciseId);
  if (opts.view) params.set("view", opts.view);
  const s = params.toString();
  return `/exam/${q(examId)}/grade${s ? "?" + s : ""}`;
}

/** An exercise pass (issue #236): one exercise for every open student; `byPart` walks its parts one by one (`part` = which one, else the first with open students), `objections` the students who objected, `start` opens at one student first. */
export function exercisePassHref(examId: string, exerciseId: string, opts: { byPart?: boolean; part?: string; objections?: boolean; start?: string } = {}): string {
  const params = new URLSearchParams({ exercise: exerciseId });
  if (opts.byPart || opts.part) params.set("parts", "1");
  if (opts.part) params.set("part", opts.part);
  if (opts.objections) params.set("objections", "1");
  if (opts.start) params.set("start", opts.start);
  return `/exam/${q(examId)}/grade?${params.toString()}`;
}

/** Public showcase of every palette snippet as student sheet and answer key (linked from the LaTeX palette header). */
export const SNIPPET_DEMO_URL = "https://valentin-herrmann.com/examance/#interactive-showcase-one-source-two-sheets";

export const exerciseGroupHref =(groupId: string) => `/exercises?group=${q(groupId)}`;

/** Query of an item view of "Check automatic results"; absent = the tab's overview. */
type CheckItem = { submissionId: string; exerciseId: string; queue?: string };
const checkHref = (examId: string, tab: "mc" | "ai", item?: CheckItem) =>
  `/exam/${q(examId)}/check/${tab}${item ? "?" + new URLSearchParams(item as Record<string, string>).toString() : ""}`;

/** The step "Check automatic results" (issue #368); its index page opens the tab with open items. */
export const checkStepHref = (examId: string) => `/exam/${q(examId)}/check`;
/** The MC tab, or with `item` one MC item of it (`routes/exam/[id]/check/mc/+page.svelte`). */
export const mcCheckHref = (examId: string, item?: CheckItem & { queue: string }) => checkHref(examId, "mc", item);
/** The AI suggestions tab (`routes/exam/[id]/check/ai/+page.svelte`); suggestions are reviewed in the exercise pass (`exercisePassHref`, issue #236). */
export const aiCheckHref = (examId: string) => checkHref(examId, "ai");
