<script lang="ts">
  // Scrollable stack of scan + overlay canvases (one pair per page), drawing/erasing, pinch-zoom and finger scroll, lazy PDF page rendering and auto-crop; exposes imperative methods via `bind:this`. Highest-risk area (submission switching, redraw timing): guard every await with `loadSeq`. Pointer routing (pen vs. finger, issue #233) lives in `pointerInput.ts`.
  import { parseStrokeLayer } from "#lib/grading/strokeGeometry";
  import { cssVar } from "#lib/utils/cssVar";
  import { tick, onMount, onDestroy, untrack } from "svelte";
  import { get } from "svelte/store";
  import type { SubmissionRecord, ExerciseRecord } from "#lib/db/schema";
  import { submissionRepository, type SealedScan } from "#lib/repositories/submissionRepository";
  import { resultsAreLocal } from "#lib/stores/storagePolicy";
  import { ScanPrefetch } from "#lib/grading/scanPrefetch";
  import { sessionStore } from "#lib/stores/session";
  import { gradingStore, type VectorStroke } from "#lib/grading/gradingStore";
  import { recalculateAutoScores } from "#lib/grading/autoScore";
  import { loadLocalMcGroups, openAnnotation, openScan } from "#lib/db/dbEncryption";
  import { buildSubLabelMap } from "#lib/grading/mcGroupLabels";
  import { drawOmrOverlayForPage } from "#lib/grading/omrOverlay";
  import { drawPenSegment, drawStrokes } from "#lib/grading/strokeRenderer";
  import { TEXT_MARK_SIZES } from "#lib/grading/strokeGeometry";
  import type { ScoreBoxContext } from "#lib/grading/scoreBoxes";
  import { ScoreBoxLayer } from "#lib/grading/scoreBoxLayer";
  import { isPdfBytes, decodePngBytes, legacyScanCrop, pageOfEvent, clientToCanvas, cropFit, pageAtProbe, pageTopIn, type PageSize } from "./ScanCanvasViewer";
  import { releaseCanvas } from "#lib/utils/canvas";
  import { ScanZoom } from "./scanZoom";
  import { StrokeInput } from "./strokeInput";
  import { ExerciseFocus, type PageCrop } from "./exerciseFocus";
  import { openScanPdf, ScanPageRenderer } from "./scanPageRenderer";
  import { HoverGhost } from "./hoverGhost";
  import type { GuardAnswer, GuardQuestion } from "#lib/grading/exerciseGuard";
  import { penSeenStore } from "#lib/stores/penInput";
  import { capabilitiesStore } from "#lib/stores/capabilities";
  import { ownTouches } from "./palmGuard";
  import { FloatingNotice } from "#lib/components/ui";
  import TextMarkInput from "./TextMarkInput.svelte";
  import ScanPage from "./ScanPage.svelte";
  import type { PassUnit } from "#lib/grading/exercisePass";
  import { loadMarkFont } from "#lib/grading/markFont";
  import { AnnotationUndo } from "./annotationUndo";
  import { translate } from "#lib/i18n";
  import { confirmRemark as confirmRemarkIn, remarkAnchor, setRemark as setRemarkIn } from "#lib/grading/closingRemark";

  interface Props {
    examId: string;
    submission: SubmissionRecord | undefined;
    exercises: ExerciseRecord[];
    /** The student's row with its annotation layer; the session owns the read (#461). */
    readLayer: (sub: SubmissionRecord) => Promise<SubmissionRecord | null>;
    /** The student after this one: their sealed scan is fetched ahead once this one shows (issue #414). */
    nextSubmission?: SubmissionRecord;
    /** Printed score-box layout to fill in (issue #187); null when the exam has none. */
    scoreBoxes?: ScoreBoxContext | null;
    /** Room the floating controls take on `side` (px), so the page sits beside them (issue #330). */
    inset?: number;
    side?: "left" | "right";
    /** Asks where a mark outside the active exercise goes (issue #234). */
    /** Null when nobody can answer: the mark then goes to the active target unasked. */
    onAskTarget?: (question: GuardQuestion) => Promise<GuardAnswer> | null;
    /** An exercise pass (issue #236): the scan is cropped to the unit, only its boxes are filled and no MC stamps show. */
    unit?: PassUnit | null;
    /** The score-box layout has finished loading (`scoreBoxes` null then means the exam has none). */
    layoutReady?: boolean;
  }

  let { examId, submission, nextSubmission, exercises, readLayer, scoreBoxes = null, inset = 0, side = "left", onAskTarget, unit = null, layoutReady = false }: Props = $props();

  // ExerciseRecord.mcGroupId/subIndex are not populated for exam-linked exercises (the exam-specific placement lives only in ExamExerciseRecord) — load the real group/letter mapping once per exam for the "a) 1/2" sub-exercise sum stamp in drawOmrDetections().
  let mcGroups: { memberIds: string[] }[] = $state.raw([]);
  let loadedGroupsExamId: string | null = null;
  // Only groups of the shown exercises: another exam version may group the same exercise differently.
  let subExerciseLetters = $derived.by(() => {
    const shown = new Set(exercises.map((ex) => ex.id));
    return buildSubLabelMap(mcGroups.filter((g) => g.memberIds.every((id) => shown.has(id))));
  });

  async function loadMcGroupLetters(id: string) {
    mcGroups = await loadLocalMcGroups(id).catch(() => []);
  }

  // One scan + overlay canvas pair per page, stacked in a single scroll pane (like the read-only PDF previews). Stroke coordinates stay in each page's own canvas pixels (pdf.js scale 2), so annotations saved by the old one-page-at-a-time viewer line up unchanged.
  const VIEWPORT_PADDING = 8; // `p-2` on the scroll pane

  let canvasViewport: HTMLDivElement | undefined = $state();
  let pageSizes: PageSize[] = $state.raw([]);
  // Bumped per load so the `{#key}` block recreates every canvas (a reused canvas with identical width/height attributes would keep the previous student's pixels).
  let docKey = $state(0);
  let pageEls: HTMLDivElement[] = $state([]);
  let scanCanvases: HTMLCanvasElement[] = $state([]);
  let overlayCanvases: HTMLCanvasElement[] = $state([]);
  let focusCanvases: HTMLCanvasElement[] = $state([]); // the focus dimming (issue #235), between scan and annotations
  let ghostCanvases: HTMLCanvasElement[] = $state([]); // the small hover shadow per page (issue #394)

  // Points of the live stroke `liveDrawnFor` already on its canvas (drawn segment by segment).
  let liveDrawn = 0;
  let liveDrawnFor: VectorStroke | null = null;

  // Writable $derived (not proxied): strokes stay the store's own array; persistStrokes() replaces it.
  let strokes: VectorStroke[] = $derived($gradingStore.currentStrokes);
  // Own deriveds so the OMR redraw effect reruns only when these change, not on every store update.
  let mcStateNow = $derived($gradingStore.mcState);
  let scoreInputsNow = $derived($gradingStore.scoreInputs);
  let zoomScaleNow = $derived($gradingStore.zoomScale);
  let focusKey = $derived(`${$gradingStore.activeExerciseId}#${$gradingStore.activePartLabel}#${$gradingStore.focusDimming}`);

  let loadedSubId: string | null = null;
  let loadSeq = 0;
  // Ciphertext only, at most one student ahead; dropped on a switch elsewhere, on unmount and when the session locks. Unmount also ends a running load, so it never fills the reset store.
  const prefetch = new ScanPrefetch((exam, id) => submissionRepository.getScan(exam, id));
  onDestroy(() => { prefetch.clear(); loadSeq++; });
  onDestroy(sessionStore.subscribe((s) => { if (!s.sessionKey) prefetch.clear(); }));

  /** Fetches the next student's scan ahead (server mode only: a hybrid read is local). */
  function prefetchNext() {
    const next = nextSubmission;
    if (next?.hasScan && !next.scanCt && !resultsAreLocal() && get(sessionStore).sessionKey) prefetch.prefetch(examId, next.id);
  }

  const zoom = new ScanZoom({
    viewport: () => canvasViewport,
    pageSize: (page) => pageSizes[page - 1],
    pageEl: (page) => pageEls[page - 1],
    pageTop,
    padding: VIEWPORT_PADDING,
    fitTarget: () => cropFit(crops, pageSizes, get(gradingStore).currentPage),
  });
  // Local PDF state (not needed by any other component, unlike currentPage/totalPages/isScanPdf which live in the store for ZoomPageControls to read).
  const pages = new ScanPageRenderer({
    canvas: (page) => scanCanvases[page - 1],
    pageEls: () => pageEls,
    viewport: () => canvasViewport,
    onRendered: (page) => {
      scoreLayer.markRendered(page);
      redrawOverlay(page);
      focus.paint(page);
      updateCrop();
    },
  });
  const scoreLayer = new ScoreBoxLayer((page) => scanCanvases[page - 1], (page) => (redrawOverlay(page), focus.paint(page), updateCrop()));
  const focus = new ExerciseFocus({
    exercises: () => exercises,
    focusCanvas: (page) => focusCanvases[page - 1],
    overlayCanvas: (page) => overlayCanvases[page - 1],
    pageCount: () => pageSizes.length,
    pageShown: (page) => pages.shown(page),
    scoreLayer,
    viewport: () => canvasViewport,
    notice: () => notice,
    pageTop,
    ask: (question) => onAskTarget?.(question) ?? null,
    unit: () => unit,
  });

  // Raw: replaced wholesale whenever the target, the layout or a page's alignment changes.
  let crops = $state.raw<PageCrop[] | null>(null);
  // Turning the crop on or off changes what Fit measures: the band, or the whole page.
  function updateCrop() { const had = crops !== null; crops = focus.crop(); if (had !== (crops !== null)) fitToPage(); }
  onDestroy(() => scoreLayer.destroy());
  // The shadow lives on its own small canvas per page; a pointer hidden for a shadow that cannot be drawn comes back.
  const ghost: HoverGhost = new HoverGhost({
    hover: (): VectorStroke | null => input.hover,
    ghostCanvas: (page) => ghostCanvases[page - 1],
    pageSize: (page) => pageSizes[page - 1],
    notDrawn: () => cursor === "none" && (cursor = ""),
  });
  onDestroy(() => ghost.destroy());
  const input: StrokeInput = new StrokeInput({
    strokes: () => strokes,
    persist: persistStrokes,
    recalcScores,
    exercises: () => exercises,
    pageFromEvent,
    mapper: canvasMapper,
    redraw: scheduleRedraw,
    zoom,
    scrollBy: (dx, dy) => canvasViewport?.scrollBy({ left: dx, top: dy }),
    onPenDetected: () => undoer.penDetected(),
    checkpoint: (before) => undoer.checkpoint(before),
    onScratchOut: (removed, scribble) => undoer.scratchedOut(removed, scribble),
    askTarget: (page, point) => focus.askTarget(page, point),
    askText: (at, initial) => textInput?.ask(at, initial) ?? Promise.resolve(null),
    textFontPx: () => textInput?.fontPx() ?? TEXT_MARK_SIZES.normal,
    pageSize: (page) => {
      const c = overlayCanvases[page - 1];
      return c ? { w: c.width, h: c.height } : null;
    },
    hoverChanged: ghost.schedule,
    setCursor: (next) => (cursor = next),
  });
  let textInput: ReturnType<typeof TextMarkInput> | undefined = $state();
  let cursor = $state<"" | "none" | "move" | "grabbing">("");
  // The tool's shadow follows a tool, colour or size switch without a pointer move.
  onDestroy(gradingStore.subscribe(() => input.refreshHover()));
  // A reset in Settings (also from another tab) lets fingers draw again.
  onDestroy(penSeenStore.subscribe((seen) => input.setPenSeen(seen)));
  onDestroy(capabilitiesStore.subscribe((caps) => input.setScratchOut(caps?.gradingScratchOut !== false)));

  let notice: ReturnType<typeof FloatingNotice> | undefined = $state();
  const undoer = new AnnotationUndo({
    strokes: () => strokes,
    apply: (next) => {
      persistStrokes(next);
      recalcScores();
      redrawAllOverlays();
      gradingStore.markDirty();
    },
    discard: () => input.discard(),
    notice: () => notice,
    redraw: scheduleRedraw,
  });
  onDestroy(() => undoer.endGlow());
  /** Annotation undo/redo of the loaded submission; auto scores follow the stamps, typed scores stay. */
  export const undo = () => undoer.undo();
  export const redo = () => undoer.redo();

  function persistStrokes(next: VectorStroke[]) {
    strokes = next;
    gradingStore.setCurrentStrokes(next);
  }

  function recalcScores() {
    const state = get(gradingStore);
    const next = recalculateAutoScores(exercises, strokes, state.scoreInputs, state.manualOverride, state.partInputs);
    gradingStore.setPartInputs(next.partInputs);
    gradingStore.setScoreInputs(next.scoreInputs);
  }

  /** Takes over a merged layer (AI marks an agent added while this page was open, issue #361); the history restarts, so an undo cannot drop them unseen. */
  export function replaceStrokes(next: VectorStroke[]) {
    input.discard();
    undoer.reset();
    persistStrokes(next);
    recalcScores();
    redrawAllOverlays();
  }

  /** Clears every annotation without asking: one Undo brings it back. */
  export function clearAnnotations() {
    input.discard();
    const before = strokes;
    persistStrokes([]);
    recalcScores();
    redrawAllOverlays();
    gradingStore.markDirty();
    if (before.length === 0) return;
    undoer.checkpoint(before);
    undoer.offerUndo(translate("grading.canvas.cleared"));
  }

  /** Applies a whole-layer change of the score card (closing remark) as one undo step; ignored while a scan loads. */
  function applyLayer(next: VectorStroke[]) {
    if (next === strokes || $gradingStore.strokesSubmissionId === null) return;
    input.discard();
    undoer.checkpoint(strokes);
    persistStrokes(next);
    redrawAllOverlays();
    gradingStore.markDirty();
  }

  /** Writes the closing remark below the printed score table (`grading/closingRemark.ts`); empty text removes it. */
  export function setRemark(text: string) {
    const sizes = pageSizes.map((s) => ({ width: s.w, height: s.h }));
    applyLayer(setRemarkIn(strokes, text, remarkAnchor(scoreBoxes?.pages, sizes, text, (page) => scoreLayer.homography(page))));
  }

  export const confirmRemark = () => applyLayer(confirmRemarkIn(strokes, new Date().toISOString()));

  /** Replaces the page stack with `sizes` (fresh canvases) and waits until they are in the DOM. */
  async function setPages(sizes: PageSize[]) {
    pages.reset();
    releaseAllCanvases();
    scoreLayer.newDocument(0);
    focus.newDocument(0);
    updateCrop();
    pageEls = [];
    scanCanvases = [];
    overlayCanvases = [];
    focusCanvases = [];
    ghostCanvases = [];
    pageSizes = sizes;
    docKey += 1;
    await tick();
    if (canvasViewport) canvasViewport.scrollTop = 0;
  }

  /** Three full-size canvases per page add up fast; a pass switches students every few seconds. */
  function releaseAllCanvases() {
    for (const list of [scanCanvases, focusCanvases, overlayCanvases]) list.forEach(releaseCanvas);
  }

  async function showMessage(message: string, color: string, x: number) {
    await setPages([{ w: 600, h: 800 }]);
    const canvas = scanCanvases[0];
    if (!canvas) return;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = cssVar("--color-surface-raised", "#ffffff");
    ctx.fillRect(0, 0, 600, 800);
    ctx.fillStyle = color;
    ctx.font = "16px sans-serif";
    ctx.fillText(message, x, 400);
    fitToPage();
  }

  function applyAnnotations(annBytes: Uint8Array | null, subId: string) {
    gradingStore.setStrokesSubmissionId(subId);
    undoer.reset();
    if (annBytes) {
      persistStrokes(parseStrokeLayer(annBytes));
      redrawAllOverlays();
      if (strokes.some((s) => s.tool !== "pen" && s.tool !== "line" && s.tool !== "eraser" && s.tool !== "text")) {
        recalcScores();
      }
    } else {
      persistStrokes([]);
      redrawAllOverlays();
    }
  }

  async function decryptAnnotations(sub: SubmissionRecord): Promise<Uint8Array | null> {
    if (!sub.annotationCt || !sub.annotationIv || !$sessionStore.sessionKey) return null;
    return openAnnotation(sub.id, sub.annotationCt, sub.annotationIv, $sessionStore.sessionKey, $sessionStore.fallbackSessionKey);
  }

  async function loadSubmissionCanvas(sub: SubmissionRecord) {
    const seq = ++loadSeq;
    await tick();
    if (!canvasViewport) return;

    // Reset PDF state
    pages.setDocument(null);
    gradingStore.setPdfPaging(1, 1, false);
    // The previous student's stroke in progress is dropped, never committed onto the next one.
    input.discard();
    gradingStore.setStrokesSubmissionId(null);
    // Undo must never bring the previous student's strokes onto this one while its scan loads.
    undoer.reset();
    // Replace the previous student's pages at once: they stayed visible next to the new student's scores until the new scan had decrypted and rendered.
    await showMessage(translate("grading.canvas.loading"), cssVar("--color-muted", "#64748b"), 240);
    if (seq !== loadSeq) return;

    const key = get(sessionStore).sessionKey;
    // A scan fetched ahead for this student is used; one for anyone else is dropped.
    const ahead = prefetch.take(examId, sub.id);
    let scan: SealedScan | null = sub.scanCt && sub.scanIv ? { ct: sub.scanCt, iv: sub.scanIv } : null;
    if (key) {
      try {
        // The annotation layer (without the scan) and the scan's raw bytes, side by side (issue #414). The scan stays out of the list row, so rows never pile up scans.
        const needsLayer = !sub.annotationCt && sub.hasAnnotations !== false;
        const [layer, fetched] = await Promise.all([
          needsLayer ? readLayer(sub) : null,
          scan ?? ahead ?? submissionRepository.getScan(examId, sub.id),
        ]);
        if (seq !== loadSeq) return;
        if (layer) sub = layer;
        scan = fetched;
      } catch (err) {
        console.error("Failed to load scan for grading:", err);
        if (seq !== loadSeq) return;
        // A failure, not "scan missing": and without its layer, this student's marks must not become editable.
        await showMessage(translate("grading.canvas.scanLoadFailed"), cssVar("--color-danger-fg", "#a61b29"), 80);
        return;
      }
    }

    if (!scan || !$sessionStore.sessionKey) {
      await showMessage(translate($sessionStore.sessionKey ? "grading.canvas.scanMissing" : "grading.canvas.scanNoKey"), cssVar("--color-muted", "#64748b"), 150);
      return;
    }

    try {
      const decryptedBytes = await openScan(sub.id, scan.ct, scan.iv, $sessionStore.sessionKey, $sessionStore.fallbackSessionKey);
      scan = null;
      if (seq !== loadSeq) return;

      // Detect format: PDF or PNG
      const isPdf = isPdfBytes(decryptedBytes);

      if (isPdf) {
        // PDF path: measure every page up front so the stack has its final height, then render pages lazily as they scroll near the viewport.
        const opened = await openScanPdf(decryptedBytes, () => seq !== loadSeq);
        if (!opened) return;
        const { doc, sizes } = opened;
        pages.setDocument(doc);
        gradingStore.setPdfPaging(1, doc.numPages, true);
        await setPages(sizes);
        scoreLayer.newDocument(doc.numPages);
        focus.newDocument(doc.numPages);
        updateCrop();
        focus.noticeWholePages(layoutReady);
        fitToPage();
        pages.observe();
        // After the fitted zoom reaches the DOM, so the jump measures the final page sizes.
        await tick();
        if (seq !== loadSeq) return;
        focus.follow();

        const annBytes = await decryptAnnotations(sub);
        if (seq !== loadSeq) return;
        applyAnnotations(annBytes, sub.id);
        prefetchNext();
      } else {
        // PNG/image path (legacy submissions)
        gradingStore.setPdfPaging(1, 1, false);

        const img = await decodePngBytes(decryptedBytes);
        if (seq !== loadSeq) return;

        const crop = legacyScanCrop(img);

        await setPages([{ w: crop.w, h: crop.h }]);
        if (seq !== loadSeq || !scanCanvases[0]) return;
        scanCanvases[0].getContext("2d")!.drawImage(img, crop.x, crop.y, crop.w, crop.h, 0, 0, crop.w, crop.h);
        fitToPage();

        const annBytes = await decryptAnnotations(sub);
        if (seq !== loadSeq) return;
        applyAnnotations(annBytes, sub.id);
        prefetchNext();
      }
    } catch (err) {
      console.error("Failed to decrypt scan for grading:", err);
      if (seq !== loadSeq) return;
      await showMessage(translate("grading.canvas.scanDecryptFailed"), cssVar("--color-danger-fg", "#a61b29"), 80);
    }
  }

  function pageTop(page: number): number | null { return pageTopIn(canvasViewport, pageEls[page - 1], VIEWPORT_PADDING); }

  let scrollFrame = 0;
  // One page lookup per frame: it measures every page, and scroll events come faster than frames.
  function onViewportScroll() {
    input.viewChanged();
    if (scrollFrame) return;
    scrollFrame = requestAnimationFrame(() => {
      scrollFrame = 0;
      updateCurrentPageFromScroll();
    });
  }

  // The page indicator follows the page that covers the upper part of the pane.
  function updateCurrentPageFromScroll() {
    if (!canvasViewport || pageSizes.length <= 1) return;
    const probe = canvasViewport.getBoundingClientRect().top + canvasViewport.clientHeight * 0.4;
    const page = pageAtProbe(pageEls, crops, probe);
    if (page !== get(gradingStore).currentPage) gradingStore.setCurrentPage(page);
  }

  // Declarations, not arrows: the stroke input above is built with them.
  function pageFromEvent(e: PointerEvent) { return pageOfEvent(e, pageSizes.length); }
  function canvasMapper(page: number) { return clientToCanvas(overlayCanvases[page - 1]); }

  export const zoomIn = () => zoom.zoomIn();
  export const zoomOut = () => zoom.zoomOut();
  export const fitToPage = () => zoom.fitToPage();
  export const resetZoom = fitToPage;

  onMount(() => {
    // Text marks drawn before their handwriting font arrived are drawn again with it.
    void loadMarkFont().then(() => redrawAllOverlays());
    const stopResize = zoom.observeResize();
    const onHidden = () => {
      if (document.visibilityState === "hidden") input.reset();
    };
    window.addEventListener("blur", input.reset);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("blur", input.reset);
      document.removeEventListener("visibilitychange", onHidden);
      if (redrawFrame) cancelAnimationFrame(redrawFrame);
      if (scrollFrame) cancelAnimationFrame(scrollFrame);
      stopResize();
      pages.destroy();
      releaseAllCanvases();
    };
  });

  /** Pages not rendered yet are skipped: `onRendered` draws them, and a score change no longer repaints every full-size overlay (#483). */
  function redrawAllOverlays() {
    for (let page = 1; page <= pageSizes.length; page++) {
      if (pages.shown(page)) redrawOverlay(page);
    }
  }

  function redrawOverlay(page: number) {
    const overlayCanvas = overlayCanvases[page - 1];
    if (!overlayCanvas) return;
    const ctx = overlayCanvas.getContext("2d")!;
    ctx.clearRect(0, 0, overlayCanvas.width, overlayCanvas.height);

    const moving = input.moving;
    drawStrokes(ctx, moving ? strokes.map((st) => (st === moving.origin ? moving.stroke : st)) : strokes, page);
    undoer.drawGlow(ctx, page);
    // A pass shows nothing of the other exercises: no MC stamps, only its own boxes (issue #236).
    if (!unit) drawOmrDetections(ctx, overlayCanvas, page);
    scoreLayer.draw(ctx, page, overlayCanvas.width, overlayCanvas.height, exercises, get(gradingStore), unit?.exerciseId);
    const live = input.live;
    if (live && (live.pageNumber ?? 1) === page) {
      drawStrokes(ctx, [live], page);
      liveDrawnFor = live;
      liveDrawn = live.points.length;
    }
  }

  // At most one redraw per frame: pointer events (above all a pen's) arrive faster than the screen refreshes.
  let redrawFrame = 0;
  const pagesToRedraw = new Set<number>();

  /** Redraws `page` in the next frame; null only draws the live pen stroke's new points. */
  function scheduleRedraw(page: number | null) {
    if (page !== null) pagesToRedraw.add(page);
    if (!redrawFrame) redrawFrame = requestAnimationFrame(flushRedraws);
  }

  function flushRedraws() {
    redrawFrame = 0;
    const pages = [...pagesToRedraw];
    pagesToRedraw.clear();
    for (const page of pages) redrawOverlay(page);
    const live = input.live;
    if (live?.tool !== "pen") return;
    if (liveDrawnFor !== live) {
      liveDrawnFor = live;
      liveDrawn = 0;
    }
    if (liveDrawn >= live.points.length) return;
    const ctx = overlayCanvases[(live.pageNumber ?? 1) - 1]?.getContext("2d");
    if (!ctx) return;
    drawPenSegment(ctx, live.points, liveDrawn);
    liveDrawn = live.points.length;
  }

  // Non-persisted OMR draw pass: never pushed into `strokes` (not erasable, no recalcScores()). Shared with the graded-PDF export (routes/exam/[id]/scan) via omrOverlay.ts.
  function drawOmrDetections(ctx: CanvasRenderingContext2D, overlayCanvas: HTMLCanvasElement, page: number) {
    const state = get(gradingStore);
    drawOmrOverlayForPage(ctx, overlayCanvas.width, overlayCanvas.height, page, state.mcState, exercises, { subExerciseLetters, scoreInputs: state.scoreInputs });
  }

  $effect.pre(() => {
    const id = examId;
    if (id && id !== loadedGroupsExamId) {
      loadedGroupsExamId = id;
      untrack(() => loadMcGroupLetters(id));
    }
  });

  // Redraw the separate, non-persisted OMR overlay when detections or group letters change.
  $effect.pre(() => {
    const count = overlayCanvases.length;
    const mcState = mcStateNow;
    const letters = subExerciseLetters;
    const scores = scoreInputsNow;
    if (count > 0 && (mcState || letters || scores)) {
      untrack(() => redrawAllOverlays());
    }
  });

  // The layout loads independently of the scan.
  $effect.pre(() => {
    const ctx = scoreBoxes;
    untrack(() => {
      scoreLayer.setContext(ctx);
      focus.setContext(ctx);
      redrawAllOverlays();
      focus.paintAll();
      updateCrop();
      focus.follow();
    });
  });

  $effect.pre(() => {
    const ready = layoutReady;
    untrack(() => focus.noticeWholePages(ready));
  });

  // The dimming follows the stamp target and the toolbar's focus switch (issue #235); a new target scrolls into view.
  $effect.pre(() => {
    const key = focusKey;
    if (key) untrack(() => (focus.paintAll(), updateCrop(), focus.follow()));
  });

  $effect.pre(() => {
    const zoomScale = zoomScaleNow;
    untrack(() => (zoom.zoomChanged(zoomScale), input.viewChanged()));
  });

  $effect.pre(() => {
    const sub = submission;
    if (sub && sub.id !== loadedSubId) {
      loadedSubId = sub.id;
      untrack(() => loadSubmissionCanvas(sub));
    }
  });
