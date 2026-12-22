// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { failNextArgon2, setArgon2Available } from './mocks/argon2Mock';

// These exercise wrapping, which now refuses to run without Argon2 rather than silently substituting PBKDF2 and writing a wrap labelled with a KDF that did not make it.
setArgon2Available(true);
import {
  buildBundle,
  derivePrfKek,
  generateDek,
  generateKeyId,
  randomBytes,
  wrapBundle,
  type EnvelopeSet,
  type KeyEnvelope,
} from '../src/lib/crypto/keyEnvelope';
import type { saveEnvelopes as SaveEnvelopes } from '../src/lib/api/keyEnvelopes';
import type { ConfirmKeyChange, OpenedVault } from '../src/lib/services/keyEnvelopeService';
import { Argon2UnavailableError } from '../src/lib/crypto/argon2Core';

/** Guards silent key-material loss: `saveEnvelopes` replaces the whole set and the builder only emits wraps it was given a secret for, so rebuilding to change *one* factor drops the others (e.g. passkeys still sign in but no longer open the vault). */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';

let stored: EnvelopeSet | null = null;
let saved: EnvelopeSet | null = null;
let savedWith: SaveOptions = {};

type SaveOptions = NonNullable<Parameters<typeof SaveEnvelopes>[1]>;
const confirmation = { factor: 'totp', code: '123456' } as const;
/** The teacher confirms with the second factor at once. */
const confirm: ConfirmKeyChange = (send) => send(confirmation);

vi.mock('../src/lib/api/keyEnvelopes', () => ({
  fetchEnvelopes: async () => stored,
  fetchKeyState: async () => ({ set: stored, freshAccount: true }),
  saveEnvelopes: async (set: EnvelopeSet, options: SaveOptions = {}) => {
    saved = set;
    savedWith = options;
  },
  envelopeSetToDto: (set: EnvelopeSet) => set,
}));

const {
  addPasskeyWrap,
  ConfirmationCancelledError,
  buildResetEnvelopeSet,
  EnvelopeChangedError,
  materializeSession,
  SessionLockedError,
  OtherDataKeyError,
  openAcceptingChange,
  openWithPasskey,
  openWithPassword,
  openWithRecoveryCode,
  regenerateRecoveryCode,
  rewrapForChangedPassword,
  rewrapForNewPassword,
  sameCredential,
} = await import('../src/lib/services/keyEnvelopeService');
const { sessionStore } = await import('../src/lib/stores/session');
const { keyCopyFailureText } = await import('../src/lib/auth/signInErrors');

/** A new recovery code from settings: the session is open with this vault. */
async function renewCode(vault: OpenedVault, answer: ConfirmKeyChange = confirm): Promise<string> {
  const keys = await materializeSession(vault, 't@example.org');
  await sessionStore.unlock({ ...keys, masterKeyRaw: vault.dek, sessionNonce: new Uint8Array(16), email: 't@example.org', teacherId: TEACHER_ID });
  return regenerateRecoveryCode(TEACHER_ID, vault, answer);
}

async function passkeyEnvelope(
  dek: Uint8Array,
  keyId: Uint8Array,
  prf: Uint8Array = randomBytes(32),
): Promise<KeyEnvelope> {
  const salt = randomBytes(16);
  const kek = await derivePrfKek(prf, salt);
  const wrapped = await wrapBundle(kek, buildBundle(dek, null, null), TEACHER_ID, 'passkey', keyId);
  return {
    kind: 'passkey',
    credentialIdB64: 'Y3JlZC1vbmU=',
    kdf: 'hkdf',
    kdfSalt: salt,
    kdfParams: {},
    ...wrapped,
  };
}

