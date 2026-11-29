/** Which versions the Print step still has to compile (issues #339, #348): pure, so "Compile all" and the plan's button agree. */
import type { SheetStatus } from "#lib/exam/examPreview";

export interface VersionSheets {
  angabe: SheetStatus;
  loesung: SheetStatus;
}

/** Whether a version's printed sheets are current: the task sheet always, the solution only when it is printed. */
export const versionReady = (s: VersionSheets | undefined, solution: boolean): boolean => !!s && s.angabe === "current" && (!solution || s.loesung === "current");

/** The version ids, in the given order, whose sheets are not current; an unknown status counts as not current. */
export function versionsToCompile(ids: readonly string[], statuses: ReadonlyMap<string, VersionSheets>, solution: boolean): string[] {
  return ids.filter((id) => !versionReady(statuses.get(id), solution));
}
