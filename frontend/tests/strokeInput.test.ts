import { beforeEach, describe, expect, it } from 'vitest';
import { StrokeInput, type StrokeInputView } from '../src/lib/components/grading/strokeInput';
import { gradingStore, type VectorStroke } from '../src/lib/grading/gradingStore';

const mark = (extra: Partial<VectorStroke> = {}): VectorStroke => ({ tool: 'check', points: [{ x: 100, y: 100 }], color: '#ef4444', exerciseId: 'ex1', pageNumber: 1, ...extra });

function setup(initial: VectorStroke[], asks: (() => Promise<boolean> | null) | null = null) {
  let strokes = initial;
  const texts: unknown[] = [];
  const checkpoints: VectorStroke[][] = [];
  const view = {
    strokes: () => strokes,
    persist: (next: VectorStroke[]) => (strokes = next),
    recalcScores: () => {},
    exercises: () => [{ id: 'ex1' }, { id: 'ex2' }],
    pageFromEvent: () => 1,
    mapper: () => (e: { clientX: number; clientY: number }) => ({ x: e.clientX, y: e.clientY }),
    redraw: () => {},
    zoom: { pinchStart: () => {}, pinchMove: () => false, pinchEnd: () => {} },
    scrollBy: () => {},
    onPenDetected: () => {},
    checkpoint: (before: VectorStroke[]) => checkpoints.push(before),
    onScratchOut: () => {},
    askTarget: () => (asks ? asks() : null),
    askText: (_at: unknown, initialEntry?: unknown) => (texts.push(initialEntry ?? 'new'), Promise.resolve(null)),
    textFontPx: () => 30,
    pageSize: () => ({ w: 1000, h: 1000 }),
    hoverChanged: () => {},
    setCursor: () => {},
  } satisfies StrokeInputView;
  const input = new StrokeInput(view);
  const ev = (type: string, x: number, y: number, buttons = 1) => ({ type, pointerId: 1, pointerType: 'mouse', clientX: x, clientY: y, button: 0, buttons, currentTarget: null, target: null, getCoalescedEvents: () => [] }) as unknown as PointerEvent;
  return { input, ev, texts, checkpoints, strokes: () => strokes, setStrokes: (next: VectorStroke[]) => (strokes = next) };
}

beforeEach(() => {
  gradingStore.setDrawTool('check');
  gradingStore.setActivePart('', '');
  gradingStore.setStrokesSubmissionId('sub-1');
  gradingStore.setScoresSubmissionId('sub-1');
});

describe('while a scan loads (#461)', () => {
  it('places no mark: the store still holds the previous student\'s strokes', () => {
    gradingStore.setStrokesSubmissionId(null);
    const t = setup([mark()]);
    t.input.down(t.ev('pointerdown', 300, 300));
    t.input.end(t.ev('pointerup', 300, 300, 0));
    expect(t.strokes()).toHaveLength(1);

    gradingStore.setStrokesSubmissionId('sub-1');
    t.input.down(t.ev('pointerdown', 300, 300));
    t.input.end(t.ev('pointerup', 300, 300, 0));
    expect(t.strokes()).toHaveLength(2);
  });
});

describe('while the scores load (#461)', () => {
  it('places no stamp: the score load would overwrite its score', () => {
    gradingStore.setScoresSubmissionId(null);
    const t = setup([mark()]);
    t.input.down(t.ev('pointerdown', 300, 300));
    t.input.end(t.ev('pointerup', 300, 300, 0));
    expect(t.strokes()).toHaveLength(1);
  });

  it('still takes a pen stroke, which sets no score', () => {
    gradingStore.setScoresSubmissionId(null);
    gradingStore.setDrawTool('pen');
    const t = setup([]);
    t.input.down(t.ev('pointerdown', 300, 300));
    t.input.move(t.ev('pointermove', 340, 320));
    t.input.move(t.ev('pointermove', 380, 360));
    t.input.end(t.ev('pointerup', 380, 360, 0));
    expect(t.strokes()).toHaveLength(1);
  });
});

describe('dragging a placed mark (release review D1-D4, D6)', () => {
  it('a cancelled tap on a text mark does not open the editor (D1)', () => {
    gradingStore.setDrawTool('text');
    const t = setup([mark({ tool: 'text', text: 'hi', fontPx: 30 })]);
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.end(t.ev('pointercancel', 100, 100, 0));
    expect(t.texts).toEqual([]);
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.reset();
    expect(t.texts).toEqual([]);
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.end(t.ev('pointerup', 100, 100, 0));
    expect(t.texts).toHaveLength(1);
  });

  it('a press on a mark that does not travel past the slop places a new stamp (D2)', () => {
    const t = setup([mark()]);
    t.input.down(t.ev('pointerdown', 102, 100));
    t.input.move(t.ev('pointermove', 104, 100));
    t.input.end(t.ev('pointerup', 104, 100, 0));
    expect(t.strokes()).toHaveLength(2);
    expect(t.strokes()[0].points[0]).toEqual({ x: 100, y: 100 });
  });

  it('a real drag moves the stamp and takes the active exercise (D3)', () => {
    gradingStore.setActivePart('ex2', '');
    const t = setup([mark()]);
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.move(t.ev('pointermove', 160, 100));
    t.input.end(t.ev('pointerup', 160, 100, 0));
    expect(t.strokes()).toHaveLength(1);
    expect(t.strokes()[0].points[0].x).toBe(160);
    expect(t.strokes()[0].exerciseId).toBe('ex2');
  });

  it('moving an AI mark keeps it unconfirmed (D4)', () => {
    const t = setup([mark({ source: 'agent', id: 'a1' })]);
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.move(t.ev('pointermove', 160, 100));
    t.input.end(t.ev('pointerup', 160, 100, 0));
    expect(t.strokes()[0]).toMatchObject({ source: 'agent', id: 'a1' });
    expect(t.strokes()[0].confirmedAt).toBeUndefined();
  });

  it('undo after a move returns to the list as it was when the move landed (D6)', async () => {
    let answer: (go: boolean) => void = () => {};
    gradingStore.setActivePart('ex2', '');
    const t = setup([mark()], () => new Promise<boolean>((r) => (answer = r)));
    t.input.down(t.ev('pointerdown', 100, 100));
    t.input.move(t.ev('pointermove', 160, 100));
    t.input.end(t.ev('pointerup', 160, 100, 0));
    const [moved] = t.strokes();
    // A merge adds a mark while the question is open.
    const added = mark({ points: [{ x: 500, y: 500 }], source: 'agent', id: 'a1' });
    t.setStrokes([moved, added]);
    answer(true);
    await Promise.resolve();
    await Promise.resolve();
    expect(t.checkpoints).toHaveLength(1);
    expect(t.checkpoints[0]).toEqual([moved, added]);
  });
});

describe('the hover shadow (release review D7, D8)', () => {
  it('goes when the pages scroll or zoom under a resting pointer (D7)', () => {
    const t = setup([]);
    t.input.move(t.ev('pointermove', 300, 300, 0));
    expect(t.input.hover).not.toBeNull();
    t.input.viewChanged();
    expect(t.input.hover).toBeNull();
  });

  it('is gone with the pointer reset, so no hidden cursor stays (D8)', () => {
    const t = setup([]);
    t.input.move(t.ev('pointermove', 300, 300, 0));
    t.input.discard();
    expect(t.input.hover).toBeNull();
  });
});
