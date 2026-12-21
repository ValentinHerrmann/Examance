// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { writable } from "svelte/store";
import { cleanup, fireEvent, render, screen } from "@testing-library/svelte";
import type { SubmissionRecord } from "../../src/lib/db/schema";

vi.mock("../../src/lib/stores/session", () => ({ sessionStore: writable({ sessionKey: {} as CryptoKey }) }));
const getScan = vi.fn();
vi.mock("../../src/lib/repositories/submissionRepository", () => ({ submissionRepository: { getScan: (...args: unknown[]) => getScan(...args) } }));
vi.mock("../../src/lib/db/dbEncryption", () => ({ loadLocalMcGroups: async () => [], openAnnotation: vi.fn(), openScan: vi.fn() }));

// jsdom has no 2D canvas: every drawing call is a no-op.
const noop = new Proxy({}, { get: () => () => undefined, set: () => true });
HTMLCanvasElement.prototype.getContext = (() => noop) as never;
globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} } as never;

const { default: ScanCanvasViewer } = await import("../../src/lib/components/grading/ScanCanvasViewer.svelte");

afterEach(() => cleanup());

describe("ScanCanvasViewer load failure (#461)", () => {
  it("offers Retry, which loads the scan again", async () => {
    getScan.mockRejectedValueOnce(new Error("offline")).mockResolvedValueOnce(null);
    const sub = { id: "sub", examId: "e", hasAnnotations: false } as SubmissionRecord;
    render(ScanCanvasViewer, { examId: "e", submission: sub, exercises: [], readLayer: async () => null });

    const retry = await screen.findByRole("button", { name: "Retry" });
    await fireEvent.click(retry);
    await vi.waitFor(() => expect(getScan).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(screen.queryByRole("button", { name: "Retry" })).toBeNull());
  });
});
