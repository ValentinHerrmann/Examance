import { describe, expect, it, vi } from 'vitest';

const compileExercisePreview = vi.fn();
vi.mock('../src/lib/latex/exercisePreview', () => ({ compileExercisePreview: (input: unknown) => compileExercisePreview(input) }));
vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:x'), revokeObjectURL: vi.fn() }));

const { EditorPreview } = await import('../src/lib/exercise-library/editorPreview.svelte');

const input = { cacheId: 'c', name: 'A', latexBody: 'x', resourceOwnerId: 's', staged: true, useLocal: true, key: null };
const pdf = { pdfBytes: new Uint8Array([1]) };

describe('EditorPreview (issue #300)', () => {
  it('resolves no message for a clean compile and opens the task-sheet pane', async () => {
    compileExercisePreview.mockResolvedValueOnce({ angabe: pdf, loesung: pdf, missingGraphics: [] });
    const preview = new EditorPreview();
    await expect(preview.compile(input)).resolves.toBe('');
    expect(preview.showAngabe).toBe(true);
    expect(preview.pdfUrl).toBe('blob:x');
    expect(preview.error).toBe('');
  });

  // Regression (issue #358): every live recompile reopened the pane the user had closed.
  it('opens the task-sheet pane only on the first result unless a compile asks to reveal it', async () => {
    compileExercisePreview.mockResolvedValue({ angabe: pdf, loesung: pdf, missingGraphics: [] });
    const preview = new EditorPreview();
    await preview.compile(input);
    expect(preview.showAngabe).toBe(true);
    preview.showAngabe = false;
    await preview.compile(input);
    expect(preview.showAngabe).toBe(false);
    await preview.compile(input, true);
    expect(preview.showAngabe).toBe(true);
    preview.restore(undefined);
    await preview.compile(input);
    expect(preview.showAngabe).toBe(true);
    compileExercisePreview.mockReset();
  });

  // Regression (issue #358): a failed Preview compile left its reveal behind, and the next live recompile reopened the closed pane.
  it('drops the reveal of a failed compile', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    compileExercisePreview.mockResolvedValueOnce({ angabe: pdf, loesung: pdf, missingGraphics: [] });
    const preview = new EditorPreview();
    await preview.compile(input);
    preview.showAngabe = false;
    compileExercisePreview.mockRejectedValueOnce(new Error('Undefined control sequence'));
    await preview.compile(input, true);
    compileExercisePreview.mockResolvedValueOnce({ angabe: pdf, loesung: pdf, missingGraphics: [] });
    await preview.compile(input);
    expect(preview.showAngabe).toBe(false);
  });

  it('resolves the failure message and keeps it for a layout report', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    compileExercisePreview.mockRejectedValueOnce(new Error('Undefined control sequence'));
    const preview = new EditorPreview();
    const message = await preview.compile(input);
    expect(message).toContain('Undefined control sequence');
    expect(preview.error).toBe(message);
    expect(preview.loading).toBe(false);
  });
});

describe('EditorPreview drawn pages (issue #352)', () => {
  // Regression: a cache hit after an undo drew nothing, and the pane kept the edited drawing over the older text's PDF.
  it('records each PDF’s compile, so drawings of an earlier compile count as older', async () => {
    const preview = new EditorPreview();
    vi.spyOn(preview, 'drawnMode', 'get').mockReturnValue(true);
    compileExercisePreview.mockImplementationOnce(async (req: { drawn?: (v: 'angabe') => { onPage: (p: unknown) => void; onDone: (n: number) => void } }) => {
      const draw = req.drawn!('angabe');
      draw.onPage({ page: 1, bitmap: { close() {} }, width: 595, height: 842 });
      draw.onPage({ page: 2, bitmap: { close() {} }, width: 595, height: 842 });
      draw.onDone(2);
      return { angabe: pdf, loesung: null, missingGraphics: [] };
    });
    await preview.compile(input);
    const pages = preview.drawn.angabe;
    const drawnBy = pages.pages[0]!.generation;
    expect(pages.pdfGeneration(preview.pdfUrl!)).toBe(drawnBy);
    // The cache hit: a PDF, no pages and no count.
    compileExercisePreview.mockResolvedValueOnce({ angabe: pdf, loesung: null, missingGraphics: [] });
    await preview.compile(input);
    expect(pages.pdfGeneration(preview.pdfUrl!)).toBeGreaterThan(drawnBy);
    expect(pages.countGeneration).toBe(drawnBy);
  });
});

