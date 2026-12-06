/** Participation suggestions for the gradebook (issue #389): per item and student, the take-over value and the "changed since" test. Pure: no stores, i18n or repositories. */
import type { GradeEntryRecord, GradeItemRecord, GradingScheme, ParticipationNoteRecord } from '#lib/db/schema';
import { convert, formatGrade, itemScale } from '#lib/gradebook/scales';
import { notesByStudent, suggestion, type Suggestion } from './notes';

/** Suggestions of every participation item for each of *studentIds*: item id, then student id. Items without a range are left out. */
export function suggestionsFor(
  items: readonly GradeItemRecord[],
  notes: readonly ParticipationNoteRecord[],
  scheme: Pick<GradingScheme, 'symbols' | 'participation'>,
  studentIds: readonly string[]
): Map<string, Map<string, Suggestion>> {
  const result = new Map<string, Map<string, Suggestion>>();
  const byStudent = notesByStudent(notes);
  for (const item of items) {
    const range = item.participation;
    if (!range) continue;
    result.set(item.id, new Map(studentIds.map((id) => [id, suggestion(byStudent.get(id) ?? [], scheme, range)])));
  }
  return result;
}

/** The suggestion as shown: a grade with up to two decimals, or points on the 0–15 scale. */
export function formatSuggestion(value: number, scheme: Pick<GradingScheme, 'scale'>): string {
  return scheme.scale === 'grades' ? formatGrade(value) : String(Math.round(value * 100) / 100);
}

/** What a take-over stores on the item's own scale: grades keep two decimals (a typed "2,5" is valid), 0–15 points are whole; null for raw points and symbols, which a suggestion cannot fill. */
export function takeOverValue(value: number, item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>, scheme: Pick<GradingScheme, 'scale'>): number | null {
  const scale = itemScale(item, scheme);
  if (scale !== 'grades' && scale !== 'points15') return null;
  const converted = convert(value, scheme.scale, scale);
  return scale === 'points15' ? Math.min(15, Math.max(0, Math.round(converted))) : Math.round(converted * 100) / 100;
}

/** The mark one take-over stores, or null when there is nothing to take: no value, too few entries, or a scale a suggestion cannot fill. */
export function takeOverMark(suggestion: Suggestion | null | undefined, item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>, scheme: Pick<GradingScheme, 'scale'>): { value: number; takenFrom: number } | null {
  if (!suggestion || suggestion.belowMin || suggestion.value === null) return null;
  const value = takeOverValue(suggestion.value, item, scheme);
  return value === null ? null : { value, takenFrom: suggestion.value };
}

/** A grade taken over whose suggestion has moved on (or vanished) since. */
export function isChanged(entry: Pick<GradeEntryRecord, 'takenFrom'> | undefined, current: Suggestion | undefined): boolean {
  return entry?.takenFrom !== undefined && !!current && entry.takenFrom !== current.value;
}

/** `itemId|studentId` of every taken-over grade that is out of date. */
export function changedCells(entries: readonly GradeEntryRecord[], suggestions: ReadonlyMap<string, ReadonlyMap<string, Suggestion>>): Set<string> {
  const changed = new Set<string>();
  for (const e of entries) {
    if (isChanged(e, suggestions.get(e.itemId)?.get(e.studentId))) changed.add(`${e.itemId}|${e.studentId}`);
  }
  return changed;
}

/** A grade the teacher typed or picked by hand (not taken over): "take over all" never replaces it. */
const isOverride = (entry: Pick<GradeEntryRecord, 'value' | 'symbol' | 'takenFrom'> | undefined): boolean => !!entry && (entry.value !== undefined || !!entry.symbol) && entry.takenFrom === undefined;

/** The marks "take over all" writes: every student whose suggestion counts and reaches the minimum, unless their grade is a hand-set override; the rest are only counted as skipped. */
export function takeOverMarks(
  item: Pick<GradeItemRecord, 'scale' | 'convertFrom'>,
  scheme: Pick<GradingScheme, 'scale'>,
  suggestions: ReadonlyMap<string, Suggestion>,
  studentIds: readonly string[],
  entryOf: (studentId: string) => Pick<GradeEntryRecord, 'value' | 'symbol' | 'takenFrom'> | undefined = () => undefined
): { marks: { studentId: string; mark: { value: number; takenFrom: number } }[]; skipped: number } {
  const marks: { studentId: string; mark: { value: number; takenFrom: number } }[] = [];
  for (const studentId of studentIds) {
    if (isOverride(entryOf(studentId))) continue;
    const mark = takeOverMark(suggestions.get(studentId), item, scheme);
    if (mark) marks.push({ studentId, mark });
  }
  return { marks, skipped: studentIds.length - marks.length };
}
