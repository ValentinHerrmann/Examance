// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/svelte';
import { tick } from 'svelte';
import { ApiError } from '../../src/lib/api/client';
import type { FactorKind } from '../../src/lib/api/mfa';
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

const { default: FactorConfirmDialog } = await import('../../src/lib/components/security/FactorConfirmDialog.svelte');

const settle = async () => {
  for (let i = 0; i < 8; i++) await tick();
};
const proof = { factor: 'passkey', handle: 'h', challenge_b64: 'c', credential_json: '{}' };

async function ask(factors: FactorKind[], send: (c: unknown) => Promise<void>) {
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
    const send = vi.fn(async () => {}).mockRejectedValueOnce(new ApiError(401, 'ERR_PASSKEY_FAILED', 'no'));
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

  it('sends nothing when closed', async () => {
    const send = vi.fn(async () => {});
    const view = await ask(['totp'], send);
    await fireEvent.keyDown(document, { key: 'Escape' });
    await settle();
    expect(await view.outcome).toBeInstanceOf(ConfirmationCancelledError);
    expect(send).not.toHaveBeenCalled();
  });
});
