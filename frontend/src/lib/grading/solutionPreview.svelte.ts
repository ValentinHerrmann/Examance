/** The grading view's sample solution of one exercise (issue #237): compiles its Lösung and keeps the trimmed page images while the panel is open (the compile cache keeps the PDF beyond). */
import { get } from 'svelte/store';
import type { ExerciseRecord } from '#lib/db/schema';
import { compileExercisePreview } from '#lib/latex/exercisePreview';
import { renderPdfContent } from '#lib/pdf/renderPages';
import { effectiveLatexCompilation } from '#lib/stores/capabilities';
import { sessionStore } from '#lib/stores/session';

export type SolutionStatus = 'idle' | 'loading' | 'ready' | 'none' | 'failed';

/** Rendered width in device pixels: sharp in the panel and when opened larger. */
const RENDER_WIDTH_PX = 1600;
/** Solutions kept rendered: a pass steps through one or two exercises, and each holds whole-page images (#462). */
const KEEP = 4;

export class SolutionPreview {
  status = $state<SolutionStatus>('idle');
  images = $state.raw<string[]>([]);
  /** Images per exercise id, version and body, so stepping through students on one exercise never re-renders. */
  private readonly done = new Map<string, string[]>();
  private generation = 0;

  /** Shows *exercise*'s solution; null clears the panel. A later call wins over a compile still running. */
  async show(exercise: ExerciseRecord | null): Promise<void> {
    const generation = ++this.generation;
    const body = exercise?.latexBody?.trim() ?? '';
    if (!exercise) return this.set('idle', []);
    if (exercise.codeWithheld || !body) return this.set('none', []);
    const memo = `${exercise.id}\u0000${exercise.updatedAt ?? ''}\u0000${body}`;
    const cached = this.done.get(memo);
    if (cached) {
      // Most recently used last, so the oldest goes first.
      this.done.delete(memo);
      this.done.set(memo, cached);
      return this.set(cached.length ? 'ready' : 'none', cached);
    }
    this.set('loading', []);
    try {
      const { loesung } = await compileExercisePreview({
        cacheId: exercise.id,
        name: exercise.name || exercise.title || '',
        latexBody: exercise.latexBody ?? '',
        latexTitle: exercise.latexTitle === true,
        resourceOwnerId: exercise.id,
        staged: false,
        useLocal: effectiveLatexCompilation() === 'local',
        key: get(sessionStore).sessionKey,
        angabe: false,
      });
      const images = await renderPdfContent(loesung.pdfBytes, RENDER_WIDTH_PX);
      this.done.set(memo, images);
      for (const old of this.done.keys()) {
        if (this.done.size <= KEEP) break;
        this.done.delete(old);
      }
      if (generation === this.generation) this.set(images.length ? 'ready' : 'none', images);
    } catch (err) {
      console.warn('[SolutionPreview] compile failed:', err);
      if (generation === this.generation) this.set('failed', []);
    }
  }

  /** Drops a running compile's result (the panel closed). */
  cancel(): void {
    this.generation++;
  }

  private set(status: SolutionStatus, images: string[]): void {
    this.status = status;
    this.images = images;
  }
}
