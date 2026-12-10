/** App modules (issue #219): which parts of the app this account shows. The server sends the catalogue and the effective state (`capabilitiesStore.modules`); this file only reads it. Toggles only simplify the UI; the server refuses just what an admin blocked for load or privacy reasons. Details: `docs/dev/app_modules.md`. */

import { derived, get } from 'svelte/store';
import { capabilitiesStore, type Capabilities, type ModuleName, type ModuleState } from '#lib/stores/capabilities';

/** On unless the server said otherwise: before the first answer (or in an older cache) nothing disappears. */
export function moduleEnabledIn(caps: Capabilities | null, name: ModuleName): boolean {
  return caps?.modules?.find((m) => m.name === name)?.enabled ?? true;
}

/** Whether this account shows module `name` now (plain `.ts`). */
export function moduleEnabled(name: ModuleName): boolean {
  return moduleEnabledIn(get(capabilitiesStore), name);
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

/** Applies one switch to a draft the way the server will: on turns parents on, off turns children off. */
export function applyModuleSwitch(
  states: ModuleState[],
  draft: Partial<Record<ModuleName, boolean>>,
  name: ModuleName,
  on: boolean,
): Partial<Record<ModuleName, boolean>> {
  const next = { ...draft, [name]: on };
  const ancestors = (n: ModuleName): ModuleName[] => {
    const parent = states.find((m) => m.name === n)?.parent ?? null;
    return parent ? [parent, ...ancestors(parent)] : [];
  };
  if (on) for (const parent of ancestors(name)) next[parent] = true;
  else for (const m of states) if (ancestors(m.name).includes(name)) next[m.name] = false;
  return next;
}

/** The modules each exam step needs (by its URL segment); one map for the step lists and the route guard. */
export const EXAM_STEP_MODULES: Record<string, ModuleName[]> = {
  scan: ['scan_grading'],
  grade: ['scan_grading'],
  manual: ['grading'],
  results: ['grading'],
  review: ['grading', 'result_sharing'],
};

/** The modules a page needs; the root layout shows a notice instead of the page when one is off. */
export function modulesForPath(pathname: string): ModuleName[] {
  const exam = /^\/exam\/[^/]+\/([^/]+)(?:\/([^/]+))?/.exec(pathname);
  if (exam) {
    const [, step, sub] = exam;
    const needs = [...(EXAM_STEP_MODULES[step] ?? [])];
    if (step === 'grade' && sub === 'mc') needs.push('omr');
    if (step === 'review' && sub === 'objections') needs.push('objections');
    return needs;
  }
  if (/^\/courses\/[^/]+\/grades(\/|$)/.test(pathname)) return ['courses', 'gradebook'];
  if (/^\/courses\/[^/]+\/participation(\/|$)/.test(pathname)) return ['courses', 'participation'];
  if (/^\/courses(\/|$)/.test(pathname)) return ['courses'];
  if (/^\/rubrics(\/|$)/.test(pathname)) return ['courses', 'gradebook'];
  if (/^\/analytics(\/|$)/.test(pathname)) return ['analytics'];
  return [];
}
