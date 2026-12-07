/** The home page's figures (issue #375, docs/dev/ui_shell.md): courses by their last grade, the newest exams, and open tasks. Each read that fails leaves its part out instead of failing the page. */

import type { CourseRecord, ExamRecord, GradeEntryRecord, GradeItemRecord } from '#lib/db/schema';
import { courseOpenSets, entryLookup, gradeUnits, studentDone, type OpenSet } from '#lib/gradebook/openSets';
import { columnDate, planRows } from '#lib/gradebook/sheetPlan';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { isActive, loadRoster, membersOf, today, type RosterData } from '#lib/courses/courseRoster';
import { formerStudents } from '#lib/courses/retentionReminder';
import { checkRetention } from '#lib/gdpr/retention';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { loadSyncedExams } from '#lib/services/examSync';
import { loadReviewOverview } from '#lib/sharing/reviewOverview';
import { computeExamStats, type ExamStats } from '#lib/utils/examStats';
import { courseGradesHref, gradeHref, reviewsHref, sheetUseHref } from '#lib/utils/links';
import { compareText, sortExams } from '#lib/utils/listSort';

export const RECENT_EXAMS = 4;
export const HOME_COURSES = 6;
const OBJECTION_BATCH = 4;

export interface HomeCourse {
  course: CourseRecord;
  active: number;
  left: number;
  /** ISO date of the newest graded work. */
  lastGrade?: string;
  /** Unfinished grade sets of today's term, newest first. */
  open: OpenSet[];
}

export type HomeTaskKind = 'ungraded' | 'objections' | 'retention' | 'former' | 'partlyGraded' | 'today' | 'week';

export interface HomeTask {
  kind: HomeTaskKind;
  count: number;
  href: string;
  /** The exam a task belongs to. */
  title?: string;
  /** ISO date shown beside the title (a presentation's next day). */
  date?: string;
}

export interface HomeData {
  courses: HomeCourse[];
  courseCount: number;
  exams: ExamRecord[];
  examCount: number;
  stats: Map<string, ExamStats> | null;
  studentCounts: Map<string, number> | null;
  tasks: HomeTask[];
  /** Every live exam, for the objection scan (the exam block shows only the newest). */
  liveExams: ExamRecord[];
  examsFailed: boolean;
  /** The course, grade or roster read failed: its figures are missing, not zero. */
  rosterFailed: boolean;
}

async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    console.warn('Home: a read failed', err);
    return null;
  }
}

/** Live courses, the ones graded most recently first; without *entries* no open sets are listed. */
export function homeCourses(roster: RosterData, items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[] | null = null, on = today()): HomeCourse[] {
  const open = entries ? courseOpenSets(roster, items, entries, on) : new Map<string, OpenSet[]>();
  const last = new Map<string, string>();
  for (const item of items) if (item.date && item.date > (last.get(item.courseId) ?? '')) last.set(item.courseId, item.date);
  return roster.courses
    .filter((c) => !c.archivedAt)
    .map((course) => {
      const list = roster.enrolments.filter((e) => e.courseId === course.id);
      const active = list.filter((e) => isActive(e)).length;
      return { course, active, left: list.length - active, lastGrade: last.get(course.id), open: open.get(course.id) ?? [] };
    })
    .sort((a, b) => (b.lastGrade ?? '').localeCompare(a.lastGrade ?? '') || compareText(a.course.title, b.course.title));
}

/** Favourites first, then the newest; archived exams stay in the exam list. */
export function recentExams(exams: ExamRecord[]): ExamRecord[] {
  const live = sortExams(exams.filter((e) => !e.archivedAt), 'newest');
  return [...live.filter((e) => e.isFavorite), ...live.filter((e) => !e.isFavorite)].slice(0, RECENT_EXAMS);
}

/** Ungraded scans per live exam, exams past their retention date, and former students due for deletion. */
export function baseTasks(exams: readonly ExamRecord[], stats: Map<string, ExamStats> | null, roster: RosterData | null, reminderMonths: number | null | undefined): HomeTask[] {
  const tasks: HomeTask[] = [];
  for (const exam of exams) {
    const s = stats?.get(exam.id);
    const open = s ? s.submissionCount - s.count : 0;
    if (!exam.archivedAt && open > 0) tasks.push({ kind: 'ungraded', count: open, href: gradeHref(exam.id, { ungraded: true }), title: exam.title });
  }
  const expired = exams.filter((e) => e.retentionUntil && checkRetention(e.retentionUntil).isExpired).length;
  if (expired) tasks.push({ kind: 'retention', count: expired, href: '/exams' });
  const former = roster ? formerStudents(roster.students, roster.enrolments, roster.courses, reminderMonths).length : 0;
  if (former) tasks.push({ kind: 'former', count: former, href: '/courses' });
  return tasks;
}

