import { describe, it, expect } from "vitest";
import {
  computeMcScore,
  applyAnswerKeyScore,
  applyMcCorrection,
  restoreOriginalDetection,
  confirmDetection,
  setMcSelectedOptions,
  isMcQuestion,
  wrongTickDeduction,
} from "../src/lib/grading/mcScore";
import type { OmrScoreMeta } from "../src/lib/db/schema";
import { DEFAULT_OMR_PARAMS, OMR_ALGORITHM_VERSION } from "../src/lib/grading/omrSettings";

describe("mcScore", () => {
  describe("isMcQuestion", () => {
    it("recognizes mc, sc, and tf correctly", () => {
      expect(isMcQuestion({ questionType: "mc" })).toBe(true);
      expect(isMcQuestion({ questionType: "sc" })).toBe(true);
      expect(isMcQuestion({ questionType: "tf" })).toBe(true);
      expect(isMcQuestion({ questionType: "free_text" })).toBe(false);
      expect(isMcQuestion({})).toBe(false);
    });
  });

  describe("computeMcScore", () => {
    it("scores MC with right-minus-wrong floored at 0", () => {
      // 2 correct: [0, 2]. Penalty 1. MaxPoints 2.
      expect(computeMcScore("mc", [0, 2], [0, 2], 1, 2)).toBe(2);
      expect(computeMcScore("mc", [0], [0, 2], 1, 2)).toBe(1);
      // 1 correct, 1 wrong -> 1 - 1 = 0
      expect(computeMcScore("mc", [0, 1], [0, 2], 1, 2)).toBe(0);
      // 0 correct, 2 wrong -> floored at 0
      expect(computeMcScore("mc", [1, 3], [0, 2], 1, 2)).toBe(0);
      // Many wrong ticks with a large penalty still stop at 0 per question (#463).
      expect(computeMcScore("mc", [0, 1, 3, 4], [0, 2], -2, 2)).toBe(0);
    });

    it("scores SC and TF with exact match requirement", () => {
      expect(computeMcScore("sc", [1], [1], 0, 3)).toBe(3);
      expect(computeMcScore("sc", [2], [1], 0, 3)).toBe(0);
      expect(computeMcScore("sc", [1, 2], [1], 0, 3)).toBe(0);

      // A legacy negative penalty never takes a wrong single choice below 0 (#463).
      expect(computeMcScore("sc", [2], [1], -1, 3)).toBe(0);
      expect(computeMcScore("tf", [0], [1], -2, 1)).toBe(0);
      expect(computeMcScore("sc", [], [1], -1, 3)).toBe(0);
    });

    it("applies one penalty rule per type, the same the overlay stamps", () => {
      // mc: the magnitude counts whatever its sign; sc/tf never deduct.
      expect(wrongTickDeduction("mc", 0.5)).toBe(0.5);
      expect(wrongTickDeduction("mc", -0.5)).toBe(0.5);
      expect(wrongTickDeduction("sc", 0.5)).toBe(0);
      expect(wrongTickDeduction("sc", -0.5)).toBe(0);
      expect(wrongTickDeduction("tf", -1)).toBe(0);
      expect(computeMcScore("mc", [0, 1], [0, 2], -0.5, 2)).toBe(0.5);
      expect(computeMcScore("sc", [2], [1], 0.5, 3)).toBe(0);
    });

    it("treats a missing or non-numeric penalty as no deduction", () => {
      expect(wrongTickDeduction("mc", Number.NaN)).toBe(0);
      expect(computeMcScore("mc", [0, 1], [0, 2], Number.NaN, 2)).toBe(1);
      expect(computeMcScore("mc", [0, 1], [0, 2], null as unknown as number, 2)).toBe(1);
      expect(computeMcScore("sc", [2], [1], Number.NaN, 3)).toBe(0);
    });
  });

  describe("applyMcCorrection and original preservation", () => {
    it("preserves initial OMR detection when toggling an option", () => {
      const initialOmrMeta: OmrScoreMeta = {
        confidence: "ambiguous",
        source: "omr",
        flaggedOptions: [1],
        detections: {
          pageIndex: 0,
          bubbles: [
            { optionIndex: 0, state: "blank", rect: [10, 10, 20, 20] },
            { optionIndex: 1, state: "marked", rect: [10, 30, 20, 40] },
          ],
        },
      };

      const res = applyMcCorrection(
        "mc",
        [1],
        0, // toggle option 0 on
        [0, 1],
        0,
        2,
        { omrMeta: initialOmrMeta }
      );

      expect(res.nextSelectedOptions).toEqual([0, 1]);
      expect(res.nextScore).toBe(2);
      expect(res.nextOmrMeta.source).toBe("manual");
      expect(res.nextOmrMeta.confidence).toBe("high");
      expect(res.nextOmrMeta.reviewedAt).toBeDefined();

      // Original detection snapshot must be preserved
      expect(res.nextOmrMeta.original).toBeDefined();
      expect(res.nextOmrMeta.original?.confidence).toBe("ambiguous");
      expect(res.nextOmrMeta.original?.selectedOptions).toEqual([1]);
      expect(res.nextOmrMeta.original?.flaggedOptions).toEqual([1]);

      // Bubble states should be updated in detections
      expect(res.nextOmrMeta.detections?.bubbles[0].state).toBe("marked");
      expect(res.nextOmrMeta.detections?.bubbles[1].state).toBe("marked");
    });

    it("does not overwrite existing original snapshot on subsequent corrections", () => {
      const initialOmrMeta: OmrScoreMeta = {
        confidence: "ambiguous",
        source: "omr",
      };

      // First correction: from [] to [0]
      const step1 = applyMcCorrection("mc", [], 0, [0], 0, 1, { omrMeta: initialOmrMeta });
      expect(step1.nextOmrMeta.original?.selectedOptions).toEqual([]);

      // Second correction: from [0] to [0, 1]
      const step2 = applyMcCorrection("mc", step1.nextSelectedOptions, 1, [0], 0, 1, { omrMeta: step1.nextOmrMeta });
      // Original should still be the initial [] from step 1!
      expect(step2.nextOmrMeta.original?.selectedOptions).toEqual([]);
    });

    it("handles single choice toggles correctly", () => {
      const res = applyMcCorrection("sc", [0], 1, [1], 0, 1);
      // Changing single-choice selection from 0 to 1 replaces the selection
      expect(res.nextSelectedOptions).toEqual([1]);

      // Toggling the already selected option clears it
      const cleared = applyMcCorrection("sc", [1], 1, [1], 0, 1);
      expect(cleared.nextSelectedOptions).toEqual([]);
    });
  });

  describe("stored (hand-typed) scores", () => {
    const omrMeta: OmrScoreMeta = { confidence: "high", source: "omr" };

    it("applyMcCorrection snapshots the stored score, not the answer key's", () => {
      // Teacher typed 1.5 in a grid; the key would give 2 for [0, 1].
      const res = applyMcCorrection("mc", [0, 1], 2, [0, 1], 1, 2, { omrMeta, storedScore: 1.5 });
      expect(res.nextOmrMeta.original?.score).toBe(1.5);
      expect(res.nextOmrMeta.original?.selectedOptions).toEqual([0, 1]);
      expect(res.nextScore).toBe(1); // the toggle itself recomputes
    });

    it("confirmDetection keeps the stored score as both result and snapshot", () => {
      const res = confirmDetection([0, 1], 1.5, omrMeta);
      expect(res.nextScore).toBe(1.5);
      expect(res.nextOmrMeta.original?.score).toBe(1.5);
    });

    it("applyAnswerKeyScore replaces the score, snapshots the stored one and leaves the review alone", () => {
      const res = applyAnswerKeyScore("mc", [0, 1], [0, 1], 1, 2, 1.5, omrMeta);
      expect(res.nextScore).toBe(2);
      expect(res.nextSelectedOptions).toEqual([0, 1]);
      expect(res.nextOmrMeta.original).toEqual({
        confidence: "high",
        selectedOptions: [0, 1],
        score: 1.5,
        flaggedOptions: undefined,
      });
      expect(res.nextOmrMeta.source).toBe("omr");
      expect(res.nextOmrMeta.reviewedAt).toBeUndefined();
    });

    it("applyAnswerKeyScore keeps an existing snapshot", () => {
      const reviewed = applyMcCorrection("mc", [0], 1, [0, 1], 0, 2, { omrMeta, storedScore: 0.5 }).nextOmrMeta;
      const res = applyAnswerKeyScore("mc", [0, 1], [0, 1], 0, 2, 1, reviewed);
      expect(res.nextOmrMeta.original?.score).toBe(0.5);
      expect(res.nextOmrMeta.reviewedAt).toBe(reviewed.reviewedAt);
    });
  });

  describe("setMcSelectedOptions", () => {
    it("sets options explicitly and preserves original snapshot", () => {
      const initialOmrMeta: OmrScoreMeta = {
        confidence: "high",
        source: "omr",
      };

      const res = setMcSelectedOptions("mc", [2, 0], [0, 2], 0, 2, initialOmrMeta, 0);
      expect(res.nextSelectedOptions).toEqual([0, 2]); // sorted
      expect(res.nextScore).toBe(2);
      expect(res.nextOmrMeta.original?.selectedOptions).toEqual([2, 0]);
      expect(res.nextOmrMeta.source).toBe("manual");
      expect(res.nextOmrMeta.reviewedAt).toBeDefined();
    });
  });

  describe("restoreOriginalDetection", () => {
    it("restores original selections, confidence, and source", () => {
      const modifiedMeta: OmrScoreMeta = {
        confidence: "high",
        source: "manual",
        original: {
          confidence: "ambiguous",
          selectedOptions: [0],
          score: 1,
          flaggedOptions: [0],
        },
        detections: {
          pageIndex: 0,
          bubbles: [
            { optionIndex: 0, state: "blank", rect: [10, 10, 20, 20] },
            { optionIndex: 1, state: "marked", rect: [10, 30, 20, 40] },
          ],
        },
      };

      const res = restoreOriginalDetection("mc", [0], 0, 1, modifiedMeta);
      expect(res).not.toBeNull();
      expect(res?.nextSelectedOptions).toEqual([0]);
      expect(res?.nextScore).toBe(1);
      expect(res?.nextOmrMeta.confidence).toBe("ambiguous");
      expect(res?.nextOmrMeta.source).toBe("omr");
      expect(res?.nextOmrMeta.flaggedOptions).toEqual([0]);
      expect(res?.nextOmrMeta.detections?.bubbles[0].state).toBe("marked");
      expect(res?.nextOmrMeta.detections?.bubbles[1].state).toBe("blank");
    });

    it("returns null if no original snapshot exists", () => {
      const metaWithoutOrig: OmrScoreMeta = {
        confidence: "high",
        source: "omr",
      };
      const res = restoreOriginalDetection("mc", [0], 0, 1, metaWithoutOrig);
      expect(res).toBeNull();
    });
  });

  describe("confirmDetection", () => {
    it("marks detection as reviewed without changing selections", () => {
      const omrMeta: OmrScoreMeta = {
        confidence: "ambiguous",
        source: "omr",
      };

      const res = confirmDetection([0, 1], 2, omrMeta);
      expect(res.nextSelectedOptions).toEqual([0, 1]);
      expect(res.nextScore).toBe(2);
      expect(res.nextOmrMeta.source).toBe("manual");
      expect(res.nextOmrMeta.reviewedAt).toBeDefined();
      expect(res.nextOmrMeta.original?.confidence).toBe("ambiguous");
      expect(res.nextOmrMeta.original?.selectedOptions).toEqual([0, 1]);
    });
  });

  describe("provenance survives review actions (issue #32)", () => {
    const run = {
      runId: "run-1",
      detectedAt: "2026-09-27T10:00:00.000Z",
      trigger: "scan" as const,
      algorithmVersion: OMR_ALGORITHM_VERSION,
      settings: { source: "user" as const, revision: 3 },
      params: { ...DEFAULT_OMR_PARAMS, markedHigh: 0.5 },
    };
    const meta: OmrScoreMeta = {
      confidence: "ambiguous",
      source: "omr",
      alignmentUncertain: true,
      flaggedOptions: [1],
      run,
      pageStats: { otsuThreshold: 128, fiducialsFound: 4, fiducialCorners: [0, 1, 2, 3] },
      detections: {
        pageIndex: 0,
        bubbles: [
          { optionIndex: 0, state: "marked", rect: [0, 0, 0.1, 0.1], detectedState: "marked", fillRatio: 0.6 },
          { optionIndex: 1, state: "ambiguous", rect: [0.2, 0, 0.3, 0.1], detectedState: "ambiguous", fillRatio: 0.3 },
        ],
      },
    };

    function expectKept(next: OmrScoreMeta) {
      expect(next.run).toEqual(run);
      expect(next.alignmentUncertain).toBe(true);
      expect(next.pageStats?.otsuThreshold).toBe(128);
      expect(next.detections?.bubbles.map((b) => b.detectedState)).toEqual(["marked", "ambiguous"]);
      expect(next.detections?.bubbles.map((b) => b.fillRatio)).toEqual([0.6, 0.3]);
    }

    it("confirmDetection keeps run, alignment flag and raw readings", () => {
      expectKept(confirmDetection([0, 1], 1, meta).nextOmrMeta);
    });

    it("applyMcCorrection keeps them while rewriting only the display state", () => {
      const res = applyMcCorrection("mc", [0, 1], 1, [0], 0, 2, { omrMeta: meta });
      expectKept(res.nextOmrMeta);
      expect(res.nextOmrMeta.detections?.bubbles.map((b) => b.state)).toEqual(["marked", "blank"]);
    });

    it("setMcSelectedOptions keeps them", () => {
      expectKept(setMcSelectedOptions("mc", [0], [0], 0, 2, meta).nextOmrMeta);
    });

    it("restoreOriginalDetection keeps them and clears the review", () => {
      const corrected = applyMcCorrection("mc", [0, 1], 1, [0], 0, 2, { omrMeta: meta }).nextOmrMeta;
      const res = restoreOriginalDetection("mc", [0], 0, 2, corrected);
      expectKept(res!.nextOmrMeta);
      expect(res!.nextOmrMeta.reviewedAt).toBeUndefined();
      expect(res!.nextOmrMeta.source).toBe("omr");
      // The scanner's own reading comes back, so the unsure frame is shown again.
      expect(res!.nextOmrMeta.detections?.bubbles.map((b) => b.state)).toEqual(["marked", "ambiguous"]);
    });
  });
});
