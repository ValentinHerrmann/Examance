/** The grading view's sample solution of one exercise (issue #237): compiles its Lösung once and keeps the trimmed page images for the session. */
import { get } from 'svelte/store';
import type { ExerciseRecord } from '#lib/db/schema';
import { compileExercisePreview } from '#lib/latex/exercisePreview';
import { renderPdfContent } from '#lib/pdf/renderPages';
import { effectiveLatexCompilation } from '#lib/stores/capabilities';
import { sessionStore } from '#lib/stores/session';

export type SolutionStatus = 'idle' | 'loading' | 'ready' | 'none' | 'failed';

/** Rendered width in device pixels: sharp in the panel and when opened larger. */
const RENDER_WIDTH_PX = 1600;

export class SolutionPreview {
  status = $state<SolutionStatus>('idle');
  images = $state.raw<string[]>([]);
  /** Images per exercise id and body, so stepping through students on one exercise never recompiles. */
  private readonly done = new Map<string, string[]>();
  private generation = 0;

  /** Shows *exercise*'s solution; null clears the panel. A later call wins over a compile still running. */
  async show(exercise: ExerciseRecord | null): Promise<void> {
    const generation = ++this.generation;
    const body = exercise?.latexBody?.trim() ?? '';
    if (!exercise) return this.set('idle', []);
    if (exercise.codeWithheld || !body) return this.set('none', []);
    const memo = `${exercise.id}\u0000${body}`;
    const cached = this.done.get(memo);
    if (cached) return this.set(cached.length ? 'ready' : 'none', cached);
    this.set('loading', []);
    try {
      const { loesung } = await compileExercisePreview({
        cacheId: exercise.id,
        name: exercise.name || exercise.title || '',
        latexBody: exercise.latexBody ?? '',
        resourceOwnerId: exercise.id,
        staged: false,
        useLocal: effectiveLatexCompilation() === 'local',
        key: get(sessionStore).sessionKey,
        angabe: false,
      });
      const images = await renderPdfContent(loesung.pdfBytes, RENDER_WIDTH_PX);
      this.done.set(memo, images);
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
