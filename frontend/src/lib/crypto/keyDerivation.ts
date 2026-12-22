/** Key derivation: Argon2id master key from password + salt (hash-wasm, WASM inlined in our own hashed bundle, so it is as trusted as the app code) as a non-extractable HKDF CryptoKey. */

import { toArrayBuffer } from './aesGcm';
import { errorMessage } from '#lib/utils/errorText';

import { Argon2UnavailableError, argon2idHash } from './argon2Core';
import { spawnArgon2Worker } from '#lib/workers/spawn';
import type { Argon2WorkerResponse } from '#lib/workers/argon2Worker';
import { timed } from '#lib/auth/unlockTrace';

export { Argon2UnavailableError } from './argon2Core';

/** 16-byte random salt for Argon2id key derivation. */
export function generateSalt(): Uint8Array {
  const salt = new Uint8Array(16);
  crypto.getRandomValues(salt);
  return salt;
}

/**
 * Derive a deterministic 16-byte salt from user email.
 */
export async function getUserSalt(email: string): Promise<Uint8Array> {
  const normalized = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('blindgrade-user-salt:' + normalized)
  );
  return new Uint8Array(digest).slice(0, 16);
}

/**
 * Derive a deterministic 12-byte session nonce from user email.
 */
export async function getUserSessionNonce(email: string): Promise<Uint8Array> {
  const normalized = email.trim().toLowerCase();
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode('blindgrade-user-nonce:' + normalized)
  );
  return new Uint8Array(digest).slice(0, 12);
}

/** OWASP 2024 minimum for PBKDF2-HMAC-SHA-256. Not just a fallback: `deriveKeyWithFallback` derives it on every unlock and `decrypt()` transparently retries with it, so its cost is the scheme's effective strength. */
export const PBKDF2_ITERATIONS = 600_000;

/** Superseded; kept only to decrypt vaults written before the increase. Never use it to derive a key that encrypts. */
export const PBKDF2_ITERATIONS_LEGACY = 1_000;

export interface DerivedKeyResult {
  masterKey: CryptoKey;
  rawKey: Uint8Array;
}

/** Derive a master HKDF CryptoKey (extractable=false) plus the raw derived bytes from password + salt via PBKDF2. */
export async function derivePbkdf2Key(
  password: string,
  salt: Uint8Array,
  iterations: number = PBKDF2_ITERATIONS
): Promise<DerivedKeyResult> {
  const passKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const derivedBits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations,
      hash: 'SHA-256',
    },
    passKey,
    256
  );
  const rawKey = new Uint8Array(derivedBits);
  const masterKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    'HKDF',
    false, // HKDF keys must have extractable=false per WebCrypto spec
    ['deriveKey', 'deriveBits']
  );
  return { masterKey, rawKey };
}

/** Argon2id off the UI thread; one worker per derivation (pre-started or fresh), terminated after it, so no secret outlives the call. A worker that cannot start (no `Worker`, blocked script) or cannot load Argon2 falls back to the identical main-thread hash; a hash error from a started worker is final, never retried. */
async function argon2idOffMainThread(password: string, salt: Uint8Array): Promise<Uint8Array> {
  if (typeof Worker !== 'undefined') {
    try {
      return await hashInWorker(password, salt);
    } catch (err) {
      if (!(err instanceof WorkerFallbackError)) throw new Argon2UnavailableError(err);
    }
  }
  try {
    return await argon2idHash(password, salt);
  } catch (err) {
    throw err instanceof Argon2UnavailableError ? err : new Argon2UnavailableError(err);
  }
}

/** The worker never ran the hash (creation, script load or Argon2 load failed): the main thread may. */
class WorkerFallbackError extends Error {}

/** Settles a worker reply: the hash, a fallback to the main thread, or a final error. */
export function settleWorkerReply(reply: Argon2WorkerResponse): Uint8Array {
  if ('hash' in reply) return reply.hash;
  if ('unavailable' in reply) throw new WorkerFallbackError(reply.unavailable);
  throw new Error(reply.error);
}

/** One idle worker with the WASM already compiled; taken by the next hash, which then owns and terminates it. Holds no secret until then. */
let warmWorker: Worker | null = null;

/** Starts an Argon2 worker ahead of a sign-in or reset so the hash skips the WASM load; returns the release for the page's teardown. */
export function prewarmArgon2(): () => void {
  if (warmWorker === null && typeof Worker !== 'undefined') {
    try {
      const worker = spawnArgon2Worker();
      // A worker whose script failed to load would never answer: drop it, the hash spawns a fresh one.
      worker.onerror = () => {
        if (warmWorker === worker) releaseArgon2Worker();
      };
      warmWorker = worker;
    } catch {
      warmWorker = null;
    }
  }
  return releaseArgon2Worker;
}

