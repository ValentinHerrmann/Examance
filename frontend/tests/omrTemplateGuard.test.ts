import { beforeEach, describe, expect, it, vi } from 'vitest';

// A broken capture (no bubbles, a page short of fiducials) is never saved, reused as ready or pinned (issue #456).
vi.mock('../src/lib/latex/compileCache', () => ({ compileWithCache: vi.fn(async () => ({ pdfBytes: new Uint8Array([1]) })) }));
vi.mock('../src/lib/latex/packageSettings', () => ({ getAccountPackages: vi.fn().mockResolvedValue([]) }));
vi.mock('../src/lib/exam/examDocument', () => ({
  buildExamLatex: () => '\\multi{blank}',
  buildExerciseInputs: () => '',
  buildExerciseBlocks: () => [],
}));
vi.mock('../src/lib/exam/examPreview', () => ({ collectExamResources: vi.fn(async () => ({ inline: [], exerciseIds: [] })) }));
vi.mock('../src/lib/latex/logo', () => ({ resolveCompileLogo: vi.fn(async () => undefined) }));
vi.mock('../src/lib/stores/capabilities', async (importOriginal) => ({ ...(await importOriginal<object>()), effectiveLatexCompilation: () => 'local' }));
vi.mock('../src/lib/pdf/pdfjs', () => ({ loadPdfjs: vi.fn() }));
vi.mock('../src/lib/db/dbEncryption', () => ({
  loadOmrTemplateEncrypted: vi.fn(),
  saveOmrTemplateEncrypted: vi.fn(),
  sealOmrTemplatePin: vi.fn(async () => ({ ct: new Uint8Array([1]), iv: new Uint8Array([2]) })),
  openOmrTemplatePin: vi.fn(),
}));
vi.mock('../src/lib/api/client', () => ({ api: { get: vi.fn(), put: vi.fn(), delete: vi.fn() } }));
vi.mock('../src/lib/services/offlineQueue', () => ({ enqueueOrThrow: vi.fn() }));

import { computeOmrTemplateHash, omrTemplateProblem, omrTemplateStatus, prepareOmrTemplate } from '../src/lib/grading/omrTemplatePrep';
import { pinOmrTemplate } from '../src/lib/grading/omrTemplatePins';
import { loadOmrTemplateEncrypted, saveOmrTemplateEncrypted } from '../src/lib/db/dbEncryption';
import { loadPdfjs } from '../src/lib/pdf/pdfjs';
import { api } from '../src/lib/api/client';
import type { ExamRecord, ExerciseRecord, OmrPageTemplate } from '../src/lib/db/schema';

const exam = { id: 'exam-1', teacherId: 't', retentionUntil: '2030-01-01', compilationStatus: 'pending', createdAt: '' } as ExamRecord;
const mc = { id: 'ex-1', questionType: 'mc', latexBody: '\\multi{a}{b}', maxPoints: 2, penalty: 0, orderIndex: 1 } as ExerciseRecord;
const ctx = { exam, exercises: [mc], libraryExercises: [], mcGroups: [] };

const fiducials = [0, 1, 2, 3].map((corner) => ({ corner, rect: [0, 0, 1, 1] }));
const page = (bubbles: number, fids = 4) =>
  ({ pageIndex: 0, pageWidthPt: 595, pageHeightPt: 842, fiducials: fiducials.slice(0, fids), bubbles: Array.from({ length: bubbles }, (_, i) => ({ exerciseId: 'ex-1', optionIndex: i, rect: [0, 0, 1, 1] })) }) as OmrPageTemplate;

/** The compiled blank sheet: one page with *fids* fiducial links and *bubbles* bubble links. */
function capture(bubbles: number, fids = 4) {
  const uris = [...Array.from({ length: fids }, (_, c) => `omr://__fid__/${c}`), ...Array.from({ length: bubbles }, (_, i) => `omr://ex-1/${i}`)];
  const pdfPage = {
    getViewport: () => ({ width: 595, height: 842 }),
    getAnnotations: async () => uris.map((url) => ({ subtype: 'Link', url, rect: [0, 0, 1, 1] })),
    getTextContent: async () => ({ items: [], styles: {} }),
  };
  vi.mocked(loadPdfjs).mockResolvedValue({ getDocument: () => ({ promise: Promise.resolve({ numPages: 1, getPage: async () => pdfPage }) }) } as never);
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(loadOmrTemplateEncrypted).mockResolvedValue(null as never);
});

describe('omrTemplateProblem', () => {
  it('flags no bubbles despite MC and pages short of 4 fiducials', () => {
    expect(omrTemplateProblem([page(0)], 1)).not.toBeNull();
    expect(omrTemplateProblem([page(2, 3)], 1)).not.toBeNull();
    expect(omrTemplateProblem([page(2)], 1)).toBeNull();
    expect(omrTemplateProblem([page(0)], 0)).toBeNull();
  });
});

describe('prepareOmrTemplate', () => {
  it('does not save a capture without bubbles', async () => {
    capture(0);
    const res = await prepareOmrTemplate({ ...ctx, examId: exam.id, key: null });
    expect(res.status).toBe('stale');
    expect(saveOmrTemplateEncrypted).not.toHaveBeenCalled();
  });

  it('does not save a capture with a page short of fiducials', async () => {
    capture(2, 3);
    expect((await prepareOmrTemplate({ ...ctx, examId: exam.id, key: null })).status).toBe('stale');
    expect(saveOmrTemplateEncrypted).not.toHaveBeenCalled();
  });

  it('saves a complete capture', async () => {
    capture(2);
    expect((await prepareOmrTemplate({ ...ctx, examId: exam.id, key: null })).status).toBe('ready');
    expect(saveOmrTemplateEncrypted).toHaveBeenCalledTimes(1);
  });
});

describe('a broken template stored with the current hash', () => {
  beforeEach(async () => {
    const exercisesHash = await computeOmrTemplateHash(ctx);
    vi.mocked(loadOmrTemplateEncrypted).mockResolvedValue({ record: { exercisesHash }, payload: { pages: [page(0)] } } as never);
  });

  it('is reported stale, not ready', async () => {
    expect(await omrTemplateStatus(ctx, null)).toBe('stale');
  });

  it('is captured again and never pinned', async () => {
    capture(0);
    await expect(pinOmrTemplate(ctx, 'printed', null)).rejects.toThrow();
    expect(api.put).not.toHaveBeenCalled();
    expect(saveOmrTemplateEncrypted).not.toHaveBeenCalled();
  });
});
