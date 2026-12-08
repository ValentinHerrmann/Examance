/** Unfinished grade sets of today's term per course, listed on the course cards to continue them (docs/dev/gradebook.md). */

import type { CourseRecord, GradeEntryRecord, GradeItemRecord, GradeItemType } from '#lib/db/schema';
import { isActive, membersOf, type RosterData } from '#lib/courses/courseRoster';
import { rubricProgress } from '#lib/gradebook/rubrics';
import { courseStartYear, termOf, termRange } from '#lib/gradebook/schemes';
import { courseGradesHref, courseParticipationHref, sheetUseHref } from '#lib/utils/links';
import { isUnconfirmedAgentEntry } from './agentGrades';

export interface OpenSet {
  /** The item id, or the criterion sheet use's group. */
  key: string;
  kind: 'plain' | 'sheet' | 'participation';
  type?: GradeItemType;
  /** Empty when the item has no title; show the type then. */
  title: string;
  date?: string;
  graded: number;
  total: number;
  href: string;
}

export type EntryOf = (itemId: string, studentId: string) => GradeEntryRecord | undefined;

/** Indexes entries once, so per-student lookups stay cheap. */
export function entryLookup(entries: readonly GradeEntryRecord[]): EntryOf {
  const byKey = new Map(entries.map((e) => [`${e.itemId}\u0000${e.studentId}`, e]));
  return (itemId, studentId) => byKey.get(`${itemId}\u0000${studentId}`);
}

/** Whether a student is fully graded in one unit: a criterion sheet use by its filled rows (a typed override counts as open), else a value or symbol on every item; an unconfirmed AI suggestion counts as not graded. */
export function studentDone(unit: readonly GradeItemRecord[], entryOf: EntryOf, studentId: string): boolean {
  const counted = (itemId: string) => { const e = entryOf(itemId, studentId); return isUnconfirmedAgentEntry(e) ? undefined : e; };
  if (unit[0]?.rubric) return rubricProgress(unit, (itemId) => { const e = counted(itemId); return e?.override ? null : e?.criteria; }) === 'done';
  return unit.every((i) => { const e = counted(i.id); return e?.value !== undefined || !!e?.symbol; });
}

/** Items in units: a criterion sheet use is one unit, every other item its own. */
export function gradeUnits(items: readonly GradeItemRecord[]): Map<string, GradeItemRecord[]> {
  const units = new Map<string, GradeItemRecord[]>();
  for (const item of items) {
    const key = item.rubricGroup ?? item.id;
    units.set(key, [...(units.get(key) ?? []), item]);
  }
  return units;
}

function hrefOf(courseId: string, key: string, first: GradeItemRecord): Pick<OpenSet, 'kind' | 'href'> {
  if (first.rubric) return { kind: 'sheet', href: sheetUseHref(courseId, key, { tab: 'grade' }) };
  if (first.participation) return { kind: 'participation', href: courseParticipationHref(courseId, { item: first.id }) };
  return { kind: 'plain', href: `${courseGradesHref(courseId)}?grade=${encodeURIComponent(first.id)}` };
}

/** One course's non-exam sets of *today*'s term that some active student still lacks a grade in, newest first. */
export function openSets(course: CourseRecord, items: readonly GradeItemRecord[], entryOf: EntryOf, activeIds: readonly string[], today: string): OpenSet[] {
  const terms = course.gradingScheme?.terms;
  if (!terms || !activeIds.length) return [];
  const startYear = courseStartYear(course);
  const term = termOf(today, terms, startYear);
  // Term ids repeat every school year: a dated set counts only inside today's term range, so last year's term never shows as open.
  const { from, to } = termRange(today, terms, startYear);
  const inTerm = (i: GradeItemRecord) => (i.date ? i.date >= from && i.date <= to : i.termId === term);
  const own = items.filter((i) => i.courseId === course.id && i.type !== 'exam' && i.type !== 'final' && inTerm(i));
  const sets: OpenSet[] = [];
  for (const [key, unit] of gradeUnits(own)) {
    const first = unit[0];
    const graded = activeIds.filter((sid) => studentDone(unit, entryOf, sid)).length;
    if (graded >= activeIds.length) continue;
    sets.push({ key, type: first.type, title: first.rubric?.sheetName ?? first.title ?? '', date: first.date, graded, total: activeIds.length, ...hrefOf(course.id, key, first) });
  }
  return sets.sort((a, b) => (b.date ?? '').localeCompare(a.date ?? ''));
}

/** Open sets of every live course. */
export function courseOpenSets(roster: RosterData, items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[], today: string): Map<string, OpenSet[]> {
  const entryOf = entryLookup(entries);
  const result = new Map<string, OpenSet[]>();
  for (const course of roster.courses) {
    if (course.archivedAt) continue;
    const active = membersOf(course.id, roster).filter((m) => isActive(m.enrolment, today)).map((m) => m.student.id);
    result.set(course.id, openSets(course, items, entryOf, active, today));
  }
  return result;
}
