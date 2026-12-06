/** Pen, finger and mouse input of the grading viewer (issue #233): strokes, stamps, erasing, finger pan and pinch. Split out of ScanCanvasViewer.svelte; the component owns canvases, redraws and the store. */

import { get } from 'svelte/store';
import { gradingStore, type VectorStroke } from '#lib/grading/gradingStore';
import { eraseStrokesAt, isPlacedMark, isScratchOut, markAt, newStroke, scratchOutStrokes } from './ScanCanvasViewer';
import { PointerRouter, type Point, type PointerSample } from './pointerInput';
import { markPenSeen } from '#lib/stores/penInput';
import { releaseTextFocus } from './palmGuard';

type ClientPoint = { clientX: number; clientY: number };

export interface StrokeInputView {
  strokes(): VectorStroke[];
  /** Replaces the strokes in the store (one update). */
  persist(next: VectorStroke[]): void;
  recalcScores(): void;
  exercises(): { id: string }[];
  pageFromEvent(e: PointerEvent): number | null;
  /** Client → canvas pixels of `page`, measured once per call. */
  mapper(page: number): ((e: ClientPoint) => Point) | null;
  /** Redraws `page` in the next frame; null only draws the live stroke's new points. */
  redraw(page: number | null): void;
  zoom: { pinchStart(a: Point, b: Point): void; pinchMove(a: Point, b: Point): boolean; pinchEnd(): void };
  scrollBy(dx: number, dy: number): void;
  /** The first pen on this device: from now on fingers only scroll and zoom. */
  onPenDetected(): void;
  /** One gesture changed the strokes: `before` is the undo snapshot (one history entry per gesture). */
  checkpoint(before: VectorStroke[]): void;
  /** A scribble erased `removed` (issue #330). */
  onScratchOut(removed: VectorStroke[], scribble: VectorStroke): void;
  /** Asks whether a new mark at `point` goes to the active exercise (issue #234): null = no question; else resolves true once the store holds the chosen target, false to drop the mark. */
  askTarget(page: number, point: Point): Promise<boolean> | null;
  /** Asks for a text mark's words at a screen point, prefilled with `initial` when editing one; null when cancelled. */
  askText(at: ClientPoint, initial?: { text: string; fontPx: number }): Promise<{ text: string; fontPx: number } | null>;
  /** The size the next text mark gets, for the hover caret. */
  textFontPx(): number;
}

const ACCIDENTAL_MS = 300;
// Canvas pixels a placed mark must travel before a press counts as a drag, not a tap (issue #394).
const DRAG_SLOP = 6;

type Drag = { index: number; origin: VectorStroke; start: Point; at: ClientPoint; moved: boolean };

function sample(e: PointerEvent): PointerSample {
  return { pointerId: e.pointerId, pointerType: e.pointerType, x: e.clientX, y: e.clientY, button: e.button };
}

/** Keeps up, cancel and moves on this element even when the pointer leaves it, so no pointer is left behind as "still down". */
function capture(e: PointerEvent) {
  try {
    (e.currentTarget as Element | null)?.setPointerCapture?.(e.pointerId);
  } catch {
    // The pointer is already gone (e.g. cancelled); its up/cancel event cleans up.
  }
}

export class StrokeInput {
  private readonly pointers = new PointerRouter();
  private erasing = false;
  // The eraser's previous point, so a fast move erases along its whole path, not just where move events land.
  private eraserAt: Point | null = null;
  private page = 1;
  // The stamp the first finger placed and when, so a second finger right after (pinch) can take it back.
  private stampIndex: number | null = null;
  private startedAt = 0;
  // Strokes when the gesture started, for its single undo entry.
  private before: VectorStroke[] | null = null;
  // Scribbling over marks erases them (issue #330, account setting).
  private scratchOut = true;
  /** Pen or line stroke in progress: committed to the store only when the pointer lifts, so a move never notifies every grading subscriber and autosave never sees half a stroke. */
  live: VectorStroke | null = null;
  /** The active tool's shadow under a hovering pen or mouse (issue #394): stamp, text caret, pen dot or eraser circle; drawn, never stored. */
  hover: VectorStroke | null = null;
  /** A placed mark being dragged: its index in the strokes and where it is now; committed on pointer up. */
  moving: { index: number; stroke: VectorStroke } | null = null;
  private drag: Drag | null = null;

