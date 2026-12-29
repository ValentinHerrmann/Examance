// @vitest-environment jsdom
/** The settings page shows one topic at a time: the address decides which, hidden cards keep their input, and what is not saved stays visible in the navigation. */
import 'fake-indexeddb/auto';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/svelte';
import { tick } from 'svelte';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { translate } from '../../src/lib/i18n';

vi.mock('$app/state', async () => import('./stubs/pageState.svelte'));
const goto = vi.fn(async (href: string) => open(href));
vi.mock('$app/navigation', () => ({ goto: (href: string) => goto(href), beforeNavigate: vi.fn(), afterNavigate: vi.fn(), onNavigate: vi.fn() }));
vi.mock('../../src/lib/api/client', async (orig) => ({
  ...(await orig<object>()),
  api: Object.fromEntries(['get', 'post', 'put', 'patch', 'delete'].map((verb) => [verb, async () => Promise.reject(new Error('offline'))])),
}));
vi.mock('../../src/lib/stores/session', async (orig) => {
  const { readable, writable } = await import('svelte/store');
  return { ...(await orig<object>()), awaitSessionReady: async () => {}, isUnlocked: readable(true), sessionStore: writable({ role: 'teacher', email: 'a@example.org', sessionKey: null }) };
});

const { page } = await import('./stubs/pageState.svelte');
const { capabilitiesStore } = await import('../../src/lib/stores/capabilities');
const { sessionStore } = await import('../../src/lib/stores/session');
const { default: SettingsPage } = await import('../../src/routes/settings/+page.svelte');

function open(anchor: string) {
  page.url = new URL(`http://localhost/settings${anchor}`);
}
const setRole = (role: string) => (sessionStore as unknown as { set: (v: object) => void }).set({ role, email: 'a@example.org', sessionKey: null });
const card = (id: string) => document.getElementById(id)!;
const shown = (id: string) => !!card(id) && !card(id).closest('[hidden]');
const title = () => screen.getByRole('heading', { level: 1 }).textContent;

beforeEach(() => {
  document.body.innerHTML = '';
  Element.prototype.scrollTo = vi.fn() as never;
  globalThis.fetch = vi.fn(async () => Promise.reject(new Error('offline'))) as never;
  setRole('teacher');
  capabilitiesStore.set({ accountId: 'a', storageMode: 'all-server', allowedStorageModes: ['all-server'], features: { exercise_sharing: true } });
  goto.mockClear();
});
afterEach(cleanup);

describe('settings page', () => {
  it('opens the card of an address and hides the other topics without unmounting them', async () => {
    open('#logo');
    render(SettingsPage);
    await tick();
    expect(title()).toContain(translate('settings.topics.printing'));
    expect(shown('logo')).toBe(true);
    expect(card('omr')).toBeTruthy();
    expect(shown('omr')).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(card('logo')));
    open('#topic-grading');
    await waitFor(() => expect(shown('omr')).toBe(true));
    expect(shown('logo')).toBe(false);
    expect(document.activeElement?.getAttribute('aria-label')).toBe(translate('settings.topics.grading'));
  });

  it('keeps an invalid entry and says in the navigation that it is not saved', async () => {
    open('#omr');
    render(SettingsPage);
    await tick();
    const input = [...card('omr').querySelectorAll<HTMLInputElement>('input[type="number"]')].find((el) => !el.disabled)!;
    await fireEvent.input(input, { target: { value: '9999' } });
    open('#topic-display');
    const message = translate('settings.unsavedIn', { topics: translate('settings.topics.grading') });
    await waitFor(() => expect(screen.getByText(message)).toBeTruthy(), { timeout: 3000 });
    expect(document.querySelector('nav a[href="#topic-grading"]')!.textContent).toContain(translate('settings.unsaved'));
    open('#topic-grading');
    await waitFor(() => expect(screen.queryByText(message)).toBeNull());
    expect(input.value).toBe('9999');
  });

  it('drops an unconfirmed "always share" when the topic is left', async () => {
    open('#share-default');
    render(SettingsPage);
    await tick();
    const always = () => card('share-default').querySelector<HTMLInputElement>('input[value="always"]')!;
    await fireEvent.click(always());
    await waitFor(() => expect(card('share-default').textContent).toContain(translate('settings.shareDefault.alwaysConfirm')));
    open('#topic-display');
    await waitFor(() => expect(card('share-default').textContent).not.toContain(translate('settings.shareDefault.alwaysConfirm')));
    expect(always().checked).toBe(false);
  });

  it('keeps a topic on screen while a dialog opened from it is open', async () => {
    open('#topic-signIn');
    render(SettingsPage);
    await tick();
    const section = document.querySelector(`section[aria-label="${translate('settings.topics.signIn')}"]`)!;
    const dialog = document.createElement('div');
    dialog.setAttribute('aria-modal', 'true');
    section.append(dialog);
    open('#topic-data');
    await waitFor(() => expect(shown('delete-account')).toBe(true));
    expect(section.hasAttribute('hidden')).toBe(false);
    dialog.remove();
    await waitFor(() => expect(section.hasAttribute('hidden')).toBe(true));
  });

  it('the select moves once and keeps the focus', async () => {
    open('');
    render(SettingsPage);
    await tick();
    const select = document.getElementById('settings-topic') as HTMLSelectElement;
    select.focus();
    await fireEvent.change(select, { target: { value: 'data' } });
    await waitFor(() => expect(shown('delete-account')).toBe(true));
    expect(goto).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(select);
  });

  it('shows an admin only the topics that apply', async () => {
    setRole('admin');
    open('#omr');
    render(SettingsPage);
    await tick();
    expect([...document.querySelectorAll('#settings-topic option')].map((o) => (o as HTMLOptionElement).value)).toEqual(['display', 'signIn', 'data']);
    expect(shown('pen-input')).toBe(true);
    for (const id of ['omr', 'gdpr', 'hygiene', 'agents']) expect(card(id)).toBeNull();
  });
});
