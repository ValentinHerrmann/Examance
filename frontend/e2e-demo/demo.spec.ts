/** The demo as a visitor gets it (issue #608): no sign-in, no request to any backend, and its own extras work. */
import AxeBuilder from '@axe-core/playwright';
import { test as base, expect, type Page } from '@playwright/test';

const EXAM = '/exam/daaafa06-78f1-45b7-89f0-6a803e0f6630';

/** Fails a test on any request that leaves the origin or asks for `/api`, and on any page error. */
const test = base.extend<{ quiet: void }>({
  quiet: [
    async ({ page, baseURL }, use) => {
      const wrong: string[] = [];
      page.on('request', (request) => {
        const url = request.url();
        if (/^(blob|data):/.test(url)) return;
        if (!url.startsWith(`${baseURL}/`) || url.startsWith(`${baseURL}/api/`)) wrong.push(`request: ${url}`);
      });
      page.on('pageerror', (error) => wrong.push(`error: ${error.message}`));
      page.on('console', (message) => {
        if (message.type() === 'error') wrong.push(`console: ${message.text()}`);
      });
      await use();
      expect(wrong).toEqual([]);
    },
    { auto: true },
  ],
});

async function open(page: Page, path: string): Promise<void> {
  await page.goto(path);
  await expect(page.getByText('Demo: erfundene Daten')).toBeVisible();
  await expect(page.getByRole('main').getByRole('heading').first()).toBeVisible();
}

test('opens on the start page without signing in, also from a page that needs an account', async ({ page }) => {
  await open(page, '/');
  await expect(page.getByText('Beispiel: Kurzarbeit 2').first()).toBeVisible();
  await open(page, '/unlock');
  await expect(page).toHaveURL('/');
});

test('fits the screen and has no serious accessibility problem', async ({ page }) => {
  for (const path of ['/', '/exercises', `${EXAM}/scan`, `${EXAM}/review`]) {
    await open(page, path);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), path).toBeLessThanOrEqual(0);
    const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).exclude('.pdf-viewer canvas').analyze();
    expect(violations.filter((v) => v.impact === 'serious' || v.impact === 'critical').map((v) => `${path} ${v.id}: ${v.nodes[0].target}`)).toEqual([]);
  }
});

test('imports the sample scans, and a reload starts over', async ({ page }) => {
  await open(page, `${EXAM}/scan`);
  await page.getByRole('button', { name: 'Beispielscans einlesen' }).click();
  await expect(page.getByText(/in 2 Schülerabgaben eingelesen/)).toBeVisible({ timeout: 60_000 });
  await expect(page.getByRole('heading', { name: 'Eingelesene Scans (8)' })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Eingelesene Scans (6)' })).toBeVisible();
});

test('shares results, opens one as the student and takes an objection', async ({ page }) => {
  await open(page, `${EXAM}/review`);
  await page.getByRole('checkbox', { name: /Einsprüche zulassen/ }).check();
  await page.getByRole('button', { name: /^Teilen und Zettel erstellen/ }).click();
  await expect(page.getByText('So sehen deine Schüler:innen ihr Ergebnis')).toBeVisible({ timeout: 60_000 });
  await page.locator('a[href*="/result#"]').first().click();
  await expect(page.getByRole('heading', { name: 'Einspruch gegen die Bewertung' })).toBeVisible();
  await page.getByRole('textbox').first().fill('Bitte noch einmal ansehen.');
  await page.getByRole('button', { name: 'Einspruch senden' }).click();
  await expect(page.getByText(/^Dein Einspruch wurde am/)).toBeVisible();
});

test('brings a deleted exam back from the trash', async ({ page }) => {
  await open(page, '/exams');
  const restored = await page.evaluate(async (id) => {
    const call = (method: string, path: string) => fetch(`/api/v1${path}`, { method });
    await call('DELETE', `/exams/${id}`);
    const gone = (await call('GET', `/exams/${id}`)).status;
    const { groups } = (await (await call('GET', '/trash')).json()) as { groups: { group_id: string }[] };
    await call('POST', `/trash/${groups[0].group_id}/restore`);
    return [gone, (await call('GET', `/exams/${id}`)).status];
  }, EXAM.split('/').pop());
  expect(restored).toEqual([404, 200]);
});

test('compiles LaTeX without a server', async ({ page }) => {
  await open(page, `${EXAM}/scan`);
  // The scan page compiles the exam for its MC template and says when that worked.
  await expect(page.getByText('OMR-Vorlage wurde automatisch vorbereitet.')).toBeVisible({ timeout: 60_000 });

  await open(page, '/exercises?view=shared');
  await page.getByRole('button', { name: 'Türme von Hanoi' }).click();
  await page.getByRole('button', { name: 'Vorschau' }).click();
  await page.getByRole('button', { name: 'Kompilieren' }).click();
  await expect(page.getByRole('dialog').locator('canvas, img, embedpdf-container').first()).toBeVisible({ timeout: 60_000 });
});
