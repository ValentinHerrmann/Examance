// @vitest-environment jsdom
/** The question about a waiting change opens after the sign-in page is left and outlives page changes; a lock closes it unanswered. */
import { cleanup, render, screen, waitFor } from '@testing-library/svelte';
import type { Writable } from 'svelte/store';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';

const nav = vi.hoisted(() => ({ leave: () => {}, page: { url: new URL('http://localhost/') } }));
vi.mock('$app/navigation', () => ({ onNavigate: (fn: () => void) => (nav.leave = fn) }));
vi.mock('$app/state', () => ({ page: nav.page }));
vi.mock('../../src/lib/stores/session', async (original) => {
  const { writable } = await import('svelte/store');
  return { ...(await original<object>()), isUnlocked: writable(true) };
});
const { isUnlocked } = (await import('../../src/lib/stores/session')) as unknown as { isUnlocked: Writable<boolean> };
const { askConfirm, askSaveConflict, dismissAllDialogs } = await import('../../src/lib/stores/appDialogs');
const { default: AppDialogHost } = await import('../../src/lib/components/common/AppDialogHost.svelte');

beforeEach(() => {
  nav.page.url = new URL('http://localhost/');
  isUnlocked.set(true);
});
afterEach(() => {
  dismissAllDialogs();
  cleanup();
});

it('stays open when the page changes, other questions close', async () => {
  render(AppDialogHost);
  const removed = askConfirm('Delete?');
  void askSaveConflict({ staysOnNavigation: true });
  nav.leave();
  expect(await removed).toBe(false);
  expect(await screen.findByRole('alertdialog')).toBeTruthy();
});

it('closes unanswered on lock', async () => {
  render(AppDialogHost);
  const choice = askSaveConflict({ staysOnNavigation: true });
  await screen.findByRole('alertdialog');
  isUnlocked.set(false);
  expect(await choice).toBeNull();
  await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
});

it('is not shown on the sign-in page, where other questions still are', async () => {
  nav.page.url = new URL('http://localhost/unlock');
  render(AppDialogHost);
  void askSaveConflict({ staysOnNavigation: true });
  void askConfirm('Proceed?');
  expect(await screen.findByText('Proceed?')).toBeTruthy();
  expect(screen.queryByText(translate('common.saveConflict.title'))).toBeNull();
});