  constructor(private readonly view: StrokeInputView) {}

  /** Follows `penSeenStore` (a reset in Settings lets fingers draw again). */
  setPenSeen(seen: boolean) {
    this.pointers.penSeen = seen;
  }

  /** Follows the account's scratch-out switch (Settings → Pen input). */
  setScratchOut(on: boolean) {
    this.scratchOut = on;
  }

  down = (e: PointerEvent) => {
    this.clearHover();
    const action = this.pointers.down(sample(e));
    if (e.pointerType === 'pen' && markPenSeen()) this.view.onPenDetected();
    if (action.kind === 'ignore') return;
    // Drawing on the scan never moves focus on iOS (its touches are cancelled), so a score field would keep the keyboard over the scan.
    releaseTextFocus();
    switch (action.kind) {
      case 'pan':
        capture(e);
        return;
      case 'pinch':
        capture(e);
        this.view.zoom.pinchStart(action.a, action.b);
        return;
      case 'pinch-from-draw':
        capture(e);
        this.abortForPinch();
        this.view.zoom.pinchStart(action.a, action.b);
        return;
      case 'draw':
        if (action.endedPinch) this.view.zoom.pinchEnd();
        this.startDraw(e);
    }
  };

  move = (e: PointerEvent) => {
    if (this.pointers.isDrawPointer(e.pointerId)) {
      // A pen or mouse with no button pressed lost its up event: end the stroke instead of drawing while hovering.
      if (e.buttons === 0 && e.pointerType !== 'touch') {
        this.end(e);
        return;
      }
      this.pointers.moveDraw(sample(e));
      this.drawMove(e);
      return;
    }
    if (e.buttons === 0 && e.pointerType !== 'touch') this.hoverAt(e);
    const nav = this.pointers.moveNav(sample(e));
    if (!nav) return;
    if ('pinchStart' in nav) this.view.zoom.pinchStart(nav.pinchStart[0], nav.pinchStart[1]);
    else if ('pinch' in nav) this.view.zoom.pinchMove(nav.pinch[0], nav.pinch[1]);
    else this.view.scrollBy(nav.pan.x, nav.pan.y);
  };

  /** Up, cancel and lost capture of one pointer; idempotent, as lost capture follows every up. */
  end = (e: PointerEvent) => {
    const { endedDraw, endedPinch } = this.pointers.up(e.pointerId);
    if (endedPinch) this.view.zoom.pinchEnd();
    if (endedDraw) this.finish();
  };

  /** The pointer left the pages: no shadow stays behind. */
  leave = () => this.clearHover();

  private clearHover() {
    const page = this.hover?.pageNumber;
    this.hover = null;
    if (page) this.view.redraw(page);
  }

  private hoverAt(e: PointerEvent) {
    const state = get(gradingStore);
    const page = this.view.pageFromEvent(e);
    const point = page === null ? null : this.view.mapper(page)?.(e);
    // Over a placed mark a stamp or text press drags it, so no shadow of a new one.
    if (page === null || !point || (isPlacedMark(state.drawTool) && markAt(this.view.strokes(), page, point) !== null)) {
      this.clearHover();
      return;
    }
    const previous = this.hover?.pageNumber;
    const ghost = newStroke(state, this.view.exercises(), point, page);
    this.hover = state.drawTool === 'text' ? { ...ghost, fontPx: this.view.textFontPx() } : ghost;
    if (previous && previous !== page) this.view.redraw(previous);
    this.view.redraw(page);
  }

  /** Forgets every pointer (window blur, hidden tab), so none stays stuck as a pinch. */
  reset = () => {
    this.pointers.reset();
    this.view.zoom.pinchEnd();
    this.finish();
  };

  /** Drops the stroke in progress without committing it (a new student loads). */
  discard() {
    this.live = null;
    this.reset();
  }

  /** Commits the stroke in progress to the store (one update per stroke) and ends the gesture. */
  finish() {
    if (this.drag) {
      this.endDrag();
      return;
    }
    this.erasing = false;
    this.eraserAt = null;
    const live = this.live;
    this.live = null;
    const removed = live ? this.commitLive(live) : [];
    this.endGesture();
    if (live && removed.length > 0) this.view.onScratchOut(removed, live);
  }

