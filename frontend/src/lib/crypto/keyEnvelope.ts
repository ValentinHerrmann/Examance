/** Key envelope: wrapped copies of the random data-encryption key (DEK), independent of any password (a password-derived DEK orphaned every vault on reset, and decryptors swallow GCM failures, so teachers saw blank names). Each factor (password, recovery code, PRF passkey) wraps its own copy in-browser; the server holds ciphertext and public KDF params only. */

import { base64ToUint8Array, stripBase64Padding, toArrayBuffer, toBase64url } from './aesGcm';
import { deriveArgon2Key, derivePbkdf2Key } from './keyDerivation';
import { compareCodeUnits } from '#lib/utils/compare';

/** Bundle format version. Bumped only on a breaking change to the payload shape. */
export const ENVELOPE_VERSION = 1;

/** Argon2id parameters for the password and recovery-code KEKs. */
export const KEK_KDF_PARAMS = { t: 3, m: 65536, p: 4 } as const;

/** `agent`: a copy for one agent token's bridge (issue #361); the server never lists it with the browser's set, so it is outside the pinned fingerprint. */
export type EnvelopeKind = 'password' | 'recovery' | 'passkey' | 'agent';

/** What a wrap protects: not just the DEK. `decrypt()` walks primary -> fallback -> legacy, so records may open only under superseded PBKDF2 keys. All are captured with the first envelope set; wrapping the DEK alone would strand those records at the first passwordless sign-in. */
export interface KeyBundle {
  v: number;
  dek: string;
  fallback: string | null;
  legacy: string | null;
}

export interface KeyEnvelope {
  id?: string;
  kind: EnvelopeKind;
  credentialIdB64: string | null;
  kdf: 'argon2id' | 'hkdf';
  kdfSalt: Uint8Array;
  kdfParams: Record<string, number>;
  wrappedBundle: Uint8Array;
  wrapIv: Uint8Array;
  invalidatedAt?: string | null;
}

export interface EnvelopeSet {
  keyId: Uint8Array;
  envelopes: KeyEnvelope[];
}

const encoder = new TextEncoder();
const decoder = new TextDecoder();

/** HKDF info strings. Distinct per factor so one KEK can never stand in for another. */
const INFO: Record<EnvelopeKind, string> = {
  password: 'examance-kek-password-v1',
  recovery: 'examance-kek-recovery-v1',
  passkey: 'examance-kek-passkey-v1',
  agent: 'examance-kek-agent-v1',
};

export function randomBytes(length: number): Uint8Array {
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return bytes;
}

/** A fresh 32-byte data-encryption key. */
export function generateDek(): Uint8Array {
  return randomBytes(32);
}

/** A fresh 16-byte identifier for one DEK generation. */
export function generateKeyId(): Uint8Array {
  return randomBytes(16);
}

/** Crockford base32 minus I, L, O, U (characters misread when copying a code off paper, its only transport). */
const RECOVERY_ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const RECOVERY_GROUPS = 8;
const RECOVERY_GROUP_LEN = 5;

/** Generate a recovery code with ~198 bits of entropy, grouped for reading aloud. Shown once, never stored; the only factor that always works. */
export function generateRecoveryCode(): string {
  const groups: string[] = [];
  for (let g = 0; g < RECOVERY_GROUPS; g++) {
    const raw = randomBytes(RECOVERY_GROUP_LEN);
    let group = '';
    for (let i = 0; i < RECOVERY_GROUP_LEN; i++) {
      group += RECOVERY_ALPHABET[raw[i] % RECOVERY_ALPHABET.length];
    }
    groups.push(group);
  }
  return groups.join('-');
}

/** Normalize a typed recovery code: strip separators, uppercase, map the alphabet's excluded characters to what was meant. */
export function normalizeRecoveryCode(input: string): string {
  return input
    .toUpperCase()
    .replace(/[^0-9A-Z]/g, '')
    .replace(/[IL]/g, '1')
    .replaceAll('O', '0')
    .replaceAll('U', 'V');
}

