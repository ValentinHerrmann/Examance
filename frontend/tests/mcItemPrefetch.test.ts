import { describe, expect, it, vi } from "vitest";
import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta, SubmissionRecord } from "../src/lib/db/schema";
import { McItemPrefetch, mcCropKey, mcCropOptions, neighbourRectsOf, type McItemPrefetchDeps } from "../src/lib/grading/mcItemPrefetch";

const meta = (page: number, y: number): OmrScoreMeta =>
  ({
    confidence: "high",
    source: "omr",
    detections: {
      pageIndex: page,
      bubbles: [
        { optionIndex: 0, state: "blank", rect: [0.1, y, 0.12, y + 0.02] },
        { optionIndex: 1, state: "marked", rect: [0.3, y, 0.32, y + 0.02] },
      ],
    },
  }) as OmrScoreMeta;

const row = (submissionId: string, exerciseId: string, y = 0.2, page = 0): ExerciseScoreRecord => ({
  id: `${submissionId}-${exerciseId}`,
  submissionId,
  exerciseId,
  score: 1,
  selectedOptions: [1],
  omrMeta: meta(page, y),
});

const exercises = ["e1", "e2"].map((id) => ({ id, options: ["a", "b"], correctAnswers: [1] }) as unknown as ExerciseRecord);
const flush = async () => {
  for (let i = 0; i < 20; i++) await Promise.resolve();
};

function setup(over: Partial<McItemPrefetchDeps> = {}) {
  const deps = {
    loadStudent: vi.fn(async (_exam: string, id: string) => ({
      submission: { id, scanCt: new Uint8Array([1]), scanIv: new Uint8Array([2]) } as unknown as SubmissionRecord,
      scores: [row(id, "e1", 0.2), row(id, "e2", 0.5)],
    })),
    openScan: vi.fn(async () => new Uint8Array([9])),
    renderCrop: vi.fn(async () => ({ plain: "data:plain", marked: "data:marked" })),
    ...over,
  };
  return { deps, prefetch: new McItemPrefetch(deps as McItemPrefetchDeps) };
}

const keyFor = (s: string, e: string) => {
  const scores = [row(s, "e1", 0.2), row(s, "e2", 0.5)];
  return mcCropKey(s, e, scores.find((r) => r.exerciseId === e)!.omrMeta, neighbourRectsOf(scores, e));
};

describe("McItemPrefetch (issue #444)", () => {
  it("renders the next items' crops, reading each student once", async () => {
    const { deps, prefetch } = setup();
    prefetch.prefetch("x", { submissionId: "A", exerciseId: "e1" }, [
      { submissionId: "A", exerciseId: "e2" },
      { submissionId: "B", exerciseId: "e1" },
    ], exercises);
    await flush();
    expect(deps.loadStudent).toHaveBeenCalledTimes(2);
    expect(deps.renderCrop).toHaveBeenCalledTimes(2);
    expect(prefetch.takeCrop(keyFor("B", "e1"))).toEqual({ plain: "data:plain", marked: "data:marked" });
    // Handed out once.
    expect(prefetch.takeCrop(keyFor("B", "e1"))).toBeNull();
    await prefetch.student("x", "A");
    expect(deps.loadStudent).toHaveBeenCalledTimes(2);
  });

  it("forgets a failed read, so the shown item loads normally", async () => {
    let fail = true;
    const { deps, prefetch } = setup({
      loadStudent: vi.fn(async (_e: string, id: string) => {
        if (fail) throw new Error("offline");
        return { submission: { id } as SubmissionRecord, scores: [] };
      }),
    });
    prefetch.prefetch("x", { submissionId: "A", exerciseId: "e1" }, [{ submissionId: "B", exerciseId: "e1" }], exercises);
    await flush();
    fail = false;
    await expect(prefetch.student("x", "B")).resolves.toMatchObject({ submission: { id: "B" } });
    expect(deps.loadStudent).toHaveBeenCalledTimes(2);
  });

  it("keeps only the current student and the items ahead", async () => {
    const { deps, prefetch } = setup();
    await prefetch.student("x", "OLD");
    prefetch.prefetch("x", { submissionId: "A", exerciseId: "e1" }, [{ submissionId: "B", exerciseId: "e1" }], exercises);
    await flush();
    await prefetch.student("x", "OLD");
    expect(vi.mocked(deps.loadStudent).mock.calls.filter((call) => call[1] === "OLD")).toHaveLength(2);
  });

  it("drops a crop that finishes after clear()", async () => {
    let release: () => void = () => {};
    const { prefetch } = setup({
      renderCrop: vi.fn(() => new Promise<{ plain: string; marked: string }>((resolve) => (release = () => resolve({ plain: "p", marked: "m" })))),
    });
    prefetch.prefetch("x", { submissionId: "A", exerciseId: "e1" }, [{ submissionId: "B", exerciseId: "e1" }], exercises);
    await flush();
    prefetch.clear();
    release();
    await flush();
    expect(prefetch.takeCrop(keyFor("B", "e1"))).toBeNull();
  });

  it("a save updates the held student's rows", async () => {
    const { prefetch } = setup();
    await prefetch.student("x", "A");
    prefetch.updateScore("x", { ...row("A", "e1"), selectedOptions: [0] });
    const { scores } = await prefetch.student("x", "A");
    expect(scores.find((s) => s.exerciseId === "e1")!.selectedOptions).toEqual([0]);
  });

  it("crop options drop the overlay on a box/option mismatch", () => {
    const three = { id: "e3", options: ["a", "b", "c"], correctAnswers: [] } as unknown as ExerciseRecord;
    expect(mcCropOptions(new Uint8Array(), exercises[0], meta(0, 0.2), []).overlay).toBeDefined();
    expect(mcCropOptions(new Uint8Array(), three, meta(0, 0.2), []).overlay).toBeUndefined();
  });

  it("forgetStudent makes the next read go to the source (review round 2)", async () => {
    const { deps, prefetch } = setup();
    await prefetch.student("x", "A");
    prefetch.forgetStudent("x", "A");
    await prefetch.student("x", "A");
    expect(deps.loadStudent).toHaveBeenCalledTimes(2);
  });
});
