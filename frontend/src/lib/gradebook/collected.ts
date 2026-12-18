/** Collected grades (Sammelnote, issue #443, docs/dev/collected_grades.md): many small scored parts, absence rules and a grading key from percent. Pure: the page, `MarkWriter` and the imports call it. */

import type { CollectedAction, CollectedCell, CollectedConfig, CollectedLessons, CollectedPart, EnrolmentRecord, GradeEntryRecord, GradeItemRecord, GradingScheme } from '#lib/db/schema';
import { getPresetCutoffs } from '#lib/analytics/gradingKey';
import { keyFor, percentToScale } from './scales';
import { newGradeItem } from './sheetUse';
import { today as todayIso } from '#lib/courses/enrolment';
import { round1 } from '#lib/utils/decimals';

export type CollectedPreset = 'count' | 'drop' | 'dropBonus' | 'halfBonus' | 'ifBetter';

/** The behaviours teachers asked for (issue #443), in the order the settings show them. */
export const COLLECTED_PRESETS: Readonly<Record<CollectedPreset, CollectedAction>> = {
  count: { maxShare: 1, keepPoints: true, onlyIfBetter: false },
  drop: { maxShare: 0, keepPoints: false, onlyIfBetter: false },
  dropBonus: { maxShare: 0, keepPoints: true, onlyIfBetter: false },
  halfBonus: { maxShare: 0.5, keepPoints: true, onlyIfBetter: false },
  ifBetter: { maxShare: 1, keepPoints: true, onlyIfBetter: true },
};
export const PRESET_ORDER = Object.keys(COLLECTED_PRESETS) as CollectedPreset[];

/** The preset an action equals, or `custom`. */
export function presetOf(action: CollectedAction): CollectedPreset | 'custom' {
  return PRESET_ORDER.find((p) => sameAction(COLLECTED_PRESETS[p], action)) ?? 'custom';
}

const sameAction = (a: CollectedAction, b: CollectedAction) => a.maxShare === b.maxShare && a.keepPoints === b.keepPoints && a.onlyIfBetter === b.onlyIfBetter;

/** A new collected grade: no parts, absent on quiz day does not count, absent before counts normally. */
export function newCollectedConfig(): CollectedConfig {
  return { parts: [], lessons: [], rules: { quizDay: { ...COLLECTED_PRESETS.drop }, lessonBefore: { ...COLLECTED_PRESETS.count } } };
}

/** A new collected grade item dated *date*, with the scheme's defaults and the linear key; stored at once, since its page opens next. */
export function newCollectedItem(courseId: string, title: string, scheme: GradingScheme, date: string, startYear?: number | null): GradeItemRecord {
  const item = newGradeItem(courseId, 'collected', title, scheme, date, startYear);
  return { ...item, collected: newCollectedConfig(), gradingKey: scheme.scale === 'grades' ? { preset: 'linear_50', cutoffs: getPresetCutoffs('linear_50') } : undefined };
}

