/** The connector's exercise compile builds the same document as the app. */
import { describe, expect, it } from 'vitest';
import { compileExercise, type CompileDeps } from '../bridge/compile';

const EX = '11111111-1111-4111-8111-111111111111';

/** Compiles exercise *EX* named *name* and returns the LaTeX the local engine received. */
async function compiledLatex(latexTitle: boolean, name: string): Promise<string> {
  let seen = '';
  const api = {
    get: async (path: string) => (path.endsWith('/resources') ? [] : { id: EX, name, latex_body: 'Body', latex_title: latexTitle, max_points: 1 }),
  };
  const engine = {
    compile: async (latex: string) => {
      seen = latex;
      return { success: true, pdfBytes: new Uint8Array(), missingGraphics: [], log: '' };
    },
  };
  const deps = { api, config: {}, engine, packages: () => [], serverAllowed: false } as unknown as CompileDeps;
  const out = await compileExercise(deps, { exerciseId: EX });
  expect(out.success).toBe(true);
  return seen;
}

describe('compileExercise', () => {
  it("prints the title as LaTeX when the exercise's switch is on (#470)", async () => {
    expect(await compiledLatex(true, String.raw`$x^2$`)).toContain(String.raw`\begin{Aufgabe}{$x^2$}`);
  });

  it('escapes the title otherwise', async () => {
    expect(await compiledLatex(false, String.raw`$x^2$`)).toContain(String.raw`\begin{Aufgabe}{\$x\textasciicircum{}2\$}`);
  });
});
