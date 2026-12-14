import { describe, expect, it } from "vitest";
import type { ExerciseRecord } from "../src/lib/db/schema";
import { freeVariantKey, type ExerciseGroup } from "../src/lib/exercise-library/groupExercises";

const group = (...keys: (string | undefined)[]): ExerciseGroup =>
  ({ allMembers: keys.map((variantKey, i) => ({ ex: { id: `e${i}`, variantKey } as ExerciseRecord, variantLabel: "", version: 1, isCurrent: true })) }) as ExerciseGroup;

describe("freeVariantKey (issue #469)", () => {
  it("keeps a key that is still free, including a missing one", () => {
    expect(freeVariantKey("B", group("A"))).toBe("B");
    expect(freeVariantKey(undefined, group("A"))).toBeUndefined();
  });

  it("names a keyless exercise moved next to a keyless member after _General, never 'undefined (2)'", () => {
    expect(freeVariantKey(undefined, group(undefined))).toBe("_General (2)");
  });

  it("skips suffixes that are already taken", () => {
    expect(freeVariantKey("A", group("A", "A (2)", "A (3)"))).toBe("A (4)");
  });
});
