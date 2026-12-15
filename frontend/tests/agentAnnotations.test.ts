/** AI marks on scans (issue #361, rounds 6 and 7): orange until confirmed, merged after a 412, never over teacher marks, placed as page fractions in the viewer's pixels, text marks, layout geometry, overlap warnings, locks, and the connector's start commands. */
import { describe, expect, it } from 'vitest';
import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta } from '../src/lib/db/schema';
import type { VectorStroke } from '../src/lib/grading/gradingStore';
import { confirmAgentStrokes, isUnconfirmedAgentStroke, mergeAgentStrokes } from '../src/lib/grading/agentSuggestions';
import { carriedMcState } from '../src/lib/grading/gradingSheet';
import { connectorSnippets } from '../src/lib/agents/connectorSnippets';
import { marksToStrokes, pagePixels, replaceAgentMarks, strokesToMarks } from '../bridge/marks';
import { freeZones, layoutAreas, overlapWarnings, pageAlignment, pageLayout, placementWarnings } from '../bridge/layout';
import { lockState } from '../bridge/tools/results';
import { markBox } from '../src/lib/grading/strokeGeometry';
import { parseOmrUri } from '../src/lib/grading/omrUri';
import { printedLines } from '../src/lib/grading/printedText';
import { rowFromMarks } from '../bridge/tools/annotations';
import { blockedPart } from '../bridge/tools/scores';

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

  // Issue #460: marking part b dropped the teacher's confirmation of part a and recounted its points from the stamps.
  it('keeps a part the teacher confirmed alone when marking another part', () => {
    const ex = { id: 'e1', maxPoints: 5, questionType: 'free_text', latexBody: String.raw`\begin{Teilaufgabe}{Eins}\BE\BE\end{Teilaufgabe}
\begin{Teilaufgabe}{Zwei}\BE\BE\BE\end{Teilaufgabe}` } as unknown as ExerciseRecord;
    const existing: ExerciseScoreRecord = { id: 'r', submissionId: 's', exerciseId: 'e1', score: 3, partScores: { a: 1, b: 2 }, omrMeta: { source: 'agent', confidence: 'high', partsReviewedAt: { a: 't' } } };
    const layer = [ai('a1', { partLabel: 'a', confirmedAt: 't' }), ai('a2', { partLabel: 'a', confirmedAt: 't' }), ai('b1', { partLabel: 'b' })];
    const row = rowFromMarks(ex, layer, existing, 's', { note: 'n', sure: true });
    expect(row.partScores).toMatchObject({ a: 1, b: 1 });
    expect(row.score).toBe(2);
    expect(row.omrMeta?.partsReviewedAt).toEqual({ a: 't' });
    expect(blockedPart(row, 'a')).toMatch(/^already_confirmed/);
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

describe('round 7: text marks, layout and preview', () => {
  const a4 = pagePixels(595.28, 841.89);

  it('turns a text mark into a stroke and back, and counts no points', () => {
    const [text] = marksToStrokes([{ tool: 'text', page: 1, x: 0.5, y: 0.5, text: '0.47', size: 0.02 }], [a4], { exerciseId: 'e1' }, nextId);
    expect(text).toMatchObject({ tool: 'text', text: '0.47', source: 'agent' });
    expect(text.fontPx).toBeCloseTo(0.02 * a4.height, 0);
    expect(strokesToMarks([text], [a4])[0]).toMatchObject({ tool: 'text', x: 0.5, y: 0.5, text: '0.47', size: 0.02, by: 'ai', confirmed: false });
    const ex = { id: 'e1', maxPoints: 4, latexContent: '' } as unknown as ExerciseRecord;
    expect(rowFromMarks(ex, [text], { id: 'r', submissionId: 's', exerciseId: 'e1', score: 2 }, 's', { note: 'n', sure: true }).score).toBe(2);
  });

  it('removes its own text marks with marks: [] and keeps the teacher text', () => {
    const own = ai('t', { tool: 'text', text: 'x' });
    const teacherText = { ...teacher, tool: 'text' as const, text: 'y' };
    expect(replaceAgentMarks([teacherText, own], { exerciseId: 'e1' }, [])).toEqual([teacherText]);
  });

  it('measures marks for the overlap check', () => {
    const tick = markBox({ tool: 'check_full', points: [{ x: 100, y: 100 }] })!;
    expect(tick.left).toBeLessThan(100 - 14);
    const text = markBox({ tool: 'text', points: [{ x: 100, y: 100 }], text: 'abcd', fontPx: 30 })!;
    expect(text.right - text.left).toBeGreaterThan(60);
    expect(text.bottom).toBeGreaterThan(100);
  });

  it('reads answer field links and keeps older parsers blind to them', () => {
    expect(parseOmrUri('omr://__field__/gap/e1')).toEqual({ kind: 'field', type: 'gap', exerciseId: 'e1' });
    expect(parseOmrUri('omr://__field__/box/unassigned')).toEqual({ kind: 'field', type: 'box' });
    expect(parseOmrUri('omr://__field__/0')).toBeNull();
  });

  it('joins printed text per line and tells code apart', () => {
    const items = [
      { str: 'Compute', transform: [11, 0, 0, 11, 70, 700], width: 40, height: 11, fontName: 'a' },
      { str: 'the sum', transform: [11, 0, 0, 11, 115, 700], width: 40, height: 11, fontName: 'a' },
      { str: 'x = 1', transform: [10, 0, 0, 10, 70, 600], width: 30, height: 10, fontName: 'm' },
    ];
    const lines = printedLines(items, { a: { fontFamily: 'sans-serif' }, m: { fontFamily: 'monospace' } });
    expect(lines.map((l) => l.kind)).toEqual(['text', 'code']);
    expect(lines[0].rect[2]).toBeCloseTo(155, 0);
  });

  it('finds free zones around obstacles and warns with a free spot', () => {
    const tpl = {
      pageIndex: 0,
      pageWidthPt: 595.28,
      pageHeightPt: 841.89,
      fiducials: [],
      bubbles: [],
      answerFields: [],
      printed: [{ kind: 'text' as const, rect: [70, 690, 300, 711] as [number, number, number, number] }],
    };
    const alignment = pageAlignment([tpl], [a4], []);
    expect(alignment[0].aligned).toBe('unmeasured');
    const layout = pageLayout({ pages: [tpl] }, [], alignment);
    const zones = freeZones(layout.obstacles);
    expect(zones.every((z) => !(z.left < layout.printed[0].right && layout.printed[0].left < z.right && z.top < layout.printed[0].bottom && layout.printed[0].top < z.bottom))).toBe(true);
    const onText = marksToStrokes([{ tool: 'check_full', page: 1, x: 0.2, y: 0.17 }], [a4], { exerciseId: 'e1' }, nextId);
    const [warning] = overlapWarnings(onText, [a4], layout, new Map([[1, zones]]));
    expect(warning).toMatchObject({ mark_index: 0, overlaps: 'instruction' });
    const moved = marksToStrokes([{ tool: 'check_full', page: 1, ...warning.suggestion! }], [a4], { exerciseId: 'e1' }, nextId);
    expect(overlapWarnings(moved, [a4], layout, new Map([[1, zones]]))).toEqual([]);
    const inZone = marksToStrokes([{ tool: 'check_full', page: 1, x: 0.5, y: 0.5 }], [a4], { exerciseId: 'e1' }, nextId);
    expect(overlapWarnings(inZone, [a4], layout, new Map([[1, zones]]))).toEqual([]);
  });

  it('warns about marks far from their answer and a wrong stamp without an underline', () => {
    const tpl = {
      pageIndex: 0,
      pageWidthPt: 595.28,
      pageHeightPt: 841.89,
      fiducials: [],
      bubbles: [],
      answerFields: [{ type: 'gap' as const, rect: [100, 600, 300, 612] as [number, number, number, number], exerciseId: 'e1' }],
      printed: [],
    };
    const layout = pageLayout({ pages: [tpl] }, [], pageAlignment([tpl], [a4], []));
    const near = marksToStrokes(
      [
        { tool: 'line', page: 1, points: [{ x: 0.2, y: 0.28 }, { x: 0.4, y: 0.28 }] },
        { tool: 'wrong', page: 1, x: 0.42, y: 0.28 },
      ],
      [a4],
      { exerciseId: 'e1' },
      nextId,
    );
    expect(placementWarnings(near, [a4], layout)).toEqual([]);
    const loose = marksToStrokes([{ tool: 'wrong', page: 1, x: 0.9, y: 0.6 }], [a4], { exerciseId: 'e1' }, nextId);
    expect(placementWarnings(loose, [a4], layout).map((w) => w.problem)).toEqual(['far_from_answer', 'wrong_without_underline']);
  });

  it('reports a page whose shape does not fit the layout', () => {
    const tpl = { pageIndex: 0, pageWidthPt: 595.28, pageHeightPt: 841.89, fiducials: [], bubbles: [] };
    expect(pageAlignment([tpl], [pagePixels(841.89, 595.28)], [])[0].aligned).toBe('mismatch');
  });

  it('marks locked and confirmed exercises for the agent', () => {
    const ex = { id: 'e1', maxPoints: 2, latexContent: '' } as unknown as ExerciseRecord;
    expect(lockState(ex, undefined)).toEqual({ confirmed: false, locked_for_ai: false });
    expect(lockState(ex, { id: 'r', submissionId: 's', exerciseId: 'e1', score: 1 })).toEqual({ confirmed: true, locked_for_ai: true });
    const open = { id: 'r', submissionId: 's', exerciseId: 'e1', score: 1, omrMeta: { source: 'agent', confidence: 'high' } } as ExerciseScoreRecord;
    expect(lockState(ex, open)).toEqual({ confirmed: false, locked_for_ai: false });
    expect(lockState(ex, { ...open, omrMeta: { ...open.omrMeta!, reviewedAt: 'now' } })).toEqual({ confirmed: true, locked_for_ai: true });
  });
});
