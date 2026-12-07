/** Shared user flows (sign in, create exercises and exams) so a form change has one place to fix. They drive page content; shell navigation lives in `nav.ts`. Selectors are role/label/catalog-text based; unavoidable workarounds (CodeMirror) stay isolated. */
import type { Locator, Page } from '@playwright/test';
import { expect } from './guards';
import { label, labelExact, literal } from './i18n';
import { currentLocale, gotoExerciseLibrary } from './nav';

/** Credentials of the e2e account; the fake backend (`helpers/backend.ts`) accepts any pair. */
export const E2E_EMAIL = 'teacher@e2e.example';
export const E2E_PASSWORD = 'correct horse battery staple 42';

/* -------------------------------------------------------------------------- */
/* Small shared helpers                                                        */
/* -------------------------------------------------------------------------- */

/** Catalog label in the language the app currently shows. */
async function l(page: Page, key: string, vars?: Record<string, string | number>): Promise<RegExp> {
  return label(key, vars, await currentLocale(page));
}

async function lx(page: Page, key: string, vars?: Record<string, string | number>): Promise<RegExp> {
  return labelExact(key, vars, await currentLocale(page));
}

/**
 * Replace a CodeMirror 6 editor's content. `.cm-content` has no label or role, so this relies on its class name;
 * select-all + insertText bypasses the editor's key handling.
 * @param scope  Container of exactly the editor to fill (e.g. a dialog); @param index picks among several.
 */
export async function setCodeMirror(
  page: Page,
  scope: Locator,
  value: string,
  index = 0,
): Promise<void> {
  const content = scope.locator('.cm-content').nth(index);
  await content.click();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.insertText(value);
  // Wait until CodeMirror has applied the change before the caller saves.
  await expect(content).toContainText(value.split('\n')[0].trim().slice(0, 40));
}

/** Read the text content of a CodeMirror editor. */
export async function readCodeMirror(scope: Locator, index = 0): Promise<string> {
  return (await scope.locator('.cm-content').nth(index).innerText()).replaceAll('\u00a0', ' ');
}

/* -------------------------------------------------------------------------- */
/* Sign-in                                                                     */
/* -------------------------------------------------------------------------- */

/** The dashboard's main heading. */
export async function dashboardHeading(page: Page): Promise<Locator> {
  return page.getByRole('heading', { name: await l(page, 'dashboard.header.title') });
}

export async function expectDashboard(page: Page): Promise<void> {
  await expect(page).toHaveURL((url) => url.pathname === '/exams');
  await expect(await dashboardHeading(page)).toBeVisible();
}

/** The home page, where sign-in and reloads of `/` land. */
export async function expectHome(page: Page): Promise<void> {
  await expect(page).toHaveURL((url) => url.pathname === '/');
  await expect(page.getByRole('heading', { name: await l(page, 'home.title') })).toBeVisible();
}

/** Sign in on `/unlock` with the e2e account; a first sign-in acknowledges the one-time setup codes dialog (`firstTime`). Ends on the home page, except for a `storageMode: null` account: the layout then asks for a mode first and the caller continues from that dialog (`waitForDashboard: false`). */
export async function signIn(
  page: Page,
  { firstTime, waitForDashboard = true }: { firstTime: boolean; waitForDashboard?: boolean },
): Promise<void> {
  await page.getByLabel(await lx(page, 'auth.unlock.cloud.email')).fill(E2E_EMAIL);
  await page.getByLabel(await lx(page, 'auth.unlock.cloud.password')).fill(E2E_PASSWORD);
  await page.getByRole('button', { name: await l(page, 'auth.unlock.cloud.connectAndSignIn') }).click();
  if (firstTime) {
    await page.getByLabel(await l(page, 'security.setupCodes.confirmLabel')).check();
    await page.getByRole('button', { name: await lx(page, 'security.setupCodes.done') }).click();
  }
  if (waitForDashboard) await expectHome(page);
}

/** Open `/unlock` on a fresh browser profile and sign in for the first time. */
export async function signInFirstTime(page: Page, opts: { waitForDashboard?: boolean } = {}): Promise<void> {
  await page.goto('/unlock');
  // The dev server compiles on demand: a fill before hydration is wiped by it.
  await page.waitForLoadState('networkidle');
  await signIn(page, { firstTime: true, ...opts });
}

/** Sign in again on `/unlock` (after locking, or after a reload that dropped the session): no setup codes. */
export async function signInAgain(page: Page): Promise<void> {
  await signIn(page, { firstTime: false });
}

