import { describe, expect, it } from "vitest";
import { wheelZoomStep } from "../src/lib/components/grading/scanZoom";

describe("wheelZoomStep (issue #483)", () => {
  it("zooms one step per mouse-wheel notch", () => {
    expect(wheelZoomStep({ deltaY: -100, deltaMode: 0 })).toBe(0.25);
    expect(wheelZoomStep({ deltaY: 100, deltaMode: 0 })).toBe(-0.25);
    expect(wheelZoomStep({ deltaY: 3, deltaMode: 1 })).toBe(-0.25);
  });

  // Regression: every tiny pinch event zoomed a full 0.25 step.
  it("zooms a trackpad pinch in proportion to its delta", () => {
    expect(wheelZoomStep({ deltaY: -8, deltaMode: 0 })).toBeCloseTo(0.02);
    expect(wheelZoomStep({ deltaY: -1, deltaMode: 0 })).toBeCloseTo(0.01);
    expect(wheelZoomStep({ deltaY: 0, deltaMode: 0 })).toBe(0);
  });
});
