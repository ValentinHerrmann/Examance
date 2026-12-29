/** Shared setup for the device-matrix specs (layout, a11y, screens): one signed-in account with one exercise and one exam, plus the list of routes worth checking. */
import type { Page } from '@playwright/test';
import { createExam, createExercise, currentExamId, exerciseBody, signInFirstTime, t } from './flows';
import { SETTINGS_TOPICS, topicAnchor } from '../../src/lib/settings/sections';
import { gotoDashboard, gotoExerciseLibrary, settleNavigation } from './nav';

export type Theme = 'light' | 'dark';
export const THEMES: Theme[] = ['light', 'dark'];

/** Pin the colour scheme before the first paint of every navigation. */
export async function pinTheme(page: Page, theme: Theme): Promise<void> {
  await page.addInitScript((value) => {
    try {
      window.localStorage.setItem('bg_theme', value);
    } catch {
      /* storage unavailable: the test will fail on the data-theme check */
    }
  }, theme);
}

/** Sign in for the first time, create an exercise and an exam (and with `course` a course with students for the course routes); returns the exam id. */
export async function seedWorkspace(page: Page, opts: { course?: boolean } = {}): Promise<string> {
  await signInFirstTime(page);
  await gotoExerciseLibrary(page);
  await createExercise(page, { name: 'Layout exercise', topic: 'Layout', latex: exerciseBody('layout', 3) });
  await gotoDashboard(page);
  await createExam(page, { title: 'Layout exam', exercises: ['Layout exercise'] });
  const examId = currentExamId(page);
  if (opts.course) COURSE_OF_EXAM.set(examId, await seedCourse(page));
  return examId;
}

const COURSE_STUDENTS = ['Berg, Anna', 'Muster, Max', 'Sample, Karin-Maximiliane']; // a long given name: seats must truncate it, not widen the seating plan

/** The course id from the current `/courses/<id>...` URL. */
function currentCourseId(page: Page): string {
  const id = /\/courses\/([^/?#]+)/.exec(new URL(page.url()).pathname)?.[1];
  if (!id) throw new Error(`not on a course page: ${page.url()}`);
  return id;
}

/** Adds one student to the open course through its add dialog. */
async function addCourseStudent(page: Page, name: string): Promise<void> {
  await page.getByRole('button', { name: await t(page, 'courses.detail.addStudent') }).click();
  const add = page.getByRole('dialog', { name: await t(page, 'lms.students.add.title') });
  await add.getByRole('textbox', { name: await t(page, 'lms.students.colName') }).fill(name);
  await add.getByRole('button', { name: await t(page, 'lms.students.add.save') }).click();
  await add.waitFor({ state: 'hidden' });
}

/** Creates a course with a few roster students and the default grading structure through the app's own screens (names are sealed, so no API shortcut); returns the course id. */
export async function seedCourse(page: Page): Promise<string> {
  await page.goto('/courses');
  await page.getByRole('button', { name: await t(page, 'courses.newCourse') }).first().click();
  const form = page.getByRole('dialog', { name: await t(page, 'courses.form.createTitle') });
  await form.getByRole('textbox', { name: await t(page, 'courses.fields.title') }).fill('Layout course');
  await form.getByRole('button', { name: await t(page, 'courses.form.create') }).click();
  await page.waitForURL(/\/courses\/[^/?#]+$/);
  const courseId = currentCourseId(page);
  for (const name of COURSE_STUDENTS) await addCourseStudent(page, name); // NOSONAR: UI steps run in order in one browser
  await page.goto(`/courses/${courseId}/grades`);
  await page.getByRole('button', { name: await t(page, 'gradebook.empty.choose') }).click();
  await page.getByRole('dialog', { name: await t(page, 'gradebook.scheme.title') }).getByRole('button', { name: await t(page, 'common.save') }).click();
  await page.getByRole('dialog', { name: await t(page, 'gradebook.scheme.title') }).waitFor({ state: 'hidden' });
  return courseId;
}

/** The course a `seedWorkspace(page, { course: true })` run created, by its exam id, so `mainRoutes` can list the course pages. */
const COURSE_OF_EXAM = new Map<string, string>();

export interface RouteSpec {
  name: string;
  path: string;
  /** Pages whose content is a workspace (fluid width). */
  workspace?: boolean;
}

const courseRoutes = (courseId: string): RouteSpec[] => [
  { name: 'course-students', path: `/courses/${courseId}`, workspace: true },
  { name: 'course-grades', path: `/courses/${courseId}/grades`, workspace: true },
  { name: 'course-participation', path: `/courses/${courseId}/participation`, workspace: true },
];

export function mainRoutes(examId: string): RouteSpec[] {
  const courseId = COURSE_OF_EXAM.get(examId);
  return [
    { name: 'home', path: '/' },
    { name: 'dashboard', path: '/exams' },
    { name: 'exercises', path: '/exercises' },
    { name: 'analytics', path: '/analytics' },
    ...SETTINGS_TOPICS.map((id) => ({ name: `settings-${id}`, path: `/settings#${topicAnchor(id)}` })),
    { name: 'trash', path: '/trash' },
    { name: 'courses', path: '/courses' },
    ...(courseId ? courseRoutes(courseId) : []),
    { name: 'rubrics', path: '/rubrics' },
    { name: 'help', path: '/help' },
    { name: 'impressum', path: '/legal/impressum' },
    { name: 'exam-new', path: '/exam/new' },
    { name: 'exam-overview', path: `/exam/${examId}`, workspace: true },
    { name: 'exam-content', path: `/exam/${examId}/content`, workspace: true },
    { name: 'exam-layout', path: `/exam/${examId}/layout`, workspace: true },
    { name: 'exam-students', path: `/exam/${examId}/students`, workspace: true },
    { name: 'exam-print', path: `/exam/${examId}/print`, workspace: true },
    { name: 'exam-scan', path: `/exam/${examId}/scan`, workspace: true },
    { name: 'exam-grade-mc', path: `/exam/${examId}/grade/mc`, workspace: true },
    { name: 'exam-grade-start', path: `/exam/${examId}/grade/exercises` },
    { name: 'exam-grade', path: `/exam/${examId}/grade?view=full` },
    { name: 'exam-manual', path: `/exam/${examId}/manual`, workspace: true },
    { name: 'exam-results', path: `/exam/${examId}/results`, workspace: true },
    { name: 'exam-share', path: `/exam/${examId}/results/share`, workspace: true },
    { name: 'exam-reviews', path: `/exam/${examId}/results/reviews`, workspace: true },
    { name: 'exam-archive', path: `/exam/${examId}/results/archive`, workspace: true },
  ];
}

/** Load a route and wait until the page has rendered its content and stopped navigating. */
export async function visit(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await settleNavigation(page, 400);
  await page.locator('h1, h2').first().waitFor({ state: 'attached', timeout: 30_000 }).catch(() => undefined);
  // Layout (fonts, charts, async data) settles shortly after first render.
  await page.waitForTimeout(500);
}
