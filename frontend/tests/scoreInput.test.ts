import { describe, expect, it } from "vitest";
import { clampedScore, pastedScore, scoreToWrite } from "../src/lib/grading/scoreInput";

describe("scoreToWrite (issue #299)", () => {
  it("clears the score for a blank field", () => {
    expect(scoreToWrite("", 5)).toEqual({ write: null });
    expect(scoreToWrite("  ", 5)).toEqual({ write: null });
    expect(scoreToWrite(undefined, 5)).toEqual({ write: null });
  });

  it("writes a typed number within the range", () => {
    expect(scoreToWrite("5,5", 6)).toEqual({ write: 5.5 });
    expect(scoreToWrite("0", 6)).toEqual({ write: 0 });
  });

  // Regression: invalid text was read as blank and deleted the stored score.
  it("writes nothing for invalid or out-of-range text", () => {
    expect(scoreToWrite("5abc", 6)).toBeNull();
    expect(scoreToWrite("abc", 6)).toBeNull();
    expect(scoreToWrite("7", 6)).toBeNull();
    expect(scoreToWrite("-1", 6)).toBeNull();
  });
});

describe("pastedScore (issue #299)", () => {
  it("keeps empty, valid and invalid cells apart", () => {
    expect(pastedScore("")).toBeNull();
    expect(pastedScore(" 2,5 ")).toBe(2.5);
    expect(pastedScore("5abc")).toBeNaN();
  });
});

describe("clampedScore (issue #483)", () => {
  it("clamps typed numbers into 0..max and reads decimal commas", () => {
    expect(clampedScore("2,5", 6)).toEqual({ write: 2.5 });
    expect(clampedScore("9", 6)).toEqual({ write: 6 });
    expect(clampedScore("-1", 6)).toEqual({ write: 0 });
  });

  it("clears for blank and writes nothing for text that is not a number", () => {
    expect(clampedScore("", 6)).toEqual({ write: null });
    expect(clampedScore("5abc", 6)).toBeNull();
  });

  // Regression: a missing maximum stored NaN as the score.
  it("never writes NaN when max is missing", () => {
    expect(clampedScore("3", undefined as unknown as number)).toEqual({ write: 3 });
    expect(clampedScore("3", Number.NaN)).toEqual({ write: 3 });
  });
});
