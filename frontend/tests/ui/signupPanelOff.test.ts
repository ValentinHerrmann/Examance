// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/svelte';
import { translate } from '../../src/lib/i18n';

const closeSignup = vi.hoisted(() => vi.fn(async (..._args: unknown[]) => undefined));
vi.mock('../../src/lib/gradebook/teamSignupSync', () => ({ closeSignup, newSignupCodes: vi.fn(), openSignupLink: vi.fn(), updateSignupLink: vi.fn() }));

const { default: SignupPanel } = await import('../../src/lib/components/sheetUse/SignupPanel.svelte');

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

it('lets the teacher close an existing link, and nothing else, while sign-up is off', async () => {
  const onState = vi.fn();
  const use = { courseId: 'c', group: 'g' };
  const settings = { minSize: 2, maxSize: 4, askTopic: false, codesRequired: true, expiresAt: '2099-01-01T00:00:00Z' };
  render(SignupPanel, { open: true, canChange: false, use: () => use as never, linkState: { url: 'https://example.test/s', settings, free: 3, codesLeft: 1, expiresAt: settings.expiresAt }, onState, onClose: vi.fn() });
  expect(screen.getByText(translate('gradebook.signup.offLive'))).toBeTruthy();
  for (const key of ['save', 'open', 'printCodes', 'copy'] as const) expect(screen.queryByText(translate(`gradebook.signup.${key}`))).toBeNull();
  await fireEvent.click(screen.getByRole('button', { name: translate('gradebook.signup.close') }));
  const buttons = await screen.findAllByRole('button', { name: translate('gradebook.signup.close') });
  await fireEvent.click(buttons.at(-1)!);
  await vi.waitFor(() => expect(onState).toHaveBeenCalledWith(null));
  expect(closeSignup).toHaveBeenCalledWith(use);
});
