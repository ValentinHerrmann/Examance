/** One policy for a save refused because the record was saved elsewhere since it was read (compare-and-set, issue #465): ask "keep mine / take theirs" once, then run the chosen side. Used by `createAutosave` and the offline queue's replay. */

import { askSaveConflict } from '#lib/stores/appDialogs';

/** Error codes of a refused compare-and-set write. */
const SCORES_CHANGED = 'ERR_SCORES_CHANGED';
const CONFLICT_CODES: ReadonlySet<string> = new Set(['ERR_SEALED_ROW_STALE', SCORES_CHANGED]);

/** The server refused a write because the record changed since the writer read it. */
export function isSaveConflict(err: unknown): boolean {
  const { status, code } = (err ?? {}) as { status?: unknown; code?: unknown };
  return (status === 409 || status === 412) && typeof code === 'string' && CONFLICT_CODES.has(code);
}

export interface ConflictSides {
  /** Overwrites the stored version with the local one. */
  keepMine: () => Promise<void>;
  /** Drops the local edits and shows the stored version. */
  takeTheirs: () => Promise<void>;
  /** The teacher closed the question without choosing: the edits stay local, unsaved. */
  later?: () => void;
  /** The question belongs to no page (a waiting change), so changing the page does not close it. */
  staysOnNavigation?: boolean;
}

/** False when *err* is no conflict or the teacher decided later; otherwise asks and runs the chosen side (its error propagates). */
export async function resolveSaveConflict(err: unknown, sides: ConflictSides): Promise<boolean> {
  if (!isSaveConflict(err)) return false;
  const choice = await askSaveConflict({ gradedSheet: (err as { code?: unknown }).code === SCORES_CHANGED, staysOnNavigation: sides.staysOnNavigation });
  if (choice === 'mine') await sides.keepMine();
  else if (choice === 'theirs') await sides.takeTheirs();
  else sides.later?.();
  return choice !== null;
}
