// @vitest-environment jsdom
import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { base64ToUint8Array, toBase64url, uint8ArrayToBase64 } from '../src/lib/crypto/aesGcm';
import { buildBundle, derivePrfKek, generateDek, generateKeyId, randomBytes, wrapBundle, type EnvelopeSet, type KeyEnvelope } from '../src/lib/crypto/keyEnvelope';
import { compareCodeUnits } from '../src/lib/utils/compare';

/** The server spells a credential id in standard base64, the passkey list and the browser in base64url: one passkey, whatever the spelling. */

const TEACHER_ID = '11111111-2222-3333-4444-555555555555';
const PIN = `bg_envelope_fp:${TEACHER_ID}`;

let server: EnvelopeSet;
vi.mock('../src/lib/api/keyEnvelopes', () => ({
  fetchEnvelopes: async () => server,
  // Like the server: ids are stored as bytes and answered in standard base64.
  saveEnvelopes: async (set: EnvelopeSet) => {
    server = { ...set, envelopes: set.envelopes.map((e) => ({ ...e, credentialIdB64: e.credentialIdB64 && standard(e.credentialIdB64) })) };
  },
}));

const { addPasskeyWrap, EnvelopeChangedError, openWithPasskey, sameCredential } = await import('../src/lib/services/keyEnvelopeService');

const standard = (id: string) => uint8ArrayToBase64(base64ToUint8Array(id));
const bare = (id: string) => toBase64url(base64ToUint8Array(id));
const padded = (id: string) => standard(id).replaceAll('+', '-').replaceAll('/', '_');

/** 16 bytes: `+`, `/` and padding. */
const ID = uint8ArrayToBase64(new Uint8Array([0xfb, 0xff, 0xbf, 0xfb, 0xff, 0xbf, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]));
const OTHER_ID = uint8ArrayToBase64(new Uint8Array(16).fill(0xfe));
const PRF = new Uint8Array(32).fill(7);
const dek = generateDek();
const keyId = generateKeyId();
const vault = { dek, fallback: null, legacy: null, keyId };

async function passkey(id: string): Promise<KeyEnvelope> {
  const kdfSalt = randomBytes(16);
  const wrapped = await wrapBundle(await derivePrfKek(PRF, kdfSalt), buildBundle(dek, null, null), TEACHER_ID, 'passkey', keyId);
  return { kind: 'passkey', credentialIdB64: id, kdf: 'hkdf', kdfSalt, kdfParams: {}, ...wrapped };
}

/** The pin as versions up to 0.10.7 wrote it: ids as they came. */
async function earlierPin(set: EnvelopeSet): Promise<string> {
  const parts = set.envelopes.map((e) => `${e.kind}:${e.credentialIdB64 ?? ''}:${toBase64url(e.wrappedBundle)}`).sort(compareCodeUnits);
  const material = new TextEncoder().encode(`${toBase64url(set.keyId)}|${parts.join('|')}`);
  return toBase64url(new Uint8Array(await crypto.subtle.digest('SHA-256', material)));
}

const spellings: [string, (id: string) => string][] = [
  ['the server’s', standard],
  ['the passkey list’s', padded],
  ['the browser’s', bare],
];

beforeEach(async () => {
  localStorage.clear();
  server = { keyId, envelopes: [await passkey(OTHER_ID), await passkey(ID)] };
});

it('uses ids whose spellings differ', () => {
  for (const part of ['+', '/', '==']) expect(ID).toContain(part);
  for (const part of ['-', '_', '==']) expect(padded(ID)).toContain(part);
  expect(bare(ID)).not.toContain('=');
});

it.each(spellings)('recognises a passkey in %s spelling', (_name, spell) => {
  for (const [, other] of spellings) expect(sameCredential(spell(ID), other(ID))).toBe(true);
  expect(sameCredential(spell(ID), spell(OTHER_ID))).toBe(false);
});

it.each(spellings)('opens with a passkey added in %s spelling, without a notice', async (_name, spell) => {
  server.envelopes = [await passkey(OTHER_ID)];
  await addPasskeyWrap(TEACHER_ID, vault, spell(ID), PRF);
  expect((await openWithPasskey(TEACHER_ID, bare(ID), PRF)).dek).toEqual(dek);
});

it('replaces the copy of a passkey instead of adding a second one', async () => {
  await addPasskeyWrap(TEACHER_ID, vault, bare(ID), PRF);
  expect(server.envelopes).toHaveLength(2);
});

describe.each(spellings)('a pin from an earlier version, in %s spelling', (_name, spell) => {
  beforeEach(async () => {
    const [other, added] = server.envelopes;
    localStorage.setItem(PIN, await earlierPin({ keyId, envelopes: [other, { ...added, credentialIdB64: spell(ID) }] }));
  });

  it('stays valid and is rewritten once', async () => {
    expect((await openWithPasskey(TEACHER_ID, bare(ID), PRF)).dek).toEqual(dek);
    expect(localStorage.getItem(PIN)).toBe(await earlierPin(server));
  });

  it.each<[string, (set: EnvelopeSet) => Promise<EnvelopeSet>]>([
    ['another copy', async (set) => ({ ...set, envelopes: [set.envelopes[0], await passkey(ID)] })],
    ['another passkey', async (set) => ({ ...set, envelopes: [set.envelopes[0], { ...set.envelopes[1], credentialIdB64: standard('AAAA') }] })],
    ['a missing copy', async (set) => ({ ...set, envelopes: [set.envelopes[1]] })],
    ['another key id', async (set) => ({ ...set, keyId: generateKeyId() })],
  ])('still reports %s', async (_what, change) => {
    const pin = localStorage.getItem(PIN);
    server = await change(server);
    await expect(openWithPasskey(TEACHER_ID, bare(ID), PRF)).rejects.toBeInstanceOf(EnvelopeChangedError);
    expect(localStorage.getItem(PIN)).toBe(pin);
  });
});
