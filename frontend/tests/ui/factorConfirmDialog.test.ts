// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { ApiError } from '../../src/lib/api/client';
import type { FactorKind } from '../../src/lib/api/mfa';
import { translate } from '../../src/lib/i18n';
import { ConfirmationCancelledError } from '../../src/lib/services/keyEnvelopeService';

let enrolled: FactorKind[] = [];
vi.mock('../../src/lib/api/mfa', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMfaStatus: async () => ({ enrolled }),
}));
const passkeyConfirmation = vi.fn();
vi.mock('../../src/lib/services/secondFactor', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  passkeyConfirmation: () => passkeyConfirmation(),
}));

const leaving: ((nav: { to: null; cancel: () => void }) => void)[] = [];
vi.mock('$app/navigation', () => ({
  goto: vi.fn(),
  beforeNavigate: (guard: (nav: { to: null; cancel: () => void }) => void) => leaving.push(guard),
}));

const { default: FactorConfirmDialog } = await import('../../src/lib/components/security/FactorConfirmDialog.svelte');

const settle = async () => {
  for (let i = 0; i < 8; i++) await tick();
};
const proof = { factor: 'passkey', handle: 'h', challenge_b64: 'c', credential_json: '{}' };

const required = () => new ApiError(403, 'ERR_CONFIRMATION_REQUIRED', 'confirm');

/** `save` runs with the confirmed factor; the request without one is refused, as the server does. */
async function ask(factors: FactorKind[], save: (c: unknown) => Promise<void>) {
  const send = async (c?: unknown) => {
    if (c === undefined) throw required();
    await save(c);
  };
  enrolled = factors;
  const view = render(FactorConfirmDialog);
  const answered = view.component.confirm(send);
  const outcome = answered.then(() => 'sent', (err: unknown) => err);
  await settle();
  return { ...view, outcome };
}

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('FactorConfirmDialog', () => {
  it('sends the confirmed factor and closes', async () => {
    passkeyConfirmation.mockResolvedValue(proof);
    const send = vi.fn(async () => {});
    const view = await ask(['password', 'passkey'], send);
    expect(view.queryByText('Passwort')).toBeNull();
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    expect(await view.outcome).toBe('sent');
    expect(send).toHaveBeenCalledWith(proof);
    expect(view.queryByRole('dialog')).toBeNull();
  });

  it('stays open after a refused factor and lets the teacher try again', async () => {
    passkeyConfirmation.mockResolvedValue(proof);
    const send = vi.fn(async () => {}).mockRejectedValueOnce(new ApiError(403, 'ERR_PASSKEY_FAILED', 'no'));
    const view = await ask(['passkey'], send);
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    expect(view.getByRole('dialog')).toBeTruthy();
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    expect(await view.outcome).toBe('sent');
  });

  it('hands any other failure to the caller', async () => {
    passkeyConfirmation.mockResolvedValue(proof);
    const failure = new ApiError(409, 'ERR_KEY_ENVELOPE_EXISTS', 'other');
    const view = await ask(['passkey'], async () => {
      throw failure;
    });
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    expect(await view.outcome).toBe(failure);
    expect(view.queryByRole('dialog')).toBeNull();
  });

  it('hands back a refused first code of a new authenticator', async () => {
    passkeyConfirmation.mockResolvedValue(proof);
    const failure = new ApiError(401, 'ERR_MFA_INVALID_CODE', 'code');
    const view = await ask(['passkey'], () => Promise.reject(failure));
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    expect(await view.outcome).toBe(failure);
  });

  it.each([
    [['totp', 'password'] as FactorKind[], 'security.confirm.lostTotp'],
    [['passkey'] as FactorKind[], 'security.confirm.lostPasskey'],
  ] as const)('says what to do without the factor: %s', async (factors, text) => {
    const view = await ask([...factors], async () => {});
    expect(view.getByText(translate(text))).toBeTruthy();
  });

  it('sends nothing when closed', async () => {
    const send = vi.fn(async () => {});
    const view = await ask(['totp'], send);
    await fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(await view.outcome).toBeInstanceOf(ConfirmationCancelledError);
    expect(send).not.toHaveBeenCalled();
  });

  it('asks nothing when the server wants no factor, and passes on other failures', async () => {
    const view = render(FactorConfirmDialog);
    await view.component.confirm(async () => {});
    const failure = new ApiError(409, 'ERR_KEY_ENVELOPE_EXISTS', 'other');
    await expect(view.component.confirm(() => Promise.reject(failure))).rejects.toBe(failure);
    expect(view.queryByRole('dialog')).toBeNull();
  });

  it('sends nothing when closed during the passkey prompt', async () => {
    let answer!: (c: unknown) => void;
    passkeyConfirmation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const send = vi.fn(async () => {});
    const view = await ask(['passkey'], send);
    await fireEvent.click(view.getByText('Passkey'));
    await fireEvent.keyDown(document, { key: 'Escape' });
    answer(proof);
    await settle();
    expect(await view.outcome).toBeInstanceOf(ConfirmationCancelledError);
    expect(send).not.toHaveBeenCalled();
  });

  it('cannot be closed or left while saving, and reports the result', async () => {
    let saved!: () => void;
    passkeyConfirmation.mockResolvedValue(proof);
    const view = await ask(['passkey'], () => new Promise<void>((resolve) => (saved = resolve)));
    await fireEvent.click(view.getByText('Passkey'));
    await settle();
    await fireEvent.keyDown(document, { key: 'Escape' });
    const close = view.getByRole('button', { name: translate('common.close') }) as HTMLButtonElement;
    expect(close.disabled).toBe(true);
    await fireEvent.click(close);
    const cancel = vi.fn();
    leaving.at(-1)!({ to: null, cancel });
    expect(cancel).toHaveBeenCalled();
    expect(view.getByRole('dialog')).toBeTruthy();
    saved();
    await settle();
    expect(await view.outcome).toBe('sent');
    expect(view.queryByRole('dialog')).toBeNull();
  });
});
