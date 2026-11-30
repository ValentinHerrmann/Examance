/** Round 9 of the connector (issue #361): text marks over up to three lines, the closing remark below the score table, and its PDF gate. */
import { describe, expect, it } from 'vitest';
import type { OmrPageTemplate } from '../src/lib/db/schema';
import type { VectorStroke } from '../src/lib/grading/gradingStore';
import { markBox, markLines, TEXT_LINE_HEIGHT } from '../src/lib/grading/strokeGeometry';
import { assertNoOpenAgentRemark, confirmRemark, findRemark, hasOpenAgentRemark, remarkAnchor, setRemark } from '../src/lib/grading/closingRemark';
import { strokesToMarks } from '../bridge/marks';
import { markText } from '../bridge/tools/annotations';

const pages = [{ width: 1190, height: 1684 }];
const template = [
  {
    pageWidthPt: 595,
    pageHeightPt: 842,
    bubbles: [],
    fiducials: [],
    scoreBoxes: [
      { box: 'task', position: 1, rect: [500, 700, 540, 720] },
      { box: 'cell', position: 1, rect: [70, 600, 120, 630] },
      { box: 'grade', rect: [220, 600, 300, 630] },
    ],
  },
] as unknown as OmrPageTemplate[];

describe('multi-line text marks', () => {
  it('wraps at word boundaries and keeps explicit breaks', () => {
    expect(markLines('Einheit fehlt: richtig wäre 0,47 m/s, weil die Strecke geteilt wird')).toEqual(['Einheit fehlt: richtig wäre 0,47 m/s,', 'weil die Strecke geteilt wird']);
    expect(markLines('a\n\nb')).toEqual(['a', 'b']);
  });

  it('cuts a word longer than a line', () => {
    expect(markLines('x'.repeat(45))).toEqual(['x'.repeat(40), 'x'.repeat(5)]);
  });

  it('covers every line in the mark box', () => {
    const one = markBox({ tool: 'text', points: [{ x: 0, y: 100 }], text: 'a', fontPx: 30 })!;
    const three = markBox({ tool: 'text', points: [{ x: 0, y: 100 }], text: 'a\nb\nc', fontPx: 30 })!;
    expect(three.bottom - one.bottom).toBe(2 * TEXT_LINE_HEIGHT * 30);
  });

  it('accepts three lines in the connector and refuses a fourth or a tab', () => {
    expect(markText.safeParse('eins\nzwei\ndrei').success).toBe(true);
    expect(markText.safeParse('eins\nzwei\ndrei\nvier').success).toBe(false);
    expect(markText.safeParse('a\tb').success).toBe(false);
  });
});

describe('closing remark', () => {
  it('sits below the score table, ending flush with its right edge', () => {
    const a = remarkAnchor(template, pages, 'Super!');
    expect(a.page).toBe(1);
    expect(a.x).toBe(612);
    const tableBottom = ((842 - 600) / 842) * 1684;
    expect(a.y - 0.78 * a.fontPx).toBeGreaterThan(tableBottom);
    const box = markBox({ tool: 'text', remark: true, points: [{ x: a.x, y: a.y }], text: 'Super!', fontPx: a.fontPx })!;
    expect(box.right).toBeLessThanOrEqual(a.x + 6);
    expect(box.left).toBeLessThan(a.x - 50);
  });

  it('stays below a table at the foot of the page, shrinking the font to the room left', () => {
    const low = [{ ...template[0], scoreBoxes: [{ box: 'cell', position: 1, rect: [70, 20, 120, 50] }] }] as unknown as OmrPageTemplate[];
    const a = remarkAnchor(low, pages, 'Gute Ideen, rechne sorgfältiger!');
    expect(a.y - 0.78 * a.fontPx).toBeGreaterThan(((842 - 20) / 842) * 1684);
    // Regressions: the descenders were cut at the page edge, and the remark shrank to an unreadable size.
    expect(a.y + 0.3 * a.fontPx).toBeLessThanOrEqual(1684);
    expect(a.fontPx).toBeGreaterThanOrEqual(0.75 * 30);
  });

  it('shrinks a long remark to the table width, by at most a quarter', () => {
    expect(remarkAnchor(template, pages, 'x'.repeat(80)).fontPx).toBe(23);
  });

  it('falls back to the bottom of page 1 without a score table', () => {
    const a = remarkAnchor(null, pages, 'Super!');
    expect(a.page).toBe(1);
    expect(a.y > 1600).toBe(true);
  });

  it('replaces the old remark, removes it with empty text and keeps an unchanged layer', () => {
    const anchor = remarkAnchor(template, pages, 'Toll!');
    const one = setRemark([], 'Toll!', anchor, { source: 'agent', id: 'r1' });
    expect(one).toHaveLength(1);
    expect(setRemark(one, 'Toll!', anchor, { source: 'agent', id: 'r2' })).toBe(one);
    const teacher = setRemark(one, 'Schön!', anchor);
    expect(findRemark(teacher)?.source).toBeUndefined();
    expect(setRemark(teacher, '  ', anchor)).toHaveLength(0);
  });

  it('blocks PDFs until the teacher confirms an AI remark', () => {
    const layer = setRemark([], 'Super!', remarkAnchor(null, pages, 'Super!'), { source: 'agent', id: 'r1' });
    expect(hasOpenAgentRemark(layer)).toBe(true);
    expect(() => assertNoOpenAgentRemark(layer)).toThrow();
    const confirmed = confirmRemark(layer, '2026-11-30T10:00:00Z');
    expect(hasOpenAgentRemark(confirmed)).toBe(false);
    expect(() => assertNoOpenAgentRemark(confirmed)).not.toThrow();
  });

  it('shows the remark flag in annotations_get', () => {
    const layer: VectorStroke[] = setRemark([], 'Super!', remarkAnchor(null, pages, 'Super!'));
    expect(strokesToMarks(layer, pages)[0].remark).toBe(true);
  });
});
