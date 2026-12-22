/** Proof that a key is the account's: it opens what the account already sealed. */
import { api } from '#lib/api/client';
import { base64ToUint8Array } from '#lib/crypto/aesGcm';
import type { UnwrappedBundle } from '#lib/crypto/keyEnvelope';
import { aadFor, BYTES_AAD, openBytes } from '#lib/crypto/recordCodec';
import { deriveSessionMaterial } from '#lib/crypto/sessionMaterial';
import { canaryOf } from '#lib/db/workspace';

interface Sealed {
  ct: Uint8Array;
  iv: Uint8Array;
  aad?: Uint8Array;
}

interface SealedRow {
  payload_ciphertext_b64: string;
  payload_iv_b64: string;
}

const sealed = (row: SealedRow, aad: Uint8Array): Sealed => ({
  ct: base64ToUint8Array(row.payload_ciphertext_b64),
  iv: base64ToUint8Array(row.payload_iv_b64),
  aad,
});

/** One record of each kind that reaches the server in every storage mode or carries its own id: the newest exam statistics, the last changed student, and this browser's canary. */
async function samples(teacherId: string, email: string): Promise<Sealed[]> {
  const [statistics, students, canary] = await Promise.all([
    api.get<(SealedRow & { exam_id: string })[]>('/statistics', { silentError: true }),
    api.get<(SealedRow & { id: string; updated_at: string })[]>('/roster/students', { silentError: true }),
    canaryOf(teacherId, email),
  ]);
  const student = [...students].sort((a, b) => b.updated_at.localeCompare(a.updated_at))[0];
  return [
    // The server lists the newest first.
    statistics[0] && sealed(statistics[0], BYTES_AAD.examStats(statistics[0].exam_id)),
    student && sealed(student, aadFor('rosterStudent', student.id)),
    canary,
  ].filter((s): s is Sealed => !!s);
}

/** True only if the account has a sealed record to check and the key opens every sample; a failed read throws. */
export async function opensExistingRecords(bundle: UnwrappedBundle, teacherId: string, email: string): Promise<boolean> {
  const records = await samples(teacherId, email);
  if (records.length === 0) return false;
  const keys = await deriveSessionMaterial(bundle, email);
  try {
    await Promise.all(records.map((r) => openBytes(keys.sessionKey, r.ct, r.iv, r.aad, [keys.fallbackSessionKey, keys.legacySessionKey])));
    return true;
  } catch {
    return false;
  }
}
