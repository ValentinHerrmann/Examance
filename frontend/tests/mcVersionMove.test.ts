import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/workers/spawn', () => ({ spawnOmrWorker: vi.fn() }));
vi.mock('#lib/pdf/pdfjs', () => ({ loadPdfjs: vi.fn() }));
// The target version has no MC template, so nothing can be read with its layout.
vi.mock('#lib/grading/omrTemplatePins', () => ({ versionCandidatesLoader: () => async () => ({ candidates: [] }) }));
vi.mock('#lib/grading/mcExamLoad', () => ({ loadExamMcExercises: vi.fn(async () => []) }));
vi.mock('#lib/grading/omrTemplatePrep', () => ({ loadExamCompileContext: vi.fn(async () => ({ exercises: [], libraryExercises: [], mcGroups: [] })) }));
vi.mock('#lib/repositories/submissionRepository', () => ({
  submissionRepository: { getById: vi.fn(async () => ({ id: 'sub-1', examId: 'exam-1', versionId: 'v-a' })), save: vi.fn() },
}));
vi.mock('#lib/repositories/scoreRepository', () => ({ scoreRepository: { getBySubmissionId: vi.fn(async () => []), deleteOne: vi.fn() } }));

import { changeSubmissionVersion, staleDetection, VersionRereadFailed } from '#lib/grading/mcRerun';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import { scoreRepository } from '#lib/repositories/scoreRepository';

describe('moving a paper to another version keeps checked answers (issues #339, #348)', () => {
  const own = new Set(['ex-shared']);
  const detected = { run: {} } as never;
  const reviewed = { run: {}, reviewedAt: '2026-11-29T10:00:00Z' } as never;

  it('trashes only unchecked detections of questions the new version lacks', () => {
    expect(staleDetection({ exerciseId: 'ex-old', omrMeta: detected }, own)).toBe(true);
    expect(staleDetection({ exerciseId: 'ex-shared', omrMeta: detected }, own)).toBe(false);
    expect(staleDetection({ exerciseId: 'ex-old', omrMeta: undefined }, own)).toBe(false);
    expect(staleDetection({ exerciseId: 'ex-old', omrMeta: reviewed }, own)).toBe(false);
  });

  // Regression (#462): a failed re-read still saved the new version and trashed the old detections.
  it('leaves the paper as it was when the new version cannot be read', async () => {
    const key = {} as CryptoKey;
    await expect(changeSubmissionVersion('exam-1', 'sub-1', 'v-b', key)).rejects.toBeInstanceOf(VersionRereadFailed);
    expect(submissionRepository.save).not.toHaveBeenCalled();
    expect(scoreRepository.deleteOne).not.toHaveBeenCalled();
  });
});