describe('replacing one wrap', () => {
  const dek = generateDek();
  const keyId = generateKeyId();
  const vault = { dek, fallback: null, legacy: null, keyId };

  beforeEach(async () => {
    saved = null;
    stored = {
      keyId,
      envelopes: [await passkeyEnvelope(dek, keyId)],
    };
  });

  it('keeps the passkey wraps when a new recovery code is issued', async () => {
    await renewCode(vault);

    expect(saved).not.toBeNull();
    const kinds = saved!.envelopes.map((e) => e.kind).sort();
    expect(kinds).toEqual(['passkey', 'recovery']);
    expect(savedWith.confirmation).toEqual(confirmation);
  });

  it('stores nothing when the second factor is not confirmed', async () => {
    const cancel: ConfirmKeyChange = async () => {
      throw new ConfirmationCancelledError();
    };
    await expect(renewCode(vault, cancel)).rejects.toBeInstanceOf(ConfirmationCancelledError);
    await expect(rewrapForNewPassword(TEACHER_ID, vault, 'new password', cancel)).rejects.toBeInstanceOf(ConfirmationCancelledError);
    expect(saved).toBeNull();
  });

  it('stores nothing when the session was locked while the second factor was asked', async () => {
    const lockFirst: ConfirmKeyChange = async (send) => {
      sessionStore.lock();
      await send(confirmation);
    };
    await expect(renewCode(vault, lockFirst)).rejects.toBeInstanceOf(SessionLockedError);
    expect(saved).toBeNull();
  });

  it('keeps the passkey wraps when the password changes', async () => {
    // A recovery wrap this browser cannot rebuild — the code's plaintext is gone — has to survive a password change untouched.
    stored!.envelopes.push({
      ...(await passkeyEnvelope(dek, keyId)),
      kind: 'recovery',
      credentialIdB64: null,
    });

    const set = await rewrapForChangedPassword(TEACHER_ID, vault, 'a-new-password-12');

    const kinds = set.envelopes.map((e) => e.kind).sort();
    expect(kinds).toEqual(['passkey', 'password', 'recovery']);
    // Built, not saved: the change-password request writes it alongside the password so the two cannot end up disagreeing.
    expect(saved).toBeNull();
  });

  it('replaces rather than duplicates the wrap it rebuilds', async () => {
    await renewCode(vault);
    stored = saved;
    await renewCode(vault);

    const recovery = saved!.envelopes.filter((e) => e.kind === 'recovery');
    expect(recovery).toHaveLength(1);
  });
});

/** Issue #180: every open path refuses an unseen envelope set until the teacher confirms the change, and pins only a set that actually opened. */
describe('envelope fingerprint pin', () => {
  const PIN_KEY = 'bg_envelope_fp:' + TEACHER_ID;
  const CRED = 'Y3JlZC1vbmU=';
  const dek = generateDek();
  const keyId = generateKeyId();
  const prf = randomBytes(32);

  async function freshSet(): Promise<EnvelopeSet> {
    return { keyId, envelopes: [await passkeyEnvelope(dek, keyId, prf)] };
  }
  const openPasskey = () => openWithPasskey(TEACHER_ID, CRED, prf);

  beforeEach(async () => {
    localStorage.clear();
    stored = await freshSet();
  });

  it('pins the set on the first successful open and refuses a changed one', async () => {
    await openPasskey();
    expect(localStorage.getItem(PIN_KEY)).not.toBeNull();

    stored = await freshSet();
    await expect(openPasskey()).rejects.toBeInstanceOf(EnvelopeChangedError);
  });

  it('refuses a changed set on the recovery path before unwrapping', async () => {
    await openPasskey();
    stored = await freshSet();
    stored.envelopes.push({ ...stored.envelopes[0], kind: 'recovery', credentialIdB64: null });

    const err = await openWithRecoveryCode(TEACHER_ID, 'ABCD-EFGH').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EnvelopeChangedError);
    expect((err as InstanceType<typeof EnvelopeChangedError>).teacherId).toBe(TEACHER_ID);
  });

  it('refuses an empty server set once a set is pinned, before creating one (issue #289)', async () => {
    await openPasskey();
    stored = null;
    saved = null;

    const err = await openWithPassword(TEACHER_ID, 'teacher@example.test', 'pw', { allowCreate: true }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(EnvelopeChangedError);
    expect(saved).toBeNull();
  });

  it('raises the alarm for a vanished pinned set on the passkey and recovery paths too', async () => {
    await openPasskey();
    stored = null;
    await expect(openPasskey()).rejects.toBeInstanceOf(EnvelopeChangedError);
    await expect(openWithRecoveryCode(TEACHER_ID, 'ABCD-EFGH')).rejects.toBeInstanceOf(EnvelopeChangedError);
  });

  it('stores nothing when Argon2 fails while the first key envelope is created', async () => {
    stored = null;
    saved = null;
    failNextArgon2(1);

    const create = () => openWithPassword(TEACHER_ID, 'teacher@example.test', 'pw', { allowCreate: true });
    await expect(create()).rejects.toBeInstanceOf(Argon2UnavailableError);
    expect(saved).toBeNull();
    expect(localStorage.getItem(PIN_KEY)).toBeNull();

    // The next sign-in works.
    const vault = await create();
    expect(saved!.keyId).toEqual(vault.keyId);
  });

  it('treats an empty server set without a pin as an account without key copies', async () => {
    stored = null;
    await expect(
      openWithPassword(TEACHER_ID, 'teacher@example.test', 'pw', { allowCreate: false }),
    ).rejects.toThrow('No usable password wrap');
  });

  it('keeps blocking when the teacher does not confirm', async () => {
    await openPasskey();
    const pinned = localStorage.getItem(PIN_KEY);
    stored = await freshSet();

    await expect(openAcceptingChange(openPasskey, async () => false)).rejects.toBeInstanceOf(
      EnvelopeChangedError,
    );
    expect(localStorage.getItem(PIN_KEY)).toBe(pinned);
  });

  it('opens and pins the new set after an explicit confirmation', async () => {
    await openPasskey();
    const pinned = localStorage.getItem(PIN_KEY);
    stored = await freshSet();
    const confirm = vi.fn(async () => true);

    const vault = await openAcceptingChange(openPasskey, confirm);

    expect(confirm).toHaveBeenCalledOnce();
    expect(vault.dek).toEqual(dek);
    expect(localStorage.getItem(PIN_KEY)).not.toBeNull();
    expect(localStorage.getItem(PIN_KEY)).not.toBe(pinned);
  });

  it('never pins a set that failed to open', async () => {
    await expect(openWithPasskey(TEACHER_ID, CRED, randomBytes(32))).rejects.toThrow();
    expect(localStorage.getItem(PIN_KEY)).toBeNull();
  });
});

