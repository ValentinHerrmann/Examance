/** App modules (issue #219): which parts of the app this account shows. The server sends the catalogue and the effective state (`capabilitiesStore.modules`); this file only reads it. Toggles only simplify the UI; the server refuses just what an admin blocked for load or privacy reasons. Details: `docs/dev/app_modules.md`. */

import { derived, get } from 'svelte/store';
import { capabilitiesStore, type Capabilities, type ModuleName, type ModuleState } from '#lib/stores/capabilities';
import type { CourseTab } from '#lib/utils/links';

/** On unless the server said otherwise: before the first answer (or in an older cache) nothing disappears. */
export function moduleEnabledIn(caps: Capabilities | null, name: ModuleName): boolean {
  return caps?.modules?.find((m) => m.name === name)?.enabled ?? true;
}

/** Whether this account shows module `name` now (plain `.ts`). */
export function moduleEnabled(name: ModuleName): boolean {
  return moduleEnabledIn(get(capabilitiesStore), name);
}

/** True when an admin blocked *name*; a module the teacher only switched off is not blocked. */
export function moduleBlocked(name: ModuleName): boolean {
  return get(moduleStates).some((m) => m.name === name && m.blocked) ?? false;
}

/** Reactive lookup for markup: `$moduleOn("courses")`. */
export const moduleOn = derived(capabilitiesStore, ($caps) => (name: ModuleName) => moduleEnabledIn($caps, name));

/** The catalogue in display order (empty until the server answered). */
export const moduleStates = derived(capabilitiesStore, ($caps): ModuleState[] => $caps?.modules ?? []);

/** Indent depth of a module in the tree (0 at a root). */
export function moduleDepth(states: ModuleState[], name: ModuleName): number {
  let depth = 0;
  let parent = states.find((m) => m.name === name)?.parent ?? null;
  while (parent) {
    depth += 1;
    parent = states.find((m) => m.name === parent)?.parent ?? null;
  }
  return depth;
}

/** Every module `name` needs, directly or through another. */
export function moduleNeeds(states: ModuleState[], name: ModuleName): ModuleName[] {
  const found = new Set<ModuleName>();
  const pending = [...(states.find((m) => m.name === name)?.needs ?? [])];
  while (pending.length) {
    const need = pending.pop() as ModuleName;
    if (found.has(need)) continue;
    found.add(need);
    pending.push(...(states.find((m) => m.name === need)?.needs ?? []));
  }
  return states.filter((m) => found.has(m.name)).map((m) => m.name);
}

/** Applies one switch to a draft the way the server will: on turns on what it needs, off turns off what needs it. */
export function applyModuleSwitch(
  states: ModuleState[],
  draft: Partial<Record<ModuleName, boolean>>,
  name: ModuleName,
  on: boolean,
): Partial<Record<ModuleName, boolean>> {
  const next = { ...draft, [name]: on };
  if (on) for (const need of moduleNeeds(states, name)) next[need] = true;
  else for (const m of states) if (moduleNeeds(states, m.name).includes(name)) next[m.name] = false;
  return next;
}

/** The modules each exam step needs (by its URL segment); one map for the step lists and the route guard. */
export const EXAM_STEP_MODULES: Record<string, ModuleName[]> = {
  scan: ['scans'],
  grade: ['scans'],
  manual: ['grading'],
  results: ['grading'],
  // Graded PDFs are built from the scans (pen grading scanned afterwards counts).
  review: ['scans', 'result_sharing'],
};

/** The grade step's tabs (by URL segment) and what each needs; the step shows while one of them does. */
export const GRADE_TAB_MODULES: Record<string, ModuleName> = { mc: 'omr', exercises: 'onscreen_grading', full: 'onscreen_grading' };

/** A course's tabs in order and what each needs besides `courses` (issue #219); the class list always shows. */
export const COURSE_TAB_MODULES: readonly (readonly [CourseTab, ModuleName | null])[] = [
  ['grades', 'gradebook'],
  ['sheets', 'criterion_sheets'],
  ['participation', 'participation'],
  ['seating', 'seating_plans'],
  ['students', null],
];

/** The course tabs shown with the given modules. */
export function courseTabsShown(on: (name: ModuleName) => boolean): CourseTab[] {
  return COURSE_TAB_MODULES.filter(([, need]) => !need || on(need)).map(([tab]) => tab);
}

/** What an exam step's page needs, with its tab and the grading workspace's parameters. */
function examPathModules(step: string, sub: string | undefined, search: string): ModuleName[] {
  // Objections students may still send until their deadline stay answerable whatever was switched off since.
  if ((step === 'review' && sub === 'objections') || (step === 'grade' && !sub && /[?&]objections=1/.test(search))) return [];
  const needs = [...(EXAM_STEP_MODULES[step] ?? [])];
  if (step === 'grade' && sub && GRADE_TAB_MODULES[sub]) needs.push(GRADE_TAB_MODULES[sub]);
  // The grading workspace itself (a pass or a whole paper) lives on the step's root with parameters.
  if (step === 'grade' && !sub && /[?&](submissionId|exercise|exerciseId|view)=/.test(search)) needs.push('onscreen_grading');
  return needs;
}

/** The modules a page needs; the root layout shows a notice instead of the page when one is off. */
export function modulesForPath(pathname: string, search = ''): ModuleName[] {
  const exam = /^\/exam\/[^/]+\/([^/]+)(?:\/([^/]+))?/.exec(pathname);
  if (exam) return examPathModules(exam[1], exam[2], search);
  // The old sheet-use path only redirects to `sheets/…`.
  if (/^\/courses\/[^/]+\/(sheets|grades\/sheets)(\/|$)/.test(pathname)) return ['courses', 'criterion_sheets'];
  if (/^\/courses\/[^/]+\/grades(\/|$)/.test(pathname)) return ['courses', 'gradebook'];
  if (/^\/courses\/[^/]+\/participation(\/|$)/.test(pathname)) return ['courses', 'participation'];
  if (/^\/courses\/[^/]+\/collected(\/|$)/.test(pathname)) return ['courses', 'gradebook', 'collected_grades'];
  if (/^\/courses\/[^/]+\/seating(\/|$)/.test(pathname)) return ['courses', 'seating_plans'];
  if (/^\/courses(\/|$)/.test(pathname)) return ['courses'];
  if (/^\/rubrics(\/|$)/.test(pathname)) return ['criterion_sheets'];
  if (/^\/analytics(\/|$)/.test(pathname)) return ['analytics'];
  return [];
}
