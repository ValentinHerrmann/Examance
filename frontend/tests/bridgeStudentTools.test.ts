/** The connector's student tools (issue #361): the agent key copy opens what the browser sealed, and suggestions never land where the teacher or the scan reader already decided. */
import { describe, expect, it } from 'vitest';
import { toBase64url, uint8ArrayToBase64 } from '../src/lib/crypto/aesGcm';
import { buildBundle, deriveAgentKek, randomBytes, wrapBundle } from '../src/lib/crypto/keyEnvelope';
import { deriveSessionMaterial } from '../src/lib/crypto/sessionMaterial';
import { SCORE_CODEC, openRecord, sealRecord } from '../src/lib/crypto/recordCodec';
import type { ExerciseRecord, ExerciseScoreRecord } from '../src/lib/db/schema';
import { KeyRing } from '../bridge/keys';
import { blockedBy, blockedPart, keepConfirmedParts, suggestedScore } from '../bridge/tools/scores';

const TEACHER = '7d1c4b52-1b8e-4d1a-9a4e-1a2b3c4d5e6f';
const EMAIL = 'teacher@example.com';

async function agentCopy() {
  const dek = randomBytes(32);
  const keyId = randomBytes(16);
  const keySecret = randomBytes(32);
  const salt = randomBytes(16);
  const wrapped = await wrapBundle(await deriveAgentKek(keySecret, salt), buildBundle(dek, null, null), TEACHER, 'agent', keyId);
  const envelope = {
    teacher_id: TEACHER,
    kdf: 'hkdf',
    kdf_salt_b64: uint8ArrayToBase64(salt),
    kdf_params: {},
    wrapped_bundle_b64: uint8ArrayToBase64(wrapped.wrappedBundle),
    wrap_iv_b64: uint8ArrayToBase64(wrapped.wrapIv),
    key_id_b64: uint8ArrayToBase64(keyId),
  };
  const api = { get: async () => envelope } as never;
  const config = (secret: string | null) => ({ keySecret: secret }) as never;
  return { dek, keySecret: toBase64url(keySecret), api, config };
}

describe('connector key ring', () => {
  it('opens a score the browser sealed under the same account key', async () => {
    const { dek, keySecret, api, config } = await agentCopy();
    const browser = await deriveSessionMaterial({ dek, fallback: null, legacy: null }, EMAIL);
    const row: ExerciseScoreRecord = { id: 'r1', submissionId: 's1', exerciseId: 'e1', score: 3 };
    const sealed = await sealRecord(row, browser.sessionKey, SCORE_CODEC);

    const keys = await new KeyRing(api, config(keySecret), EMAIL).get();
    const stored: ExerciseScoreRecord = { id: 'r1', submissionId: 's1', exerciseId: 'e1', payloadCt: sealed.payloadCt, payloadIv: sealed.payloadIv };
    const opened = await openRecord(stored, keys.key, SCORE_CODEC);
    expect(opened.score).toBe(3);
    expect(opened.decryptFailed).toBeUndefined();
  });

  it('refuses a wrong key part and a token without one', async () => {
    const { api, config } = await agentCopy();
    await expect(new KeyRing(api, config(toBase64url(randomBytes(32))), EMAIL).get()).rejects.toThrow(/does not open/);
    await expect(new KeyRing(api, config(null), EMAIL).get()).rejects.toThrow(/no key part/);
  });
});

