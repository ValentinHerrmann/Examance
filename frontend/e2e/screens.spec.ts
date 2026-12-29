/**
 * @screens - full-page screenshots for manual visual review, no assertions. Skipped by
 * default; run `npx playwright test --grep @screens`. Output: test-results/screens/.
 */
import { test } from './helpers/guards';
import { label } from './helpers/i18n';
import { openHelp, settleLayout } from './helpers/nav';
import { exerciseEditor } from './helpers/flows';
import { THEMES, mainRoutes, pinTheme, seedWorkspace, visit } from './helpers/seed';

const PROJECTS = ['desktop', 'laptop-150', 'ipad-portrait', 'ipad-landscape', 'phone'];

for (const theme of THEMES) {
  test(`@screens screenshots (${theme})`, async ({ page }) => {
    test.setTimeout(240_000); // as the layout spec: every main route in one test
    const project = test.info().project.name;
    test.skip(!PROJECTS.includes(project), 'screens run on the review devices only');  // NOSONAR: conditional per-device skip, reason given
    await pinTheme(page, theme);
    const examId = await seedWorkspace(page, { course: true });
    const shot = (name: string) => `test-results/screens/${project}/${theme}-${name}.png`;

    for (const route of mainRoutes(examId)) {
      await visit(page, route.path);
      await page.screenshot({ path: shot(route.name), fullPage: true });
    }

    await visit(page, '/');
    const help = await openHelp(page);
    await page.screenshot({ path: shot('modal-help') });
    await page.keyboard.press('Escape');
    await help.waitFor({ state: 'hidden' });

    await visit(page, '/exercises');
    await page.getByRole('button', { name: label('exercises.page.createButton', undefined, 'en') }).click();
    const editor = await exerciseEditor(page);
    await editor.waitFor();
    await settleLayout(page);
    await page.screenshot({ path: shot('modal-exercise-editor') });
    await page.keyboard.press('Escape');

    await visit(page, `/exam/${examId}/content`);
    await page.getByRole('button', { name: label('exam.exerciseList.addExercises', undefined, 'en') }).click();
    await page.getByRole('dialog', { name: label('exam.libraryModal.header', undefined, 'en') }).waitFor();
    await page.screenshot({ path: shot('modal-exam-library') });
  });
}
