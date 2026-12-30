/** Whether a print job's file fits the exam: one answer for the job row, the readiness list and the mark the sidebar reads. */
export type PrintFileState = "current" | "stale" | "missing";
/** All jobs together; `partly`: some files exist, others were never made. */
export type PrintFilesState = PrintFileState | "partly";

export interface PrintFileFacts {
  /** This page holds the file, made for the current content and print settings. */
  inHand: boolean;
  /** This page knows better than the stored mark: its own file no longer fits the print settings. */
  outdated: boolean;
  /** The stored mark says the file was made for the current content (maybe in an earlier visit). */
  marked: boolean;
  /** A file, a compile or a tick of an older state exists. */
  hadOlder: boolean;
}

export function printFileState(facts: PrintFileFacts): PrintFileState {
  if (facts.inHand) return "current";
  if (facts.outdated) return "stale";
  if (facts.marked) return "current";
  return facts.hadOlder ? "stale" : "missing";
}

export function printFilesState(states: readonly PrintFileState[]): PrintFilesState {
  if (states.includes("stale")) return "stale";
  if (states.every((s) => s === "current")) return "current";
  return states.includes("current") ? "partly" : "missing";
}

/** Whether a file made for the current content no longer fits the print settings. *settings*: only the key's settings part counts, for a file whose key names its compile, not the content. */
export function madeWithOtherSettings(made: string, wanted: string, by: { stamp: string } | { settings: string }): boolean {
  if (made === wanted) return false;
  return "settings" in by ? !made.startsWith(`${by.settings}:`) : made.includes(`:${by.stamp}`);
}
