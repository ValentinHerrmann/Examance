/** The grading viewer's exercise areas (issues #234, #235): asks before a mark lands outside the active exercise and dims the scan outside it. Split out of ScanCanvasViewer.svelte; the component owns the canvases. */

import { get } from 'svelte/store';
import type { ExerciseRecord } from '#lib/db/schema';
import { gradingStore } from '#lib/grading/gradingStore';
import { activeTarget, gradingTargets, selectTarget } from '#lib/grading/gradingTargets';
import { buildExerciseRegions, offsetOf, pageAndTop, targetRegion, type RegionMap } from '#lib/grading/exerciseRegions';
import { ExerciseGuard, GUARD_COOL_OFF_MS, type GuardAnswer, type GuardQuestion } from '#lib/grading/exerciseGuard';
import { translate } from '#lib/i18n';
import type { Notice } from '#lib/components/ui';
import { canvasToTemplateY, paintFocus, templateTopToCanvasY } from '#lib/grading/focusLayer';
import type { ScoreBoxContext } from '#lib/grading/scoreBoxes';
import type { ScoreBoxLayer } from '#lib/grading/scoreBoxLayer';
import type { Point } from './pointerInput';
import { cropBands } from '#lib/grading/exerciseCrop';
import type { PassUnit } from '#lib/grading/exercisePass';
import { cropShown } from './ScanCanvasViewer';

/** A page of an exercise pass's cropped scan (issue #236); `band` in canvas pixels; `writing` pages are collapsed behind one bar (`bar` = the number of writing pages on the first one, else 0) until opened. */
export type PageCrop = { kind: 'hidden' } | { kind: 'full' } | { kind: 'band'; top: number; bottom: number } | { kind: 'writing'; open: boolean; bar: number };

export interface ExerciseFocusView {
  exercises(): ExerciseRecord[];
  focusCanvas(page: number): HTMLCanvasElement | undefined;
  overlayCanvas(page: number): HTMLCanvasElement | undefined;
  pageCount(): number;
  /** False for a page not rendered yet: it is painted when it renders. */
  pageShown(page: number): boolean;
  scoreLayer: ScoreBoxLayer;
  viewport(): HTMLElement | undefined;
  /** The notice floating over the scan (the cool-off banner). */
  notice(): { show(n: Notice): number; hide(id?: number): void } | undefined;
  /** Scroll offset of a page's top in the viewport. */
  pageTop(page: number): number | null;
  /** Shows the question; null when nobody can answer (then marks go to the active target unasked). */
  ask(question: GuardQuestion): Promise<GuardAnswer> | null;
  /** The exercise pass's unit; null in the full review. */
  unit(): PassUnit | null;
}

export class ExerciseFocus {
  private ctx: ScoreBoxContext | null = null;
  private map: RegionMap | null = null;
  /** Scan pages of the current document; areas are known only when the scan holds every template page in its slot. */
  private scanPages = 0;
  private readonly guard = new ExerciseGuard();
  /** The next target change came from answering a question about a mark: the scan stays where the teacher is writing. */
  private stayPut = false;
  /** Target `follow` last brought into view (or found visible), so the focus switch alone never scrolls; set only once that worked, so a target picked before the scan loaded is followed later. */
  private followed = '';
  /** Id of the shown cool-off banner, so ending the cool-off never hides another notice. */
  private coolOffNotice: number | undefined;
  /** Id of the "whole pages" notice of a pass, so the next scan replaces it. */
  private cropNotice: number | undefined;
  /** The pass's writing space is open; closed again for every new scan. */
  private writingOpen = false;

  constructor(private readonly view: ExerciseFocusView) {}

  setContext(ctx: ScoreBoxContext | null) {
    this.ctx = ctx;
    this.map = ctx ? buildExerciseRegions(ctx.pages, ctx.positions) : null;
    this.updateGuard();
  }

  /** A new student's scan: no cool-off or page choices carried over, dimming on again. */
  newDocument(scanPages: number) {
    this.scanPages = scanPages;
    // Every new scan opens at the active target, with its writing space collapsed.
    this.followed = '';
    this.writingOpen = false;
    this.stayPut = false;
    this.endCoolOff();
    this.guard.reset();
    gradingStore.setFocusDimming(true);
    this.updateGuard();
  }

