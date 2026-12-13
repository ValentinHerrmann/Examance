// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import { tick } from "svelte";
import McQuickBar from "../../src/lib/components/verify/McQuickBar.svelte";
import McCropPanel from "../../src/lib/components/verify/McCropPanel.svelte";

beforeEach(() => {
  document.body.innerHTML = '<div class="app-main"></div>';
});
afterEach(cleanup);

const barProps = (over: Record<string, unknown> = {}) => ({
  optionIndices: [0, 1, 2, 3],
  selectedOptions: [2],
  flaggedOptions: new Set<number>(),
  locked: false,
  canGoBack: true,
  isLastItem: false,
  onToggleOption: vi.fn(),
  onConfirm: vi.fn(),
  onPrev: vi.fn(),
  onNext: vi.fn(),
  ...over,
});

describe("MC check on phones (issue #444)", () => {
  it("bottom bar has one square toggle per option that toggles it", async () => {
    const props = barProps();
    const view = render(McQuickBar, props);
    const toggles = view.getAllByRole("button", { pressed: false }).concat(view.getAllByRole("button", { pressed: true }));
    expect(toggles).toHaveLength(4);
    expect(view.getByRole("button", { pressed: true }).textContent?.trim()).toBe("C");
    await fireEvent.click(view.getAllByRole("button", { pressed: false })[0]);
    expect(props.onToggleOption).toHaveBeenCalledWith(0);
  });

  it("locks option toggles and Confirm on a box/option mismatch, keeps navigation", async () => {
    const props = barProps({ locked: true });
    const view = render(McQuickBar, props);
    for (const b of view.getAllByRole("button", { pressed: false })) expect((b as HTMLButtonElement).disabled).toBe(true);
    const buttons = view.getAllByRole("button").filter((b) => !b.hasAttribute("aria-pressed"));
    const [prev, confirm, next] = buttons as HTMLButtonElement[];
    expect(prev.disabled).toBe(false);
    expect(confirm.disabled).toBe(true);
    await fireEvent.click(next);
    expect(props.onNext).toHaveBeenCalledTimes(1);
  });

  it("tapping the scan crop opens the zoomable copy", async () => {
    const view = render(McCropPanel, {
      cropDataUrl: "data:image/png;base64,AA==",
      cropMarkedUrl: "data:image/png;base64,BB==",
      loadingCrop: false,
      cropError: "",
      showOverlay: true,
      hasMismatch: false,
      omrMeta: undefined,
      source: "omr",
      confidence: "high",
      exerciseName: "MC",
      onToggleOverlay: vi.fn(),
    });
    expect(view.queryByRole("dialog")).toBeNull();
    const crop = view.container.querySelector("button.cursor-zoom-in") as HTMLButtonElement;
    expect(crop.getAttribute("aria-label")).toContain("MC");
    await fireEvent.click(crop);
    await tick();
    const dialog = view.getByRole("dialog");
    expect(dialog.querySelector('img[src="data:image/png;base64,BB=="]')).not.toBeNull();
  });
});
