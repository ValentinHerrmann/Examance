/** The grading page's open sheet: the score rows it was built from, what was changed since, and how it goes on when rows were changed elsewhere (`ERR_SCORES_CHANGED`, docs/dev/storage_modes.md "Two devices"). */
import type { ExerciseScoreRecord } from '#lib/db/schema';
import { gradingStore, type GradingState, type VectorStroke } from '#lib/grading/gradingStore';
import { isUnconfirmedAgentScore } from '#lib/grading/agentSuggestions';
import { buildGradingSheet, type GradingSheet } from '#lib/grading/gradingSheet';
import { partOverrideKey, type PartExercise } from '#lib/grading/partScores';
import { changedElsewhere, sheetRead, type SheetRead } from '#lib/grading/scoreVersions';

/** The part of the grading state a sheet is. */
export type SheetInputs = Pick<GradingState, 'scoreInputs' | 'partInputs' | 'mcState' | 'manualOverride'>;

const setValues = (map: object = {}) => Object.entries(map).filter(([, v]) => v !== null && v !== undefined).sort(([a], [b]) => a.localeCompare(b));

/** Whether the teacher changed this exercise since the sheet was loaded or last saved. */
export function editedHere(id: string, saved: SheetInputs, current: SheetInputs): boolean {
  const view = (s: SheetInputs) => JSON.stringify([s.scoreInputs[id] ?? null, setValues(s.partInputs[id]), s.mcState[id] ?? null]);
  return view(saved) !== view(current);
}

/** The stored sheet with the exercises changed here on top; points entered elsewhere on any other exercise stay. */
export function keepEdits(stored: GradingSheet, exercises: readonly PartExercise[], saved: SheetInputs, current: SheetInputs): GradingSheet {
  const sheet: GradingSheet = {
    ...stored,
    scoreInputs: { ...stored.scoreInputs },
    partInputs: { ...stored.partInputs },
    mcState: { ...stored.mcState },
    manualOverride: { ...stored.manualOverride },
  };
  for (const { id } of exercises) {
    if (!editedHere(id, saved, current)) continue;
    for (const field of ['scoreInputs', 'partInputs', 'mcState'] as const) {
      delete sheet[field][id];
      if (id in current[field]) Object.assign(sheet[field], { [id]: current[field][id] });
    }
    const flags = (map: Record<string, boolean>) => Object.entries(map).filter(([k]) => k === id || k.startsWith(partOverrideKey(id, '')));
    for (const [k] of flags(sheet.manualOverride)) delete sheet.manualOverride[k];
    Object.assign(sheet.manualOverride, Object.fromEntries(flags(current.manualOverride)));
  }
  return sheet;
}

/** Whether only an AI agent wrote meanwhile, on exercises the teacher left alone: such suggestions join the sheet without a question, as its marks do (issue #361). */
function onlyNewSuggestions(rows: readonly ExerciseScoreRecord[], read: SheetRead, submissionId: string, exercises: readonly PartExercise[], saved: SheetInputs, current: SheetInputs): boolean {
  const byExercise = new Map(rows.map((row) => [row.exerciseId, row]));
  return exercises
    .filter(({ id }) => changedElsewhere(read, submissionId, id, byExercise.get(id)))
    .every(({ id }) => isUnconfirmedAgentScore(byExercise.get(id)?.omrMeta) && !editedHere(id, saved, current));
}

export class OpenSheet {
  /** Submission the sheet belongs to; a save under any other id is refused (issue #85). */
  loadedFor: string | null = null;
  /** Score rows as loaded: lets a save keep an MC row it would otherwise have deleted. */
  loadedScores = new Map<string, ExerciseScoreRecord>();
  /** Versions of the rows the sheet builds on: a save never writes over rows changed elsewhere since. */
  read: SheetRead = sheetRead([], 0);
  /** The points as loaded or last saved. */
  saved: SheetInputs = { scoreInputs: {}, partInputs: {}, mcState: {}, manualOverride: {} };

  /** Empties the score fields while a student loads. */
  clear(): void {
    this.loadedFor = null;
    this.loadedScores = new Map();
    gradingStore.setScoresSubmissionId(null);
    this.#show({ scoreInputs: {}, partInputs: {}, mcState: {}, manualOverride: {} });
    gradingStore.markClean();
  }

  open(submissionId: string, rows: ExerciseScoreRecord[], readAt: number, exercises: PartExercise[], strokes: VectorStroke[]): void {
    const sheet = buildGradingSheet(submissionId, rows, exercises, strokes);
    this.loadedScores = sheet.loadedScores;
    this.read = sheetRead(rows, readAt);
    this.saved = sheet;
    this.loadedFor = submissionId;
    this.#show(sheet);
    gradingStore.setScoresSubmissionId(submissionId);
  }

  /** A row taken over from the server while the sheet is open. */
  adopt(row: ExerciseScoreRecord, readAt: number): void {
    this.loadedScores.set(row.exerciseId, row);
    for (const [id, version] of sheetRead([row], readAt).rows) this.read.rows.set(id, version);
  }

  /** Goes on with *state*'s changes over the rows stored meanwhile and returns the merged inputs (shown unless *hidden*: the page is gone). *suggestionsOnly*: null, and nothing changed, when the teacher has to be asked. */
  rebase(rows: ExerciseScoreRecord[], readAt: number, exercises: PartExercise[], strokes: VectorStroke[], state: GradingState, opts: { suggestionsOnly: boolean; hidden: boolean }): SheetInputs | null {
    const submissionId = this.loadedFor;
    if (submissionId === null) return null;
    if (opts.suggestionsOnly && !onlyNewSuggestions(rows, this.read, submissionId, exercises, this.saved, state)) return null;
    const { loadedScores, ...inputs } = keepEdits(buildGradingSheet(submissionId, rows, exercises, strokes), exercises, this.saved, state);
    this.loadedScores = loadedScores;
    this.read = sheetRead(rows, readAt);
    if (!opts.hidden) this.#show(inputs);
    return inputs;
  }

  #show(inputs: SheetInputs): void {
    // Typed scores are not stored as such; flag them so the viewer's recalculation keeps them.
    gradingStore.setManualOverride(inputs.manualOverride);
    gradingStore.setScoreInputs(inputs.scoreInputs);
    gradingStore.setPartInputs(inputs.partInputs);
    gradingStore.setMcState(inputs.mcState);
  }
}