  private usableMap(): RegionMap | null {
    return this.ctx && this.map && this.scanPages >= this.ctx.pages.length ? this.map : null;
  }

  private updateGuard() {
    this.guard.setMap(this.usableMap());
  }

  /** The question for a new mark, or null to place it as is; resolves true once the chosen target is active. */
  askTarget(page: number, point: Point): Promise<boolean> | null {
    const map = this.usableMap();
    if (!map || !this.guard.active) return null;
    const template = this.ctx!.pages[page - 1];
    const overlay = this.view.overlayCanvas(page);
    let at = offsetOf(map, page, 0);
    if (template && overlay) {
      this.view.scoreLayer.ensureAligned(page);
      at = offsetOf(map, page, canvasToTemplateY(this.view.scoreLayer.homography(page), point.x, point.y, template.pageHeightPt, overlay.height));
    }
    const targets = gradingTargets(this.view.exercises());
    const state = get(gradingStore);
    const question = this.narrow(this.guard.question(page, at, activeTarget(targets, state.activeExerciseId, state.activePartLabel), targets, Date.now()));
    const asking = question ? this.view.ask(question) : null;
    if (!question || !asking) return null;
    const submission = state.strokesSubmissionId;
    return asking.then((answer) => {
      // A student switch while the question was open drops the mark.
      if (get(gradingStore).strokesSubmissionId !== submission) return false;
      if (this.guard.answered(question, answer, Date.now())) this.showCoolOff();
      if (!answer) return false;
      const now = get(gradingStore);
      this.stayPut = answer.exercise.id !== now.activeExerciseId || answer.partLabel !== now.activePartLabel;
      selectTarget(answer);
      return true;
    });
  }

  /** In a pass only the unit's targets can be offered; a mark on a writing page or another exercise's area goes to the active target unasked. */
  private narrow(question: GuardQuestion | null): GuardQuestion | null {
    const unit = this.view.unit();
    if (!question || !unit) return question;
    if (question.kind === 'pick') return null;
    const candidates = question.candidates.filter((t) => t.exercise.id === unit.exerciseId && (unit.partKey === null || t.partKey === unit.partKey));
    return candidates.length > 0 ? { ...question, candidates } : null;
  }

  /** The pass's cropped scan per page; null for whole pages (full review, the toolbar's focus switch off, or no printed area for the unit). */
  crop(): PageCrop[] | null {
    const unit = this.view.unit();
    const map = this.usableMap();
    if (!unit || !map || !get(gradingStore).focusDimming) return null;
    const bands = cropBands(map, unit, this.view.pageCount());
    if (!bands) return null;
    const writing = bands.filter((b) => b.kind === 'writing').length;
    const firstWriting = bands.findIndex((b) => b.kind === 'writing');
    return bands.map((band, i): PageCrop => {
      if (band.kind === 'writing') return { kind: 'writing', open: this.writingOpen, bar: i === firstWriting ? writing : 0 };
      if (band.kind !== 'band') return band;
      const page = i + 1;
      const canvas = this.view.focusCanvas(page);
      const template = this.ctx?.pages[i];
      if (!canvas || !template || canvas.height === 0) return { kind: 'full' };
      this.view.scoreLayer.ensureAligned(page);
      const H = this.view.scoreLayer.homography(page);
      const toY = (top: number) => templateTopToCanvasY(H, top, template.pageWidthPt, template.pageHeightPt, canvas.height);
      const top = band.top <= 0 ? 0 : Math.max(0, Math.round(toY(band.top)));
      const bottom = band.bottom >= template.pageHeightPt ? canvas.height : Math.min(canvas.height, Math.round(toY(band.bottom)));
      return bottom > top ? { kind: 'band', top, bottom } : { kind: 'hidden' };
    });
  }

  /** Opens or closes the pass's writing space (the bar above its first page). */
  toggleWriting() {
    this.writingOpen = !this.writingOpen;
  }

