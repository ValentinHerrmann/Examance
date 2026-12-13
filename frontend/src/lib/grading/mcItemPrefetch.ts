/** The MC check's next items, loaded and their scan crops rendered while the teacher checks the current one (issue #444); also the crop key and options card and prefetch share. */
import type { ExerciseRecord, ExerciseScoreRecord, OmrScoreMeta, SubmissionRecord } from '#lib/db/schema';
import type { McCropLayers, McCropOptions } from '#lib/grading/mcCropRender';
import { matchBoxesToOptions } from '#lib/grading/mcBoxOptions';
import { isScoreReviewed } from '#lib/grading/agentSuggestions';

type Rect = [number, number, number, number];

/** One student's data the item view needs: the submission (sealed scan inside) and all their score rows. */
export interface McStudentData {
  submission: SubmissionRecord | null;
  scores: ExerciseScoreRecord[];
}

export interface McItemRef {
  submissionId: string;
  exerciseId: string;
}

/** Other exercises' boxes on the same page bound the crop, so it can't show a neighbouring sub-question. */
export function neighbourRectsOf(scores: ExerciseScoreRecord[], exerciseId: string): Rect[] {
  const ownPage = scores.find((s) => s.exerciseId === exerciseId)?.omrMeta?.detections?.pageIndex;
  return scores
    .filter((s) => s.exerciseId !== exerciseId && s.omrMeta?.detections?.pageIndex === ownPage)
    .flatMap((s) => s.omrMeta!.detections!.bubbles.map((b) => b.rect));
}

/** Changes whenever the crop must be redrawn: the boxes, their neighbours and the review state; "" when there is nothing to crop. */
export function mcCropKey(submissionId: string, exerciseId: string, omrMeta: OmrScoreMeta | undefined, neighbourRects: Rect[]): string {
  if (!omrMeta?.detections || !submissionId || !exerciseId) return '';
  const neighbours = neighbourRects.map((r) => r.join(',')).join(';');
  const boxes = omrMeta.detections.bubbles.map((b) => [b.optionIndex, b.state, b.rect.join(',')].join(':')).join('|');
  const reviewed = isScoreReviewed(omrMeta) ? 'r' : 'u';
  return [submissionId, exerciseId, omrMeta.detections.pageIndex, neighbours, boxes, reviewed].join(':');
}

/** The crop of one MC item; the overlay stamps right/wrong per optionIndex, which is meaningless on a box/option mismatch. */
export function mcCropOptions(pdfBytes: Uint8Array, exercise: ExerciseRecord, omrMeta: OmrScoreMeta, neighbourRects: Rect[]): McCropOptions {
  const detections = omrMeta.detections!;
  const mismatch = matchBoxesToOptions(exercise, detections).mismatch;
  return {
    pdfBytes,
    pageIndex: detections.pageIndex,
    bubbles: detections.bubbles,
    scale: 3.0,
    neighbourRects,
    overlay: mismatch ? undefined : { exercise, omrMeta },
  };
}

export interface McItemPrefetchDeps {
  loadStudent: (examId: string, submissionId: string) => Promise<McStudentData>;
  /** Decrypts a submission's scan; null when it has none or the session is locked. */
  openScan: (submission: SubmissionRecord) => Promise<Uint8Array | null>;
  renderCrop: (options: McCropOptions) => Promise<McCropLayers>;
}

/** Holds the current student's data and the next items' rendered crops; decrypted scan bytes are dropped right after rendering. */
export class McItemPrefetch {
  readonly #students = new Map<string, Promise<McStudentData>>();
  readonly #crops = new Map<string, McCropLayers>();
  #chain: Promise<void> = Promise.resolve();
  #generation = 0;
  /** Bumped by `clear`: a render finishing after it is discarded. */
  #epoch = 0;

  constructor(private readonly deps: McItemPrefetchDeps) {}

  /** One student's data, fetched once and shared by their items; a failed read is forgotten, so the next call reads again. */
  student(examId: string, submissionId: string): Promise<McStudentData> {
    const key = `${examId}:${submissionId}`;
    let held = this.#students.get(key);
    if (!held) {
      held = this.deps.loadStudent(examId, submissionId);
      this.#students.set(key, held);
      held.catch(() => {
        if (this.#students.get(key) === held) this.#students.delete(key);
      });
    }
    return held;
  }

  /** Loads `ahead` one after another and renders their crops; drops everything not for the current student or these items. */
  prefetch(examId: string, current: McItemRef, ahead: McItemRef[], exercises: ExerciseRecord[]): void {
    const keep = new Set([current, ...ahead].map((i) => `${examId}:${i.submissionId}`));
    for (const key of this.#students.keys()) if (!keep.has(key)) this.#students.delete(key);
    const keepCrops = new Set(ahead.map((i) => `${i.submissionId}:${i.exerciseId}:`));
    for (const key of this.#crops.keys()) if (![...keepCrops].some((p) => key.startsWith(p))) this.#crops.delete(key);

    const generation = ++this.#generation;
    for (const item of ahead) {
      this.#chain = this.#chain
        .then(() => (generation === this.#generation ? this.#prepare(examId, item, exercises) : undefined))
        // A failed prefetch is silent: the item then loads normally when shown.
        .catch(() => undefined);
    }
  }

  async #prepare(examId: string, item: McItemRef, exercises: ExerciseRecord[]): Promise<void> {
    const epoch = this.#epoch;
    const exercise = exercises.find((e) => e.id === item.exerciseId);
    const { submission, scores } = await this.student(examId, item.submissionId);
    const omrMeta = scores.find((s) => s.exerciseId === item.exerciseId)?.omrMeta;
    if (!exercise || !submission || !omrMeta?.detections) return;
    const rects = neighbourRectsOf(scores, item.exerciseId);
    const key = mcCropKey(item.submissionId, item.exerciseId, omrMeta, rects);
    if (this.#crops.has(key)) return;
    const bytes = await this.deps.openScan(submission);
    if (!bytes) return;
    const crop = await this.deps.renderCrop(mcCropOptions(bytes, exercise, omrMeta, rects));
    // Cleared meanwhile (session lock, edited exercise): the crop is no longer wanted.
    if (epoch === this.#epoch) this.#crops.set(key, crop);
  }

  /** The prepared crop for `key`, handed out once. */
  takeCrop(key: string): McCropLayers | null {
    const crop = this.#crops.get(key) ?? null;
    this.#crops.delete(key);
    return crop;
  }

  /** Keeps a held student's rows in step with a save of one of them. */
  updateScore(examId: string, record: ExerciseScoreRecord): void {
    const key = `${examId}:${record.submissionId}`;
    const held = this.#students.get(key);
    if (!held) return;
    const next = held.then((d) => ({ ...d, scores: [...d.scores.filter((s) => s.exerciseId !== record.exerciseId), record] }));
    next.catch(() => undefined);
    this.#students.set(key, next);
  }

  /** Drops one student's held rows (a save that failed), so the next read goes to the source. */
  forgetStudent(examId: string, submissionId: string): void {
    this.#students.delete(`${examId}:${submissionId}`);
  }

  /** Drops everything (unmount, session lock, an edited exercise). */
  clear(): void {
    this.#generation++;
    this.#epoch++;
    this.#students.clear();
    this.#crops.clear();
  }
}
