/** Participation periods (issue #389): `oral` grade items with a date range, each collecting the notes dated inside it. Pure. */
import type { GradeItemRecord, ParticipationRange } from '#lib/db/schema';
import { compareCodeUnits } from '#lib/utils/compare';

export type PeriodItem = GradeItemRecord & { participation: ParticipationRange };

/** The course's participation items, the latest start first. */
export function periodsOf(items: readonly GradeItemRecord[]): PeriodItem[] {
  return items
    .filter((i): i is PeriodItem => i.type === 'oral' && !!i.participation)
    .sort((a, b) => compareCodeUnits(b.participation.from, a.participation.from) || compareCodeUnits(a.id, b.id));
}

/** The period to show: the asked one, else the one holding *day*, else the latest. */
export function currentPeriod(periods: readonly PeriodItem[], askedId: string | null, day: string): PeriodItem | undefined {
  return periods.find((p) => p.id === askedId) ?? periods.find((p) => p.participation.from <= day && day <= p.participation.to) ?? periods[0];
}
