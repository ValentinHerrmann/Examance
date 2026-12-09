import { describe, expect, it } from "vitest";
import { SUBJECT_SNIPPETS } from "../src/lib/latex/subjectSnippets";

/** Arguments of each `\unidirectionalAssociation{..}x6` in a LaTeX string. */
function associations(tex: string): string[][] {
  const out: string[][] = [];
  for (const m of tex.matchAll(/\\unidirectionalAssociation((?:\{[^{}]*\}){6})/g)) out.push([...m[1].matchAll(/\{([^{}]*)\}/g)].map((a) => a[1]));
  return out;
}

describe("subject snippets", () => {
  // custom-pgf-umlcd.sty puts the 2nd argument at pos 0.1 below the line, inside a wide source class box.
  it("never labels an association at the source end", () => {
    const found = SUBJECT_SNIPPETS.flatMap((s) => associations(s.preview));
    expect(found.length).toBeGreaterThan(0);
    for (const args of found) expect(args[1]).toBe("");
  });
});
