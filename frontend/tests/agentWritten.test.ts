import 'fake-indexeddb/auto'; // In-memory IndexedDB — must precede the Dexie module
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('#lib/api/client', async (original) => ({ ...(await original<object>()), api: { get: vi.fn(), put: vi.fn(), post: vi.fn(), delete: vi.fn() } }));

import { api } from '#lib/api/client';
import { GRADE_ENTRY_CODEC, SCORE_CODEC, sealBytes, sealRecord, BYTES_AAD } from '#lib/crypto/recordCodec';
import { openedAgentEntry, openedAgentScore } from '#lib/db/agentWritten';
import { db } from '#lib/db/db';
import type { ExerciseScoreRecord, GradeEntryRecord, SubmissionRecord } from '#lib/db/schema';
import { renderGradedPdf } from '#lib/export/gradedPdf';
import { isUnconfirmedAgentEntry } from '#lib/gradebook/agentGrades';
import { hasUnconfirmedAgentScores } from '#lib/grading/agentSuggestions';
import { assertLayerChecked } from '#lib/grading/annotationLayer';
import { mergeServerLayer } from '#lib/grading/annotationMerge';
import { gradeEntryRepository } from '#lib/repositories/gradebookRepository';
import { scoreToApi } from '#lib/repositories/resultMapping';
import { scoreRepository } from '#lib/repositories/scoreRepository';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { sealedApiWith } from '#lib/repositories/sealedMapping';
import { storagePolicyStore } from '#lib/stores/storagePolicy';

const AT = '2026-12-23T10:00:00Z';
const mode = (storageMode: 'hybrid' | 'all-server') => storagePolicyStore.setPolicy({ storageMode, latexCompilation: 'local' });
let key: CryptoKey;

beforeEach(async () => {
  vi.clearAllMocks();
  await Promise.all([db.submissions.clear(), db.submissionBlobs.clear(), db.exerciseScores.clear()]);
  key = await crypto.subtle.importKey('raw', new Uint8Array(32).fill(5), { name: 'AES-GCM' }, true, ['encrypt', 'decrypt']);
  mode('all-server');
});

const score = (fields: Partial<ExerciseScoreRecord> = {}): ExerciseScoreRecord => ({ id: 'sc', submissionId: 'sub', exerciseId: 'ex', score: 4, ...fields });
const scoreRow = async (row: ExerciseScoreRecord, agent_token_at: string | null) => ({ ...scoreToApi(await sealRecord(row, key, SCORE_CODEC)), submission_id: 'sub', updated_at: AT, agent_token_at });

describe('a row an agent token wrote last', () => {
  it.each([
    ['without a source', {}],
    ['as the teacher’s', { omrMeta: { source: 'manual', confidence: 'high' } }],
    ['as confirmed', { omrMeta: { source: 'agent', confidence: 'high', reviewedAt: AT, partsReviewedAt: { a: AT } } }],
  ] as [string, Partial<ExerciseScoreRecord>][])('sealed %s stays open until confirmed, also after the app saved it again', async (_name, fields) => {
    vi.mocked(api.get).mockResolvedValue([await scoreRow(score(fields), AT)]);
    const [opened] = await scoreRepository.getByExamId('exam', key);
    expect(opened.score).toBe(4);
    expect(opened.omrMeta?.partsReviewedAt).toBeUndefined();
    expect(hasUnconfirmedAgentScores([opened])).toBe(true);

    await scoreRepository.saveMany('exam', 'sub', [opened], key);
    const sent = (vi.mocked(api.put).mock.calls[0][1] as { scores: object[] }).scores[0];
    vi.mocked(api.get).mockResolvedValue([{ ...sent, submission_id: 'sub', updated_at: AT, agent_token_at: null }]);
    expect(hasUnconfirmedAgentScores(await scoreRepository.getByExamId('exam', key))).toBe(true);
  });

  it('counts once the teacher confirmed it', async () => {
    const confirmed = score({ omrMeta: { source: 'agent', confidence: 'high', reviewedAt: AT } });
    vi.mocked(api.get).mockResolvedValue([await scoreRow(confirmed, null)]);
    expect(hasUnconfirmedAgentScores(await scoreRepository.getByExamId('exam', key))).toBe(false);
  });

  it('leaves an unreadable row as it is', () => {
    const broken = score({ agentTokenAt: AT, decryptFailed: 'error' });
    expect(openedAgentScore(broken)).toBe(broken);
  });

  it('keeps a grade open until confirmed, also after the app saved it again', async () => {
    const entry: GradeEntryRecord = { id: 'g', itemId: 'i', studentId: 's', value: 2, agent: { note: 'n', at: AT, confirmedAt: AT } };
    const wire = async (row: GradeEntryRecord) => ({ id: 'g', item_id: 'i', student_id: 's', ...sealedApiWith(await sealRecord(row, key, GRADE_ENTRY_CODEC), new Uint8Array(16)) });
    vi.mocked(api.get).mockResolvedValue([{ ...(await wire(entry)), agent_token_at: AT }]);
    const [opened] = await gradeEntryRepository.getAll(key);
    expect(opened.value).toBe(2);
    expect(isUnconfirmedAgentEntry(opened)).toBe(true);
    vi.mocked(api.get).mockResolvedValue([{ ...(await wire(opened)), agent_token_at: null }]);
    expect(isUnconfirmedAgentEntry((await gradeEntryRepository.getAll(key))[0])).toBe(true);
    expect(isUnconfirmedAgentEntry(openedAgentEntry({ ...entry, agent: undefined, agentTokenAt: AT }))).toBe(true);
    expect(isUnconfirmedAgentEntry(openedAgentEntry(entry))).toBe(false);
  });
});

