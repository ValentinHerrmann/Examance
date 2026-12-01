/** The grading view's sample-solution column width (issue #237): the scan comes first, the solution takes what is left. Pure. */

export const SOLUTION_DEFAULT_SHARE = 0.25;
export const SOLUTION_MAX_SHARE = 0.4;
export const SCAN_MIN_SHARE = 0.6;
export const SOLUTION_MIN_PX = 200;

/** Panel width in pixels for a wanted *share* of the grading *area*; *reserved* is the rest of the rail (inset, toolbox, open score card, gaps). */
export function solutionPanelWidth(area: number, reserved: number, share: number): number {
  if (area <= 0) return SOLUTION_MIN_PX;
  const max = Math.min(SOLUTION_MAX_SHARE * area, area - reserved - SCAN_MIN_SHARE * area);
  // Too little room (a narrow tablet with the score card open): the panel stays usable and the scan gets the rest.
  if (max < SOLUTION_MIN_PX) return SOLUTION_MIN_PX;
  return Math.min(max, Math.max(SOLUTION_MIN_PX, share * area));
}

/** The share to remember for a panel *width*. */
export function shareOf(width: number, area: number): number {
  return area > 0 ? width / area : SOLUTION_DEFAULT_SHARE;
}
