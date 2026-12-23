/** URL builders for cross-links (`CrossLink`), so deep-link parameters stay in one place. */

const q = encodeURIComponent;

export const examHref = (examId: string) => `/exam/${q(examId)}`;
export const courseHref = (courseId: string) => `/courses/${q(courseId)}`;
export const courseGradesHref = (courseId: string) => `/courses/${q(courseId)}/grades`;
/** A course's criterion-sheet uses (issue #219); `use` starts a new use of that library sheet. */
export function courseSheetsHref(courseId: string, opts: { use?: string } = {}): string {
  const base = `/courses/${q(courseId)}/sheets`;
  return opts.use ? `${base}?use=${q(opts.use)}` : base;
}
/** Tabs of a collected grade's page (issue #443). */
export type CollectedTab = 'scores' | 'settings';
/** The page of one collected grade (Sammelnote, issue #443), optionally on a tab. */
export function collectedHref(courseId: string, itemId: string, at: { tab?: CollectedTab } = {}): string {
  const base = `/courses/${q(courseId)}/collected/${q(itemId)}`;
  return at.tab ? `${base}?tab=${q(at.tab)}` : base;
}
/** A course's seating plans (issue #219). */
export const courseSeatingHref = (courseId: string) => `/courses/${q(courseId)}/seating`;
/** Course tabs a course can open on, in tab order (issue #219). */
export type CourseTab = 'grades' | 'sheets' | 'participation' | 'seating' | 'students';
/** Where a course opens: its first shown tab once it has students, else its class list to fill (issues #375, #219). */
export function courseStartHref(courseId: string, activeStudents: number, firstTab: CourseTab = 'grades'): string {
  if (activeStudents === 0) return courseHref(courseId);
  const hrefs: Record<CourseTab, (id: string) => string> = { grades: courseGradesHref, sheets: (id) => courseSheetsHref(id), participation: (id) => courseParticipationHref(id), seating: courseSeatingHref, students: courseHref };
  return hrefs[firstTab](courseId);
}
/** Tabs of a presentation or project page (issue #387). */
export type SheetUseTab = 'sheet' | 'plan' | 'grade' | 'results' | 'send' | 'settings';
/** The page of one use of a criterion sheet (a presentation or project), optionally on a tab and a slot or student. */
export function sheetUseHref(courseId: string, group: string, at: { tab?: SheetUseTab; slot?: string; student?: string } = {}): string {
  const params = new URLSearchParams(Object.entries(at).filter((e): e is [string, string] => !!e[1]));
  const query = params.toString();
  const base = `${courseSheetsHref(courseId)}/${q(group)}`;
  return query ? `${base}?${query}` : base;
}
/** A course's participation tab (issue #389); `item` opens that period, `student` that student's log. */
export function courseParticipationHref(courseId: string, opts: { item?: string; student?: string } = {}): string {
  const params = new URLSearchParams();
  if (opts.item) params.set("item", opts.item);
  if (opts.student) params.set("student", opts.student);
  const s = params.toString();
  return `/courses/${q(courseId)}/participation${s ? "?" + s : ""}`;
}
/** The gradebook with the New-grade flow open. */
export const newGradeHref = (courseId: string) => `${courseGradesHref(courseId)}?new=1`;
export const contentHref = (examId: string) => `/exam/${q(examId)}/content`;
export const archiveHref = (examId: string) => `/exam/${q(examId)}/export`;
export const shareHref = (examId: string) => `/exam/${q(examId)}/review`;
export const reviewsHref = (examId: string) => `/exam/${q(examId)}/review/objections`;
/** Settings → Pen input (issue #233): where pen detection is reset. */
export const penInputSettingsHref = "/settings#pen-input";
/** Settings → Examtimer address (issue #265). */
export const examTimerSettingsHref = "/settings#examtimer";
export const studentsHref = (examId: string) => `/exam/${q(examId)}/students`;

/** The "By exercise" tab of Digital grading (issue #236): the grading start page. */
export const gradingStartHref = (examId: string) => `/exam/${q(examId)}/grade/exercises`;

/** The "Whole exams" tab of Digital grading: progress and the start buttons of the full review. */
export const fullReviewStartHref = (examId: string) => `/exam/${q(examId)}/grade/full`;

/** Parameters are read by `routes/exam/[id]/grade/+page.svelte`; without any it is the step's landing (MC tab while MC items are open, else `gradingStartHref`). */
export function gradeHref(examId: string, opts: { submissionId?: string; exerciseId?: string; view?: "full"; ungraded?: boolean; objections?: boolean } = {}): string {
  const params = new URLSearchParams();
  if (opts.submissionId) params.set("submissionId", opts.submissionId);
  if (opts.exerciseId) params.set("exerciseId", opts.exerciseId);
  if (opts.view) params.set("view", opts.view);
  if (opts.ungraded) params.set("ungraded", "1");
  if (opts.objections) params.set("objections", "1");
  const s = params.toString();
  return `/exam/${q(examId)}/grade${s ? "?" + s : ""}`;
}

/** An exercise pass (issue #236): one exercise for every student, part by part unless `whole` (`part` = which part, else the first with open students), `objections` only the students who objected, `start` opens at one student, `ungraded` at the first open one (else at the beginning). */
export function exercisePassHref(examId: string, exerciseId: string, opts: { whole?: boolean; part?: string; objections?: boolean; start?: string; ungraded?: boolean } = {}): string {
  const params = new URLSearchParams({ exercise: exerciseId });
  if (opts.whole && !opts.part) params.set("whole", "1");
  if (opts.part) params.set("part", opts.part);
  if (opts.objections) params.set("objections", "1");
  if (opts.start) params.set("start", opts.start);
  if (opts.ungraded) params.set("ungraded", "1");
  return `/exam/${q(examId)}/grade?${params.toString()}`;
}

/** Public showcase of every palette snippet as student sheet and answer key (linked from the LaTeX palette header). */
export const SNIPPET_DEMO_URL = "https://valentin-herrmann.com/examance/#interactive-showcase-one-source-two-sheets";

export const exerciseGroupHref =(groupId: string) => `/exercises?group=${q(groupId)}`;

/** The MC tab of Digital grading (issues #368, #236), or with `item` one MC item of it (`routes/exam/[id]/grade/mc/+page.svelte`). */
export const mcCheckHref = (examId: string, item?: { submissionId: string; exerciseId: string; queue: string }) =>
  `/exam/${q(examId)}/grade/mc${item ? "?" + new URLSearchParams(item).toString() : ""}`;
