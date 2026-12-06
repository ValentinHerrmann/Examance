/** The home page's figures (issue #375, docs/dev/ui_shell.md): courses by their last grade, the newest exams, and open tasks. Each read that fails leaves its part out instead of failing the page. */

import type { CourseRecord, ExamRecord, GradeItemRecord } from '#lib/db/schema';
import { isActive, loadRoster, type RosterData } from '#lib/courses/courseRoster';
import { formerStudents } from '#lib/courses/retentionReminder';
import { checkRetention } from '#lib/gdpr/retention';
import { gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { studentRepository } from '#lib/repositories/studentRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { loadSyncedExams } from '#lib/services/examSync';
import { loadReviewOverview } from '#lib/sharing/reviewOverview';
import { computeExamStats, type ExamStats } from '#lib/utils/examStats';
import { gradeHref, reviewsHref } from '#lib/utils/links';
import { compareText, sortExams } from '#lib/utils/listSort';

export const RECENT_EXAMS = 4;
export const HOME_COURSES = 6;

export interface HomeCourse {
  course: CourseRecord;
  active: number;
  left: number;
  /** ISO date of the newest graded work. */
  lastGrade?: string;
}

export type HomeTaskKind = 'ungraded' | 'objections' | 'retention' | 'former';

export interface HomeTask {
  kind: HomeTaskKind;
  count: number;
  href: string;
  /** The exam a task belongs to. */
  title?: string;
}

export interface HomeData {
  courses: HomeCourse[];
  courseCount: number;
  exams: ExamRecord[];
  examCount: number;
  stats: Map<string, ExamStats> | null;
  studentCounts: Map<string, number> | null;
  tasks: HomeTask[];
  examsFailed: boolean;
}

async function orNull<T>(read: Promise<T>): Promise<T | null> {
  try {
    return await read;
  } catch (err) {
    console.warn('Home: a read failed', err);
    return null;
  }
}

/** Live courses, the ones graded most recently first. */
export function homeCourses(roster: RosterData, items: readonly GradeItemRecord[]): HomeCourse[] {
  const last = new Map<string, string>();
  for (const item of items) if (item.date && item.date > (last.get(item.courseId) ?? '')) last.set(item.courseId, item.date);
  return roster.courses
    .filter((c) => !c.archivedAt)
    .map((course) => {
      const list = roster.enrolments.filter((e) => e.courseId === course.id);
      const active = list.filter((e) => isActive(e)).length;
      return { course, active, left: list.length - active, lastGrade: last.get(course.id) };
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

export async function loadHome(key: CryptoKey | null, reminderMonths: number | null | undefined): Promise<HomeData> {
  const [synced, roster, items] = await Promise.all([orNull(loadSyncedExams(key)), orNull(loadRoster(key)), orNull(gradeItemRepository.getAll(key))]);
  const exams = synced?.exams ?? [];
  const [submissions, students] = await Promise.all([orNull(submissionRepository.getAll(key, exams)), orNull(studentRepository.getAll(key))]);
  const stats = submissions ? computeExamStats(submissions) : null;
  let studentCounts: Map<string, number> | null = null;
  if (students) {
    studentCounts = new Map();
    for (const st of students) studentCounts.set(st.examId, (studentCounts.get(st.examId) ?? 0) + 1);
  }
  const courses = roster ? homeCourses(roster, items ?? []) : [];
  return {
    courses: courses.slice(0, HOME_COURSES),
    courseCount: courses.length,
    exams: recentExams(exams),
    examCount: exams.length,
    stats,
    studentCounts,
    tasks: baseTasks(exams, stats, roster, reminderMonths),
    examsFailed: !synced || synced.failed,
  };
}

/** Unanswered objections of the given exams; loaded after the page shows, since each exam opens its threads. */
export async function objectionTasks(exams: readonly ExamRecord[]): Promise<HomeTask[]> {
  const tasks: HomeTask[] = [];
  for (const exam of exams) {
    const rows = await orNull(loadReviewOverview(exam.id)); // NOSONAR: a few exams, one after another
    const open = rows?.filter((r) => r.status !== 'answered').length ?? 0;
    if (open) tasks.push({ kind: 'objections', count: open, href: reviewsHref(exam.id), title: exam.title });
  }
  return tasks;
}
