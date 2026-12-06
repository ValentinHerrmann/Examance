/** Content density on the iPad 10th gen (issue #358): the main content box of every screen must cover at least 80% of the viewport, so chrome (navbar, tabs, footer, headers, padding) stays within 20%. Runs only on the ipad-10-* projects. */
import type { Page } from '@playwright/test';
import { test, expect } from './helpers/guards';
import { label } from './helpers/i18n';
import { settleLayout } from './helpers/nav';
import { exerciseEditor, expandExerciseGroup } from './helpers/flows';
import { seedWorkspace, visit } from './helpers/seed';

const MIN_COVERAGE = 0.8;
const EXAM_PAGES = ['', '/content', '/layout', '/students', '/print', '/scan', '/grade/mc', '/grade', '/manual', '/results', '/review', '/export'];
const OTHER_PAGES = ['/', '/exams', '/exercises', '/settings'];

/** Share of the viewport left to content: the box's visible width times the height from its top edge to the viewport bottom (so a short page is not penalised; navbar, header offset and gutters count as chrome). Box = topmost dialog body, else the PageShell box in `.app-main`, else `.app-main` itself (routes without PageShell, e.g. grading). */
async function coverage(page: Page, scope: 'page' | 'modal'): Promise<{ ratio: number; source: string }> {
  return page.evaluate((mode) => {
    document.querySelector('.app-main')?.scrollTo(0, 0);
    let el: Element | null = null;
    let source = 'data-content';
    if (mode === 'modal') {
      const dialogs = [...document.querySelectorAll('[role="dialog"]')];
      el = dialogs.length ? dialogs[dialogs.length - 1].querySelector('[data-content]') : null;
    } else {
      el = document.querySelector('.app-main [data-content]');
      if (!el) {
        el = document.querySelector('.app-main');
        source = '.app-main (no PageShell)';
      }
    }
    if (!el) return { ratio: 0, source: 'missing' };
    const r = el.getBoundingClientRect();
    const w = Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0));
    const h = Math.max(0, window.innerHeight - Math.max(r.top, 0));
    return { ratio: (w * h) / (window.innerWidth * window.innerHeight), source };
  }, scope);
}

test.describe('[density] content covers the iPad 10 viewport', () => {
  test('every screen keeps chrome within 20%', async ({ page }) => {
    const examId = await seedWorkspace(page);
    const viewport = page.viewportSize()!;
    const results: string[] = [];
    const check = async (name: string, scope: 'page' | 'modal') => {
      await settleLayout(page);
      const { ratio, source } = await coverage(page, scope);
      const pct = (ratio * 100).toFixed(1);
      results.push(`${name}: ${pct}% (${source})`);
      expect.soft(ratio, `${name} at ${viewport.width}x${viewport.height}: content area is ${pct}% of the viewport (${source}), need ${MIN_COVERAGE * 100}%`).toBeGreaterThanOrEqual(MIN_COVERAGE);
    };

    for (const path of EXAM_PAGES) {
      await visit(page, `/exam/${examId}${path}`);
      await check(`/exam/[id]${path}`, 'page');
    }
    for (const path of OTHER_PAGES) {
      await visit(page, path);
      await check(path, 'page');
    }

    // Exercise editor on an existing exercise.
    await visit(page, '/exercises');
    await expandExerciseGroup(page, 'Layout exercise');
    const editLabel = label('exercises.groupList.editExerciseTitle', undefined, 'en');
    await page.getByRole('button', { name: editLabel }).or(page.getByTitle(editLabel)).first().click();
    await expect(await exerciseEditor(page)).toBeVisible();
    await check('exercise editor modal', 'modal');

    test.info().annotations.push({ type: 'coverage', description: results.join('; ') });
    console.log(`[density] ${test.info().project.name}\n  ${results.join('\n  ')}`);
  });
});
