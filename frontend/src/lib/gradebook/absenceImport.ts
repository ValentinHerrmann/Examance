/** Absences for a collected grade (issue #443, docs/dev/collected_grades.md) from the school's absence report (`;` CSV: Name, Vorname, Datum von, Datum bis, Tage, Art der Absenz). Pure. Data minimisation: only the dates a part needs survive; reasons, kinds and other students are read and dropped. */

import type { CollectedConfig } from '#lib/db/schema';
import type { CourseMember } from '#lib/courses/courseRoster';
import { nameKey, parseCsv } from '#lib/lms/contacts';
import { isoWeekday, previousLessonOf, relevantDates } from './collected';

export interface AbsenceRow {
  name: string;
  /** ISO dates, inclusive. */
  from: string;
  to: string;
  /** A partial day's lesson periods ("befreit 5. bis 11. Stunde"); absent for whole days or unreadable periods. */
  periods?: [number, number];
}

const LAST_HEAD = /^(name|nachname|familienname)$/i;
const FIRST_HEAD = /^(vorname|rufname)$/i;
const FROM_HEAD = /^datum von$|^von$|^from$/i;
const TO_HEAD = /^datum bis$|^bis$|^to$/i;
const DAYS_HEAD = /^tage$/i;
const KIND_HEAD = /^art der absenz$|^art$/i;
const PERIODS = /(\d{1,2})\.?\s*(?:bis|-|–)\s*(\d{1,2})\.\s*stunde/i;

/** `DD.MM.YYYY` or ISO as an ISO date; null otherwise. */
export function isoDate(text: string): string | null {
  const t = text.trim();
  const de = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(t);
  if (de) return `${de[3]}-${de[2].padStart(2, '0')}-${de[1].padStart(2, '0')}`;
  return /^\d{4}-\d{2}-\d{2}$/.test(t) ? t : null;
}

/** The report's rows; null when *text* is no absence report (no name, first name and date columns). */
export function parseAbsenceReport(text: string): AbsenceRow[] | null {
  const [header, ...body] = parseCsv(text);
  if (!header) return null;
  const col = (re: RegExp) => header.findIndex((h) => re.test(h.trim()));
  const [last, first, from, to, days, kind] = [LAST_HEAD, FIRST_HEAD, FROM_HEAD, TO_HEAD, DAYS_HEAD, KIND_HEAD].map(col);
  if (last < 0 || first < 0 || from < 0) return null;
  return body.flatMap((row): AbsenceRow[] => {
    const start = isoDate(row[from] ?? '');
    const end = to >= 0 ? isoDate(row[to] ?? '') : start;
    const name = `${row[first] ?? ''} ${row[last] ?? ''}`.trim();
    if (!start || !end || !name) return [];
    const partial = days >= 0 && Number.parseInt(row[days] ?? '', 10) === 0;
    const match = partial && kind >= 0 ? PERIODS.exec(row[kind] ?? '') : null;
    return [{ name, from: start, to: end < start ? start : end, ...(match ? { periods: [Number(match[1]), Number(match[2])] as [number, number] } : {}) }];
  });
}

function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  const d = new Date(`${from}T12:00:00Z`);
  // A report row never spans more than a school year; the cap guards against a typo.
  for (let i = 0; i < 400; i++) {
    const day = d.toISOString().slice(0, 10);
    if (day > to) break;
    out.push(day);
    d.setUTCDate(d.getUTCDate() + 1);
  }
  return out;
}

export interface AbsencePlan {
  /** Per student id, the relevant dates to add. */
  dates: Map<string, string[]>;
  /** Report students matched to a member; the others are only counted. */
  matched: number;
  unmatched: number;
  /** Dates kept per part id: absent on the quiz day and in the lesson before. */
  perPart: Map<string, { quizDay: number; before: number }>;
}

function membersByName(members: readonly CourseMember[]): Map<string, string[]> {
  const byKey = new Map<string, string[]>();
  for (const m of members) {
    const key = nameKey(m.student.studentName);
    byKey.set(key, [...(byKey.get(key) ?? []), m.student.id]);
  }
  return byKey;
}

/** Per part, how many students' dates hit its quiz day or (otherwise) its lesson before. */
function countPerPart(config: CollectedConfig, sets: readonly Set<string>[]): AbsencePlan['perPart'] {
  return new Map(
    config.parts.map((part) => {
      const before = previousLessonOf(part, config.lessons);
      const quizDay = sets.filter((set) => set.has(part.date)).length;
      const beforeCount = sets.filter((set) => !set.has(part.date) && !!before && set.has(before)).length;
      return [part.id, { quizDay, before: beforeCount }];
    })
  );
}

/** What a report adds to a collected grade: per member, only dates that are a part's date or its lesson before; a partial day counts only when its periods overlap the course's periods on that weekday (unknown periods count). */
export function planAbsences(rows: readonly AbsenceRow[], members: readonly CourseMember[], config: CollectedConfig): AbsencePlan {
  const relevant = relevantDates(config);
  const byKey = membersByName(members);
  const dates = new Map<string, Set<string>>();
  const reportStudents = new Set<string>();
  const matchedStudents = new Set<string>();
  for (const row of rows) {
    const key = nameKey(row.name);
    reportStudents.add(key);
    const ids = byKey.get(key) ?? [];
    if (ids.length !== 1) continue;
    matchedStudents.add(key);
    const kept = datesBetween(row.from, row.to).filter((day) => relevant.has(day) && missesLesson(day, row.periods, config));
    if (kept.length) dates.set(ids[0], new Set([...(dates.get(ids[0]) ?? []), ...kept]));
  }
  const perPart = countPerPart(config, [...dates.values()]);
  return { dates: new Map([...dates].map(([id, set]) => [id, [...set].sort((a, b) => a.localeCompare(b))])), matched: matchedStudents.size, unmatched: reportStudents.size - matchedStudents.size, perPart };
}

function missesLesson(day: string, periods: [number, number] | undefined, config: CollectedConfig): boolean {
  if (!periods) return true;
  const lesson = config.lessons.find((l) => l.weekday === isoWeekday(day));
  if (!lesson?.periods.length) return true;
  const [from, to] = periods[0] <= periods[1] ? periods : [periods[1], periods[0]];
  return lesson.periods.some((p) => p >= from && p <= to);
}
