/** `annotations_set` against a teacher grading at the same time (issue #459): a confirmation or teacher score saved while the agent marks is never overwritten. */
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ExerciseRecord, ExerciseScoreRecord } from '../src/lib/db/schema';
import { pagePixels } from '../bridge/marks';

const io = vi.hoisted(() => ({ loadScores: vi.fn(), readScan: vi.fn(), writeLayer: vi.fn(), writeAgentRows: vi.fn() }));
vi.mock('../bridge/results', async (orig) => ({ ...(await orig<typeof import('../bridge/results')>()), loadScores: io.loadScores }));
vi.mock('../bridge/tools/scores', async (orig) => ({ ...(await orig<typeof import('../bridge/tools/scores')>()), writeAgentRows: io.writeAgentRows }));
vi.mock('../bridge/scanAccess', async (orig) => ({
  ...(await orig<typeof import('../bridge/scanAccess')>()),
  loadTarget: async () => ({ exam: { id: EXAM }, sub: { id: SUB }, own: [EX] }),
  pinnedLayout: async () => null,
  readScan: io.readScan,
  writeLayer: io.writeLayer,
}));

import { registerAnnotationTools } from '../bridge/tools/annotations';

const EXAM = '22222222-2222-4222-8222-222222222222';
const SUB = '33333333-3333-4333-8333-333333333333';
const EX = { id: '11111111-1111-4111-8111-111111111111', maxPoints: 4, questionType: 'free_text', latexBody: '' } as unknown as ExerciseRecord;
const confirmed: ExerciseScoreRecord = { id: 'r', submissionId: SUB, exerciseId: EX.id, score: 1, omrMeta: { source: 'agent', confidence: 'high', reviewedAt: 't' } };
const teacherScore: ExerciseScoreRecord = { id: 'r', submissionId: SUB, exerciseId: EX.id, score: 2 };

type Handler = (args: unknown) => Promise<{ content: { text: string }[]; isError?: boolean }>;

function annotationsSet() {
  const tools = new Map<string, Handler>();
  const scopes = new Set(['scans:read', 'scores:write', 'results:read', 'annotations:write']);
  const ctx = { server: { registerTool: (name: string, _c: unknown, h: Handler) => tools.set(name, h) }, api: { requests: 0 }, config: {}, scopes, requested: scopes, notice: () => '' } as never;
  registerAnnotationTools(ctx);
  return tools.get('annotations_set')!({ exam_id: EXAM, submission_id: SUB, exercise_id: EX.id, marks: [{ tool: 'check_full', page: 1, x: 0.5, y: 0.5 }], confidence: 'sure', note: 'ok' });
}

describe('annotations_set while the teacher grades', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    io.readScan.mockResolvedValue({ strokes: [], iv: 'iv', pdf: new Uint8Array(), pages: [pagePixels(595.28, 841.89)] });
    io.writeAgentRows.mockResolvedValue([]);
  });

  it('stops on the retry after a 412 when the teacher confirmed the exercise meanwhile', async () => {
    io.loadScores.mockResolvedValueOnce([]).mockResolvedValue([confirmed]);
    io.writeLayer.mockResolvedValue(false);
    const res = await annotationsSet();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/^already_confirmed/);
    expect(io.writeLayer).toHaveBeenCalledTimes(1);
    expect(io.writeAgentRows).not.toHaveBeenCalled();
  });

  it('keeps a teacher score saved between the marks and the score row', async () => {
    io.loadScores.mockResolvedValueOnce([]).mockResolvedValue([teacherScore]);
    io.writeLayer.mockResolvedValue(true);
    const res = await annotationsSet();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/points were not changed/);
    expect(io.writeAgentRows).not.toHaveBeenCalled();
  });

  it('writes the stamped row when nobody graded meanwhile', async () => {
    io.loadScores.mockResolvedValue([]);
    io.writeLayer.mockResolvedValueOnce(false).mockResolvedValue(true);
    const res = await annotationsSet();
    expect(res.isError).toBeUndefined();
    expect(io.writeAgentRows).toHaveBeenCalledTimes(1);
    expect(io.writeAgentRows.mock.calls[0][3]).toMatchObject([{ exerciseId: EX.id, score: 1, omrMeta: { source: 'agent' } }]);
  });

  it('reports the points as skipped when the score row changed after the last read', async () => {
    io.loadScores.mockResolvedValue([]);
    io.writeLayer.mockResolvedValue(true);
    io.writeAgentRows.mockResolvedValue([EX.id]);
    const res = await annotationsSet();
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/^changed_meanwhile.*points were not changed/s);
    expect(io.writeAgentRows).toHaveBeenCalledTimes(1);
    expect(io.writeAgentRows.mock.calls[0][4]).toEqual([]);
  });
});