  /** Appends a finished pen or line stroke, or lets a scribble erase what it covers; answers the marks it erased. */
  private commitLive(live: VectorStroke): VectorStroke[] {
    const page = live.pageNumber ?? this.page;
    const strokes = this.view.strokes();
    // A scribble is never kept as ink, also when it covers nothing: scribbling over student work is not allowed.
    if (live.tool === 'pen' && this.scratchOut && isScratchOut(live.points)) {
      const remaining = scratchOutStrokes(strokes, page, live.points);
      if (remaining) {
        this.view.persist(remaining);
        this.view.recalcScores();
        gradingStore.markDirty();
      }
      this.view.redraw(page);
      return remaining ? strokes.filter((st) => !remaining.includes(st)) : [];
    }
    this.view.persist([...strokes, live]);
    gradingStore.markDirty();
    this.view.redraw(page);
    return [];
  }

  private endGesture() {
    const before = this.before;
    this.before = null;
    const now = this.view.strokes();
    // By element: a stamp a pinch took back leaves a new array with the same strokes, which is no edit.
    if (before && (now.length !== before.length || now.some((st, i) => st !== before[i]))) this.view.checkpoint(before);
  }

  private startDraw(e: PointerEvent) {
    // A new drawing pointer ends a stroke whose up event never arrived.
    this.finish();
    const page = this.view.pageFromEvent(e);
    const point = page === null ? null : this.view.mapper(page)?.(e);
    if (page === null || !point) {
      this.pointers.up(e.pointerId);
      return;
    }
    const state = get(gradingStore);
    // With a stamp or the text tool, a press on a placed mark moves it (or, a text mark tapped with the text tool, edits it) instead of stacking a new one on top.
    const hit = isPlacedMark(state.drawTool) ? markAt(this.view.strokes(), page, point) : null;
    if (hit !== null) {
      capture(e);
      this.page = page;
      this.before = this.view.strokes();
      this.drag = { index: hit, origin: this.before[hit], start: point, at: { clientX: e.clientX, clientY: e.clientY }, moved: false };
      return;
    }
    if (state.drawTool !== 'eraser') {
      const asking = this.view.askTarget(page, point);
      if (asking) {
        // The question takes the gesture: a pen stroke is drawn again afterwards, a stamp lands on the chosen target.
        this.pointers.up(e.pointerId);
        const tool = state.drawTool;
        const stamp = tool !== 'pen' && tool !== 'line';
        const at = { clientX: e.clientX, clientY: e.clientY };
        void asking.then((go) => {
          if (!go || !stamp) return;
          if (tool === 'text') this.placeText(point, page, at);
          else this.placeAnsweredStamp(point, page);
        });
        return;
      }
    }
    if (state.drawTool === 'text') {
      this.pointers.up(e.pointerId);
      this.placeText(point, page, { clientX: e.clientX, clientY: e.clientY });
      return;
    }
    capture(e);
    this.page = page;
    this.stampIndex = null;
    this.startedAt = performance.now();
    this.before = this.view.strokes();

    if (state.drawTool === 'eraser') {
      this.erasing = true;
      this.eraseAt(point);
      return;
    }
    const stroke = newStroke(state, this.view.exercises(), point, page);
    if (stroke.tool === 'pen' || stroke.tool === 'line') {
      this.live = stroke;
      this.view.redraw(null);
      return;
    }
    this.placeStamp(stroke, page);
  }

  /** A stamp held while the question was open, placed on the target now active; one undo entry of its own. */
  private placeAnsweredStamp(point: Point, page: number) {
    this.before = this.view.strokes();
    this.stampIndex = null;
    this.placeStamp(newStroke(get(gradingStore), this.view.exercises(), point, page), page);
    this.endGesture();
  }

  /** A text mark: the words are asked at the click, then it lands like a stamp; one undo entry of its own. */
  private placeText(point: Point, page: number, at: ClientPoint) {
    void this.view.askText(at).then((entry) => {
      if (!entry) return;
      this.before = this.view.strokes();
      this.stampIndex = null;
      this.placeStamp({ ...newStroke(get(gradingStore), this.view.exercises(), point, page), ...entry }, page);
      this.endGesture();
    });
  }

