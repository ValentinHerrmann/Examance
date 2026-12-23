/** What the teacher confirmed stays as it is through further agent suggestions, whatever the app saves in between (docs/dev/agent_bridge.md "Who wrote last"). */
import { beforeEach, describe, expect, it } from 'vitest';
import { GRADE_ENTRY_CODEC, SCORE_CODEC, sealRecord } from '#lib/crypto/recordCodec';
import { decryptGradeEntry, decryptScore } from '#lib/db/dbEncryption';
import type { ExerciseRecord, ExerciseScoreRecord, GradeEntryRecord } from '#lib/db/schema';
import { agentEntryBlocked, confirmedAgent, isUnconfirmedAgentEntry } from '#lib/gradebook/agentGrades';
import { confirmAgentPart, isUnconfirmedAgentPart, isUnconfirmedAgentScore } from '#lib/grading/agentSuggestions';
import { rowFromMarks } from '../bridge/tools/annotations';
import { exerciseView } from '../bridge/tools/results';
import { blockedExercise, blockedPart, planSuggestions } from '../bridge/tools/scores';

const AT = '2026-12-23T10:00:00Z';
const PART = (n: string) => String.raw`\begin{Teilaufgabe}{${n}}\BE\BE\end{Teilaufgabe}`;
const EX = { id: 'ex', maxPoints: 6, questionType: 'free_text', latexBody: [PART('A'), PART('B'), PART('C')].join('\n') } as unknown as ExerciseRecord;
const WHOLE = { id: 'ex', maxPoints: 6, questionType: 'free_text', latexBody: 'x' } as unknown as ExerciseRecord;
let key: CryptoKey;

beforeEach(async () => {
  key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(5), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
});

/** A row as stored and opened again; *byAgent* = the server recorded an agent token as its writer. */
const stored = async (row: ExerciseScoreRecord, byAgent: boolean) => decryptScore({ ...(await sealRecord(row, key, SCORE_CODEC)), ...(byAgent ? { agentTokenAt: AT } : {}) }, key);

/** The agent suggests points; returns the stored row, or the reason it was refused. */
async function suggest(row: ExerciseScoreRecord | undefined, points: Record<string, number>): Promise<ExerciseScoreRecord | string> {
  const { records, skipped } = planSuggestions('sub', new Map([['ex', EX]]), row ? [row] : [], [{ exercise_id: 'ex', part_scores: points, confidence: 'sure', note: 'n' }]);
  return records[0] ? stored(records[0], true) : skipped[0].reason;
}
const row = (r: ExerciseScoreRecord | string): ExerciseScoreRecord => {
  if (typeof r === 'string') throw new Error(r);
  return r;
};
/** The teacher sets and confirms one part; the app saves. */
const confirm = (r: ExerciseScoreRecord, part: string, points: number) =>
  stored({ ...r, partScores: { ...r.partScores, [part]: points }, omrMeta: confirmAgentPart(r.omrMeta!, part, ['a', 'b', 'c'], AT) }, false);