/* -------------------------------------------------------------------------- */
/* Exercises                                                                   */
/* -------------------------------------------------------------------------- */

export interface McOption {
  text: string;
  correct?: boolean;
}

export interface ExerciseSpec {
  name: string;
  topic?: string;
  grade?: string;
  subject?: string;
  /** LaTeX body of a free-text exercise. */
  latex?: string;
  /** When set the exercise is a multiple-choice question. */
  mc?: { question: string; options: McOption[] };
}

/** LaTeX body for a free-text exercise. The app scores by counting `\BE` marks (`lib/latex/scoreParser.ts`), so `points` marks give that many points; `marker` is searchable text for the list preview. */
export function exerciseBody(marker: string, points = 3): string {
  const marks = String.raw`\BE `.repeat(points).trim();
  return [String.raw`\begin{Aufgabe}{${marker}}`, marker, marks, String.raw`\end{Aufgabe}`].join('\n');
}

/** The exercise editor dialog (create, edit and new-version all use it). */
export async function exerciseEditor(page: Page): Promise<Locator> {
  // The accessible name is "Create new exercise" / "Edit exercise: <name>" / "New version: <name>".
  return page.getByRole('dialog', {
    name: new RegExp(
      [
        (await l(page, 'exercises.editor.titleCreate')).source,
        (await l(page, 'exercises.editor.titleEdit')).source,
        (await l(page, 'exercises.editor.titleNewVersion')).source,
      ].join('|'),
      'i',
    ),
  });
}

/** Narrow exercise editors fold name, topic and grade behind a toggle (hidden from `@3xl` on); open it. */
export async function unfoldEditorDetails(page: Page, editor: Locator): Promise<void> {
  const details = editor.getByRole('button', { name: await l(page, 'exercises.editor.metaToggle') });
  if ((await details.isVisible()) && (await details.getAttribute('aria-expanded')) === 'false') await details.click();
}

/** Create an exercise through the editor dialog. Must be called on the exercise library page (use {@link createExerciseInLibrary} otherwise); ends there with the dialog closed. */
export async function createExercise(
  page: Page,
  spec: ExerciseSpec,
  via: 'header' | 'emptyState' = 'header',
): Promise<void> {
  const trigger = via === 'header' ? 'exercises.page.createButton' : 'exercises.groupList.createFirst';
  await page.getByRole('button', { name: await l(page, trigger) }).click();
  const editor = await exerciseEditor(page);
  await expect(editor).toBeVisible();
  await unfoldEditorDetails(page, editor);

  await editor.getByLabel(await lx(page, 'exercises.editor.nameLabel')).fill(spec.name);
  if (spec.topic) await editor.getByLabel(await l(page, 'exercises.editor.topicLabel')).fill(spec.topic);
  if (spec.grade) await editor.getByLabel(await lx(page, 'exercises.editor.gradeLabel')).fill(spec.grade);
  if (spec.subject) {
    await editor.getByLabel(await lx(page, 'exercises.editor.subjectLabel')).fill(spec.subject);
  }

  if (spec.mc) {
    await editor.getByRole('button', { name: await l(page, 'exercises.editor.mcButton') }).click();
    // The question text is the only inline editor; the assembled LaTeX opens in its own dialog.
    await setCodeMirror(page, editor, spec.mc.question, 0);

    // The structured editor starts with a default option set; make it match.
    const optionInputs = editor.getByPlaceholder(
      await l(page, 'exercises.editor.mcOptionPlaceholder', { number: '' }),
    );
    const add = editor.getByRole('button', { name: await l(page, 'exercises.editor.mcAddOptionButton') });
    while ((await optionInputs.count()) < spec.mc.options.length) await add.click(); // NOSONAR: UI steps run in order in one browser
    const correctBoxes = editor.getByRole('checkbox', {
      name: await l(page, 'exercises.editor.mcOptionCorrectTitle'),
    });
    for (const [i, option] of spec.mc.options.entries()) {
      await fillMcOption(optionInputs.nth(i), correctBoxes.nth(i), option); // NOSONAR: UI steps run in order in one browser
    }
  } else {
    await setCodeMirror(page, editor, spec.latex ?? exerciseBody(`Body of ${spec.name}`), 0);
  }

  await editor.getByRole('button', { name: await l(page, 'exercises.editor.saveButton') }).click();
  await expect(editor).toBeHidden();
  await expect(exerciseGroupHeading(page, spec.name)).toBeVisible();
}

