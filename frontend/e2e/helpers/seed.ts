/** Shared setup for the device-matrix specs (layout, a11y, screens): one signed-in account with one exercise and one exam, plus the list of routes worth checking. */
import type { Page } from '@playwright/test';
import { createExam, createExercise, currentExamId, exerciseBody, signInFirstTime } from './flows';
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

/** Sign in for the first time, create an exercise and an exam; returns the exam id. */
export async function seedWorkspace(page: Page): Promise<string> {
  await signInFirstTime(page);
  await gotoExerciseLibrary(page);
  await createExercise(page, { name: 'Layout exercise', topic: 'Layout', latex: exerciseBody('layout', 3) });
  await gotoDashboard(page);
  await createExam(page, { title: 'Layout exam', exercises: ['Layout exercise'] });
  return currentExamId(page);
}

export interface RouteSpec {
  name: string;
  path: string;
  /** Pages whose content is a workspace (fluid width). */
  workspace?: boolean;
}

export function mainRoutes(examId: string): RouteSpec[] {
  return [
    { name: 'home', path: '/' },
    { name: 'dashboard', path: '/exams' },
    { name: 'exercises', path: '/exercises' },
    { name: 'analytics', path: '/analytics' },
    { name: 'settings', path: '/settings' },
    { name: 'trash', path: '/trash' },
    { name: 'courses', path: '/courses' },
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
