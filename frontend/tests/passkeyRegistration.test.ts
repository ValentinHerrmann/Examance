import { beforeEach, expect, it, vi } from 'vitest';

/** A passkey is registered only by a tab that can also give it a copy of the current data key. */

const registrationOptions = vi.fn(async () => ({ handle: 'h', challenge_b64: 'c' }));
const assertCurrentDataKey = vi.fn(async () => {});
const addPasskeyWrap = vi.fn(async () => {});

vi.mock('../src/lib/api/webauthn', () => ({
  registrationOptions,
  loginOptions: async () => ({}),
  verifyRegistration: async () => ({ credential_id_b64: 'id' }),
}));
vi.mock('../src/lib/webauthn/client', () => ({
  register: async () => ({ credentialJson: '{}', supportsPrf: true, prfOutput: new Uint8Array(32) }),
  authenticate: async () => ({}),
}));
vi.mock('../src/lib/services/keyEnvelopeService', () => ({ vaultFromSession: () => ({}), assertCurrentDataKey, addPasskeyWrap }));

const { addPasskey } = await import('../src/lib/services/passkeyRegistration');

beforeEach(() => vi.clearAllMocks());

it('adds the passkey and its key copy', async () => {
  expect((await addPasskey('t1', null)).wrap).toBe('opensData');
  expect(addPasskeyWrap).toHaveBeenCalledOnce();
});

it('registers nothing when the tab holds another data key', async () => {
  assertCurrentDataKey.mockRejectedValueOnce(new Error('other key'));
  await expect(addPasskey('t1', null)).rejects.toThrow('other key');
  expect(registrationOptions).not.toHaveBeenCalled();
});
