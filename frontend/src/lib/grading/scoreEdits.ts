/** The grading panel's score edits (type, reset) on `gradingStore`, shared by the score list and the objection dialog. */

import type { ExerciseRecord } from '#lib/db/schema';
import { gradingStore, type GradingState, type VectorStroke } from './gradingStore';
import { recalculateAutoScores } from './autoScore';
import { agentPartKeys, heldFromAgent, isAgentPartConfirmed, isAgentSuggestion } from './agentSuggestions';
import { partOverrideKey, type PartExercise } from './partScores';

/** Whether the current student's stored scores are in the store: an edit before that would be overwritten by the load (#461). */
export function scoresLoaded(state: GradingState = gradingStore.getState()): boolean {
  return state.scoresSubmissionId !== null;
}

/** Points the teacher set over an open AI suggestion are kept by AI tools; a cleared value is not. */
function hold(id: string, value: number | null, key?: string): void {
  if (value === null) return;
  const { mcState } = gradingStore.getState();
  const mc = mcState[id];
  if (mc?.omrMeta) gradingStore.setMcState({ ...mcState, [id]: { ...mc, omrMeta: heldFromAgent(mc.omrMeta, key) } });
}

/** Types the exercise total (a manual override of the parts). */
export function setTotal(ex: ExerciseRecord, value: number | null): void {
  if (!scoresLoaded()) return;
  gradingStore.setManualOverrideFlag(ex.id, true);
  gradingStore.setScoreInput(ex.id, value);
  hold(ex.id, value);
}

export function setPart(ex: ExerciseRecord, key: string, value: number | null): void {
  if (!scoresLoaded()) return;
  gradingStore.setManualOverrideFlag(partOverrideKey(ex.id, key), true);
  gradingStore.setPartInput(ex, key, value);
  hold(ex.id, value, key);
}

/** Recalculates the stamped points; *byTeacher*: a mark was drawn or erased here (not loaded, not merged in from the server), so the points it changes are the teacher's. */
export function applyStampScores(exercises: PartExercise[], strokes: VectorStroke[], byTeacher: boolean): void {
  const { scoreInputs, manualOverride, partInputs } = gradingStore.getState();
  const next = recalculateAutoScores(exercises, strokes, scoreInputs, manualOverride, partInputs);
  gradingStore.setPartInputs(next.partInputs);
  gradingStore.setScoreInputs(next.scoreInputs);
  if (!byTeacher) return;
  for (const ex of exercises) {
    const parts = next.partInputs[ex.id];
    if (!parts) {
      const value = next.scoreInputs[ex.id] ?? null;
      if (value !== (scoreInputs[ex.id] ?? null)) hold(ex.id, value);
      continue;
    }
    for (const [key, value] of Object.entries(parts)) if (value !== (partInputs[ex.id]?.[key] ?? null)) hold(ex.id, value, key);
  }
}

export function resetPart(ex: ExerciseRecord, key: string): void {
  if (!scoresLoaded()) return;
  gradingStore.setPartInput(ex, key, null);
  gradingStore.setManualOverrideFlag(partOverrideKey(ex.id, key), false);
}

/** Clears the exercise with all of its parts. */
export function resetExercise(ex: ExerciseRecord): void {
  const state = gradingStore.getState();
  if (!scoresLoaded(state)) return;
  const { [ex.id]: _dropped, ...partInputs } = state.partInputs;
  const prefix = partOverrideKey(ex.id, '');
  gradingStore.setPartInputs(partInputs);
  gradingStore.setManualOverride(Object.fromEntries(Object.entries(state.manualOverride).filter(([k]) => !k.startsWith(prefix))));
  gradingStore.setScoreInput(ex.id, null);
  gradingStore.setManualOverrideFlag(ex.id, false);
}

/** "2 b)": the short name of an exercise row (no "Q", issue #330). */
export function exerciseTag(ex: ExerciseRecord): string {
  const part = ex.subIndex ? `\u00a0${String.fromCharCode(96 + ex.subIndex)})` : '';
  return `${ex.orderIndex}${part}`;
}

/** The AI suggestion of *ex* for a score row (issue #361); confirming keeps the agent as source, marks it checked and turns its marks red. An exercise with parts is confirmed part by part (*partKey*), so its own row has none (issue #237). */
export function agentRowOf(ex: ExerciseRecord, state: GradingState, partKey: string | null = null): { note?: string; confirmed: boolean; onConfirm: () => void } | undefined {
  const meta = state.mcState[ex.id]?.omrMeta;
  if (!meta || !isAgentSuggestion(meta)) return undefined;
  const keys = agentPartKeys(ex);
  if (keys.length === 0) return { note: meta.agentNote, confirmed: !!meta.reviewedAt, onConfirm: () => gradingStore.confirmAgentSuggestion(ex.id) };
  if (partKey === null || !keys.includes(partKey)) return undefined;
  return { note: meta.agentNote, confirmed: isAgentPartConfirmed(meta, partKey), onConfirm: () => gradingStore.confirmAgentSuggestion(ex.id, { key: partKey, keys }) };
}
