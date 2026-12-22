/** The keys a session holds, derived from an unwrapped key bundle; pure, so the browser and the connector (issue #361) open records identically. */
import { toArrayBuffer } from '#lib/crypto/aesGcm';
import type { UnwrappedBundle } from '#lib/crypto/keyEnvelope';
import { getUserSessionNonce } from '#lib/crypto/keyDerivation';
import { deriveSessionKey } from '#lib/crypto/sessionKey';

/** The shape `sessionStore.unlock` expects, derived from an opened vault. */
export interface SessionKeyMaterial {
  masterKey: CryptoKey;
  masterKeyRaw: Uint8Array;
  sessionKey: CryptoKey;
  fallbackSessionKey: CryptoKey | null;
  fallbackMasterKeyRaw: Uint8Array | null;
  legacySessionKey: CryptoKey | null;
  legacyMasterKeyRaw: Uint8Array | null;
  sessionNonce: Uint8Array;
}

async function importHkdf(raw: Uint8Array): Promise<CryptoKey> {
  // HKDF keys must be non-extractable per the WebCrypto spec.
  return crypto.subtle.importKey('raw', toArrayBuffer(raw), 'HKDF', false, ['deriveKey', 'deriveBits']);
}

/** The session nonce stays `getUserSessionNonce(email)` (HKDF salt, not a secret) because every existing record was sealed under it; an account that held records before its first envelope keeps its key as DEK, so the session key is byte-identical and nothing is re-encrypted. */
export async function deriveSessionMaterial(bundle: UnwrappedBundle, email: string): Promise<SessionKeyMaterial> {
  const sessionNonce = await getUserSessionNonce(email);
  const masterKey = await importHkdf(bundle.dek);
  const sessionKey = await deriveSessionKey(masterKey, sessionNonce);
  const fallbackSessionKey = bundle.fallback ? await deriveSessionKey(await importHkdf(bundle.fallback), sessionNonce) : null;
  const legacySessionKey = bundle.legacy ? await deriveSessionKey(await importHkdf(bundle.legacy), sessionNonce) : null;
  return {
    masterKey,
    masterKeyRaw: bundle.dek,
    sessionKey,
    fallbackSessionKey,
    fallbackMasterKeyRaw: bundle.fallback,
    legacySessionKey,
    legacyMasterKeyRaw: bundle.legacy,
    sessionNonce,
  };
}
