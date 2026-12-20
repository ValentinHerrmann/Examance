// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import { tick } from "svelte";
import { writable } from "svelte/store";
import type { McVerificationStats } from "../../src/lib/grading/mcVerification";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("../../src/lib/stores/session", () => ({ sessionStore: writable({ sessionKey: {} as CryptoKey }) }));
vi.mock("../../src/lib/components/verify/McItemVerificationCard.svelte", async () => import("./stubs/PropsProbe.svelte"));
vi.mock("../../src/lib/grading/mcExamLoad", () => ({ loadExamMcExercises: vi.fn(async () => [{ id: "ex1" }, { id: "ex2" }]) }));
vi.mock("../../src/lib/repositories/submissionRepository", () => ({
  submissionRepository: { getById: vi.fn(async (_examId: string, id: string) => ({ id, scanCt: new Uint8Array([1]), scanIv: new Uint8Array([2]) })) },
}));
vi.mock("../../src/lib/repositories/scoreRepository", () => ({ scoreRepository: { getBySubmissionId: vi.fn(async () => []), saveOne: vi.fn() } }));
vi.mock("../../src/lib/db/dbEncryption", () => ({ openScan: vi.fn(async () => new Uint8Array([37, 80, 68, 70])) }));
vi.mock("../../src/lib/grading/mcCropRender", () => ({ renderMcCrop: vi.fn() }));
vi.mock("../../src/lib/services/trainingDonation", () => ({ flushAll: vi.fn(), flushQuestion: vi.fn(), stageVerifiedQuestion: vi.fn() }));

const { default: McItemVerificationView } = await import("../../src/lib/components/verify/McItemVerificationView.svelte");
const { openScan } = await import("../../src/lib/db/dbEncryption");

const probe = () => (globalThis as { __probeProps?: Record<string, unknown> }).__probeProps!;
const settle = async () => {
  for (let i = 0; i < 5; i++) await tick();
};

afterEach(cleanup);

describe("McItemVerificationView scan reuse (#483)", () => {
  it("decrypts a student's scan once for consecutive items of that student", async () => {
    const stats = { items: [] } as unknown as McVerificationStats;
    const view = render(McItemVerificationView, { examId: "e", submissionId: "A", exerciseId: "ex1", queue: "all", stats });
    await settle();
    const first = probe().scanPdfBytes;
    await view.rerender({ examId: "e", submissionId: "A", exerciseId: "ex2", queue: "all", stats });
    await settle();
    expect(probe().scanPdfBytes).toBe(first);
    expect(openScan).toHaveBeenCalledTimes(1);
    await view.rerender({ examId: "e", submissionId: "B", exerciseId: "ex1", queue: "all", stats });
    await settle();
    expect(openScan).toHaveBeenCalledTimes(2);
  });
});
