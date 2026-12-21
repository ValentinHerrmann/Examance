import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OverlayPainter } from '../src/lib/components/grading/overlayPainter';

vi.mock('#lib/grading/strokeRenderer', () => ({ drawStrokes: vi.fn(), drawPenSegment: vi.fn() }));

describe('OverlayPainter', () => {
  let frames: FrameRequestCallback[];
  beforeEach(() => {
    frames = [];
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => frames.push(cb));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
  });
  afterEach(() => vi.unstubAllGlobals());

  it('redraws each scheduled page once in the next frame', () => {
    const ctx = { clearRect: vi.fn() };
    const canvas = { width: 10, height: 10, getContext: () => ctx } as unknown as HTMLCanvasElement;
    const drawBase = vi.fn();
    const painter = new OverlayPainter({ canvas: () => canvas, pageCount: () => 2, shown: () => true, drawBase, live: () => null });
    painter.schedule(1);
    painter.schedule(1);
    painter.schedule(2);
    expect(frames).toHaveLength(1);
    frames[0](0);
    expect(drawBase.mock.calls.map((c) => c[2])).toEqual([1, 2]);
  });

  it('redrawAll skips pages not rendered yet (#483)', () => {
    const ctx = { clearRect: vi.fn() };
    const canvas = { width: 10, height: 10, getContext: () => ctx } as unknown as HTMLCanvasElement;
    const drawBase = vi.fn();
    const painter = new OverlayPainter({ canvas: () => canvas, pageCount: () => 3, shown: (page) => page !== 2, drawBase, live: () => null });
    painter.redrawAll();
    expect(drawBase.mock.calls.map((c) => c[2])).toEqual([1, 3]);
  });
});
