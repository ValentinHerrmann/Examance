import { describe, expect, it } from "vitest";
import { SCAN_MIN_PX, SOLUTION_DEFAULT_SHARE, SOLUTION_MIN_PX, shareOf, solutionPanelWidth } from "../src/lib/grading/solutionLayout";

// Issue #237: solution and scan are two columns, 40/60 by default; the score card must not squeeze them.
describe("solutionPanelWidth", () => {
  it("splits the room 40/60 by default", () => {
    expect(solutionPanelWidth(1800, SOLUTION_DEFAULT_SHARE)).toBe(720);
  });

  it("follows a dragged share within both minimums", () => {
    expect(solutionPanelWidth(1800, 0.55)).toBeCloseTo(990);
    expect(solutionPanelWidth(1800, 0.99)).toBe(1800 - SCAN_MIN_PX);
    expect(solutionPanelWidth(1800, 0.01)).toBe(SOLUTION_MIN_PX);
  });

  it("keeps the solution usable when the room is small", () => {
    expect(solutionPanelWidth(500, 0.4)).toBe(SOLUTION_MIN_PX);
    // Never wider than half a small room, so the scan keeps a column.
    expect(solutionPanelWidth(300, 0.4)).toBe(150);
    expect(solutionPanelWidth(0, 0.4)).toBe(0);
  });

  it("remembers a share of the room", () => {
    expect(shareOf(720, 1800)).toBeCloseTo(0.4);
    expect(shareOf(300, 0)).toBe(SOLUTION_DEFAULT_SHARE);
  });
});
