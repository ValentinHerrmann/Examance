import { describe, expect, it, vi } from 'vitest';

import {
  aadFor,
  BYTES_AAD,
  openBytes,
  openJson,
  openRecord,
  SCORE_CODEC,
  sealBytes,
  sealJson,
  sealRecord,
  STUDENT_CODEC,
  SUBMISSION_CODEC,
} from '../src/lib/crypto/recordCodec';
import type { ExerciseScoreRecord, StudentRecord, SubmissionRecord } from '../src/lib/db/schema';

// Issue #361: the pure codec the agent bridge shares with the browser; AAD strings must stay byte-identical to the format sealed rows carry.
async function aesKey(fill = 7): Promise<CryptoKey> {
  return crypto.subtle.importKey('raw', new Uint8Array(32).fill(fill), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

const text = (b: Uint8Array | undefined) => (b ? new TextDecoder().decode(b) : undefined);
const SUB = 'AAAAAAAA-1111-2222-3333-BBBBBBBBBBBB';
const EX = 'Exercise-ID-9';

describe('recordCodec AAD format', () => {
  it('keeps the `<kind>:v1:<ids>` strings, lower-cased', () => {
    expect(text(aadFor('score', SUB, EX))).toBe('score:v1:aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb:exercise-id-9');
    expect(text(SCORE_CODEC.aad!({ submissionId: SUB, exerciseId: EX } as ExerciseScoreRecord))).toBe('score:v1:aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb:exercise-id-9');
    expect(text(SUBMISSION_CODEC.aad!({ id: SUB } as SubmissionRecord))).toBe('submission:v1:aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb');
    expect(text(STUDENT_CODEC.aad!({ examId: 'E1', pseudonymHmac: 'ABC', pseudonymVersion: 2 } as StudentRecord))).toBe('student:v1:e1:abc');
    expect(STUDENT_CODEC.aad!({ examId: 'E1', pseudonymHmac: 'ABC', pseudonymVersion: 1 } as StudentRecord)).toBeUndefined();
    expect(text(BYTES_AAD.scan(SUB))).toBe('scan:v1:aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb');
    expect(text(BYTES_AAD.annotation(SUB))).toBe('annotation:v1:aaaaaaaa-1111-2222-3333-bbbbbbbbbbbb');
    expect(text(BYTES_AAD.examStats('Exam-1'))).toBe('examStats:v1:exam-1');
    expect(text(BYTES_AAD.omrPin('Exam-1', 'HASH'))).toBe('omrPin:v1:exam-1:hash');
  });
});

describe('recordCodec round trip', () => {
  it('seals a score record and opens it with an explicit key', async () => {
    const key = await aesKey();
    const row: ExerciseScoreRecord = { id: 's1', submissionId: SUB, exerciseId: EX, score: 3.5, selectedOptions: [1] } as ExerciseScoreRecord;
    const sealed = await sealRecord(row, key, SCORE_CODEC);
    expect(sealed.score).toBeUndefined();
    const opened = await openRecord(sealed, key, SCORE_CODEC);
    expect(opened.score).toBe(3.5);
    expect(opened.selectedOptions).toEqual([1]);
    expect(opened.decryptFailed).toBeUndefined();
  });

  it('marks a payload moved to another row and reports it', async () => {
    const key = await aesKey();
    const sealed = await sealRecord({ id: 's1', submissionId: SUB, exerciseId: EX, score: 2 } as ExerciseScoreRecord, key, SCORE_CODEC);
    const onDecryptError = vi.fn();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const moved = await openRecord({ ...sealed, exerciseId: 'other' }, key, SCORE_CODEC, { onDecryptError });
    expect(moved.decryptFailed).toBe('error');
    expect(onDecryptError).toHaveBeenCalledWith('score');
  });

  it('opens bytes and JSON under a fallback key', async () => {
    const [primary, fallback] = [await aesKey(1), await aesKey(2)];
    const { ct, iv } = await sealBytes(fallback, new TextEncoder().encode('%PDF'), BYTES_AAD.scan(SUB));
    expect(text(await openBytes(primary, ct, iv, BYTES_AAD.scan(SUB), [fallback]))).toBe('%PDF');
    await expect(openBytes(primary, ct, iv, BYTES_AAD.scan(SUB))).rejects.toBeTruthy();
    const stats = await sealJson(primary, { mean: 2.1 }, BYTES_AAD.examStats('e1'));
    expect(await openJson(primary, stats.ct, stats.iv, BYTES_AAD.examStats('e1'))).toEqual({ mean: 2.1 });
  });
});