describe('EditorPreview page drags (issue #356)', () => {
  type Target = { kind: 'source'; line: number; column: number } | null;
  const at = (x: number) => ({ page: 1, x, y: 10, clientX: x, clientY: 10 });
  const source = (column: number): Target => ({ kind: 'source', line: 1, column });

  /** A drag whose `sync.click` lookups resolve only when the test says so, in any order. */
  function setup() {
    const preview = new EditorPreview();
    vi.spyOn(preview.sync, 'editable').mockReturnValue(true);
    const waiting = new Map<number, ((t: Target) => void)[]>();
    const click = vi.spyOn(preview.sync, 'click').mockImplementation((_pane, p) => new Promise<Target>((resolve) => waiting.set(p.x, [...(waiting.get(p.x) ?? []), resolve])) as never);
    /** Resolves every lookup waiting at `x`. */
    const pending = { get: (x: number) => (t: Target) => (waiting.get(x) ?? []).forEach((resolve) => resolve(t)) };
    const setSelection = vi.fn();
    const editor = { setCursor: vi.fn(), setSelection, replaceSelection: vi.fn(), runKey: vi.fn() };
    const edit = preview.pageEdit('angabe', () => editor, () => 'Die Katze sieht die Maus.');
    const flush = () => new Promise((r) => setTimeout(r, 0));
    return { edit, pending, click, setSelection, flush };
  }

  it('applies only the newest update, so a late lookup never overwrites the final selection', async () => {
    const { edit, pending, setSelection, flush } = setup();
    const from = at(0);
    edit.onDrag!(from, at(5), false);
    edit.onDrag!(from, at(9), true);
    pending.get(0)!(source(0));
    pending.get(9)!(source(9));
    await flush();
    // The older move resolves last: it must not replace the final selection.
    pending.get(5)!(source(5));
    await flush();
    expect(setSelection).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenLastCalledWith({ line: 1, column: 0 }, { line: 1, column: 9 }, { flash: true });
  });

  it('resolves the anchor once per drag and keeps the selection when the head has no source', async () => {
    const { edit, pending, click, setSelection, flush } = setup();
    const from = at(0);
    edit.onDrag!(from, at(4), false);
    pending.get(0)!(source(0));
    pending.get(4)!(source(4));
    await flush();
    edit.onDrag!(from, at(7), true);
    pending.get(7)!(null);
    await flush();
    expect(click.mock.calls.filter(([, p]) => p === from)).toHaveLength(1);
    expect(setSelection).toHaveBeenCalledTimes(1);
    expect(setSelection).toHaveBeenLastCalledWith({ line: 1, column: 0 }, { line: 1, column: 4 }, { flash: false });
  });

  it('resolves a new anchor for a new drag', async () => {
    const { edit, pending, click, setSelection, flush } = setup();
    edit.onDrag!(at(0), at(4), true);
    pending.get(0)!(source(0));
    pending.get(4)!(source(4));
    await flush();
    const second = at(20);
    edit.onDrag!(second, at(24), true);
    pending.get(20)!(source(20));
    pending.get(24)!(source(24));
    await flush();
    expect(click.mock.calls.filter(([, p]) => p === second)).toHaveLength(1);
    expect(setSelection).toHaveBeenLastCalledWith({ line: 1, column: 20 }, { line: 1, column: 24 }, { flash: true });
  });
});
