import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/workers/spawn', () => ({ spawnOmrWorker: vi.fn() }));
vi.mock('#lib/pdf/pdfjs', () => ({ loadPdfjs: vi.fn() }));

import { staleDetection } from '#lib/grading/mcRerun';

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
});