  /** A stamp is complete on touch. */
  private placeStamp(stroke: VectorStroke, page: number) {
    const strokes = this.view.strokes();
    this.stampIndex = strokes.length;
    this.view.persist([...strokes, stroke]);
    gradingStore.markDirty();
    this.view.recalcScores();
    this.view.redraw(page);
  }

  private drawMove(e: PointerEvent) {
    const toCanvas = this.view.mapper(this.page);
    if (!toCanvas) return;
    if (this.drag) {
      this.dragTo(toCanvas(e));
      return;
    }
    if (this.erasing) {
      this.eraseAt(toCanvas(e));
      return;
    }
    const live = this.live;
    if (!live) return;
    if (live.tool === 'line') {
      live.points[1] = toCanvas(e);
      this.view.redraw(this.page);
      return;
    }
    // Coalesced events carry the samples the browser merged into this one: fast pen strokes stay smooth.
    const coalesced = e.getCoalescedEvents?.() ?? [];
    for (const ev of coalesced.length > 0 ? coalesced : [e]) live.points.push(toCanvas(ev));
    this.view.redraw(null);
  }

  private dragTo(point: Point) {
    const drag = this.drag!;
    const dx = point.x - drag.start.x;
    const dy = point.y - drag.start.y;
    if (!drag.moved && Math.hypot(dx, dy) < DRAG_SLOP) return;
    drag.moved = true;
    const stroke = { ...drag.origin, points: drag.origin.points.map((q) => ({ x: q.x + dx, y: q.y + dy })) };
    this.moving = { index: drag.index, stroke };
    this.view.redraw(this.page);
  }

  /** Commits a drag in one store update; a text mark tapped with the text tool opens its words for editing. */
  private endDrag() {
    const drag = this.drag!;
    const moving = this.moving;
    this.drag = null;
    this.moving = null;
    if (moving) {
      const strokes = this.view.strokes();
      this.view.persist(strokes.map((st, i) => (i === moving.index ? moving.stroke : st)));
      gradingStore.markDirty();
      this.view.redraw(this.page);
      this.endGesture();
      return;
    }
    this.before = null;
    if (drag.origin.tool === 'text' && get(gradingStore).drawTool === 'text') this.editText(drag.origin, drag.at);
  }

  private editText(origin: VectorStroke, at: ClientPoint) {
    void this.view.askText(at, { text: origin.text ?? '', fontPx: origin.fontPx ?? this.view.textFontPx() }).then((entry) => {
      const strokes = this.view.strokes();
      // By identity: the mark may have moved in the list (or gone) while the input was open.
      const index = strokes.indexOf(origin);
      if (!entry || index < 0 || (entry.text === origin.text && entry.fontPx === origin.fontPx)) return;
      this.before = strokes;
      this.view.persist(strokes.map((st, i) => (i === index ? { ...st, ...entry } : st)));
      gradingStore.markDirty();
      this.view.redraw(origin.pageNumber ?? this.page);
      this.endGesture();
    });
  }

  private eraseAt(point: Point) {
    const from = this.eraserAt ?? point;
    this.eraserAt = point;
    const remaining = eraseStrokesAt(this.view.strokes(), this.page, from, point);
    if (!remaining) return;
    this.view.persist(remaining);
    this.view.recalcScores();
    gradingStore.markDirty();
    this.view.redraw(this.page);
  }

  /** A second finger turned the first finger's drawing into a pinch: take back what it placed in the first 300 ms, keep a longer stroke. */
  private abortForPinch() {
    // A drag the pinch interrupted leaves the mark where it was.
    this.drag = null;
    this.moving = null;
    this.erasing = false;
    this.eraserAt = null;
    const live = this.live;
    this.live = null;
    const accidental = performance.now() - this.startedAt < ACCIDENTAL_MS;
    const strokes = this.view.strokes();
    let removed: VectorStroke[] = [];
    if (live && !accidental) {
      removed = this.commitLive(live);
    } else if (!live && accidental && this.stampIndex !== null && this.stampIndex < strokes.length) {
      const index = this.stampIndex;
      this.view.persist(strokes.filter((_, i) => i !== index));
      this.view.recalcScores();
    }
    this.stampIndex = null;
    this.view.redraw(this.page);
    this.endGesture();
    if (live && removed.length > 0) this.view.onScratchOut(removed, live);
  }
}
