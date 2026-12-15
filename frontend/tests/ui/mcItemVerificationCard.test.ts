// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { tick } from "svelte";
import type { ExerciseRecord, ExerciseScoreRecord } from "../../src/lib/db/schema";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("../../src/lib/grading/mcCropRender", () => ({
  renderMcCrop: vi.fn(async () => ({ plain: "data:image/png;base64,AA==", marked: "data:image/png;base64,BB==" })),
}));

const { default: McItemVerificationCard } = await import("../../src/lib/components/verify/McItemVerificationCard.svelte");

const exercise = { id: "ex", name: "MC", options: ["a", "b", "c"], correctAnswers: [1], maxPoints: 1, questionType: "mc" } as unknown as ExerciseRecord;
const scoreRecord: ExerciseScoreRecord = {
  id: "row",
  submissionId: "S",
  exerciseId: "ex",
  score: 0,
  selectedOptions: [],
  omrMeta: {
    confidence: "high",
    source: "omr",
    detections: {
      pageIndex: 0,
      bubbles: [0, 1, 2].map((i) => ({ optionIndex: i, state: "blank" as const, rect: [0.1 + i * 0.2, 0.2, 0.12 + i * 0.2, 0.22] })),
    },
  } as ExerciseScoreRecord["omrMeta"],
};

const settle = async () => {
  for (let i = 0; i < 10; i++) await tick();
};

function setup(over: Record<string, unknown> = {}) {
  const onSave = vi.fn(() => new Promise<void>(() => {}));
  const onNext = vi.fn();
  const view = render(McItemVerificationCard, {
    exercise,
    studentLabel: "S",
    submissionId: "S",
    scoreRecord,
    scanPdfBytes: new Uint8Array([1]),
    currentIndex: 0,
    totalItems: 3,
    onSave,
    onNext,
    onPrev: vi.fn(),
    onOpenGrading: vi.fn(),
    ...over,
  });
  return { view, onSave, onNext };
}

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

describe("McItemVerificationCard (issue #444)", () => {
  it("quick taps are not blocked by a running save", async () => {
    const { onSave } = setup();
    await settle();
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.keyDown(window, { key: "2" });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect((onSave.mock.calls[1] as unknown[])[1]).toEqual([0, 1]);
  });

  it("mutes shortcuts while the next item loads", async () => {
    const { onSave, onNext } = setup({ busy: true });
    await settle();
    await fireEvent.keyDown(window, { key: "1" });
    await fireEvent.keyDown(window, { key: "ArrowRight" });
    expect(onSave).not.toHaveBeenCalled();
    expect(onNext).not.toHaveBeenCalled();
  });

  it("mutes shortcuts while the enlarged crop is open", async () => {
    const { view, onSave } = setup();
    await settle();
    await fireEvent.click(view.container.querySelector("button.cursor-zoom-in")!);
    await settle();
    expect(view.getByRole("dialog")).toBeTruthy();
    await fireEvent.keyDown(window, { key: "2" });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("uses a crop rendered ahead of time", async () => {
    const { renderMcCrop } = await import("../../src/lib/grading/mcCropRender");
    vi.mocked(renderMcCrop).mockClear();
    const cachedCrop = vi.fn(() => ({ plain: "data:image/png;base64,CC==", marked: "data:image/png;base64,DD==" }));
    const { view } = setup({ cachedCrop });
    await settle();
    expect(cachedCrop).toHaveBeenCalled();
    expect(renderMcCrop).not.toHaveBeenCalled();
    expect(view.container.querySelector('img[src="data:image/png;base64,CC=="]')).not.toBeNull();
  });

  it("Confirm then → right away advances exactly once, and toggles wait (review round 2)", async () => {
    let release: () => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((resolve) => (release = resolve)));
    const { onNext } = setup({ onSave });
    await settle();
    await fireEvent.keyDown(window, { key: "c" });
    await fireEvent.keyDown(window, { key: "ArrowRight" });
    await fireEvent.keyDown(window, { key: "2" });
    expect(onSave).toHaveBeenCalledTimes(1);
    release();
    await settle();
    expect(onNext).toHaveBeenCalledTimes(1);
  });

  it("shortcuts work again after the item changes under an open zoom dialog (review round 2)", async () => {
    const { view, onSave } = setup();
    await settle();
    await fireEvent.click(view.container.querySelector("button.cursor-zoom-in")!);
    await settle();
    await view.rerender({ scanPdfBytes: null, submissionId: "T" });
    await settle();
    expect(view.queryByRole("dialog")).toBeNull();
    await fireEvent.keyDown(window, { key: "1" });
    expect(onSave).toHaveBeenCalledTimes(1);
  });

  it("starts no crop render while the next item loads (review round 2)", async () => {
    const { renderMcCrop } = await import("../../src/lib/grading/mcCropRender");
    const { view } = setup();
    await settle();
    vi.mocked(renderMcCrop).mockClear();
    await view.rerender({ busy: true, submissionId: "T" });
    await settle();
    expect(renderMcCrop).not.toHaveBeenCalled();
  });
});

describe("McItemVerificationCard shortcuts (#457)", () => {
  it("ignores modified keys and held-key repeats, but a held arrow still moves", async () => {
    const { onSave, onNext } = setup({ scoreRecord: { ...scoreRecord, omrMeta: { ...scoreRecord.omrMeta!, reviewedAt: "2026-01-01T00:00:00Z" } } });
    await settle();
    await fireEvent.keyDown(window, { key: "c", ctrlKey: true });
    await fireEvent.keyDown(window, { key: "2", repeat: true });
    expect(onSave).not.toHaveBeenCalled();
    await fireEvent.keyDown(window, { key: "ArrowRight", repeat: true });
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});

describe("McItemVerificationCard failed saves (#461)", () => {
  it("puts the stored answer back and says so when a correction does not save", async () => {
    let fail: (err: Error) => void = () => {};
    const onSave = vi.fn(() => new Promise<void>((_resolve, reject) => (fail = reject)));
    const { view } = setup({ onSave });
    await settle();
    const boxes = () => view.getAllByRole("checkbox") as HTMLInputElement[];
    await fireEvent.click(boxes()[1]);
    await settle();
    expect(boxes()[1].checked).toBe(true);
    fail(new Error("offline"));
    await settle();
    expect(boxes().map((b) => b.checked)).toEqual([false, false, false]);
    expect(view.getByText(/offline/)).toBeTruthy();
  });

  it("keeps a later queued tap when an earlier save fails", async () => {
    const fails: Array<(err: Error) => void> = [];
    const onSave = vi.fn(() => new Promise<void>((_resolve, reject) => fails.push(reject)));
    const { view } = setup({ onSave });
    await settle();
    const boxes = () => view.getAllByRole("checkbox") as HTMLInputElement[];
    await fireEvent.click(boxes()[0]);
    await fireEvent.click(boxes()[1]);
    expect(onSave).toHaveBeenCalledTimes(2);
    fails[0](new Error("offline"));
    await settle();
    expect(boxes().map((b) => b.checked)).toEqual([true, true, false]);
    expect(view.getByText(/offline/)).toBeTruthy();
  });
});
