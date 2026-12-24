// @vitest-environment jsdom
/** The question about a version saved elsewhere says what "keep mine" really keeps: on a graded sheet only what was changed here. */
import { cleanup, render, screen } from '@testing-library/svelte';
import { afterEach, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';

vi.mock('$app/navigation', () => ({ onNavigate: vi.fn() }));
vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/') } }));
const { default: AppDialogHost } = await import('../../src/lib/components/common/AppDialogHost.svelte');
const { dismissAllDialogs } = await import('../../src/lib/stores/appDialogs');
const { resolveSaveConflict } = await import('../../src/lib/utils/saveConflict');

afterEach(() => {
  dismissAllDialogs();
  cleanup();
});

it.each([
  ['ERR_SCORES_CHANGED', 'common.saveConflict.sheetMessage'],
  ['ERR_SEALED_ROW_STALE', 'common.saveConflict.message'],
] as const)('%s', async (code, text) => {
  const answered = resolveSaveConflict(Object.assign(new Error('changed'), { status: 412, code }), { keepMine: vi.fn(), takeTheirs: vi.fn() });
  render(AppDialogHost);
  expect((await screen.findByRole('alertdialog')).textContent).toContain(translate(text));
  dismissAllDialogs();
  expect(await answered).toBe(false);
});
