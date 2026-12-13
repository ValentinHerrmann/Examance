// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fireEvent, render } from "@testing-library/svelte";
import ZoomableImage from "../../src/lib/components/ZoomableImage.svelte";

afterEach(cleanup);

const pointer = (type: string, id: number, x: number, y = 0) =>
  Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y }), { pointerId: id });

describe("ZoomableImage touch gestures (issue #444)", () => {
  it("a one-finger drag pans once zoomed in", async () => {
    const view = render(ZoomableImage, { src: "data:image/png;base64,AA==", alt: "crop" });
    const box = view.container.querySelector('[role="presentation"]')!;
    const img = view.getByAltText("crop");
    await fireEvent.dblClick(box);
    await fireEvent(box, pointer("pointerdown", 1, 100));
    await fireEvent(box, pointer("pointermove", 1, 60));
    await fireEvent(box, pointer("pointerup", 1, 60));
    expect(img.getAttribute("style")).toContain("translate(-40px, 0px)");
  });

  it("a two-finger spread zooms in", async () => {
    const view = render(ZoomableImage, { src: "data:image/png;base64,AA==", alt: "crop" });
    const box = view.container.querySelector('[role="presentation"]')!;
    await fireEvent(box, pointer("pointerdown", 1, 100));
    await fireEvent(box, pointer("pointerdown", 2, 200));
    await fireEvent(box, pointer("pointermove", 2, 300));
    expect(view.getByText("200%")).toBeTruthy();
  });

  it("a pinch keeps the pan, scaled with the zoom (review round 2)", async () => {
    const view = render(ZoomableImage, { src: "data:image/png;base64,AA==", alt: "crop" });
    const box = view.container.querySelector('[role="presentation"]')!;
    const img = view.getByAltText("crop");
    await fireEvent.dblClick(box);
    await fireEvent(box, pointer("pointerdown", 1, 100));
    await fireEvent(box, pointer("pointermove", 1, 60));
    await fireEvent(box, pointer("pointerdown", 2, 160));
    await fireEvent(box, pointer("pointermove", 2, 260));
    expect(img.getAttribute("style")).toContain("translate(-80px, 0px)");
  });
});
