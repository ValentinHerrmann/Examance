/** AI marks on scans (issue #361, round 6): orange until confirmed, merged after a 412, never over teacher marks, placed as page fractions in the viewer's pixels, and the connector's start commands. */
import { describe, expect, it } from 'vitest';
import type { ExerciseRecord, OmrScoreMeta } from '../src/lib/db/schema';
import type { VectorStroke } from '../src/lib/grading/gradingStore';
import { confirmAgentStrokes, isUnconfirmedAgentStroke, mergeAgentStrokes } from '../src/lib/grading/agentSuggestions';
import { carriedMcState } from '../src/lib/grading/gradingSheet';
import { connectorSnippets } from '../src/lib/agents/connectorSnippets';
import { marksToStrokes, pagePixels, replaceAgentMarks } from '../bridge/marks';
import { layoutAreas } from '../bridge/layout';
import { rowFromMarks } from '../bridge/tools/annotations';

const teacher: VectorStroke = { tool: 'check_full', points: [{ x: 10, y: 10 }], color: '#ef4444', exerciseId: 'e1', pageNumber: 1 };
const ai = (id: string, extra: Partial<VectorStroke> = {}): VectorStroke => ({ ...teacher, id, source: 'agent', ...extra });
let n = 0;
const nextId = () => `n${++n}`;

describe('AI marks in the grade page', () => {
  it('counts only unconfirmed agent strokes as unconfirmed', () => {
    expect(isUnconfirmedAgentStroke(teacher)).toBe(false);
    expect(isUnconfirmedAgentStroke(ai('a'))).toBe(true);
    expect(isUnconfirmedAgentStroke(ai('a', { confirmedAt: 'x' }))).toBe(false);
  });

  it('confirms every AI mark of the exercise and leaves the rest', () => {
    const layer = [teacher, ai('a'), ai('b', { exerciseId: 'e2' })];
    const out = confirmAgentStrokes(layer, 'e1', 'now');
    expect(out.map((s) => s.confirmedAt)).toEqual([undefined, 'now', undefined]);
    expect(confirmAgentStrokes([teacher], 'e1', 'now')).toEqual([teacher]);
  });

  it('merges what the agent added and removed since the page read the layer', () => {
    const base = [ai('kept'), ai('gone')];
    const local = [teacher, ai('kept'), ai('gone'), ai('gone2', { confirmedAt: 'x' })];
    const server = [ai('kept'), ai('new'), { ...teacher, points: [{ x: 99, y: 99 }] }];
    const ids = mergeAgentStrokes(local, base, server).map((s) => s.id ?? 'teacher');
    // The teacher's own marks are this tab's; a confirmed mark is never dropped.
    expect(ids).toEqual(['teacher', 'kept', 'gone2', 'new']);
  });

  it('carries AI suggestions with the MC state, so a confirmation is saved (regression)', () => {
    const meta: OmrScoreMeta = { source: 'agent', reviewedAt: 'now' } as OmrScoreMeta;
    const free = { id: 'f', maxPoints: 2, latexContent: '' } as unknown as ExerciseRecord;
    const plain = { id: 'p', maxPoints: 2, latexContent: '' } as unknown as ExerciseRecord;
    const carried = carriedMcState([free, plain], { f: { selectedOptions: [], omrMeta: meta }, p: undefined });
    expect(Object.keys(carried)).toEqual(['f']);
  });
});

describe('connector marks', () => {
  it('maps page fractions to stroke pixels, an upright A3 page at A4 geometry', () => {
    const a4 = pagePixels(595.28, 841.89);
    expect(a4.width).toBeCloseTo(1190.56, 1);
    expect(pagePixels(841.89, 1190.55).width).toBeCloseTo(1190.56, 1);
    expect(pagePixels(841.89, 595.28, 90)).toEqual(a4);
    const [stamp, line] = marksToStrokes(
      [
        { tool: 'check_half', page: 1, x: 0.5, y: 0.25 },
        { tool: 'line', page: 1, points: [{ x: 0, y: 0 }, { x: 1, y: 1 }] },
      ],
      [a4],
      { exerciseId: 'e1', partLabel: 'a' },
      nextId,
    );
    expect(stamp).toMatchObject({ tool: 'check_half', source: 'agent', exerciseId: 'e1', partLabel: 'a', pageNumber: 1 });
    expect(stamp.points[0].x).toBeCloseTo(595.3, 1);
    expect(stamp.points[0].y).toBeCloseTo(421, 0);
    expect(line.points).toHaveLength(2);
    expect(() => marksToStrokes([{ tool: 'wrong', page: 2, x: 0, y: 0 }], [a4], { exerciseId: 'e1' }, nextId)).toThrow(/page 2/);
  });

  it('replaces only its own unconfirmed marks on the target', () => {
    const layer = [teacher, ai('old'), ai('done', { confirmedAt: 'x' }), ai('other', { partLabel: 'b' })];
    const out = replaceAgentMarks(layer, { exerciseId: 'e1' }, [ai('fresh')]);
    expect(out.map((s) => s.id ?? 'teacher')).toEqual(['teacher', 'done', 'other', 'fresh']);
  });

  it('counts the stamps like the teacher and keeps typed points without stamps', () => {
    const ex = { id: 'e1', maxPoints: 4, latexContent: '' } as unknown as ExerciseRecord;
    const stamps = [ai('a', { tool: 'check_full' }), ai('b', { tool: 'check_half' }), ai('c', { tool: 'wrong' })];
    expect(rowFromMarks(ex, stamps, undefined, 's', { note: 'n', sure: false })).toMatchObject({ score: 1.5, omrMeta: { source: 'agent', confidence: 'ambiguous' } });
    const existing = { id: 'r', submissionId: 's', exerciseId: 'e1', score: 3 };
    expect(rowFromMarks(ex, [ai('p', { tool: 'pen' })], existing, 's', { note: 'n', sure: true })).toMatchObject({ id: 'r', score: 3 });
  });

  it('turns the pinned layout into exercise areas per page', () => {
    const page = { pageIndex: 0, pageWidthPt: 595, pageHeightPt: 842, fiducials: [], bubbles: [] };
    const boxes = [
      { box: 'task', position: 1, rect: [500, 700, 560, 720] },
      { box: 'task', position: 2, rect: [500, 300, 560, 320] },
    ];
    const areas = layoutAreas({ pages: [{ ...page, scoreBoxes: boxes as never }], positions: { 1: ['e1'], 2: ['e2'] } });
    expect(areas.map((a) => a.exercise_ids[0])).toEqual(['e1', 'e2']);
    expect(areas[0].bottom).toBe(areas[1].top);
    expect(areas[1].bottom).toBe(1);
  });
});

describe('connector start commands', () => {
  it('quotes the token and puts the student switch after the file path', () => {
    const { cli, json } = connectorSnippets({ frontendUrl: 'https://examance.de', apiUrl: '', token: 'exa_a.b.c', studentData: true });
    expect(cli).toBe("claude mcp add examance -e EXAMANCE_URL=https://examance.de -e EXAMANCE_API_URL=https://examance.de -e EXAMANCE_TOKEN='exa_a.b.c' -- node /path/to/examance-mcp.mjs --allow-student-data");
    expect(JSON.parse(json).mcpServers.examance.args).toEqual(['/path/to/examance-mcp.mjs', '--allow-student-data']);
    expect(connectorSnippets({ frontendUrl: 'https://x', apiUrl: 'https://api.x', token: 'exa_…', studentData: false }).cli).not.toContain('--allow-student-data');
  });
});