</script>

<div
  class="scroll-pane relative box-border h-full min-h-0 w-full flex-1 overflow-auto overscroll-contain bg-surface-viewer p-2"
  bind:this={canvasViewport}
  use:zoom.wheelAction
  onscroll={onViewportScroll}
  style="padding-{side}: {VIEWPORT_PADDING + inset}px"
>
  <FloatingNotice bind:this={notice} />
  <TextMarkInput bind:this={textInput} />
  <!-- No `max-w-full` here: it silently clamped every zoom above 100% instead of letting the viewport scroll, so zooming in did nothing. -->
  <!-- touch-none and select-none on the whole stack: fingers pan and pinch through our handlers (also between pages), and a long press never selects or opens a menu that cancels the pen. Safari ignores both for the Apple Pencil, so `ownTouches` cancels the touch events too (issue #321). -->
  <div
    class="relative mx-auto flex touch-none flex-col gap-2 select-none"
    style="width: {zoomScaleNow * 100}%; cursor: {cursor || 'auto'};"
    role="presentation"
    data-palm-guard-skip
    use:ownTouches
    onpointerdown={input.down}
    onpointermove={input.move}
    onpointerup={input.end}
    onpointercancel={input.end}
    onpointerleave={input.leave}
    onlostpointercapture={input.end}
    oncontextmenu={(e) => e.preventDefault()}
  >
    {#key docKey}
      {#each pageSizes as size, i (i)}
        <ScanPage page={i + 1} width={size.w} height={size.h} crop={crops?.[i]} bind:el={pageEls[i]} bind:scan={scanCanvases[i]} bind:focus={focusCanvases[i]} bind:overlay={overlayCanvases[i]} bind:ghost={ghostCanvases[i]} onToggleWriting={() => (focus.toggleWriting(), updateCrop())} />
      {/each}
    {/key}
  </div>
</div>
