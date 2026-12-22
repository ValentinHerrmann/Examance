// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { setArgon2Available } from './mocks/argon2Mock';
import { ApiError } from '../src/lib/api/client';
import type { EnvelopeSet } from '../src/lib/crypto/keyEnvelope';

setArgon2Available(true);

/** The data key of an account's first password sign-in: random when nothing can exist yet, the key of the existing records otherwise. */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const EMAIL = 'teacher@example.test';

/** The server's side: one set, whose data key only a named replacement may change (backend/tests/test_key_envelope.py). */
const server = { set: null as EnvelopeSet | null, freshAccount: true, saves: 0, beforeSave: async () => {}, afterSave: async () => {} };

vi.mock('../src/lib/api/keyEnvelopes', () => ({
  ENVELOPE_EXISTS_CODE: 'ERR_KEY_ENVELOPE_EXISTS',
  fetchEnvelopes: async () => server.set,
  fetchKeyState: async () => ({ set: server.set, freshAccount: server.set === null && server.freshAccount }),
  saveEnvelopes: async (set: EnvelopeSet, replacesKeyId: Uint8Array | null = null) => {
    await server.beforeSave();
    const current = server.set?.keyId.join();
    if (current !== undefined && current !== set.keyId.join() && current !== replacesKeyId?.join()) {
      throw new ApiError(409, 'ERR_KEY_ENVELOPE_EXISTS', 'exists');
    }
    server.set = set;
    server.saves++;
    await server.afterSave();
  },
}));

const { db, vaultTables } = await import('../src/lib/db/db');
const { deriveArgon2Key, getUserSalt } = await import('../src/lib/crypto/keyDerivation');
const { openAcceptingChange, openWithPassword, openWithRecoveryCode, startFreshVault } = await import(
  '../src/lib/services/keyEnvelopeService'
);

const signIn = (teacherId = TEACHER_ID) => openWithPassword(teacherId, EMAIL, 'pw', { allowCreate: true });
const keyOfExistingRecords = async () => (await deriveArgon2Key('pw', await getUserSalt(EMAIL))).rawKey;

function claimBrowser(accountId: string, accountEmail: string) {
  return db.workspace.put({
    id: 'current',
    workspaceId: 'w1',
    mode: 'hybrid',
    owner: { kind: 'account', accountId, accountEmail, backendOrigin: null },
    canaryCt: null,
    canaryIv: null,
    createdAt: '2026-01-01T00:00:00Z',
  });
}
const putLocalResult = () => db.examStudents.put({ examId: 'e1', pseudonymHmac: 'p1' } as never);

beforeEach(async () => {
  localStorage.clear();
  Object.assign(server, { set: null, freshAccount: true, saves: 0, beforeSave: async () => {}, afterSave: async () => {} });
  if (!db.isOpen()) await db.open();
  await Promise.all([...vaultTables(), db.workspace].map((t) => t.clear()));
});

describe('a new account', () => {
  it('gets a random data key that the password and the recovery code reopen', async () => {
    const first = await signIn();
    expect(first.dek).toHaveLength(32);
    expect(first.dek).not.toEqual(await keyOfExistingRecords());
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

  it('gets a random key in a browser that holds only another account\'s data', async () => {
    await claimBrowser('someone-else', 'other@example.test');
    await putLocalResult();
    expect((await signIn()).dek).not.toEqual(await keyOfExistingRecords());
  });

  it('never creates key copies from a password the server did not check', async () => {
    await expect(openWithPassword(TEACHER_ID, EMAIL, 'pw', { allowCreate: false })).rejects.toThrow('No usable password wrap');
    expect(server.saves).toBe(0);
  });
});

describe('an account without key copies that may hold records', () => {
  const expectExistingKey = async () => {
    const vault = await signIn();
    expect(vault.dek).toEqual(await keyOfExistingRecords());
    expect(vault.fallback).not.toBeNull();
    expect(vault.legacy).not.toBeNull();
  };

  it('keeps the key of its records when the server does not call it fresh', async () => {
    server.freshAccount = false;
    await expectExistingKey();
  });

  it('keeps it when this browser holds results of the account', async () => {
    await claimBrowser(TEACHER_ID, EMAIL);
    await putLocalResult();
    await expectExistingKey();
  });

  it('keeps it when this browser holds rows nobody claimed', async () => {
    await putLocalResult();
    await expectExistingKey();
  });

  it('keeps it when this browser cannot be checked', async () => {
    const spy = vi.spyOn(db.workspace, 'get').mockRejectedValueOnce(new Error('blocked'));
    await expectExistingKey();
    spy.mockRestore();
  });

  it('keeps it after the teacher confirmed that a known set is gone', async () => {
    const other = '99999999-2222-3333-4444-555555555555';
    await signIn(other);
    server.set = null;
    const vault = await openAcceptingChange(() => signIn(other), async () => true);
    expect(vault.dek).toEqual(await keyOfExistingRecords());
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
  const fresh = await startFreshVault(TEACHER_ID, 'pw');
  expect(fresh.dek).not.toEqual(first.dek);
  expect((await signIn()).dek).toEqual(fresh.dek);
});