describe('scores_suggest guards', () => {
  const text = { id: 'e1', maxPoints: 4, questionType: 'free_text', latexBody: String.raw`Erkläre. \BE\BE\BE\BE` } as ExerciseRecord;
  const parts = { id: 'e2', maxPoints: 5, questionType: 'free_text', latexBody: String.raw`\begin{Teilaufgabe}{Eins}\BE\BE\end{Teilaufgabe}
\begin{Teilaufgabe}{Zwei}\BE\BE\BE\end{Teilaufgabe}` } as ExerciseRecord;
  const mc = { id: 'e3', maxPoints: 2, questionType: 'mc', latexBody: '' } as ExerciseRecord;
  const base = { exercise_id: 'e1', confidence: 'sure' as const, note: 'ok' };

  it('writes only over an empty row or an unconfirmed suggestion', () => {
    expect(blockedBy(undefined)).toBeNull();
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e' })).toBeNull();
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', score: 1, omrMeta: { source: 'agent', confidence: 'high' } })).toBeNull();
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', score: 1, omrMeta: { source: 'agent', confidence: 'high', reviewedAt: 't' } })).toMatch(/confirmed/);
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', score: 1 })).toMatch(/teacher/);
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', score: 1, omrMeta: { source: 'omr', confidence: 'high' } })).toMatch(/scan/);
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', decryptFailed: 'error' })).toMatch(/opened/);
    // A cleared teacher value is null in the sealed JSON; ticked options without meta still count as graded.
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', score: null as unknown as undefined, partScores: { a: null } })).toBeNull();
    expect(blockedBy({ id: 'r', submissionId: 's', exerciseId: 'e', selectedOptions: [1] })).toMatch(/teacher/);
  });

  it('checks points against the exercise and refuses MC questions', () => {
    expect(suggestedScore(text, { ...base, points: 3 })).toEqual({ score: 3 });
    expect(() => suggestedScore(text, { ...base, points: 5 })).toThrow(/at most 4/);
    expect(() => suggestedScore(mc, { ...base, points: 1 })).toThrow(/MC/);
  });

  it('needs every part of an exercise with parts', () => {
    expect(() => suggestedScore(parts, { ...base, points: 4 })).toThrow(/part_scores/);
    expect(() => suggestedScore(parts, { ...base, part_scores: { a: 2 } })).toThrow(/missing for b/);
    expect(() => suggestedScore(parts, { ...base, part_scores: { a: 3, b: 1 } })).toThrow(/at most 2/);
    expect(suggestedScore(parts, { ...base, part_scores: { a: 2, b: 1.5 } })).toEqual({ score: 3.5, partScores: { a: 2, b: 1.5 } });
  });
});

// Issue #237: a new suggestion never overwrites a part the teacher already confirmed.
describe('keepConfirmedParts', () => {
  const parts = { id: 'e2', maxPoints: 5, questionType: 'free_text', latexBody: String.raw`\begin{Teilaufgabe}{Eins}\BE\BE\end{Teilaufgabe}
\begin{Teilaufgabe}{Zwei}\BE\BE\BE\end{Teilaufgabe}` } as ExerciseRecord;
  it('keeps the confirmed part and replaces the open one', () => {
    const existing = { id: 'r', submissionId: 's', exerciseId: 'e2', score: 3, partScores: { a: 1, b: 2 }, omrMeta: { source: 'agent' as const, confidence: 'high' as const, partsReviewedAt: { a: 't' } } };
    const kept = keepConfirmedParts(parts, existing, { score: 5, partScores: { a: 2, b: 3 } });
    expect(kept.partScores).toEqual({ a: 1, b: 3 });
    expect(kept.score).toBe(4);
    expect(kept.partsReviewedAt).toEqual({ a: 't' });
    expect(keepConfirmedParts(parts, undefined, { score: 5, partScores: { a: 2, b: 3 } }).partScores).toEqual({ a: 2, b: 3 });
  });

  // The connector placed new orange marks on a part the teacher had already confirmed.
  it('locks a confirmed part for marks, the open part stays writable', () => {
    const row = { id: 'r', submissionId: 's', exerciseId: 'e2', score: 3, partScores: { a: 1, b: 2 }, omrMeta: { source: 'agent' as const, confidence: 'high' as const, partsReviewedAt: { a: 't' } } };
    expect(blockedPart(row, 'a')).toMatch(/^already_confirmed/);
    expect(blockedPart(row, 'b')).toBeNull();
    expect(blockedPart(undefined, 'a')).toBeNull();
  });
});
