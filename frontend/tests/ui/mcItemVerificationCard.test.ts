// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { tick } from "svelte";
import type { ExerciseRecord, ExerciseScoreRecord } from "../../src/lib/db/schema";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));

const { default: McItemVerificationCard } = await import("../../src/lib/components/verify/McItemVerificationCard.svelte");

const exercise = { id: "ex", title: "MC", maxPoints: 2, options: ["A", "B", "C"], correctAnswers: [1], questionType: "mc" } as unknown as ExerciseRecord;
const scoreRecord: ExerciseScoreRecord = {
  id: "row",
  submissionId: "sub",
  exerciseId: "ex",
  score: 0,
  selectedOptions: [0],
  omrMeta: { confidence: "high", source: "omr" },
};

const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

afterEach(cleanup);

describe("McItemVerificationCard (#461)", () => {
  it("puts the stored answer back and says so when a correction does not save", async () => {
    let fail: (err: Error) => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const view = render(McItemVerificationCard, {
      exercise,
      studentLabel: "S",
      submissionId: "sub",
      scoreRecord,
      totalItems: 1,
      onSave,
      onNext: vi.fn(),
      onPrev: vi.fn(),
      onOpenGrading: vi.fn(),
    });
    await settle();
    const boxes = () => view.getAllByRole("checkbox") as HTMLInputElement[];
    expect(boxes().map((b) => b.checked)).toEqual([true, false, false]);

    await fireEvent.click(boxes()[1]);
    await settle();
    expect(boxes()[1].checked).toBe(true);
    // A second click while the first save runs sends nothing: saves never overtake each other.
    await fireEvent.click(boxes()[2].closest("[role='button']")!);
    expect(onSave).toHaveBeenCalledTimes(1);

    fail(new Error("offline"));
    await settle();
    expect(boxes().map((b) => b.checked)).toEqual([true, false, false]);
    expect(view.getByText(/offline/)).toBeTruthy();
  });
});
