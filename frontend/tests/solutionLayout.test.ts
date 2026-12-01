import { describe, expect, it } from "vitest";
import { SOLUTION_DEFAULT_SHARE, SOLUTION_MIN_PX, shareOf, solutionPanelWidth } from "../src/lib/grading/solutionLayout";

// Issue #237: the solution panel crowded the scan (40 % by default and wider on drag); the scan must keep its room.
describe("solutionPanelWidth", () => {
  it("starts at a quarter of the area", () => {
    expect(solutionPanelWidth(2000, 200, SOLUTION_DEFAULT_SHARE)).toBe(500);
  });

  it("never takes more than 40 % of the area", () => {
    expect(solutionPanelWidth(2000, 0, 0.9)).toBe(800);
  });

  it("leaves the scan at least 60 % beside a wide rail", () => {
    // 2000 − 500 reserved − 1200 for the scan = 300.
    expect(solutionPanelWidth(2000, 500, 0.4)).toBe(300);
  });

  it("keeps a usable minimum when the room is too small", () => {
    expect(solutionPanelWidth(800, 400, 0.25)).toBe(SOLUTION_MIN_PX);
    expect(solutionPanelWidth(2000, 0, 0.01)).toBe(SOLUTION_MIN_PX);
  });

  it("handles an unmeasured area", () => {
    expect(solutionPanelWidth(0, 0, 0.25)).toBe(SOLUTION_MIN_PX);
    expect(shareOf(300, 0)).toBe(SOLUTION_DEFAULT_SHARE);
    expect(shareOf(500, 2000)).toBe(0.25);
  });
});
