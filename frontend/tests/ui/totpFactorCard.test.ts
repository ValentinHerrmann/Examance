// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { ApiError } from '../../src/lib/api/client';
import type { FactorConfirmation, MfaStatus } from '../../src/lib/api/mfa';
import { translate } from '../../src/lib/i18n';

const proof = { factor: 'passkey', handle: 'h', challenge_b64: 'c', credential_json: '{}' } as FactorConfirmation;
const CODES = ['AAAAA-BBBBB'];
let status: MfaStatus;

/** Answers as the server does: no change without a confirmation. */
const guarded = vi.fn(async (confirmation?: FactorConfirmation) => {
  if (!confirmation) throw new ApiError(403, 'ERR_CONFIRMATION_REQUIRED', 'confirm');
  return CODES;
});
const confirmTotpEnrollment = vi.fn((_code: string, confirmation?: FactorConfirmation) => guarded(confirmation));
vi.mock('../../src/lib/api/mfa', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMfaStatus: async () => status,
  startTotpEnrollment: async () => 'otpauth://totp/x?secret=ABC',
  regenerateBackupCodes: guarded,
  confirmTotpEnrollment,
}));
vi.mock('../../src/lib/services/secondFactor', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  passkeyConfirmation: async () => proof,
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));

const { default: TotpFactorCard } = await import('../../src/lib/components/security/TotpFactorCard.svelte');

const show = (enrolled: MfaStatus['enrolled']) => {
  status = { enrolled, remaining_backup_codes: 2 } as MfaStatus;
  return render(TotpFactorCard, { status, onChanged: vi.fn(), onRemoved: vi.fn() });
};

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

it('shows new backup codes after the confirmation', async () => {
  const view = show(['password', 'totp', 'passkey']);
  await fireEvent.click(view.getByText(translate('security.backupCodes.regenerate')));
  await fireEvent.click(await view.findByText('Passkey'));
  expect(await view.findByText(CODES[0]!)).toBeTruthy();
  expect(guarded).toHaveBeenLastCalledWith(proof);
});

it('changes nothing and reports no failure when the confirmation is closed', async () => {
  const view = show(['password', 'totp', 'passkey']);
  await fireEvent.click(view.getByText(translate('security.backupCodes.regenerate')));
  await view.findByText('Passkey');
  await fireEvent.keyDown(document, { key: 'Escape' });
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());
  expect(view.queryByRole('alert')).toBeNull();
  expect(guarded).toHaveBeenCalledTimes(1);
});

it('adds an authenticator with the passkey of the account, and the set-up can be left', async () => {
  const view = show(['passkey']);
  const add = () => fireEvent.click(view.getByText(translate('security.panel.addTotp')));
  await add();
  await fireEvent.click(await view.findByLabelText(translate('common.close')));
  await waitFor(() => expect(view.queryByRole('dialog')).toBeNull());

  await add();
  await fireEvent.input(await view.findByPlaceholderText('000000'), { target: { value: '123456' } });
  await fireEvent.click(view.getByText(translate('security.enroll.confirm')));
  await fireEvent.click(await view.findByText('Passkey'));
  expect(await view.findByText(CODES[0]!)).toBeTruthy();
  expect(confirmTotpEnrollment).toHaveBeenLastCalledWith('123456', proof);
});

it.each([
  [new ApiError(401, 'ERR_MFA_INVALID_CODE', 'x'), translate('security.enroll.invalid')],
  [new ApiError(429, 'ERR_RATE_LIMITED', 'Too many attempts'), 'Too many attempts'],
  [new Error('x'), translate('security.enroll.notSaved')],
])('names the reason when an authenticator is not added: %s', async (failure, text) => {
  const view = show(['passkey']);
  await fireEvent.click(view.getByText(translate('security.panel.addTotp')));
  expect(await view.findByText(translate('security.enroll.introExtra'))).toBeTruthy();
  confirmTotpEnrollment.mockRejectedValueOnce(failure);
  await fireEvent.input(await view.findByPlaceholderText('000000'), { target: { value: '123456' } });
  await fireEvent.click(view.getByText(translate('security.enroll.confirm')));
  expect(await view.findByText(text)).toBeTruthy();
});
