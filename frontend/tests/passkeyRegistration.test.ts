// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { EnvelopeSet } from '../src/lib/crypto/keyEnvelope';

/** A passkey gets a copy of the data key only from a session that is still open with the current key after every prompt. */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 'teacher@example.test';
const CREDENTIAL = 'aWQ=';
const PRF = new Uint8Array(32).fill(7);

let stored: EnvelopeSet;
let saved: EnvelopeSet | null;
/** What happens while a prompt is open, and whether the provider answers PRF at creation. */
const prompt = { register: async () => {}, authenticate: async () => {}, prfAtCreation: true };

const registrationOptions = vi.fn(async () => ({ handle: 'h', challenge_b64: 'c' }));
const verifyRegistration = vi.fn(async () => ({ credential_id_b64: CREDENTIAL }));
vi.mock('../src/lib/api/webauthn', () => ({ registrationOptions, verifyRegistration, loginOptions: async () => ({}) }));
vi.mock('../src/lib/webauthn/client', () => ({
  register: async () => {
    await prompt.register();
    return { credentialJson: '{}', supportsPrf: true, prfOutput: prompt.prfAtCreation ? PRF : null };
  },
  authenticate: async () => {
    await prompt.authenticate();
    return { prfOutput: PRF };
  },
  assertedCredentialId: () => CREDENTIAL,
}));
vi.mock('../src/lib/api/keyEnvelopes', () => ({
  fetchEnvelopes: async () => stored,
  saveEnvelopes: async (set: EnvelopeSet) => {
    saved = set;
  },
}));

import type { ConfirmFactor } from '../src/lib/services/keyEnvelopeService';

const { addPasskey } = await import('../src/lib/services/passkeyRegistration');
const { ConfirmationCancelledError, currentKeyId, enablePasskeyUnlock, materializeSession, openWithPasskey, OtherDataKeyError, SessionLockedError, vaultFromSession } = await import(
  '../src/lib/services/keyEnvelopeService'
);
const { generateDek, generateKeyId } = await import('../src/lib/crypto/keyEnvelope');
const { keyCopyFailureText } = await import('../src/lib/auth/signInErrors');
const { sessionStore } = await import('../src/lib/stores/session');

/** The teacher confirms with another factor at once. */
const confirm: ConfirmFactor = (send) => send();

async function openSession(dek: Uint8Array, keyId: Uint8Array) {
  const keys = await materializeSession({ dek, fallback: null, legacy: null, keyId }, EMAIL);
  await sessionStore.unlock({ ...keys, masterKeyRaw: dek, sessionNonce: new Uint8Array(16), email: EMAIL, teacherId: TEACHER_ID });
}
const lock = async () => sessionStore.lock();
const openAnotherKey = () => openSession(generateDek(), generateKeyId());

let dek: Uint8Array;
beforeEach(async () => {
  vi.restoreAllMocks();
  vi.clearAllMocks();
  localStorage.clear();
  sessionStorage.clear();
  Object.assign(prompt, { register: async () => {}, authenticate: async () => {}, prfAtCreation: true });
  dek = generateDek();
  stored = { keyId: generateKeyId(), envelopes: [] };
  saved = null;
  await openSession(dek, stored.keyId);
});

it.each([true, false])('adds the passkey and its key copy (secret at creation: %s)', async (prfAtCreation) => {
  prompt.prfAtCreation = prfAtCreation;
  expect((await addPasskey(TEACHER_ID, null, confirm)).wrap).toBe('opensData');
  stored = saved!;
  expect((await openWithPasskey(TEACHER_ID, CREDENTIAL, PRF)).dek).toEqual(dek);
});

it('registers nothing when the tab holds another data key', async () => {
  await openAnotherKey();
  await expect(addPasskey(TEACHER_ID, null, confirm)).rejects.toBeInstanceOf(OtherDataKeyError);
  expect(registrationOptions).not.toHaveBeenCalled();
});

it.each([
  ['locked', lock, SessionLockedError],
  ['opened with another key', openAnotherKey, OtherDataKeyError],
])('registers nothing when the session is %s during the prompt', async (_what, during, error) => {
  prompt.register = during;
  const err = await addPasskey(TEACHER_ID, null, confirm).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(error);
  expect(keyCopyFailureText(err)).toBeTruthy();
  expect(verifyRegistration).not.toHaveBeenCalled();
  expect(saved).toBeNull();
});

it.each([
  ['locked', lock],
  ['opened with another key', openAnotherKey],
])('stores no key copy when the session is %s during the second prompt', async (_what, during) => {
  Object.assign(prompt, { prfAtCreation: false, authenticate: during });
  expect((await addPasskey(TEACHER_ID, null, confirm)).wrap).toBe('pending');
  expect(saved).toBeNull();
});

it('enables data access only while the session stays open', async () => {
  await enablePasskeyUnlock(TEACHER_ID, CREDENTIAL);
  expect(saved).not.toBeNull();
  saved = null;
  prompt.authenticate = lock;
  await expect(enablePasskeyUnlock(TEACHER_ID, CREDENTIAL)).rejects.toBeInstanceOf(SessionLockedError);
  expect(saved).toBeNull();
});

it('keeps a vault read earlier intact when the session is locked', () => {
  const vault = vaultFromSession()!;
  sessionStore.lock();
  expect(vault.dek).toEqual(dek);
  expect(vaultFromSession()).toBeNull();
});

it('knows its key in a browser that refuses to store anything', async () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('full', 'QuotaExceededError');
  });
  sessionStorage.clear();
  await openSession(dek, stored.keyId);
  expect(currentKeyId()).toEqual(stored.keyId);
  expect((await addPasskey(TEACHER_ID, null, confirm)).wrap).toBe('opensData');
});

it('creates nothing when the other factor is not confirmed', async () => {
  const register = vi.fn(async () => {});
  prompt.register = register;
  const cancelled = new ConfirmationCancelledError();
  await expect(addPasskey(TEACHER_ID, null, () => Promise.reject(cancelled))).rejects.toBe(cancelled);
  expect(register).not.toHaveBeenCalled();
  expect(saved).toBeNull();
});

describe('after a prompt the browser refused', () => {
  const asks = vi.fn();
  const confirming: ConfirmFactor = (send) => {
    asks();
    return send();
  };
  const refuse = async () => {
    prompt.register = () => Promise.reject(new DOMException('no', 'NotAllowedError'));
    await expect(addPasskey(TEACHER_ID, null, confirming)).rejects.toThrow('no');
    prompt.register = async () => {};
  };

  it('uses the confirmation for the next click, and only for one passkey', async () => {
    await refuse();
    await refuse();
    expect((await addPasskey(TEACHER_ID, null, confirming)).wrap).toBe('opensData');
    expect(asks).toHaveBeenCalledTimes(1);
    await addPasskey(TEACHER_ID, null, confirming);
    expect(asks).toHaveBeenCalledTimes(2);
  });

  it('asks again in another session', async () => {
    await refuse();
    sessionStore.lock();
    await openSession(dek, stored.keyId);
    await addPasskey(TEACHER_ID, null, confirming);
    expect(asks).toHaveBeenCalledTimes(2);
  });

  it('asks again once the request is too old', async () => {
    await refuse();
    vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 241_000);
    await addPasskey(TEACHER_ID, null, confirming);
    expect(asks).toHaveBeenCalledTimes(2);
  });
});