/** ISO weekday (1 = Monday) of an ISO date, read as a calendar day. */
export function isoWeekday(date: string): number {
  const day = new Date(`${date}T12:00:00Z`).getUTCDay();
  return day === 0 ? 7 : day;
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The latest lesson day before *date* by the course's weekdays (two weeks back at most); undefined without lesson days. */
export function defaultPreviousLesson(date: string, lessons: readonly CollectedLessons[]): string | undefined {
  const days = new Set(lessons.map((l) => l.weekday));
  if (!days.size || !date) return undefined;
  for (let back = 1; back <= 14; back++) {
    const day = addDays(date, -back);
    if (days.has(isoWeekday(day))) return day;
  }
  return undefined;
}

/** The lesson before a part: its own date when set, else from the lesson days. */
export const previousLessonOf = (part: CollectedPart, lessons: readonly CollectedLessons[]): string | undefined => part.previousLesson || defaultPreviousLesson(part.date, lessons);

export type PartStatus = 'present' | 'missing' | 'absentQuizDay' | 'absentBefore';

export interface PartResult {
  partId: string;
  status: PartStatus;
  /** Points as entered; undefined when none. */
  points?: number;
  /** What the part adds to the maximum and to the achieved points. */
  maxCounted: number;
  pointsCounted: number;
  /** Points count while the maximum (partly) does not. */
  bonus: boolean;
}

export interface CollectedResult {
  achieved: number;
  possible: number;
  /** Achieved over possible in percent (above 100 with bonus points); null while nothing counts. */
  percent: number | null;
  parts: PartResult[];
}

/** Why a cell wants a second look: points despite missing the quiz, or none or 0 despite being there. */
export type PartCheck = 'absentWithPoints' | 'noPoints' | 'zeroPoints';

/** The check a part's result calls for; none for a part that does not count yet. Absent only the lesson before still means present on the quiz day. */
export function partCheck(result: PartResult | undefined): PartCheck | undefined {
  if (!result) return undefined;
  if (result.status === 'absentQuizDay') return result.points === undefined ? undefined : 'absentWithPoints';
  if (result.points === undefined) return 'noPoints';
  return result.points === 0 ? 'zeroPoints' : undefined;
}

type StudentData = Pick<GradeEntryRecord, 'parts' | 'absences'> | undefined;

/** Which situation a part is in for a student; absence on the quiz day wins over the lesson before. */
export function partStatus(part: CollectedPart, lessons: readonly CollectedLessons[], data: StudentData): PartStatus {
  const absent = new Set(data?.absences ?? []);
  if (absent.has(part.date)) return 'absentQuizDay';
  const before = previousLessonOf(part, lessons);
  if (before && absent.has(before)) return 'absentBefore';
  return data?.parts?.[part.id]?.points === undefined ? 'missing' : 'present';
}

function actionFor(status: PartStatus, config: CollectedConfig): CollectedAction {
  if (status === 'absentQuizDay') return config.rules.quizDay;
  if (status === 'absentBefore') return config.rules.lessonBefore;
  return COLLECTED_PRESETS.count;
}

const counted = (part: CollectedPart, status: PartStatus, points: number | undefined, action: CollectedAction): PartResult => {
  const maxCounted = part.maxPoints * action.maxShare;
  const pointsCounted = action.keepPoints ? (points ?? 0) : 0;
  return { partId: part.id, status, points, maxCounted, pointsCounted, bonus: pointsCounted > 0 && maxCounted < part.maxPoints };
};

const notCounted = (part: CollectedPart, status: PartStatus, points: number | undefined): PartResult => ({ partId: part.id, status, points, maxCounted: 0, pointsCounted: 0, bonus: false });

/** One student's result: plain parts count fully (missing = 0), absence rules shape the rest; an "only if it helps" part counts only when its percentage beats the student's percentage over the parts that count without condition. Parts dated after *today* or before a late *joinedOn* (`lateJoiners`) are left out. */
export function collectedResult(config: CollectedConfig, data: StudentData, today?: string, joinedOn?: string): CollectedResult {
  const parts = config.parts.filter((p) => p.maxPoints > 0 && (!today || p.date <= today) && (!joinedOn || p.date >= joinedOn));
  const plain: PartResult[] = [];
  const conditional: { part: CollectedPart; status: PartStatus; points?: number; action: CollectedAction }[] = [];
  for (const part of parts) {
    const status = partStatus(part, config.lessons, data);
    const points = data?.parts?.[part.id]?.points;
    const action = actionFor(status, config);
    if (action.onlyIfBetter) conditional.push({ part, status, points, action });
    else plain.push(counted(part, status, points, action));
  }
  const baseAchieved = sum(plain.map((p) => p.pointsCounted));
  const basePossible = sum(plain.map((p) => p.maxCounted));
  const base = basePossible > 0 ? baseAchieved / basePossible : null;
  const extra = conditional.map(({ part, status, points, action }) => {
    const share = (points ?? 0) / part.maxPoints;
    return base === null || share > base ? counted(part, status, points, action) : notCounted(part, status, points);
  });
  const byId = new Map([...plain, ...extra].map((r) => [r.partId, r]));
  const results = parts.map((p) => byId.get(p.id)!);
  const achieved = sum(results.map((r) => r.pointsCounted));
  const possible = sum(results.map((r) => r.maxCounted));
  return { achieved, possible, percent: possible > 0 ? (achieved / possible) * 100 : null, parts: results };
}

const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);

