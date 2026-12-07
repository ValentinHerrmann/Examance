/** Shared look of the seating grid (view and editor, issue #389): literal border classes so Tailwind sees them. */
import { outerEdges } from '#lib/participation/seating';

const EDGES = { top: 'border-t-2', bottom: 'border-b-2', start: 'border-s-2', end: 'border-e-2' } as const;

/** Border classes of a table cell's outer edges. */
export function edgeClass(tables: ReadonlyMap<string, number>, c: number, r: number): string {
  return outerEdges(tables, c, r).map((edge) => EDGES[edge]).join(' ');
}

/** The grid's columns: at least a readable seat each, sharing any room left. */
export const gridStyle = (cols: number, min = '4.5rem'): string => `grid-template-columns: repeat(${cols}, minmax(${min}, 1fr))`;