describe('a layer an agent token wrote last', () => {
  const layer = async (strokes: object[]) => {
    const { ct, iv } = await sealBytes(key, new TextEncoder().encode(JSON.stringify(strokes)), BYTES_AAD.annotation('sub'));
    return { annotationCt: ct, annotationIv: iv, hasAnnotations: true };
  };
  const paper = (fields: Partial<SubmissionRecord>): SubmissionRecord => ({ id: 'sub', examId: 'exam', pseudonymHmac: 'a'.repeat(64), pseudonymVersion: 2, createdAt: AT, ...fields });

  it('makes the graded PDF wait and names the student', async () => {
    const sub = paper({ ...(await layer([])), annotationAgentAt: AT, scanCt: new Uint8Array([1]), scanIv: new Uint8Array(12) });
    expect(() => assertLayerChecked(sub, 'Ada')).toThrow('Ada');
    expect(() => assertLayerChecked({ annotationAgentAt: undefined })).not.toThrow();
    const scan = await sealBytes(key, new Uint8Array([1]), BYTES_AAD.scan('sub'));
    await expect(renderGradedPdf({ ...sub, scanCt: scan.ct, scanIv: scan.iv }, [], key, { scoreBoxes: null, exercises: [] })).rejects.toThrow(/KI-Agent|AI agent/);
  });

  it('keeps its time in this browser until the app saves or clears the layer', async () => {
    mode('hybrid');
    const first = paper({ ...(await layer([])), annotationAgentAt: AT });
    await submissionRepository.save(first, key);
    const { annotationCt: _ct, annotationIv: _iv, annotationAgentAt: _at, ...bare } = first;
    await submissionRepository.save({ ...bare, totalScore: 3 }, key);
    expect((await submissionRepository.getById('exam', 'sub', key))?.annotationAgentAt).toBe(AT);
    const same = (await submissionRepository.getById('exam', 'sub', key))!;
    await submissionRepository.save({ ...same, totalScore: 4 }, key);
    expect((await submissionRepository.getById('exam', 'sub', key))?.annotationAgentAt).toBe(AT);
    await submissionRepository.save({ ...first, ...(await layer([])) }, key);
    expect((await submissionRepository.getById('exam', 'sub', key))?.annotationAgentAt).toBeUndefined();
  });

  it('brings AI marks into an open sheet as unconfirmed', async () => {
    const mark = { tool: 'stamp', points: [{ x: 1, y: 1 }], pageNumber: 1, color: 'red', exerciseId: 'ex', source: 'agent', id: 'm1', confirmedAt: AT };
    const { annotationCt, annotationIv } = await layer([mark]);
    const b64 = (b: Uint8Array) => btoa(String.fromCodePoint(...b));
    const row = (at: string | null) => ({ id: 'sub', exam_id: 'exam', pseudonym_hmac: 'a'.repeat(64), pseudonym_version: 2, has_scan: false, annotation_ciphertext_b64: b64(annotationCt), annotation_iv_b64: b64(annotationIv), annotation_agent_at: at });
    for (const [at, confirmedAt] of [[AT, undefined], [null, AT]] as const) {
      vi.spyOn(submissionRepository, 'getById').mockResolvedValueOnce((await import('#lib/repositories/resultMapping')).mapApiToSubmissionRecord(row(at), 'exam'));
      vi.mocked(api.get).mockResolvedValueOnce([]);
      const { merged } = await mergeServerLayer('exam', 'sub', [], [], { sessionKey: key, fallbackSessionKey: null });
      expect(merged[0].confirmedAt).toBe(confirmedAt);
    }
  });
});
