/** The grading view's two columns while the sample solution is open (issue #237): solution and scan share the room beside the toolbox, 40/60 by default. Pure. */

export const SOLUTION_DEFAULT_SHARE = 0.4;
export const SOLUTION_MIN_PX = 240;
export const SCAN_MIN_PX = 320;

/** Solution column width for a wanted *share* of the *room* (grading area minus the rail's padding, the toolbox and the gaps). */
export function solutionPanelWidth(room: number, share: number): number {
  // Too little room for both minimums: up to the minimum, never more than half, so the scan keeps a column.
  if (room < SOLUTION_MIN_PX + SCAN_MIN_PX) return Math.max(0, Math.min(SOLUTION_MIN_PX, room / 2));
  return Math.min(room - SCAN_MIN_PX, Math.max(SOLUTION_MIN_PX, share * room));
}

/** The share to remember for a column *width*. */
export function shareOf(width: number, room: number): number {
  return room > 0 ? width / room : SOLUTION_DEFAULT_SHARE;
}
