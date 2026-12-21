// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import type { ExerciseRecord, SubmissionRecord } from "../../src/lib/db/schema";
import { gradingStore } from "../../src/lib/grading/gradingStore";
import { reviewStore } from "../../src/lib/grading/reviewStore";

vi.mock("../../src/lib/sharing/reviewService", () => ({ sendReviewReply: vi.fn() }));

const { default: ReviewDialog } = await import("../../src/lib/components/grading/ReviewDialog.svelte");

const box = (optionIndex: number) => ({ optionIndex, state: "blank" as const, rect: [0, 0, 0.1, 0.1] as [number, number, number, number] });
const mc = { id: "mc", title: "MC", maxPoints: 2, options: ["A", "B"], correctAnswers: [0], questionType: "mc" } as unknown as ExerciseRecord;
const open = { id: "open", title: "Open", maxPoints: 4 } as unknown as ExerciseRecord;

afterEach(() => {
  cleanup();
  gradingStore.reset();
  reviewStore.reset();
});

describe("ReviewDialog (#461)", () => {
  it("keeps an MC score the MC check owns read-only, like the score card", () => {
    gradingStore.setScoreInputs({ mc: 2, open: 1 });
    gradingStore.setScoresSubmissionId("sub");
    gradingStore.setMcState({ mc: { selectedOptions: [0], omrMeta: { confidence: "high", source: "omr", detections: { pageIndex: 0, bubbles: [box(0), box(1)] } } } });
    reviewStore.patch({
      dialog: "items",
      thread: { shareId: "s", studentKey: "k", objections: { mc: "why?", open: "and this?" }, replies: {}, unreadable: false, submittedAt: null, openedAt: null, repliedAt: null },
    });
    render(ReviewDialog, { examId: "e", sub: { id: "sub" } as SubmissionRecord, exercises: [mc, open], onFlush: vi.fn() });

    expect((document.getElementById("review-score-mc") as HTMLInputElement).readOnly).toBe(true);
    expect((document.getElementById("review-score-open") as HTMLInputElement).readOnly).toBe(false);
    expect((document.getElementById("review-score-open") as HTMLInputElement).disabled).toBe(false);
  });

  it("disables the score fields while the student's scores load (#461)", () => {
    reviewStore.patch({
      dialog: "items",
      thread: { shareId: "s", studentKey: "k", objections: { open: "why?" }, replies: {}, unreadable: false, submittedAt: null, openedAt: null, repliedAt: null },
    });
    render(ReviewDialog, { examId: "e", sub: { id: "sub" } as SubmissionRecord, exercises: [open], onFlush: vi.fn() });
    expect((document.getElementById("review-score-open") as HTMLInputElement).disabled).toBe(true);
  });
});
