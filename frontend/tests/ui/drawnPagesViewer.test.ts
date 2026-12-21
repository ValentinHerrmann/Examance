// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/svelte";
import { tick } from "svelte";

let rejectRender: (err: Error) => void = () => {};
const renderPage = vi.fn(() => new Promise<string>((_, reject) => (rejectRender = reject)));
vi.mock("#lib/pdf/renderPages", () => ({
  openPdf: vi.fn(async () => ({ sizes: [{ width: 595, height: 842 }], renderPage, close: vi.fn() })),
}));

const { default: DrawnPagesViewer } = await import("../../src/lib/components/latex/DrawnPagesViewer.svelte");
const { DrawnPages } = await import("../../src/lib/latex/drawnPages.svelte");

afterEach(cleanup);

// Regression (#469 review): a page render still running at unmount fails once the document closes; that must not surface as an unhandled rejection.
describe("DrawnPagesViewer", () => {
  it("swallows a render that fails after unmount", async () => {
    vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]))));
    const unhandled: unknown[] = [];
    const onUnhandled = (reason: unknown) => unhandled.push(reason);
    process.on("unhandledRejection", onUnhandled);
    try {
      const view = render(DrawnPagesViewer, { src: "blob:pdf", pages: new DrawnPages() });
      await vi.waitFor(() => expect(renderPage).toHaveBeenCalled());
      view.unmount();
      rejectRender(new Error("Worker was destroyed"));
      await tick();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(unhandled).toEqual([]);
    } finally {
      process.off("unhandledRejection", onUnhandled);
      vi.unstubAllGlobals();
    }
  });
});