describe('parts the teacher confirmed', () => {
  it('keep their points through app saves and any number of further suggestions', async () => {
    let r = await confirm(row(await suggest(undefined, { a: 2, b: 0, c: 0 })), 'a', 1);
    for (const b of [1, 2]) {
      r = row(await suggest(r, { a: 2, b, c: 1 }));
      expect(r.partScores).toEqual({ a: 1, b, c: 1 });
      expect(isUnconfirmedAgentPart(r.omrMeta, 'a')).toBe(true);
      // The open sheet saves itself without a new confirmation.
      r = await stored(r, false);
      expect(r.partScores?.a).toBe(1);
      expect(isUnconfirmedAgentPart(r.omrMeta, 'a')).toBe(true);
      expect(blockedPart(r, 'a')).toMatch(/^already_confirmed/);
      expect(blockedPart(r, 'b')).toBeNull();
      expect(exerciseView(EX, r).parts?.[0]).toMatchObject({ label: 'a', points: 1, confirmed: false, locked_for_ai: true });
    }
    // A second part joins; the first stays locked.
    r = row(await suggest(await confirm(r, 'b', 0.5), { a: 2, b: 2, c: 2 }));
    expect(r.partScores).toEqual({ a: 1, b: 0.5, c: 2 });
    expect(r.score).toBe(3.5);
  });

  it('keep their points when the agent marks another part or the exercise as a whole', async () => {
    const base = await stored(row(await suggest(await confirm(row(await suggest(undefined, { a: 2, b: 0, c: 0 })), 'a', 1), { a: 2, b: 1, c: 1 })), false);
    for (const partLabel of ['b', undefined]) {
      const stamp = { tool: 'check_full' as const, points: [{ x: 1, y: 1 }], color: 'red', exerciseId: 'ex', source: 'agent' as const, id: 'm', partLabel };
      const marked = await stored(rowFromMarks(EX, [stamp], base, 'sub', { note: 'n', sure: true }), true);
      expect(marked.partScores?.a).toBe(1);
      expect(blockedPart(await stored(marked, false), 'a')).toMatch(/^already_confirmed/);
    }
  });

  it('leave nothing to suggest once each was confirmed on its own', async () => {
    let r = await confirm(row(await suggest(undefined, { a: 2, b: 2, c: 2 })), 'a', 1);
    r = await confirm(row(await suggest(r, { a: 2, b: 2, c: 2 })), 'b', 1);
    r = await confirm(r, 'c', 1);
    expect(isUnconfirmedAgentScore(r.omrMeta)).toBe(true);
    expect(await suggest(r, { a: 2, b: 2, c: 2 })).toMatch(/^already_confirmed/);
    expect(exerciseView(EX, r).locked_for_ai).toBe(true);
    // Confirming the first part again settles the exercise.
    expect(isUnconfirmedAgentScore((await confirm(r, 'a', 1)).omrMeta)).toBe(false);
  });
});

describe('whole exercises and grades', () => {
  it.each([
    ['confirmed', { source: 'agent' as const, confidence: 'high' as const, reviewedAt: AT }],
    ['another source', { source: 'manual' as const, confidence: 'high' as const }],
    ['no source', undefined],
  ])('stay locked for the agent after the app saved the row (%s)', async (_name, omrMeta) => {
    const opened = await stored({ id: 'r', submissionId: 'sub', exerciseId: 'ex', score: 4, omrMeta }, true);
    expect(isUnconfirmedAgentScore(opened.omrMeta)).toBe(true);
    for (const r of [opened, await stored(opened, false)]) expect(blockedExercise(WHOLE, r)).toMatch(/^already_confirmed/);
  });

  it('leave the agent its own open suggestion', async () => {
    const opened = await stored({ id: 'r', submissionId: 'sub', exerciseId: 'ex', score: 4, omrMeta: { source: 'agent', confidence: 'high' } }, true);
    expect(blockedExercise(WHOLE, await stored(opened, false))).toBeNull();
  });

  it('keep a grade the teacher confirmed or gave', async () => {
    const open = { note: 'n', at: AT };
    const reopened = async (entry: GradeEntryRecord, byAgent: boolean) => decryptGradeEntry({ ...(await sealRecord(entry, key, GRADE_ENTRY_CODEC)), ...(byAgent ? { agentTokenAt: AT } : {}) }, key);
    const entry: GradeEntryRecord = { id: 'g', itemId: 'i', studentId: 's', value: 2 };
    for (const agent of [confirmedAgent(open, AT), undefined]) {
      const opened = await reopened({ ...entry, agent }, true);
      expect(isUnconfirmedAgentEntry(opened)).toBe(true);
      expect(agentEntryBlocked(await reopened(opened, false))).not.toBeNull();
    }
    expect(agentEntryBlocked(await reopened(await reopened({ ...entry, agent: open }, true), false))).toBeNull();
  });
});
