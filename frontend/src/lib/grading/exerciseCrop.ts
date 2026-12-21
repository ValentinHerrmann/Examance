/** The cropped scan of an exercise pass (issue #236): which stretch of each page the viewer shows, in template points from the page top. Pure; areas come only from `exerciseRegions.ts`. */

import { PAGE_STRIDE, pageAndTop, targetRegion, type RegionMap } from "./exerciseRegions";
import type { PassUnit } from "./exercisePass";
import { REST_KEY } from "./partScores";

/** Room around the exercise's area so writing just over its border is never missed. */
export const CROP_PADDING_PT = (10 / 25.4) * 72;

/** `hidden`: another exercise's page; `writing`: a writing page (extra page, filler page, extra sheet) owned by no exercise, collapsed until opened; `band`: the shown stretch. */
export type CropBand = { kind: "hidden" } | { kind: "writing" } | { kind: "band"; top: number; bottom: number };

/** Reading-order span of the unit: a part's own area, or for the whole exercise every area it owns (intro and parts). */
function unitSpan(map: RegionMap, unit: PassUnit): { start: number; end: number } | null {
  if (unit.partKey !== null) {
    const region = targetRegion(map, unit.exerciseId, unit.partKey === REST_KEY ? "" : unit.partKey);
    return region ? { start: region.start, end: region.end } : null;
  }
  const own = map.regions.filter((r) => r.exerciseIds.includes(unit.exerciseId));
  if (own.length === 0) return null;
  return { start: Math.min(...own.map((r) => r.start)), end: Math.max(...own.map((r) => r.end)) };
}

/** Whether a template page holds no exercise area, header or points table: then it is writing space. */
function isWritingPage(map: RegionMap, page: number): boolean {
  const start = (page - 1) * PAGE_STRIDE;
  const end = start + (map.pageHeights[page - 1] ?? 0);
  const areas = [...map.regions, map.header, map.table].filter((a) => a !== null);
  return !areas.some((a) => a.start < end && a.end > start);
}

/** One entry per scan page; null when the unit has no area on the printed layout (then the viewer shows whole pages). Scan pages beyond the template (extra sheets, pages scanned twice) count as writing pages. */
export function cropBands(map: RegionMap, unit: PassUnit, scanPages: number, paddingPt = CROP_PADDING_PT): CropBand[] | null {
  const span = unitSpan(map, unit);
  if (!span) return null;
  const first = pageAndTop(span.start);
  // The end is exclusive: an area ending exactly at a page top stops on the page before.
  const last = pageAndTop(Math.max(span.start, span.end - 1));
  const templatePages = map.pageHeights.length;
  return Array.from({ length: scanPages }, (_, i): CropBand => {
    const page = i + 1;
    if (page > templatePages) return { kind: "writing" };
    if (page < first.page || page > last.page) return isWritingPage(map, page) ? { kind: "writing" } : { kind: "hidden" };
    const height = map.pageHeights[i];
    const top = page === first.page ? Math.max(0, first.top - paddingPt) : 0;
    const bottom = page === last.page ? Math.min(height, last.top + 1 + paddingPt) : height;
    return { kind: "band", top, bottom };
  });
}
