// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setArgon2Available } from './mocks/argon2Mock';
import { ApiError, api } from '../src/lib/api/client';
import type { EnvelopeSet } from '../src/lib/crypto/keyEnvelope';

setArgon2Available(true);

/** The first password sign-in creates one data key, once; without proof that it is right, nothing is stored. */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 'teacher@example.test';

/** The server's side: one set, whose data key only a named replacement may change (backend/tests/test_key_envelope.py). */
const server = { set: null as EnvelopeSet | null, freshAccount: true as boolean | null, saves: 0, beforeSave: async () => {}, afterSave: async () => {} };

vi.mock('../src/lib/api/keyEnvelopes', () => ({
  ENVELOPE_EXISTS_CODE: 'ERR_KEY_ENVELOPE_EXISTS',
  fetchEnvelopes: async () => server.set,
  fetchKeyState: async () => ({ set: server.set, freshAccount: server.set === null ? server.freshAccount : false }),
  saveEnvelopes: async (set: EnvelopeSet, { replacesKeyId, confirmation }: { replacesKeyId?: Uint8Array; confirmation?: unknown } = {}) => {
    await server.beforeSave();
    const current = server.set?.keyId.join();
    if (current !== undefined && current !== set.keyId.join() && current !== replacesKeyId?.join()) {
      throw new ApiError(409, 'ERR_KEY_ENVELOPE_EXISTS', 'exists');
    }
    if (current !== undefined && current !== set.keyId.join() && !confirmation) {
      throw new ApiError(403, 'ERR_CONFIRMATION_REQUIRED', 'confirm');
    }
    server.set = set;
    server.saves++;
    await server.afterSave();
  },
}));

const { db, vaultTables } = await import('../src/lib/db/db');
const { deriveArgon2Key, getUserSalt } = await import('../src/lib/crypto/keyDerivation');
const { sealJson, aadFor, BYTES_AAD } = await import('../src/lib/crypto/recordCodec');
const { deriveSessionMaterial } = await import('../src/lib/crypto/sessionMaterial');
const { uint8ArrayToBase64 } = await import('../src/lib/crypto/aesGcm');
const { unlockFailureText, vaultFailureMessage } = await import('../src/lib/auth/signInErrors');
const { KeyCopiesMissingError, KeyStateUnknownError, openAcceptingChange, openWithPassword, openWithRecoveryCode, startFreshVault } = await import(
  '../src/lib/services/keyEnvelopeService'
);

const signIn = (teacherId = TEACHER_ID) => openWithPassword(teacherId, EMAIL, 'pw', { allowCreate: true });
const knownKey = async (password = 'pw') => (await deriveArgon2Key(password, await getUserSalt(EMAIL))).rawKey;
const sessionKeyOf = async (dek: Uint8Array) => (await deriveSessionMaterial({ dek, fallback: null, legacy: null }, EMAIL)).sessionKey;

/** What the two list endpoints answer: records the account sealed. */
const records = { '/statistics': [] as object[], '/roster/students': [] as object[] };
async function sealedRow(dek: Uint8Array, aad: Uint8Array) {
  const { ct, iv } = await sealJson(await sessionKeyOf(dek), { v: 1 }, aad);
  return { payload_ciphertext_b64: uint8ArrayToBase64(ct), payload_iv_b64: uint8ArrayToBase64(iv) };
}
const statistics = async (dek: Uint8Array) => ({ exam_id: 'e1', ...(await sealedRow(dek, BYTES_AAD.examStats('e1'))) });
const student = async (dek: Uint8Array, id: string, updated_at: string) => ({ id, updated_at, ...(await sealedRow(dek, aadFor('rosterStudent', id))) });

async function claimBrowser(accountId: string, accountEmail: string, dek?: Uint8Array) {
  const canary = dek && (await sealJson(await sessionKeyOf(dek), 'canary'));
  return db.workspace.put({
    id: 'current',
    workspaceId: 'w1',
    mode: 'hybrid',
    owner: { kind: 'account', accountId, accountEmail, backendOrigin: null },
    canaryCt: canary?.ct ?? null,
    canaryIv: canary?.iv ?? null,
    createdAt: '2026-01-01T00:00:00Z',
  });
}
const putLocalResult = () => db.examStudents.put({ examId: 'e1', pseudonymHmac: 'p1' } as never);

beforeEach(async () => {
  localStorage.clear();
  Object.assign(records, { '/statistics': [], '/roster/students': [] });
  vi.spyOn(api, 'get').mockImplementation(async (path) => records[path as keyof typeof records] as never);
  Object.assign(server, { set: null, freshAccount: true, saves: 0, beforeSave: async () => {}, afterSave: async () => {} });
  if (!db.isOpen()) await db.open();
  await Promise.all([...vaultTables(), db.workspace].map((t) => t.clear()));
});