async function hkdfKek(material: Uint8Array, salt: Uint8Array, kind: EnvelopeKind): Promise<CryptoKey> {
  const hkdfKey = await crypto.subtle.importKey('raw', toArrayBuffer(material), 'HKDF', false, [
    'deriveKey',
  ]);
  return crypto.subtle.deriveKey(
    {
      name: 'HKDF',
      hash: 'SHA-256',
      salt: toArrayBuffer(salt),
      info: encoder.encode(INFO[kind]),
    },
    hkdfKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

/** Derive the KEK for a password or recovery-code factor: Argon2id over a *random* per-factor salt (the old scheme used SHA-256("blindgrade-user-salt:" + email), public and identical per address). */
export async function deriveSecretKek(
  secret: string,
  salt: Uint8Array,
  kind: 'password' | 'recovery',
): Promise<CryptoKey> {
  const { rawKey } = await deriveArgon2Key(secret, salt);
  return hkdfKek(rawKey, salt, kind);
}

/** The same KEK derived with PBKDF2, only for *opening*: some stored wraps are labelled `argon2id` but open only with this key. Nothing is ever wrapped under it. */
export async function deriveFallbackSecretKek(
  secret: string,
  salt: Uint8Array,
  kind: 'password' | 'recovery',
): Promise<CryptoKey> {
  const { rawKey } = await derivePbkdf2Key(secret, salt);
  return hkdfKek(rawKey, salt, kind);
}

/** Open a wrap with whichever KDF actually made it. `envelope.kdf` can't be trusted (the substitution left the label `argon2id` either way), so the recorded KDF is tried first, then the other, and the caller learns which won: a wrap that opened only under the fallback gets repaired. */
export async function unwrapWithSecret(
  secret: string,
  envelope: KeyEnvelope,
  teacherId: string,
  keyId: Uint8Array,
  kind: 'password' | 'recovery',
): Promise<{ bundle: UnwrappedBundle; usedFallbackKdf: boolean }> {
  try {
    const kek = await deriveSecretKek(secret, envelope.kdfSalt, kind);
    return { bundle: await unwrapBundle(kek, envelope, teacherId, keyId), usedFallbackKdf: false };
  } catch (primaryErr) {
    const kek = await deriveFallbackSecretKek(secret, envelope.kdfSalt, kind);
    try {
      return { bundle: await unwrapBundle(kek, envelope, teacherId, keyId), usedFallbackKdf: true };
    } catch {
      // Report the first failure: an Argon2-labelled wrap that neither KDF opens is a wrong secret, and that is the answer the caller needs.
      throw primaryErr;
    }
  }
}

/** Derive the key-encryption key from a passkey's PRF output. */
export async function derivePrfKek(prfOutput: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  return hkdfKek(prfOutput, salt, 'passkey');
}

/** Derive the KEK of an agent token's wrap from its 32-byte random key secret (high entropy, so HKDF suffices; the bridge derives the same in Node). */
export async function deriveAgentKek(keySecret: Uint8Array, salt: Uint8Array): Promise<CryptoKey> {
  return hkdfKek(keySecret, salt, 'agent');
}

/** AAD for a wrap: binds ciphertext to account, factor and DEK generation, so a wrap can't be replayed under another kind or key generation. Does not stop a server substituting the whole set; see `envelopeFingerprint`. */
function wrapAad(teacherId: string, kind: EnvelopeKind, keyId: Uint8Array): Uint8Array {
  return encoder.encode(`${teacherId}|${kind}|${toBase64url(keyId)}|${ENVELOPE_VERSION}`);
}

export function buildBundle(
  dek: Uint8Array,
  fallback: Uint8Array | null,
  legacy: Uint8Array | null,
): KeyBundle {
  // A wiped array is not a key: every key copy is built here, so none is ever made of it.
  if (dek.every((byte) => byte === 0)) throw new Error('The data key is empty.');
  return {
    v: ENVELOPE_VERSION,
    dek: toBase64url(dek),
    fallback: fallback ? toBase64url(fallback) : null,
    legacy: legacy ? toBase64url(legacy) : null,
  };
}

export interface UnwrappedBundle {
  dek: Uint8Array;
  fallback: Uint8Array | null;
  legacy: Uint8Array | null;
}

function parseBundle(json: string): UnwrappedBundle {
  const parsed = JSON.parse(json) as KeyBundle;
  if (!parsed || typeof parsed.dek !== 'string') {
    throw new Error('Key bundle is malformed.');
  }
  return {
    dek: base64ToUint8Array(parsed.dek),
    fallback: parsed.fallback ? base64ToUint8Array(parsed.fallback) : null,
    legacy: parsed.legacy ? base64ToUint8Array(parsed.legacy) : null,
  };
}

/** Wrap *bundle* under *kek*, producing the ciphertext the server stores. */
export async function wrapBundle(
  kek: CryptoKey,
  bundle: KeyBundle,
  teacherId: string,
  kind: EnvelopeKind,
  keyId: Uint8Array,
): Promise<{ wrappedBundle: Uint8Array; wrapIv: Uint8Array }> {
  const iv = randomBytes(12);
  const ct = new Uint8Array(
    await crypto.subtle.encrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(iv),
        additionalData: toArrayBuffer(wrapAad(teacherId, kind, keyId)),
      },
      kek,
      toArrayBuffer(encoder.encode(JSON.stringify(bundle))),
    ),
  );
  return { wrappedBundle: ct, wrapIv: iv };
}

