/** AI agent suggestions on gradebook grades (issue #387, docs/dev/criterion_sheets.md "Agent suggestions"): an unconfirmed one counts nowhere (averages, open sets, home tasks, printed sheets) until the teacher confirms that student's grade. Pure; the server cannot see the flag inside the sealed row, so these checks are the only gate. */
import type { GradeEntryAgent, GradeEntryRecord } from '#lib/db/schema';

/** A grade an AI agent wrote that the teacher has not confirmed yet. */
export const isUnconfirmedAgentEntry = (entry: Pick<GradeEntryRecord, 'agent'> | undefined): boolean => !!entry?.agent && !entry.agent.confirmedAt;

/** The grades that count: every one but open AI suggestions. */
export const countedEntries = <T extends Pick<GradeEntryRecord, 'agent'>>(entries: readonly T[]): T[] => entries.filter((e) => !isUnconfirmedAgentEntry(e));

/** Whether any grade of *itemIds* is an open AI suggestion. */
export const hasUnconfirmedAgentEntries = (entries: readonly Pick<GradeEntryRecord, 'agent' | 'itemId'>[], itemIds: ReadonlySet<string>): boolean =>
  entries.some((e) => itemIds.has(e.itemId) && isUnconfirmedAgentEntry(e));

/** The suggestion as confirmed now. */
export const confirmedAgent = (agent: GradeEntryAgent, now: string = new Date().toISOString()): GradeEntryAgent => ({ ...agent, confirmedAt: now });

/** The mark of a grade the teacher writes over: an open suggestion becomes teacher-edited (still open, never again the agent's); others stay as they are. */
export const teacherTouched = (agent: GradeEntryAgent | undefined, now: string = new Date().toISOString()): GradeEntryAgent | undefined =>
  agent && !agent.confirmedAt ? { ...agent, editedAt: now } : agent;

/** Why an AI agent may not write this grade, or null: only an empty grade or its own unconfirmed suggestion is free. */
export function agentEntryBlocked(entry: GradeEntryRecord | undefined): string | null {
  if (!entry) return null;
  if (entry.decryptFailed) return 'unreadable: the stored grade could not be opened';
  if (entry.agent?.confirmedAt) return 'already_confirmed: the teacher confirmed the AI suggestion for this student';
  if (entry.agent?.editedAt) return 'teacher_edited: the teacher changed this AI suggestion';
  if (entry.agent) return null;
  return 'teacher_grade: the teacher already graded this student';
}
