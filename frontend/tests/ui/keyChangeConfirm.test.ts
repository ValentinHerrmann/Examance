// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, waitFor } from '@testing-library/svelte';
import { setArgon2Available } from '../mocks/argon2Mock';
import { ApiError } from '../../src/lib/api/client';
import type { MfaStatus } from '../../src/lib/api/mfa';
import { generateDek, generateKeyId, type EnvelopeSet } from '../../src/lib/crypto/keyEnvelope';
import { translate } from '../../src/lib/i18n';

setArgon2Available(true);
const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 't@example.org';

/** Holds one key-copy set and wants the second factor before it changes; `beforeAnswer` runs once the set is stored. */
const server = { set: null as EnvelopeSet | null, saves: 0, beforeAnswer: async () => {} };
vi.mock('../../src/lib/api/keyEnvelopes', () => ({
  ENVELOPE_EXISTS_CODE: 'ERR_KEY_ENVELOPE_EXISTS',
  fetchEnvelopes: async () => server.set,
  fetchKeyState: async () => ({ set: server.set, freshAccount: false }),
  saveEnvelopes: async (set: EnvelopeSet, { confirmation }: { confirmation?: unknown } = {}) => {
    if (!confirmation) throw new ApiError(403, 'ERR_CONFIRMATION_REQUIRED', 'confirm');
    server.set = set;
    server.saves++;
    await server.beforeAnswer();
  },
}));
vi.mock('../../src/lib/api/mfa', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  fetchMfaStatus: async () => ({ enrolled: ['password', 'passkey'] }),
}));
const passkeyConfirmation = vi.fn();
vi.mock('../../src/lib/services/secondFactor', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  passkeyConfirmation: () => passkeyConfirmation(),
}));
vi.mock('$app/navigation', () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));

const { default: RecoveryFactorCard } = await import('../../src/lib/components/security/RecoveryFactorCard.svelte');
const { default: RecoveryStep } = await import('../../src/lib/components/unlock/RecoveryStep.svelte');
const { materializeSession } = await import('../../src/lib/services/keyEnvelopeService');
const { sessionStore } = await import('../../src/lib/stores/session');

const status = { has_recovery_code: true, recovery_created_at: null } as MfaStatus;
const proof = { factor: 'passkey', handle: 'h', challenge_b64: 'c', credential_json: '{}' };
const NEW_CODE = /^[A-Z0-9]{5}(-[A-Z0-9]{5}){7}$/;

const onOpened = vi.fn(async () => {});
const flows = {
  'new recovery code': async () => {
    const view = render(RecoveryFactorCard, { status, teacherId: TEACHER_ID, onChanged: vi.fn() });
    await fireEvent.click(view.getByText(translate('security.recovery.regenerate')));
    return { ...view, shown: () => view.queryByText(NEW_CODE) !== null };
  },
  'start fresh': async () => {
    const view = render(RecoveryStep, { teacherId: TEACHER_ID, password: 'a-new-password-12', canUsePasskeys: true, confirmEnvelopeChange: async () => true, onOpened });
    await fireEvent.click(view.getByText(translate('security.unlock.skip')));
    await fireEvent.click(view.getByText(translate('security.unlock.startFreshConfirm')));
    // The code travels with the opened vault; the sign-in page shows it.
    return { ...view, shown: () => onOpened.mock.calls.some(([vault]: unknown[]) => NEW_CODE.test((vault as { newRecoveryCode: string }).newRecoveryCode)) };
  },
};
type Flow = keyof typeof flows;

beforeEach(async () => {
  localStorage.clear();
  const dek = generateDek();
  const keyId = generateKeyId();
  server.set = { keyId, envelopes: [] };
  server.saves = 0;
  server.beforeAnswer = async () => {};
  const keys = await materializeSession({ dek, fallback: null, legacy: null, keyId }, EMAIL);
  await sessionStore.unlock({ ...keys, masterKeyRaw: dek, sessionNonce: new Uint8Array(16), email: EMAIL, teacherId: TEACHER_ID });
});
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe.each(Object.keys(flows) as Flow[])('%s', (flow) => {
  async function askedForFactor() {
    const view = await flows[flow]();
    const title = translate('security.confirm.title');
    await waitFor(() => view.getByRole('dialog', { name: title }), { timeout: 5000 });
    return { ...view, asking: () => view.queryByRole('dialog', { name: title }) !== null };
  }

  it('changes nothing when closed during the passkey prompt', async () => {
    let answer!: (c: unknown) => void;
    passkeyConfirmation.mockReturnValue(new Promise((resolve) => (answer = resolve)));
    const before = server.set;
    const view = await askedForFactor();
    await fireEvent.click(view.getByText('Passkey'));
    await fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(view.asking()).toBe(false));
    answer(proof);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(server.set).toBe(before);
    expect(view.shown()).toBe(false);
  });

  it('shows the stored code when closing is tried while saving', async () => {
    let finish!: () => void;
    server.beforeAnswer = () => new Promise((resolve) => (finish = resolve));
    passkeyConfirmation.mockResolvedValue(proof);
    const view = await askedForFactor();
    await fireEvent.click(view.getByText('Passkey'));
    await waitFor(() => expect(server.saves).toBe(1));
    await fireEvent.keyDown(document, { key: 'Escape' });
    expect(view.asking()).toBe(true);
    finish();
    await waitFor(() => expect(view.shown()).toBe(true));
  });

  it('shows the stored code when the answer to the save is lost', async () => {
    server.beforeAnswer = async () => {
      throw new ApiError(0, 'ERR_NETWORK', 'offline');
    };
    passkeyConfirmation.mockResolvedValue(proof);
    const view = await askedForFactor();
    await fireEvent.click(view.getByText('Passkey'));
    await waitFor(() => expect(view.shown()).toBe(true));
  });
});
