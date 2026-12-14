import { describe, expect, it, vi } from 'vitest';
import { drawStrokes, type StrokeContext } from '../src/lib/grading/strokeRenderer';
import type { VectorStroke } from '../src/lib/grading/gradingStore';

/** A canvas stand-in that records every drawing call. */
function recordingContext() {
  const calls: string[] = [];
  const ctx = new Proxy({} as Record<string, unknown>, {
    get: (target, prop) => (prop in target ? target[prop as string] : vi.fn(() => calls.push(String(prop)))),
    set: (target, prop, value) => {
      target[prop as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as StrokeContext, calls };
}

describe('drawStrokes', () => {
  // Regression (#462): one stroke without points (a damaged or agent-written layer) threw and broke the whole page and the graded-PDF export.
  it('skips strokes without points and still draws the others', () => {
    const { ctx, calls } = recordingContext();
    const strokes = [
      { tool: 'check', points: [], color: '#000' },
      { tool: 'text', text: 'gut', points: [], color: '#000' },
      { tool: 'missing', color: '#000' } as unknown as VectorStroke,
      { tool: 'pen', points: [{ x: 1, y: 1 }, { x: 5, y: 5 }], color: '#000' },
    ] as VectorStroke[];
    expect(() => drawStrokes(ctx, strokes, 1)).not.toThrow();
    expect(calls).toContain('lineTo');
  });
});
