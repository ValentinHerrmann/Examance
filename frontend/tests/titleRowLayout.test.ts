import { describe, expect, it } from "vitest";
import { minPackWidth, packLines, planTitleRow } from "../src/lib/utils/titleRowLayout";

/** Title lines for a title of `length` px wrapping at word breaks every 100px. */
const lines = (length: number) => (width: number) => Math.ceil(length / Math.max(1, Math.floor(width / 100) * 100));

describe("titleRowLayout (issue #358)", () => {
  it("packs nowrap items greedily", () => {
    expect(packLines([100, 100, 100], 10, 210)).toBe(2);
    expect(minPackWidth([100, 100, 100, 100], 10, 2)).toBe(210);
  });

  it("keeps one pill beside the title", () => {
    expect(planTitleRow({ rowWidth: 700, sideWidth: 60, gap: 8, pillGap: 6, pillWidths: [180], titleWidth: 150, titleLines: lines(150) }).stacked).toBe(false);
  });

  it("puts a two-line title beside pills on two lines when that is as short as stacking", () => {
    expect(planTitleRow({ rowWidth: 620, sideWidth: 60, gap: 16, pillGap: 6, pillWidths: [140, 130, 110, 120], titleWidth: 400, titleLines: lines(400) })).toEqual({ stacked: false, pillWidth: 277 });
  });

  it("stacks four pills that would squeeze a long title (screenshot case)", () => {
    expect(planTitleRow({ rowWidth: 420, sideWidth: 60, gap: 16, pillGap: 6, pillWidths: [140, 130, 110, 120], titleWidth: 400, titleLines: lines(400) })).toEqual({ stacked: true });
  });

  it("keeps pills beside a one-line title and lets them wrap (Objektdiagramm case)", () => {
    const plan = planTitleRow({ rowWidth: 620, sideWidth: 60, gap: 16, pillGap: 6, pillWidths: [100, 150, 130, 140], titleWidth: 120, titleLines: lines(120) });
    expect(plan).toEqual({ stacked: false, pillWidth: 423 });
    expect(packLines([100, 150, 130, 140], 6, 423)).toBe(2);
  });

  it("allows pills on two lines beside a two-line title", () => {
    const plan = planTitleRow({ rowWidth: 700, sideWidth: 60, gap: 8, pillGap: 6, pillWidths: [140, 140, 140], titleWidth: 380, titleLines: lines(380) });
    expect(plan.stacked).toBe(false);
  });

  it("stacks when the title would need more than three lines", () => {
    expect(planTitleRow({ rowWidth: 500, sideWidth: 60, gap: 8, pillGap: 6, pillWidths: [200], titleWidth: 1000, titleLines: lines(1000) })).toEqual({ stacked: true });
  });
});