  /** A pass whose unit has no printed area (no score boxes, or a scan short of pages) shows whole pages and says why; `layoutReady` = the layout has finished loading. */
  noticeWholePages(layoutReady: boolean) {
    if (this.cropNotice !== undefined) this.view.notice()?.hide(this.cropNotice);
    this.cropNotice = undefined;
    if (!this.view.unit() || !layoutReady || this.scanPages === 0 || !get(gradingStore).focusDimming || this.crop()) return;
    this.cropNotice = this.view.notice()?.show({ message: translate('grading.pass.noCrop'), timeoutMs: 8000 });
  }

  /** The banner while questions pause after "stay": a draining bar and a button to ask again at once. */
  private showCoolOff() {
    const end = () => this.guard.endCoolOff();
    this.coolOffNotice = this.view.notice()?.show({
      message: translate('grading.regionGuard.paused'),
      timeoutMs: GUARD_COOL_OFF_MS,
      progress: true,
      action: { label: translate('grading.regionGuard.resume'), onClick: end },
      onClose: end,
    });
  }

  /** Ends a running cool-off together with its banner (a new student). */
  private endCoolOff() {
    if (this.coolOffNotice !== undefined) this.view.notice()?.hide(this.coolOffNotice);
    this.coolOffNotice = undefined;
    this.guard.endCoolOff();
  }

  /** Repaints the dimming of one page (cleared where no exercise owns it or dimming is off). */
  paint(page: number) {
    const canvas = this.view.focusCanvas(page);
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;
    ctx2d.clearRect(0, 0, canvas.width, canvas.height);
    const map = this.usableMap();
    const template = this.ctx?.pages[page - 1];
    const state = get(gradingStore);
    if (!map || !template || !state.focusDimming) return;
    const target = activeTarget(gradingTargets(this.view.exercises()), state.activeExerciseId, state.activePartLabel);
    if (!target) return;
    this.view.scoreLayer.ensureAligned(page);
    paintFocus(ctx2d, canvas.width, canvas.height, map, page, template.pageWidthPt, { exerciseId: target.exercise.id, partLabel: target.partLabel }, this.view.scoreLayer.homography(page));
  }

  /** Scrolls the active target's area into view unless its start is already on screen (a target picked in the score list or the stepper, a new scan); retried on later calls until the scan and layout are ready. */
  follow() {
    const state = get(gradingStore);
    const key = `${state.activeExerciseId}#${state.activePartLabel}`;
    if (key === this.followed) return;
    if (this.stayPut) {
      this.stayPut = false;
      this.followed = key;
      return;
    }
    const map = this.usableMap();
    const viewport = this.view.viewport();
    if (!map || !viewport) return;
    const crops = this.crop();
    // A new cropped scan starts with the unit's own area; later target changes (the next part) scroll within the bands.
    if (crops && this.followed === '') {
      this.followed = key;
      viewport.scrollTo({ top: 0 });
      return;
    }
    const target = activeTarget(gradingTargets(this.view.exercises()), state.activeExerciseId, state.activePartLabel);
    if (!target) return;
    const region = targetRegion(map, target.exercise.id, target.partLabel);
    if (!region) {
      this.followed = key;
      return;
    }
    const { page, top } = pageAndTop(region.start);
    const canvas = this.view.focusCanvas(page);
    const template = this.ctx?.pages[page - 1];
    const pageTop = this.view.pageTop(page);
    if (!canvas || !template || pageTop === null || canvas.height === 0) return;
    this.followed = key;
    const band = crops?.[page - 1];
    if (band && !cropShown(band)) return;
    // A band shifts its page up by the band's top; the canvas keeps its full size.
    const bandTop = band?.kind === 'band' ? band.top : 0;
    const shown = canvas.getBoundingClientRect().height / canvas.height;
    const canvasY = templateTopToCanvasY(this.view.scoreLayer.homography(page), top, template.pageWidthPt, template.pageHeightPt, canvas.height);
    const y = pageTop + Math.max(0, canvasY - bandTop) * shown;
    // Already in the upper part of the pane: no jump.
    if (y >= viewport.scrollTop && y <= viewport.scrollTop + viewport.clientHeight * 0.6) return;
    viewport.scrollTo({ top: Math.max(0, y) });
  }

  paintAll() {
    for (let page = 1; page <= this.view.pageCount(); page++) {
      if (this.view.pageShown(page)) this.paint(page);
    }
  }
}
