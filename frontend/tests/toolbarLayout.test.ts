import { describe, expect, it } from 'vitest';
import { STAMPS, toolbarFit, toolbarLength, toolbarSections } from '../src/lib/components/grading/toolbarLayout';
import { exerciseTag } from '../src/lib/grading/scoreEdits';
import type { ExerciseRecord } from '../src/lib/db/schema';
import { compareCodeUnits } from '../src/lib/utils/compare';

describe('toolbarFit (issue #330)', () => {
  it('gets shorter with every step', () => {
    expect(toolbarLength(1)).toBeGreaterThan(toolbarLength(1, true));
    expect(toolbarLength(1, true)).toBeGreaterThan(toolbarLength(2));
    expect(toolbarLength(1)).toBeGreaterThan(toolbarLength(2));
    expect(toolbarLength(2)).toBeGreaterThan(toolbarLength(3));
    expect(toolbarLength(3)).toBeGreaterThan(toolbarLength(4));
  });

  it('picks the fullest fit and never goes past 4', () => {
    expect(toolbarFit(2000)).toEqual({ step: 1, dense: false });
    expect(toolbarFit(toolbarLength(1))).toEqual({ step: 1, dense: false });
    expect(toolbarFit(toolbarLength(1) - 1)).toEqual({ step: 1, dense: true });
    expect(toolbarFit(toolbarLength(1, true) - 1)).toEqual({ step: 2, dense: false });
    expect(toolbarFit(toolbarLength(2) - 1)).toEqual({ step: 3, dense: false });
    expect(toolbarFit(toolbarLength(3) - 1)).toEqual({ step: 4, dense: false });
    expect(toolbarFit(0)).toEqual({ step: 4, dense: false });
  });

  // A 16" laptop's rail (~780px) folded every stamp into drawers.
  it('shows every stamp on laptop screens, on shorter buttons only when tight', () => {
    expect(toolbarFit(820)).toEqual({ step: 1, dense: false });
    expect(toolbarFit(760)).toEqual({ step: 1, dense: true });
    expect(toolbarFit(660)).toEqual({ step: 1, dense: true });
  });

  it('keeps every stamp reachable at every step', () => {
    for (const step of [1, 2, 3, 4] as const) {
      const tools = toolbarSections(step).flatMap((s) => s.stamps.map((st) => st.tool));
      expect([...tools].sort(compareCodeUnits)).toEqual(STAMPS.map((s) => s.tool).sort(compareCodeUnits));
    }
  });
});

describe('exerciseTag', () => {
  it('names a row without the Q', () => {
    expect(exerciseTag({ orderIndex: 2 } as ExerciseRecord)).toBe('2');
    expect(exerciseTag({ orderIndex: 2, subIndex: 1 } as ExerciseRecord)).toBe('2 a)');
  });
});
