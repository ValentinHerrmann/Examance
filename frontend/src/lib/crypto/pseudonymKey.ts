/** Keyed per-exam pseudonyms (S3, issue #177, docs/dev/pseudonym_hmac_and_aad.md). `K_exam = HKDF-SHA-256(data key, "examance-pseudonym-v1", examId)`; a key is `HMAC(K_exam, base(raw))`, keyed over the version-1 value so rows the client only knows hashed can be re-keyed. Never re-key a stored version-2 value: compare rows only through `joinKey`. */

import { get } from 'svelte/store';
import { sessionStore } from '#lib/stores/session';
import { MissingSessionKeyError } from '#lib/db/decryptGuard';
import type { PseudonymVersion } from '#lib/db/schema';
import { keyFromRawWith } from './pseudonymCore';

export { pseudonymBase, serverVersion } from './pseudonymCore';

/** The session's data key; pseudonyms need it. */
export function pseudonymMasterKey(): CryptoKey {
  const key = get(sessionStore).masterKey;
  if (!key) throw new MissingSessionKeyError('pseudonym');
  return key;
}

/** The version-2 key of a fresh raw value (a QR code, a typed id) or of a version-1 value. */
export async function keyFromRaw(examId: string, raw: string): Promise<string> {
  return keyFromRawWith(pseudonymMasterKey(), examId, raw);
}

/** The version-2 key a row stands for, whatever version it was stored at; the one value to compare and join on. */
export async function joinKey(row: {
  examId: string;
  pseudonymHmac: string;
  pseudonymVersion?: PseudonymVersion;
}): Promise<string> {
  return row.pseudonymVersion === 2 ? row.pseudonymHmac : keyFromRawWith(pseudonymMasterKey(), row.examId, row.pseudonymHmac);
}

/** `joinKey` of every row, in order, computed in parallel. */
export function joinKeys(rows: readonly Parameters<typeof joinKey>[0][]): Promise<string[]> {
  return Promise.all(rows.map((row) => joinKey(row)));
}