/** Terminates the idle pre-started worker, if any. */
export function releaseArgon2Worker(): void {
  warmWorker?.terminate();
  warmWorker = null;
}

function takeWorker(): Worker {
  const worker = warmWorker;
  warmWorker = null;
  return worker ?? spawnArgon2Worker();
}

function hashInWorker(password: string, salt: Uint8Array): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = takeWorker();
    } catch (err) {
      reject(new WorkerFallbackError(String(err)));
      return;
    }
    const finish = (settle: () => void) => {
      worker.terminate();
      settle();
    };
    worker.onmessage = (e: MessageEvent<Argon2WorkerResponse>) =>
      finish(() => {
        try {
          resolve(settleWorkerReply(e.data));
        } catch (err) {
          reject(err);
        }
      });
    worker.onerror = (e) => finish(() => reject(new WorkerFallbackError(e.message)));
    const pass = new TextEncoder().encode(password);
    const saltCopy = salt.slice();
    // Transferred: the main-thread copy of the password bytes is detached, not merely unreferenced.
    worker.postMessage({ pass, salt: saltCopy }, [pass.buffer, saltCopy.buffer]);
  });
}

/** Argon2id, or an error; never a different KDF. Key *wrapping* must use this, not `deriveKey`: a wrap records its KDF, and a silent substitution writes an envelope only the other KDF can open, unrecoverable once the transient condition passes. */
export async function deriveArgon2Key(
  password: string,
  salt: Uint8Array
): Promise<DerivedKeyResult> {
  const rawKey = await timed('kdf', () => argon2idOffMainThread(password, salt));

  const masterKey = await crypto.subtle.importKey(
    'raw',
    toArrayBuffer(rawKey),
    'HKDF',
    false, // HKDF keys must have extractable=false per WebCrypto spec
    ['deriveKey', 'deriveBits']
  );
  return { masterKey, rawKey };
}

/** Argon2id where possible, PBKDF2 where not. The fallback is safe only here: the legacy path (`deriveKeyWithFallback`) captures the PBKDF2 key alongside the Argon2 one so either seal stays readable. Key wraps have no second copy and use `deriveArgon2Key`. */
export async function deriveKey(password: string, salt: Uint8Array): Promise<DerivedKeyResult> {
  try {
    return await deriveArgon2Key(password, salt);
  } catch (err: unknown) {
    console.warn('[Crypto Warning] Argon2 WASM unavailable, falling back to WebCrypto PBKDF2:', errorMessage(err) || err);
    return derivePbkdf2Key(password, salt);
  }
}

export interface DerivedKeyWithFallbackResult {
  masterKey: CryptoKey;
  rawMasterKey: Uint8Array;
  fallbackMasterKey: CryptoKey | null;
  rawFallbackMasterKey: Uint8Array | null;
  /** PBKDF2 at the superseded iteration count — decrypt-only, for old vaults. */
  legacyMasterKey: CryptoKey | null;
  rawLegacyMasterKey: Uint8Array | null;
}

/** Derives primary (Argon2id or PBKDF2) and fallback master keys so a vault stays readable if Argon2 WASM availability changes between sessions. A third key at PBKDF2_ITERATIONS_LEGACY only opens and re-encrypts pre-increase vaults; it must never encrypt. */
export async function deriveKeyWithFallback(
  password: string,
  salt: Uint8Array
): Promise<DerivedKeyWithFallbackResult> {
  const { masterKey, rawKey: rawMasterKey } = await deriveKey(password, salt);

  let fallbackMasterKey: CryptoKey | null = null;
  let rawFallbackMasterKey: Uint8Array | null = null;
  try {
    const fallbackRes = await derivePbkdf2Key(password, salt);
    fallbackMasterKey = fallbackRes.masterKey;
    rawFallbackMasterKey = fallbackRes.rawKey;
  } catch {
    fallbackMasterKey = null;
    rawFallbackMasterKey = null;
  }

  let legacyMasterKey: CryptoKey | null = null;
  let rawLegacyMasterKey: Uint8Array | null = null;
  try {
    const legacyRes = await derivePbkdf2Key(password, salt, PBKDF2_ITERATIONS_LEGACY);
    legacyMasterKey = legacyRes.masterKey;
    rawLegacyMasterKey = legacyRes.rawKey;
  } catch {
    legacyMasterKey = null;
    rawLegacyMasterKey = null;
  }

  return {
    masterKey,
    rawMasterKey,
    fallbackMasterKey,
    rawFallbackMasterKey,
    legacyMasterKey,
    rawLegacyMasterKey,
  };
}