/** Open the library, then {@link createExercise}. */
export async function createExerciseInLibrary(page: Page, spec: ExerciseSpec): Promise<void> {
  if (new URL(page.url()).pathname !== '/exercises') await gotoExerciseLibrary(page);
  await createExercise(page, spec);
}

/** The heading of one exercise group row in the library list. */
export function exerciseGroupHeading(page: Page, name: string): Locator {
  return page.getByRole('heading', { name: literal(name), level: 3 });
}

/** Type into the exercise-library search. Below the `lg` breakpoint the filters live in a drawer behind a "Show filters" button; this opens and closes it as needed so callers do not care about the layout. */
export async function searchExerciseLibrary(page: Page, query: string): Promise<void> {
  const locale = await currentLocale(page);
  // The input's accessible name is the generic "Search" aria-label, so match the placeholder.
  const placeholder = label('exercises.filterSidebar.searchPlaceholder', undefined, locale);
  const search = page.getByPlaceholder(placeholder);
  if (await search.isVisible()) {
    await search.fill(query);
    return;
  }
  await page.getByRole('button', { name: label('exercises.page.showFilters', undefined, locale) }).click();
  const drawer = page.getByRole('dialog', { name: label('exercises.page.filtersTitle', undefined, locale) });
  await expect(drawer).toBeVisible();
  await drawer.getByPlaceholder(placeholder).fill(query);
  await page.keyboard.press('Escape');
  await expect(drawer).toBeHidden();
}

/** Expand an exercise group so its actions are reachable. */
export async function expandExerciseGroup(page: Page, name: string): Promise<void> {
  const collapsed = page.getByRole('button', { name: literal(name), expanded: false });
  if ((await collapsed.count()) > 0) {
    // Click the title, not the middle of the header: on narrower layouts the header's centre is occupied by its own "edit group" icon button.
    await exerciseGroupHeading(page, name).click();
  }
  await expect(page.getByRole('button', { name: literal(name), expanded: true })).toBeVisible();
}

/** The "edit group metadata" icon button of one exercise group. The group header is itself a button whose text contains that label, hence the exact name and the scoping to the group's own header. */
export async function groupEditButton(page: Page, groupName: string): Promise<Locator> {
  const locale = await currentLocale(page);
  const edit = page.getByRole('button', { name: labelExact('exercises.groupList.editGroupAriaLabel', undefined, locale) });
  // The edit button sits beside the heading's toggle; the innermost container holding both is the card header.
  const header = page
    .locator('div')
    .filter({ has: page.getByRole('heading', { name: literal(groupName) }) })
    .filter({ has: edit })
    .last();
  return header.getByRole('button', { name: labelExact('exercises.groupList.editGroupAriaLabel', undefined, locale) });
}

/* -------------------------------------------------------------------------- */
/* Exams                                                                       */
/* -------------------------------------------------------------------------- */

export interface ExamSpec {
  title: string;
  /** Names of free-text exercises (library) to add. */
  exercises: string[];
  /** MC groups to build from MC questions, by exercise name. */
  mcGroups?: { title?: string; members: string[] }[];
  /** `\Lehrernachname`; the field is required by the form. */
  teacher?: string;
}

/** Narrow a library picker (exam creation / exam library modal) to one exercise. */
async function filterPicker(page: Page, scope: Locator, query: string): Promise<void> {
  await scope
    .getByRole('textbox', { name: await l(page, 'exercises.libraryPicker.searchPlaceholder') })
    .fill(query);
}

/** Tick the single exercise the picker is currently narrowed to. `checkboxKey` is the catalog key of the checkbox tooltip (add vs. stage). */
async function tickOnlyMatch(page: Page, scope: Locator, checkboxKey: string): Promise<void> {
  const box = scope.getByRole('checkbox', { name: await l(page, checkboxKey) });
  await expect(box).toHaveCount(1);
  await box.check();
}

/** The exam title is generated until changed (issue #212): opens it with its pen and returns the input. */
export async function openTitleEditor(page: Page, scope: Page | Locator = page): Promise<Locator> {
  await scope.getByRole('button', { name: await l(page, 'exam.metadataEditor.titleEdit') }).click();
  return scope.getByLabel(await l(page, 'exam.metadataEditor.examTitle'));
}

/** Fill one option row of the structured MC editor and set its correct tick. */
async function fillMcOption(input: Locator, box: Locator, option: McOption): Promise<void> {
  await input.fill(option.text);
  if ((await box.isChecked()) !== Boolean(option.correct)) await box.click();
}

/** Tick one exercise in the exam library picker. */
async function addExerciseToExam(page: Page, library: Locator, name: string): Promise<void> {
  await filterPicker(page, library, name);
  await tickOnlyMatch(page, library, 'exercises.libraryPicker.checkboxAddToExam');
}

