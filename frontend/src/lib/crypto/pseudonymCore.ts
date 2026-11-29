/** Pure core of the keyed pseudonyms (issue #177, #361): every function takes the data key explicitly, so the agent bridge shares it; the browser goes through `crypto/pseudonymKey.ts`. */

import { hmacSha256Hex } from './hmac';
import type { PseudonymVersion } from '#lib/db/schema';
import { sha256Hex } from './hex';

const encoder = new TextEncoder();
const SALT = encoder.encode('examance-pseudonym-v1');

/** Per data key, per exam; dropped with the key, since nothing else holds it. */
const cache = new WeakMap<CryptoKey, Map<string, Promise<CryptoKey>>>();

/** `K_exam = HKDF-SHA-256(data key, "examance-pseudonym-v1", lower-cased examId)` as an HMAC key. */
export function examPseudonymKey(master: CryptoKey, examId: string): Promise<CryptoKey> {
  let perExam = cache.get(master);
  if (!perExam) {
    perExam = new Map();
    cache.set(master, perExam);
  }
  const id = examId.toLowerCase();
  let key = perExam.get(id);
  if (!key) {
    key = crypto.subtle.deriveKey(
      { name: 'HKDF', hash: 'SHA-256', salt: SALT, info: encoder.encode(id) },
      master,
      { name: 'HMAC', hash: 'SHA-256', length: 256 },
      false,
      ['sign']
    );
    const map = perExam;
    key.catch(() => map.delete(id));
    perExam.set(id, key);
  }
  return key;
}

/** The version-1 form, exactly as older builds sent it: any 64-character value passes through, anything else is hashed. */
export async function pseudonymBase(value: string): Promise<string> {
  return value?.length === 64 ? value : sha256Hex(value ?? '');
}

/** The version-2 key of a raw or version-1 value under an explicit data key. */
export async function keyFromRawWith(master: CryptoKey, examId: string, raw: string): Promise<string> {
  return hmacSha256Hex(await pseudonymBase(raw), await examPseudonymKey(master, examId));
}

/** The version-2 key a row stands for, under an explicit data key. */
export async function joinKeyWith(
  master: CryptoKey,
  row: { examId: string; pseudonymHmac: string; pseudonymVersion?: PseudonymVersion }
): Promise<string> {
  return row.pseudonymVersion === 2 ? row.pseudonymHmac : keyFromRawWith(master, row.examId, row.pseudonymHmac);
}

/** The version a server row or exam reports; older servers send none, which means 1. */
export function serverVersion(raw: { pseudonym_version?: number }): PseudonymVersion {
  return raw.pseudonym_version === 2 ? 2 : 1;
}