/** The last day (Sunday) of the week of ISO *day*. */
function weekEnd(day: string): string {
  const d = new Date(`${day}T12:00:00`);
  d.setDate(d.getDate() + ((7 - d.getDay()) % 7));
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Presentations, projects and every criterion sheet use of live courses, one line each (issue #387): talks planned for *today*, else partly graded (started, not finished), else talks later this week. */
export function sheetUseTasks(items: readonly GradeItemRecord[], entries: readonly GradeEntryRecord[], roster: RosterData, today: string): HomeTask[] {
  const live = new Map(roster.courses.filter((c) => !c.archivedAt).map((c) => [c.id, c]));
  const units = gradeUnits(items.filter((i) => (!!i.rubric || i.type === 'presentation' || i.type === 'project') && live.has(i.courseId)));
  const entryOf = entryLookup(entries);
  const end = weekEnd(today);
  const tasks: HomeTask[] = [];
  for (const [group, unit] of units) {
    const first = unit[0];
    const active = membersOf(first.courseId, roster).filter((m) => isActive(m.enrolment)).map((m) => m.student.id);
    const title = `${first.rubric?.sheetName ?? first.title ?? ''} (${live.get(first.courseId)?.title ?? ''})`;
    const page = (tab: 'grade' | 'plan') => (first.rubric ? sheetUseHref(first.courseId, group, { tab }) : `${courseGradesHref(first.courseId)}?grade=${encodeURIComponent(first.id)}`);
    const slots = planRows({ teams: first.teams ?? [], schedule: first.schedule ?? [] }, active).filter((r) => r.studentIds.length && r.slot.date);
    const todays = slots.filter((r) => r.slot.date === today).length;
    if (todays) {
      tasks.push({ kind: 'today', count: todays, href: page('grade'), title });
      continue;
    }
    const started = active.some((sid) => unit.some((i) => { const e = entryOf(i.id, sid); return !!e && (e.value !== undefined || !!e.symbol || !!e.criteria); }));
    const open = active.filter((sid) => !studentDone(unit, entryOf, sid)).length;
    if (started && open) {
      tasks.push({ kind: 'partlyGraded', count: open, href: page('grade'), title });
      continue;
    }
    const week = slots.filter((r) => (r.slot.date ?? '') > today && (r.slot.date ?? '') <= end);
    if (week.length) tasks.push({ kind: 'week', count: week.length, href: page('plan'), title, date: columnDate(week.map((r) => r.slot)) });
  }
  return tasks;
}

export async function loadHome(key: CryptoKey | null, reminderMonths: number | null | undefined): Promise<HomeData> {
  const [synced, roster, items] = await Promise.all([orNull(loadSyncedExams(key)), orNull(loadRoster(key)), orNull(gradeItemRepository.getAll(key))]);
  const exams = synced?.exams ?? [];
  const [submissions, students, entries] = await Promise.all([orNull(submissionRepository.getAll(key, exams)), orNull(studentRepository.getAll(key)), orNull(gradeEntryRepository.getAll(key))]);
  const stats = submissions ? computeExamStats(submissions) : null;
  let studentCounts: Map<string, number> | null = null;
  if (students) {
    studentCounts = new Map();
    for (const st of students) studentCounts.set(st.examId, (studentCounts.get(st.examId) ?? 0) + 1);
  }
  const courses = roster ? homeCourses(roster, items ?? [], entries) : [];
  return {
    courses: courses.slice(0, HOME_COURSES),
    courseCount: courses.length,
    exams: recentExams(exams),
    examCount: exams.length,
    stats,
    studentCounts,
    tasks: [...baseTasks(exams, stats, roster, reminderMonths), ...(roster && items && entries ? sheetUseTasks(items, entries, roster, today()) : [])],
    liveExams: exams.filter((e) => !e.archivedAt),
    examsFailed: !synced || synced.failed,
    rosterFailed: !roster || !items || !entries,
  };
}

/** Unanswered objections of the given exams; loaded after the page shows, since each exam opens its threads (a few at a time). */
export async function objectionTasks(exams: readonly ExamRecord[]): Promise<HomeTask[]> {
  const tasks: HomeTask[] = [];
  for (let i = 0; i < exams.length; i += OBJECTION_BATCH) {
    const batch = exams.slice(i, i + OBJECTION_BATCH);
    const reads = await Promise.all(batch.map((exam) => orNull(loadReviewOverview(exam.id)))); // NOSONAR: bounded batches, not one request per exam at once
    batch.forEach((exam, k) => {
      const open = reads[k]?.filter((r) => r.status !== 'answered').length ?? 0;
      if (open) tasks.push({ kind: 'objections', count: open, href: reviewsHref(exam.id), title: exam.title });
    });
  }
  return tasks;
}