/** Stage one MC group in the exam library dialog. */
async function addMcGroupToExam(page: Page, library: Locator, group: NonNullable<ExamSpec['mcGroups']>[number]): Promise<void> {
  await library.getByRole('button', { name: await l(page, 'exam.libraryModal.mcTab') }).click();
  for (const member of group.members) {
    await filterPicker(page, library, member); // NOSONAR: UI steps run in order in one browser
    await tickOnlyMatch(page, library, 'exercises.libraryPicker.checkboxAddMcStaging'); // NOSONAR: UI steps run in order in one browser
  }
  if (group.title) {
    await library.getByLabel(await l(page, 'exam.mcStagingPanel.titleLabel')).fill(group.title);
  }
  await library
    .getByRole('button', {
      name: await l(page, 'exam.mcStagingPanel.addButton', { count: group.members.length }),
    })
    .click();
  await filterPicker(page, library, '');
}

/** Create an exam: "New exam" asks for the header data, then the exam page opens with the library, where the exercises and optional MC groups are picked (M1). Exercises must already exist. */
export async function createExam(page: Page, spec: ExamSpec): Promise<void> {
  await page.getByRole('link', { name: await l(page, 'dashboard.header.createButton') }).click();
  await page.waitForURL((url) => url.pathname === '/exam/new');

  const title = await openTitleEditor(page);
  await title.fill(spec.title);
  await title.press('Enter');
  await page.getByLabel(await l(page, 'exam.metadataEditor.lehrernachname')).fill(spec.teacher ?? 'Tester');
  await page.getByRole('button', { name: await l(page, 'exam.metadataEditor.createButton') }).click();
  // A new exam opens on its Exam step with the library (issue #212).
  await page.waitForURL((url) => /^\/exam\/[^/]+\/content$/.test(url.pathname));

  const library = page.getByRole('dialog', { name: await l(page, 'exam.libraryModal.header') });
  await expect(library).toBeVisible();
  for (const name of spec.exercises) {
    await addExerciseToExam(page, library, name); // NOSONAR: UI steps run in order in one browser
  }
  if (spec.exercises.length > 0) await filterPicker(page, library, '');

  for (const group of spec.mcGroups ?? []) {
    await addMcGroupToExam(page, library, group); // NOSONAR: UI steps run in order in one browser
  }

  await library.getByRole('button', { name: await l(page, 'exam.libraryModal.applyButton') }).click();
  await expect(library).toBeHidden();
  await expect(examTitleHeading(page, spec.title)).toBeVisible();
}

/** The exam title heading shown above the exam tab strip. */
export function examTitleHeading(page: Page, title: string): Locator {
  return page.getByRole('heading', { name: literal(title) });
}

/** The exam id from the current `/exam/<id>...` URL. */
export function currentExamId(page: Page): string {
  const id = /\/exam\/([^/?#]+)/.exec(new URL(page.url()).pathname)?.[1];
  if (!id || id === 'new') throw new Error(`not on an exam page: ${page.url()}`);
  return id;
}

/** Open an exam from the dashboard by its title. */
export async function openExamFromDashboard(page: Page, title: string): Promise<void> {
  // The exam row is a collapsible: expand it first, then open the exam from its body (the "Open Exam" link).
  await page.getByRole('button', { name: literal(title) }).click();
  await page.getByRole('link', { name: await l(page, 'dashboard.examList.openExam') }).click();
  await page.waitForURL((url) => /^\/exam\/[^/]+\/?$/.test(url.pathname));
  await expect(examTitleHeading(page, title)).toBeVisible();
}

/** Short alias so specs can build locale-specific regexes without importing i18n. */
export async function t(page: Page, key: string, vars?: Record<string, string | number>): Promise<RegExp> {
  return l(page, key, vars);
}

export type { Locale } from './i18n';

/** The exercise editor's preview as the exact PDF (EmbedPDF) instead of drawn pages (issue #352), for specs about EmbedPDF's own behaviour. */
export async function showExactPdf(page: Page, editor: Locator): Promise<void> {
  await editor.getByRole('radio', { name: await t(page, 'exercises.editor.previewExact') }).click();
  await expect(editor.locator('.embed-pdf-viewer embedpdf-container').first()).toBeVisible({ timeout: 60_000 });
  await expect(editor.getByRole('img', { name: await t(page, 'common.pdfPage') }).first()).toBeVisible({ timeout: 60_000 });
}