/** The grade a percentage gets through the item's key, on the course scale (above 100 % reads as 100 %). */
export function collectedGrade(percent: number | null, item: Pick<GradeItemRecord, 'gradingKey'>, scheme: Pick<GradingScheme, 'scale'>): number | undefined {
  if (percent === null) return undefined;
  return percentToScale(Math.min(percent, 100), keyFor(item, scheme.scale), scheme.scale, scheme.scale) ?? undefined;
}

/** Students added after the course's first roster, with the day they joined; the first roster's date is when the course was set up, not when the class began. */
export function lateJoiners(enrolments: readonly Pick<EnrolmentRecord, 'studentId' | 'joinedOn'>[]): Map<string, string> {
  const first = enrolments.reduce<string | undefined>((min, e) => (e.joinedOn && (!min || e.joinedOn < min) ? e.joinedOn : min), undefined);
  return new Map(enrolments.flatMap((e): [string, string][] => (first && e.joinedOn && e.joinedOn > first ? [[e.studentId, e.joinedOn]] : [])));
}

/** Percent and grade for an entry's stored data as of *today* (parts dated later do not count yet); a typed override keeps its value. */
export function collectedValues(item: GradeItemRecord, scheme: Pick<GradingScheme, 'scale'>, data: StudentData & { override?: boolean; value?: number }, today: string = todayIso(), joinedOn?: string): { percent?: number; value?: number } {
  if (!item.collected) return {};
  const { percent } = collectedResult(item.collected, data, today, joinedOn);
  const rounded = percent === null ? undefined : round1(percent);
  return { percent: rounded, value: data?.override ? data.value : collectedGrade(percent, item, scheme) };
}

/** Points per part after *patch* (null clears a part); empty cells are dropped. */
export function patchParts(current: Readonly<Record<string, CollectedCell>> | undefined, patch: Readonly<Record<string, number | null>>): Record<string, CollectedCell> | undefined {
  const next: Record<string, CollectedCell> = { ...current };
  for (const [id, points] of Object.entries(patch)) {
    if (points === null) delete next[id];
    else next[id] = { points };
  }
  return Object.keys(next).length ? next : undefined;
}

/** Absence dates after adding *add* and removing *remove*, sorted; undefined when none are left. */
export function patchAbsences(current: readonly string[] | undefined, add: readonly string[], remove: readonly string[] = []): string[] | undefined {
  const drop = new Set(remove);
  const next = [...new Set([...(current ?? []).filter((d) => !drop.has(d)), ...add])].sort((a, b) => a.localeCompare(b));
  return next.length ? next : undefined;
}

/** Every date an absence matters on: part dates and their lessons before. */
export function relevantDates(config: CollectedConfig): Set<string> {
  const dates = new Set<string>();
  for (const part of config.parts) {
    dates.add(part.date);
    const before = previousLessonOf(part, config.lessons);
    if (before) dates.add(before);
  }
  return dates;
}

/** Lesson periods typed as "5-6", "3", "1, 2" (en dash allowed); invalid parts are skipped. */
export function parsePeriods(text: string): number[] {
  const out = new Set<number>();
  for (const piece of text.split(/[,;\s]+/).filter(Boolean)) {
    const range = /^(\d{1,2})\s*[-–]\s*(\d{1,2})$/.exec(piece);
    if (range) {
      const [from, to] = [Number(range[1]), Number(range[2])];
      for (let p = Math.min(from, to); p <= Math.max(from, to); p++) out.add(p);
    } else if (/^\d{1,2}$/.test(piece)) out.add(Number(piece));
  }
  return [...out].sort((a, b) => a - b);
}

/** Periods as the settings show them: "5–6", "1, 3". */
export function formatPeriods(periods: readonly number[]): string {
  const runs: string[] = [];
  let start: number | undefined;
  periods.forEach((p, i) => {
    start ??= p;
    if (periods[i + 1] !== p + 1) {
      runs.push(start === p ? String(p) : `${start}–${p}`);
      start = undefined;
    }
  });
  return runs.join(', ');
}
