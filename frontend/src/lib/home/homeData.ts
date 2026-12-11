/** The home page's figures (issue #375, docs/dev/ui_shell.md): courses by their last grade, the newest exams, and open tasks. Loaded in parts that settle on their own (issue #414); a part that fails leaves its figures out instead of failing the page. */

import type { CourseRecord, ExamRecord, GradeEntryRecord, GradeItemRecord, GradingReviewRecord } from '#lib/db/schema';
import type { ExamSummary } from '#lib/exam/examMapping';
import { loadResultCounts, type ResultCounts } from '#lib/exam/examCounts';
import { courseOpenSets, entryLookup, gradeUnits, studentDone, type OpenSet } from '#lib/gradebook/openSets';
import { columnDate, planRows } from '#lib/gradebook/sheetPlan';
import { gradeEntryRepository, gradeItemRepository } from '#lib/repositories/gradebookRepository';
import { isActive, loadRoster, membersOf, today, type RosterData } from '#lib/courses/courseRoster';
import { formerStudents } from '#lib/courses/retentionReminder';
import { checkRetention } from '#lib/gdpr/retention';
import { loadExamOverview, type ExamOverview } from '#lib/services/examSync';
import { reviewRepository } from '#lib/repositories/reviewRepository';
import { keptRecordOpen, loadReviewOverview, openRowCount } from '#lib/sharing/reviewOverview';
import { resultsAreLocal } from '#lib/stores/storagePolicy';
import { mapInBatches } from '#lib/utils/batches';
import type { ExamStats } from '#lib/utils/examStats';
import { courseGradesHref, examHref, gradeHref, reviewsHref, sheetUseHref } from '#lib/utils/links';
import { compareText, sortExams } from '#lib/utils/listSort';
import type { ModuleName } from '#lib/stores/capabilities';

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
  /** App modules the task needs beyond its kind's (issue #219): sheet uses and plain grade items differ. */
  modules?: ModuleName[];
  /** Where the task leads without on-screen grading (typing the points of scanned papers graded with pen). */
  paperHref?: string;
}

/** The course, grade item and grade entry reads; a null one failed (its figures are missing, not zero). */
export interface RosterPart {
  roster: RosterData | null;
  items: GradeItemRecord[] | null;
  entries: GradeEntryRecord[] | null;
}

