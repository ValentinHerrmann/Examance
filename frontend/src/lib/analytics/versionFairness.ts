/** Fairness between exam versions (issues #339, #348): average % per version and per position (the item index in each version's print order), flagging large gaps. */
import type { ExamRecord, ExamVersion, ExerciseRecord, ExerciseScoreRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { buildExamItems } from '#lib/exam/examContext';
import { exercisesOfVersion, mcGroupsOfVersion, versionsOf } from '#lib/exam/versions';
import type { ExamResult } from './stats';

/** A gap of this many percentage points between versions is flagged, as between exercise variants on the analytics page. */
export const FAIRNESS_GAP_PERCENT = 15;

/** An exercise or variant averaging below this percentage is flagged as problematic on the analytics page. */
export const PROBLEM_PERCENT = 60;

export interface VersionAverage {
  version: ExamVersion;
  /** Graded submissions of this version. */
  count: number;
  /** Mean percentage; null without a graded submission. */
  avgPercent: number | null;
}

export interface PositionAverage {
  /** 1-based position in print order. */
  position: number;
  /** Per version (same order as `versions`): mean percentage at this position, null when nothing there is graded or the version has no such position. */
  perVersion: (number | null)[];
  gap: number | null;
  flagged: boolean;
}

export interface VersionFairness {
  versions: VersionAverage[];
  positions: PositionAverage[];
  /** Largest gap between version averages. */
  gap: number | null;
  flagged: boolean;
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

function gapOf(values: (number | null)[]): number | null {
  const known = values.filter((v): v is number => v !== null);
  return known.length >= 2 ? Math.max(...known) - Math.min(...known) : null;
}

/** The exercise ids at each position of one version, in print order. */
function positionsOfVersion(exam: ExamRecord, exercises: ExerciseRecord[], mcGroups: McGroup[], versionId: string): { ids: string[]; max: Map<string, number> }[] {
  const own = exercisesOfVersion(exercises, exam, versionId);
  const groups = mcGroupsOfVersion(mcGroups, exam, versionId);
  const max = new Map(own.map((ex) => [ex.id, ex.maxPoints || 0]));
  return buildExamItems(own, groups).map((item) => ({
    ids: item.type === 'exercise' ? [item.id] : (groups.find((g) => g.id === item.id)?.memberIds ?? []),
    max,
  }));
}

/** Percentage of one submission at one position from its graded exercises; null when none is graded or the position has no points. */
function positionPercent(ids: string[], max: Map<string, number>, scores: Map<string, number>): number | null {
  let got = 0;
  let possible = 0;
  for (const id of ids) {
    const score = scores.get(id);
    if (score === undefined) continue;
    got += score;
    possible += max.get(id) ?? 0;
  }
  return possible > 0 ? Math.min(100, Math.max(0, (got / possible) * 100)) : null;
}

/** Averages per version and per position over the given results (each carrying its `versionId`). */
export function versionFairness(
  exam: ExamRecord,
  exercises: ExerciseRecord[],
  mcGroups: McGroup[],
  results: ExamResult[],
  scoreRecords: ExerciseScoreRecord[],
): VersionFairness {
  const bySubmission = new Map<string, Map<string, number>>();
  for (const sc of scoreRecords) {
    if (typeof sc.score !== 'number' || Number.isNaN(sc.score)) continue;
    const map = bySubmission.get(sc.submissionId) ?? new Map<string, number>();
    map.set(sc.exerciseId, sc.score);
    bySubmission.set(sc.submissionId, map);
  }
  const all = versionsOf(exam);
  const versions: VersionAverage[] = [];
  const perPosition: (number | null)[][] = [];
  all.forEach((version, vi) => {
    const own = results.filter((r) => r.versionId === version.id);
    const avg = mean(own.map((r) => r.percentage));
    versions.push({ version, count: own.length, avgPercent: avg });
    positionsOfVersion(exam, exercises, mcGroups, version.id).forEach(({ ids, max }, pi) => {
      const values = own.map((r) => positionPercent(ids, max, bySubmission.get(r.submissionId) ?? new Map())).filter((v): v is number => v !== null);
      perPosition[pi] ??= all.map(() => null);
      perPosition[pi][vi] = mean(values);
    });
  });
  const positions = perPosition.map((perVersion, i) => {
    const gap = gapOf(perVersion);
    return { position: i + 1, perVersion, gap, flagged: gap !== null && gap >= FAIRNESS_GAP_PERCENT };
  });
  const gap = gapOf(versions.map((v) => v.avgPercent));
  return { versions, positions, gap, flagged: gap !== null && gap >= FAIRNESS_GAP_PERCENT };
}
