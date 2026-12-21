// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  buildBundle,
  derivePrfKek,
  generateDek,
  generateKeyId,
  randomBytes,
  wrapBundle,
  type EnvelopeSet,
} from '../src/lib/crypto/keyEnvelope';

/** #472 review: only a passkey without an openable copy may fall back to the recovery code; a transient failure must keep the passkey for a retry. */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const CREDENTIAL = 'Y3JlZC1vbmU=';

let fetchImpl: () => Promise<EnvelopeSet | null> = async () => null;

vi.mock('../src/lib/api/keyEnvelopes', () => ({
  fetchEnvelopes: () => fetchImpl(),
  saveEnvelopes: async () => {},
  envelopeSetToDto: (set: EnvelopeSet) => set,
}));

const { openResetVault, PasskeyKeyMissingError } = await import('../src/lib/services/secondFactor');
const { EnvelopeChangedError } = await import('../src/lib/services/keyEnvelopeService');

const prf = randomBytes(32);
const unwrap = { credentialIdB64: CREDENTIAL, prfOutput: prf };
const refuse = async () => false;

async function passkeySet(): Promise<EnvelopeSet> {
  const keyId = generateKeyId();
  const salt = randomBytes(16);
  const kek = await derivePrfKek(prf, salt);
  const wrapped = await wrapBundle(kek, buildBundle(generateDek(), null, null), TEACHER_ID, 'passkey', keyId);
  return {
    keyId,
    envelopes: [{ kind: 'passkey', credentialIdB64: CREDENTIAL, kdf: 'hkdf', kdfSalt: salt, kdfParams: {}, ...wrapped }],
  };
}

describe('openResetVault', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('opens the vault with the passkey copy', async () => {
    const set = await passkeySet();
    fetchImpl = async () => set;
    const vault = await openResetVault(TEACHER_ID, unwrap, '', refuse);
    expect(vault.keyId).toEqual(set.keyId);
  });

  it('rethrows a network error unchanged so the passkey stays for a retry', async () => {
    const offline = new TypeError('Failed to fetch');
    fetchImpl = async () => {
      throw offline;
    };
    await expect(openResetVault(TEACHER_ID, unwrap, '', refuse)).rejects.toBe(offline);
  });

  it('reports a passkey without a copy as missing, so the recovery field shows', async () => {
    fetchImpl = async () => ({ keyId: generateKeyId(), envelopes: [] });
    await expect(openResetVault(TEACHER_ID, unwrap, '', refuse)).rejects.toBeInstanceOf(PasskeyKeyMissingError);
  });

  it('reports a copy the passkey cannot open as missing', async () => {
    const set = await passkeySet();
    fetchImpl = async () => set;
    const other = { credentialIdB64: CREDENTIAL, prfOutput: randomBytes(32) };
    await expect(openResetVault(TEACHER_ID, other, '', refuse)).rejects.toBeInstanceOf(PasskeyKeyMissingError);
  });

  it('keeps the substitution alarm when the envelope set changed', async () => {
    localStorage.setItem(`bg_envelope_fp:${TEACHER_ID}`, 'pinned');
    fetchImpl = async () => null;
    await expect(openResetVault(TEACHER_ID, unwrap, '', refuse)).rejects.toBeInstanceOf(EnvelopeChangedError);
  });
});