/** What has settled so far: an undefined part is still loading. `counts` null = the read failed. */
export interface HomeParts {
  exams?: ExamOverview;
  counts?: ResultCounts | null;
  roster?: RosterPart;
  objections?: HomeTask[];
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
export function recentExams<T extends ExamRecord>(exams: readonly T[]): T[] {
  const live = sortExams(exams.filter((e) => !e.archivedAt), 'newest');
  return [...live.filter((e) => e.isFavorite), ...live.filter((e) => !e.isFavorite)].slice(0, RECENT_EXAMS);
}

/** The app module a task kind belongs to (issue #219): its task disappears with it. */
const TASK_MODULES: Partial<Record<HomeTaskKind, ModuleName>> = {
  ungraded: 'scans',
  objections: 'objections',
  former: 'courses',
};

/** Tasks of modules this account shows; without on-screen grading, ungraded scans lead to typing the points. */
export function shownTasks(tasks: readonly HomeTask[], moduleOn: (name: ModuleName) => boolean): HomeTask[] {
  return tasks
    .filter((task) => {
      const needs = [TASK_MODULES[task.kind], ...(task.modules ?? [])].filter((m): m is ModuleName => !!m);
      return needs.every((m) => moduleOn(m));
    })
    .map((task) => (task.paperHref && !moduleOn('onscreen_grading') ? { ...task, href: task.paperHref } : task));
}

/** Ungraded scans per live exam, exams past their retention date, and former students due for deletion. */
export function baseTasks(exams: readonly ExamRecord[], stats: Map<string, ExamStats> | null, roster: RosterData | null, reminderMonths: number | null | undefined): HomeTask[] {
  const tasks: HomeTask[] = [];
  for (const exam of exams) {
    const s = stats?.get(exam.id);
    const open = s ? s.submissionCount - s.count : 0;
    if (!exam.archivedAt && open > 0) tasks.push({ kind: 'ungraded', count: open, href: gradeHref(exam.id, { ungraded: true }), paperHref: `${examHref(exam.id)}/manual`, title: exam.title });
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
    // A sheet use lives under criterion sheets, a plain presentation or project in the gradebook (issue #219).
    const owner: ModuleName[] = first.rubric ? ['courses', 'criterion_sheets'] : ['gradebook'];
    const planned: ModuleName[] = first.rubric ? [...owner, 'sheet_planning'] : owner;
    const slots = planRows({ teams: first.teams ?? [], schedule: first.schedule ?? [] }, active).filter((r) => r.studentIds.length && r.slot.date);
    const todays = slots.filter((r) => r.slot.date === today).length;
    if (todays) {
      tasks.push({ kind: 'today', count: todays, href: page('grade'), title, modules: planned });
      continue;
    }
    const started = active.some((sid) => unit.some((i) => { const e = entryOf(i.id, sid); return !!e && (e.value !== undefined || !!e.symbol || !!e.criteria); }));
    const open = active.filter((sid) => !studentDone(unit, entryOf, sid)).length;
    if (started && open) {
      tasks.push({ kind: 'partlyGraded', count: open, href: page('grade'), title, modules: owner });
      continue;
    }
    const week = slots.filter((r) => (r.slot.date ?? '') > today && (r.slot.date ?? '') <= end);
    if (week.length) tasks.push({ kind: 'week', count: week.length, href: page('plan'), title, date: columnDate(week.map((r) => r.slot)), modules: planned });
  }
  return tasks;
}

/** Starts every read at once and hands each part to `publish` as it settles: exams first, counts right after them (or from this browser in hybrid), the roster on its own. Never rejects. */
export async function loadHome(key: CryptoKey | null, publish: (patch: HomeParts) => void): Promise<void> {
  const exams = loadExamOverview(key)
    .catch((): ExamOverview => ({ exams: [], failed: true }))
    .then((overview) => {
      publish({ exams: overview });
      return overview;
    });
  const counts = orNull(loadResultCounts(key, exams.then((o) => (o.failed ? null : o.exams)))).then((c) => publish({ counts: c }));
  const roster = Promise.all([orNull(loadRoster(key)), orNull(gradeItemRepository.getAll(key)), orNull(gradeEntryRepository.getAll(key))]).then(([r, items, entries]) =>
    publish({ roster: { roster: r, items, entries } })
  );
  const objections = exams.then(async (o) => publish({ objections: o.failed ? [] : await objectionTasks(o.exams, key) }));
  await Promise.all([exams, counts, roster, objections]);
}

/** The exam's records when only the browser can count its open objections (a live reply without the completeness flag, or a kept record not answered), else null; hybrid records are local, so always looked at. */
async function overviewRecords(exam: ExamSummary, key: CryptoKey | null): Promise<GradingReviewRecord[] | null> {
  const unflagged = (exam.unflaggedReplyCount ?? 0) > 0;
  if (!unflagged && !resultsAreLocal() && !exam.reviewRecordCount) return null;
  const records = await reviewRepository.listByExam(exam.id, key);
  return unflagged || records.some(keptRecordOpen) ? records : null;
}

/** The Objections tab's open rows (live threads and objections kept after the link expired or was revoked); the server's live-link count where nothing else can be open, or when the read fails. */
async function openObjections(exam: ExamSummary, key: CryptoKey | null): Promise<number> {
  try {
    const records = await overviewRecords(exam, key);
    return records ? openRowCount(await loadReviewOverview(exam.id, records)) : exam.openObjectionCount;
  } catch {
    return exam.openObjectionCount;
  }
}

/** Unanswered objections per live exam, every exam, not only the newest; a few exams at a time when their threads must be opened. Never rejects. */
export async function objectionTasks(exams: readonly ExamSummary[], key: CryptoKey | null): Promise<HomeTask[]> {
  const live = exams.filter((e) => !e.archivedAt);
  const counts = await mapInBatches(live, OBJECTION_BATCH, (exam) => openObjections(exam, key));
  return live.flatMap((e, i) => (counts[i] > 0 ? [{ kind: 'objections' as const, count: counts[i], href: reviewsHref(e.id), title: e.title }] : []));
}

export interface HomeView {
  /** The newest exams, for the exam block. */
  exams: ExamSummary[];
  examCount: number;
  courses: HomeCourse[];
  courseCount: number;
  tasks: HomeTask[];
  /** Null while loading or after a failed read: the next step is then judged without them. */
  stats: Map<string, ExamStats> | null;
  studentCounts: Map<string, number> | null;
  examsLoading: boolean;
  countsLoading: boolean;
  rosterLoading: boolean;
  /** Some part has not settled: tasks may still be missing. */
  loading: boolean;
  examsFailed: boolean;
  rosterFailed: boolean;
  /** Settled with no exam and no course: the onboarding state. */
  empty: boolean;
}

/** The page's figures from whatever parts have settled. */
export function homeView(parts: HomeParts, reminderMonths: number | null | undefined, on = today()): HomeView {
  const list = parts.exams?.exams ?? [];
  const counts = parts.counts ?? null;
  const { roster = null, items = null, entries = null } = parts.roster ?? {};
  const courses = roster ? homeCourses(roster, items ?? [], entries, on) : [];
  const examsFailed = !!parts.exams?.failed;
  const rosterFailed = !!parts.roster && (!roster || !items || !entries);
  const loading = !parts.exams || parts.counts === undefined || !parts.roster || !parts.objections;
  return {
    exams: recentExams(list),
    examCount: list.length,
    courses: courses.slice(0, HOME_COURSES),
    courseCount: courses.length,
    tasks: [
      ...baseTasks(list, counts?.stats ?? null, roster, reminderMonths),
      ...(roster && items && entries ? sheetUseTasks(items, entries, roster, on) : []),
      ...(parts.objections ?? []),
    ],
    stats: counts?.stats ?? null,
    studentCounts: counts?.students ?? null,
    examsLoading: !parts.exams,
    countsLoading: parts.counts === undefined,
    rosterLoading: !parts.roster,
    loading,
    examsFailed,
    rosterFailed,
    empty: !loading && list.length === 0 && courses.length === 0 && !examsFailed && !rosterFailed,
  };
}
