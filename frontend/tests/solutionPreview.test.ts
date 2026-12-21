import { describe, expect, it, vi } from 'vitest';

vi.mock('../src/lib/latex/exercisePreview', () => ({ compileExercisePreview: vi.fn(async () => ({ loesung: { pdfBytes: new Uint8Array() } })) }));
vi.mock('../src/lib/pdf/renderPages', () => ({ renderPdfContent: vi.fn(async () => ['data:image/png;base64,']) }));
vi.mock('../src/lib/stores/capabilities', () => ({ effectiveLatexCompilation: () => 'local' }));

const { SolutionPreview } = await import('../src/lib/grading/solutionPreview.svelte');
const { compileExercisePreview } = await import('../src/lib/latex/exercisePreview');

const exercise = (id: string) => ({ id, latexBody: `body ${id}` }) as never;

// Regression (#462): every rendered solution stayed in memory for the whole grading session.
describe('SolutionPreview memo', () => {
  it('keeps only the most recently shown solutions', async () => {
    const preview = new SolutionPreview();
    for (const id of ['a', 'b', 'c', 'd', 'e']) await preview.show(exercise(id));
    vi.mocked(compileExercisePreview).mockClear();
    await preview.show(exercise('e'));
    expect(compileExercisePreview).not.toHaveBeenCalled();
    await preview.show(exercise('a'));
    expect(compileExercisePreview).toHaveBeenCalledTimes(1);
  });
});