describe('the first password sign-in', () => {
  it('creates a data key that the password and the recovery code reopen', async () => {
    const first = await signIn();
    expect(first.dek).toHaveLength(32);
    expect(first.dek).not.toEqual(await knownKey());
    expect(first.fallback).toBeNull();
    expect(first.legacy).toBeNull();

    expect((await signIn()).dek).toEqual(first.dek);
    localStorage.clear(); // another browser
    expect((await signIn()).dek).toEqual(first.dek);
    expect((await openWithRecoveryCode(TEACHER_ID, first.newRecoveryCode!)).dek).toEqual(first.dek);
    expect(server.saves).toBe(1);
  });

  it('opens the stored set when the first sign-in broke off after saving', async () => {
    server.afterSave = async () => {
      throw new ApiError(0, 'ERR_NETWORK', 'no answer');
    };
    await expect(signIn()).rejects.toThrow('no answer');
    expect(localStorage).toHaveLength(0);

    const again = await signIn();
    expect(again.keyId).toEqual(server.set!.keyId);
    expect(again.newRecoveryCode).toBeUndefined();
    expect(server.saves).toBe(1);
  });

  it('opens the stored set when an earlier save arrives late', async () => {
    const first = await signIn();
    const late = server.set;
    localStorage.clear();
    server.set = null;
    server.beforeSave = async () => {
      server.set = late;
    };
    const retry = await signIn();
    expect(retry.dek).toEqual(first.dek);
    expect(retry.newRecoveryCode).toBeUndefined();
    expect(server.set).toBe(late);
  });

  it.each([
    ['another account', () => claimBrowser('someone-else', 'other@example.test')],
    ['an earlier account with the same address', () => claimBrowser('someone-else', EMAIL)],
    ['nobody', async () => {}],
  ])('is not affected by data in this browser that belongs to %s', async (_owner, claim) => {
    await claim();
    await putLocalResult();
    expect((await signIn()).dek).not.toEqual(await knownKey());
  });

  it('never creates key copies from a password the server did not check', async () => {
    await expect(openWithPassword(TEACHER_ID, EMAIL, 'pw', { allowCreate: false })).rejects.toThrow('No usable password wrap');
    expect(server.saves).toBe(0);
  });
});

describe('an account that holds data while its key copies are missing', () => {
  beforeEach(() => {
    server.freshAccount = false;
  });

  const expectNothingStored = async (attempt: () => Promise<unknown> = signIn) => {
    const err = await attempt().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KeyCopiesMissingError);
    expect(vaultFailureMessage(err)).toBeTruthy();
    expect(server.set).toBeNull();
    expect(localStorage).toHaveLength(0);
  };

  it('stores nothing without a record to check', () => expectNothingStored());

  it('stores nothing when the records do not open', async () => {
    records['/statistics'] = [await statistics(await knownKey('other'))];
    await expectNothingStored();
  });

  it('stores nothing when only an older record opens', async () => {
    records['/statistics'] = [await statistics(await knownKey())];
    records['/roster/students'] = [
      await student(await knownKey(), 's1', '2026-01-01T00:00:00Z'),
      await student(await knownKey('other'), 's2', '2026-02-01T00:00:00Z'),
    ];
    await expectNothingStored();
  });

  it('stores nothing when the records cannot be read', async () => {
    vi.spyOn(api, 'get').mockRejectedValue(new ApiError(0, 'ERR_NETWORK', 'no answer'));
    await expect(signIn()).rejects.toThrow('no answer');
    expect(server.set).toBeNull();
  });

  it('opens when the key opens the newest records', async () => {
    records['/statistics'] = [await statistics(await knownKey())];
    records['/roster/students'] = [await student(await knownKey(), 's1', '2026-01-01T00:00:00Z')];
    const vault = await signIn();
    expect(vault.dek).toEqual(await knownKey());
    expect(vault.fallback).not.toBeNull();
    expect(vault.legacy).not.toBeNull();
    expect(server.saves).toBe(1);
  });

  it('asks to try again later when the server does not say whether the account is new', async () => {
    server.freshAccount = null;
    const err = await signIn().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(KeyStateUnknownError);
    expect(vaultFailureMessage(err)).toBe(unlockFailureText(err));
    expect(server.set).toBeNull();
  });

  it('opens the set another device stored in the meantime', async () => {
    server.freshAccount = true;
    const first = await signIn();
    const late = server.set;
    Object.assign(server, { set: null, freshAccount: false });
    localStorage.clear();
    vi.spyOn(api, 'get').mockImplementation(async () => {
      server.set = late;
      return [] as never;
    });
    expect((await signIn()).dek).toEqual(first.dek);
    expect(server.saves).toBe(1);
  });

  it('checks the results this browser holds, whatever the server says', async () => {
    server.freshAccount = true;
    await claimBrowser(TEACHER_ID, EMAIL, await knownKey('other'));
    await putLocalResult();
    await expectNothingStored();

    await claimBrowser(TEACHER_ID, EMAIL, await knownKey());
    expect((await signIn()).dek).toEqual(await knownKey());
  });

  it('stores nothing after the teacher confirmed that a known set is gone', async () => {
    const other = '99999999-2222-3333-4444-555555555555';
    server.freshAccount = true;
    await signIn(other);
    server.set = null;
    await expectNothingStored(() => openAcceptingChange(() => signIn(other), async () => true));
  });
});

describe('two first sign-ins at once', () => {
  it('both end with the one stored key', async () => {
    // Both have read "no set" before either may save.
    let arrived = 0;
    let release!: () => void;
    const both = new Promise<void>((resolve) => (release = resolve));
    server.beforeSave = async () => {
      if (++arrived === 2) release();
      await both;
    };

    const [a, b] = await Promise.all([signIn(), signIn()]);

    expect(server.saves).toBe(1);
    expect(a.dek).toEqual(b.dek);
    expect(a.keyId).toEqual(server.set!.keyId);
    expect(b.keyId).toEqual(server.set!.keyId);
    // Only the set that was stored has a recovery code worth writing down.
    expect([a, b].filter((v) => v.newRecoveryCode)).toHaveLength(1);
  });
});

it('starting fresh replaces the stored key', async () => {
  const first = await signIn();
  const fresh = await startFreshVault(TEACHER_ID, 'pw', (send) => send({ factor: 'totp', code: '123456' }));
  expect(fresh.dek).not.toEqual(first.dek);
  expect((await signIn()).dek).toEqual(fresh.dek);
});
