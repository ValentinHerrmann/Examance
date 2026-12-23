// @vitest-environment jsdom
/** The note above a sheet an AI agent marked: only "Looked through" settles it (docs/dev/agent_bridge.md "Who wrote last"). */
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ExerciseRecord, SubmissionRecord } from "../../src/lib/db/schema";
import type { VectorStroke } from "../../src/lib/grading/gradingStore";

const AT = "2026-12-23T10:00:00Z";
const LATER = "2026-12-23T11:00:00Z";
const EX = { id: "ex", name: "A", latexBody: "x", maxPoints: 4, questionType: "free_text" } as unknown as ExerciseRecord;
const AI = { tool: "check_full", points: [{ x: 1, y: 1 }], color: "red", exerciseId: "ex", source: "agent", id: "m1", pageNumber: 1 } as VectorStroke;

const repo = vi.hoisted(() => ({ getByExamId: vi.fn(), getById: vi.fn(), save: vi.fn() }));
const scores = vi.hoisted(() => ({ getBySubmissionId: vi.fn(), saveMany: vi.fn(async () => {}), deleteOne: vi.fn() }));
vi.mock("#lib/stores/session", async (original) => {
  const { writable } = await import("svelte/store");
  return { ...(await original<object>()), sessionStore: writable({ sessionKey: null, fallbackSessionKey: null }), isUnlocked: writable(true), awaitSessionReady: async () => {} };
});
vi.mock("$app/navigation", () => ({ goto: vi.fn(), beforeNavigate: vi.fn() }));
vi.mock("$app/state", () => ({ page: { url: new URL("http://localhost/"), params: {} } }));
vi.mock("#lib/repositories/submissionRepository", () => ({ submissionRepository: repo, AnnotationsChangedError: class extends Error {} }));
vi.mock("#lib/repositories/scoreRepository", () => ({ scoreRepository: scores }));
vi.mock("#lib/db/dbEncryption", async (original) => ({ ...(await original<object>()), loadExamEncrypted: async () => ({ id: "exam", title: "E" }), loadExamExercisesEncrypted: async () => [EX] }));
vi.mock("#lib/grading/scoreBoxes", async (original) => ({ ...(await original<object>()), loadScoreBoxContext: async () => null }));
vi.mock("#lib/sharing/reviewService", async (original) => ({ ...(await original<object>()), initReviews: async () => {}, showReview: vi.fn(), resetReviews: vi.fn() }));
vi.mock("#lib/components/grading/GradingWorkspace.svelte", async () => ({ default: (await import("./stubs/WorkspaceStub.svelte")).default }));

const { sessionStore } = await import("../../src/lib/stores/session");
const { gradingStore } = await import("../../src/lib/grading/gradingStore");
const { sealAnnotation, openAnnotation } = await import("../../src/lib/db/dbEncryption");
const { AnnotationsChangedError } = await import("../../src/lib/repositories/submissionRepository");
const { default: GradingSession } = await import("../../src/lib/components/grading/GradingSession.svelte");

let key: CryptoKey;
const paper = async (id: string, strokes: object[], annotationAgentAt?: string): Promise<SubmissionRecord> => {
  const { ct, iv } = await sealAnnotation(id, new TextEncoder().encode(JSON.stringify(strokes)), key);
  return { id, examId: "exam", pseudonymHmac: "a", pseudonymVersion: 2, createdAt: AT, annotationCt: ct, annotationIv: iv, hasAnnotations: true, annotationAgentAt };
};
const saved = () => repo.save.mock.calls.map(([sub, , opts]) => [sub.id, sub.annotationAgentAt, opts.annotationsChecked]);
const notice = () => screen.queryByRole("button", { name: /Durchgesehen|Looked through/ });

/** Opens a pass over both students; the scan of the first has loaded. */
async function open() {
  const view = render(GradingSession, { examId: "exam", scope: { order: ["s1", "s2"], open: ["s1", "s2"], startId: null, unit: { exerciseId: "ex", partKey: null }, onDone: vi.fn() } });
  await waitFor(() => expect(gradingStore.getState().scoresSubmissionId).toBe("s1"));
  gradingStore.setCurrentStrokes([AI]);
  gradingStore.setStrokesSubmissionId("s1");
  await waitFor(() => expect(notice()).toBeTruthy());
  return view;
}

beforeEach(async () => {
  vi.clearAllMocks();
  repo.save.mockReset().mockResolvedValue(undefined);
  key = await crypto.subtle.importKey("raw", new Uint8Array(32).fill(5), { name: "AES-GCM" }, true, ["encrypt", "decrypt"]);
  (sessionStore as unknown as { set: (v: object) => void }).set({ sessionKey: key, fallbackSessionKey: null });
  repo.getByExamId.mockResolvedValue([await paper("s1", [AI], AT), await paper("s2", [])]);
  scores.getBySubmissionId.mockImplementation(async (_exam: string, id: string) => [{ id: `r-${id}`, submissionId: id, exerciseId: "ex", score: 1, omrMeta: { source: "agent", confidence: "high" } }]);
});
afterEach(() => {
  cleanup();
  gradingStore.reset();
});

describe("the note above a sheet an AI agent marked", () => {
  it("stays when an exercise is confirmed in a pass", async () => {
    const view = await open();
    await view.component.confirmAndNext();
    expect(saved()).toEqual([["s1", AT, false]]);
    const [sub] = repo.save.mock.calls[0];
    const strokes = JSON.parse(new TextDecoder().decode(await openAnnotation("s1", sub.annotationCt, sub.annotationIv, key, null)));
    expect(strokes[0].confirmedAt).toBeTruthy();
  });

  it("goes once the teacher looked through the sheet", async () => {
    await open();
    await fireEvent.click(notice()!);
    await waitFor(() => expect(saved()).toEqual([["s1", undefined, true]]), { timeout: 5000 });
    await waitFor(() => expect(notice()).toBeNull());
  }, 10_000);

  it("stays when new marks arrive while the sheet is saved", async () => {
    await open();
    repo.save.mockRejectedValueOnce(new AnnotationsChangedError());
    repo.getById.mockResolvedValue(await paper("s1", [AI, { ...AI, id: "m2" }], LATER));
    await fireEvent.click(notice()!);
    await waitFor(() => expect(saved().length).toBeGreaterThan(1), { timeout: 5000 });
    expect(saved()[1]).toEqual(["s1", LATER, false]);
    expect(notice()).toBeTruthy();
  }, 10_000);
});
