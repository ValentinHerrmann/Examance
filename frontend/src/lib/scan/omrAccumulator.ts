import type { OmrWorkerResponse } from "#lib/workers/omrWorker";
import type { PdfPageRef } from "#lib/scan/pageGrouping";
import type { OmrReading, OmrSummary } from "#lib/scan/ingestTypes";

type OmrResponse = Extract<OmrWorkerResponse, { type: "OMR_RESULT" }>;

/** Index = corner number in `OmrWorkerResponse.fiducialCorners`. */
const CORNER_NAMES = ["bottom-left", "bottom-right", "top-right", "top-left"];

/** Collects OMR results per booklet across its pages, plus the alignment diagnostics of the whole upload. */
export class OmrAccumulator {
  private readonly byPseudonym = new Map<string, OmrReading[]>();
  /** Template hash that fit each booklet so far: its other pages try it first. */
  readonly fitted = new Map<string, string>();
  private alignmentFailures = 0;
  private minFiducialsFound: number | null = null;
  private readonly missingCorners = new Set<string>();

  add(pseudonymId: string, res: OmrResponse, template: OmrReading["template"], pageRef: PdfPageRef): void {
    const list = this.byPseudonym.get(pseudonymId) ?? [];
    list.push(...res.results.map((result) => ({ result, pageStats: res.pageStats, template, pageRef })));
    this.byPseudonym.set(pseudonymId, list);
    if (res.alignmentFailed) this.alignmentFailures++;
    this.minFiducialsFound =
      this.minFiducialsFound === null ? res.fiducialsFound : Math.min(this.minFiducialsFound, res.fiducialsFound);
    if (res.fiducialCorners) {
      for (let c = 0; c < 4; c++) {
        if (!res.fiducialCorners.includes(c)) this.missingCorners.add(CORNER_NAMES[c]);
      }
    }
  }

  resultsFor(pseudonymId: string): OmrReading[] {
    return this.byPseudonym.get(pseudonymId) ?? [];
  }

  /** Re-keys a booklet's readings when it joins another one (`BookletCollector.resolveIds`); the joined booklet keeps its fitted template. */
  move(from: string, to: string): void {
    if (from === to) return;
    const moved = this.byPseudonym.get(from);
    if (moved) this.byPseudonym.set(to, [...(this.byPseudonym.get(to) ?? []), ...moved]);
    this.byPseudonym.delete(from);
    const fit = this.fitted.get(from);
    if (fit && !this.fitted.has(to)) this.fitted.set(to, fit);
    this.fitted.delete(from);
  }

  summary(): OmrSummary {
    return {
      alignmentFailures: this.alignmentFailures,
      minFiducialsFound: this.minFiducialsFound,
      missingCorners: Array.from(this.missingCorners),
    };
  }
}