/** Unwrap one envelope. Throws when *kek* didn't wrap it: GCM auth distinguishes a wrong password from a corrupted store. */
export async function unwrapBundle(
  kek: CryptoKey,
  envelope: KeyEnvelope,
  teacherId: string,
  keyId: Uint8Array,
): Promise<UnwrappedBundle> {
  const plaintext = new Uint8Array(
    await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: toArrayBuffer(envelope.wrapIv),
        additionalData: toArrayBuffer(wrapAad(teacherId, envelope.kind, keyId)),
      },
      kek,
      toArrayBuffer(envelope.wrappedBundle),
    ),
  );
  return parseBundle(decoder.decode(plaintext));
}

/** One spelling per credential id, the server's (standard base64, padded): the browser and the passkey list use base64url, with or without padding. */
export function canonicalCredentialId(id: string): string {
  const bare = stripBase64Padding(id).replaceAll('-', '+').replaceAll('_', '/');
  return bare.padEnd(Math.ceil(bare.length / 4) * 4, '=');
}

async function fingerprintAsSpelled(set: EnvelopeSet): Promise<string> {
  const parts = set.envelopes
    .map((e) => `${e.kind}:${e.credentialIdB64 ?? ''}:${toBase64url(e.wrappedBundle)}`)
    .sort(compareCodeUnits);
  const material = encoder.encode(`${toBase64url(set.keyId)}|${parts.join('|')}`);
  const digest = await crypto.subtle.digest('SHA-256', toArrayBuffer(material));
  return toBase64url(new Uint8Array(digest));
}

/** `set` with canonical ids, except the envelope at `index`, whose id is written by `spell`. */
function respell(set: EnvelopeSet, index = -1, spell = canonicalCredentialId): EnvelopeSet {
  const envelopes = set.envelopes.map((e, i) => ({
    ...e,
    credentialIdB64: e.credentialIdB64 && (i === index ? spell : canonicalCredentialId)(e.credentialIdB64),
  }));
  return { ...set, envelopes };
}

/** Fingerprint of an envelope set, pinned locally after the first successful unwrap. A server serving a substituted set (one whose DEK it knows) could read everything written afterwards; AAD can't catch that (the server picks both sides), a pinned fingerprint can: the set changes only when this browser re-wraps. */
export async function envelopeFingerprint(set: EnvelopeSet): Promise<string> {
  return fingerprintAsSpelled(respell(set));
}

const base64urlPadded = (id: string) => canonicalCredentialId(id).replaceAll('+', '-').replaceAll('/', '_');
const base64urlBare = (id: string) => stripBase64Padding(base64urlPadded(id));

/** The same set's fingerprints from versions up to 0.10.7: the passkey added last kept its base64url id, the others had the server's spelling. */
export async function earlierFingerprints(set: EnvelopeSet): Promise<string[]> {
  const variants = set.envelopes.flatMap((e, i) =>
    e.kind === 'passkey' ? [respell(set, i, base64urlPadded), respell(set, i, base64urlBare)] : [],
  );
  return Promise.all(variants.map(fingerprintAsSpelled));
}

/** Round-trip self-check used before anything is persisted. */
export async function verifyWrap(
  kek: CryptoKey,
  envelope: KeyEnvelope,
  teacherId: string,
  keyId: Uint8Array,
  expectedDek: Uint8Array,
): Promise<boolean> {
  try {
    const bundle = await unwrapBundle(kek, envelope, teacherId, keyId);
    if (bundle.dek.length !== expectedDek.length) return false;
    let equal = 0;
    for (let i = 0; i < expectedDek.length; i++) {
      equal |= bundle.dek[i] ^ expectedDek[i];
    }
    return equal === 0;
  } catch {
    return false;
  }
}