/** Every writer of a key copy: only a session holding the stored set's data key may add or renew one. */
describe('a tab that holds another data key', () => {
  const keyId = generateKeyId();
  const vaultOf = (id: Uint8Array) => ({ dek: generateDek(), fallback: null, legacy: null, keyId: id });
  const writers: [string, (vault: ReturnType<typeof vaultOf>) => Promise<unknown>][] = [
    ['new recovery code', (v) => renewCode(v)],
    ['password change', (v) => rewrapForChangedPassword(TEACHER_ID, v, 'new password')],
    ['new password after recovery', (v) => rewrapForNewPassword(TEACHER_ID, v, 'new password', confirm)],
    ['password reset', (v) => buildResetEnvelopeSet(TEACHER_ID, v, 'new password')],
    ['passkey', (v) => addPasskeyWrap(TEACHER_ID, v, 'bmV3', randomBytes(32))],
  ];

  beforeEach(async () => {
    localStorage.clear();
    saved = null;
    stored = { keyId, envelopes: [await passkeyEnvelope(generateDek(), keyId)] };
  });

  it.each(writers)('stores no key copy: %s', async (_name, write) => {
    for (const other of [generateKeyId(), new Uint8Array(16)]) {
      await expect(write(vaultOf(other))).rejects.toBeInstanceOf(OtherDataKeyError);
    }
    expect(saved).toBeNull();
    expect(keyCopyFailureText(new OtherDataKeyError())).toBeTruthy();
  });

  it.each(writers)('writes it under its own key id when the keys match: %s', async (_name, write) => {
    const result = (await write(vaultOf(keyId))) as { set?: EnvelopeSet; keyId?: Uint8Array };
    const set = saved ?? result.set ?? result;
    expect(set.keyId).toEqual(keyId);
  });
});

describe('sameCredential', () => {
  it('ignores base64url padding, also on long runs (SonarCloud S8786)', () => {
    expect(sameCredential('abc==', 'abc')).toBe(true);
    expect(sameCredential('abc', 'abd')).toBe(false);
    expect(sameCredential(null, 'abc')).toBe(false);
    const start = performance.now();
    expect(sameCredential('a' + '='.repeat(100_000) + 'b', 'a')).toBe(false);
    expect(performance.now() - start).toBeLessThan(200);
  });
});
