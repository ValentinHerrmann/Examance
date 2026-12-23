/** Seating plans (issue #389, docs/dev/participation.md): a grid of toggled one-seat cells (the room's tables, cached on the plan), touching cells form one table, one student per cell, and a seat map for today only. Pure; every function returns a new plan. */
import type { CourseRecord, SeatingPlan } from '#lib/db/schema';

/** Largest grid side, so a sealed course stays far below the payload cap. */
export const MAX_GRID = 20;
/** Most plans per course. */
export const MAX_PLANS = 10;

export type Seats = Record<string, string>;
/** Seat names (nicknames) by student id, one set per course. */
export type SeatNames = Record<string, string>;

export const cellKey = (c: number, r: number): string => `${c},${r}`;

/** Column and row of a "c,r" key; null for anything else. */
export function parseCell(key: string): { c: number; r: number } | null {
  const m = /^(\d+),(\d+)$/.exec(key);
  return m ? { c: Number.parseInt(m[1], 10), r: Number.parseInt(m[2], 10) } : null;
}

/** Row-major order of cell keys (unparseable keys last). */
function compareCells(a: string, b: string): number {
  const x = parseCell(a);
  const y = parseCell(b);
  if (!x || !y) return Number(!x) - Number(!y);
  return x.r - y.r || x.c - y.c;
}

const neighbours = ({ c, r }: { c: number; r: number }): string[] => [cellKey(c + 1, r), cellKey(c - 1, r), cellKey(c, r + 1), cellKey(c, r - 1)];

/** Cells of one table: everything reachable from *start* over 4-neighbours; taken cells are removed from *left*. */
function component(start: string, left: Set<string>): string[] {
  const table = [start];
  left.delete(start);
  // for...of visits the cells pushed during the walk too (breadth-first search).
  for (const cell of table) {
    const at = parseCell(cell);
    for (const next of at ? neighbours(at) : []) {
      if (left.delete(next)) table.push(next);
    }
  }
  return table.sort(compareCells);
}

/** The tables of a plan: connected groups of toggled cells, each in row-major order, ordered by their first cell. */
export function tablesOf(cells: readonly string[]): string[][] {
  const left = new Set(cells);
  const tables: string[][] = [];
  for (const cell of [...cells].sort(compareCells)) {
    if (left.has(cell)) tables.push(component(cell, left));
  }
  return tables;
}

/** *seats* without *cell*. */
function without(seats: Seats, cell: string): Seats {
  const { [cell]: _gone, ...rest } = seats;
  return rest;
}

/** Applies *change* to the plan's seats and to its day change. */
function mapSeats(plan: SeatingPlan, change: (seats: Seats) => Seats): SeatingPlan {
  const next = { ...plan, seats: change(plan.seats) };
  if (plan.dayChange) next.dayChange = { ...plan.dayChange, seats: change(plan.dayChange.seats) };
  return next;
}

/** The table layout of a plan or room: grid size and the cells that hold a table. */
export type Grid = Pick<SeatingPlan, 'cols' | 'rows' | 'cells'>;
/** A grid with the board side: what a room stores and a plan caches. */
export type Geometry = Grid & Pick<SeatingPlan, 'front'>;

const inGrid = (grid: Pick<Grid, 'cols' | 'rows'>, cell: string): boolean => {
  const at = parseCell(cell);
  return !!at && at.c < grid.cols && at.r < grid.rows;
};

/** Switches a cell on or off; a cell outside the grid is ignored. Seats follow through `applyRoom`. */
export function toggleCell<T extends Grid>(grid: T, cell: string): T {
  if (grid.cells.includes(cell)) return { ...grid, cells: grid.cells.filter((c) => c !== cell) };
  if (!inGrid(grid, cell)) return grid;
  return { ...grid, cells: [...grid.cells, cell] };
}

/** A student picked up in the editor: from a seat (`from` = its cell) or from the list (`from` null). */
export interface SeatPick {
  id: string;
  from: string | null;
}

/** Drops *pick* onto *cell*: a pick from a seat moves there and swaps with the occupant; a pick from the list takes the seat and its occupant becomes the next pick. Tapping the pick's own seat cancels. */
export function dropPick(seats: Seats, cell: string, pick: SeatPick): { seats: Seats; pick: SeatPick | null } {
  if (cell === pick.from) return { seats, pick: null };
  const occupant = seats[cell];
  const next: Seats = { ...seats, [cell]: pick.id };
  if (pick.from === null) return { seats: next, pick: occupant && occupant !== pick.id ? { id: occupant, from: null } : null };
  const moved = occupant ? { ...next, [pick.from]: occupant } : without(next, pick.from);
  return { seats: moved, pick: null };
}

/** Students seated at two or more cells (allowed, e.g. computer rooms; the editor warns). */
export function doubleSeated(seats: Seats): Set<string> {
  const seen = new Set<string>();
  const twice = new Set<string>();
  for (const id of Object.values(seats)) {
    if (seen.has(id)) twice.add(id);
    seen.add(id);
  }
  return twice;
}

/** The plan shown by default: the chosen or active one, else the first (participation page, group editor #430). */
export function activeSeatingPlan<T extends { id: string }>(plans: readonly T[] | undefined, id: string | undefined): T | undefined {
  return plans?.find((p) => p.id === id) ?? plans?.[0];
}

/** The seats that hold on *today* (ISO date): the day change on its own day, else the plan's. */
export function effectiveSeats(plan: SeatingPlan, today: string): Seats {
  return plan.dayChange?.date === today ? plan.dayChange.seats : plan.seats;
}

/** Sets the seats for *today* only. */
export function withDayChange(plan: SeatingPlan, today: string, seats: Seats): SeatingPlan {
  return { ...plan, dayChange: { date: today, seats } };
}

/** Drops a day change of another day (call before every save). */
export function pruneDayChange(plan: SeatingPlan, today: string): SeatingPlan {
  if (!plan.dayChange || plan.dayChange.date === today) return plan;
  const { dayChange: _old, ...rest } = plan;
  return rest;
}

const clampSide = (n: number): number => Math.min(MAX_GRID, Math.max(1, Math.floor(n) || 1));

/** A new grid size (1…`MAX_GRID`); cells outside are dropped. */
export function resize<T extends Grid>(grid: T, cols: number, rows: number): T {
  const size = { cols: clampSide(cols), rows: clampSide(rows) };
  return { ...grid, ...size, cells: grid.cells.filter((cell) => inGrid(size, cell)) };
}

/** Just the geometry of a plan or room. */
export function geometryOf(g: Geometry): Geometry {
  return { cols: g.cols, rows: g.rows, front: g.front, cells: [...g.cells] };
}

/** Whether two layouts have the same grid, board side and tables. */
export function sameGeometry(a: Geometry, b: Geometry): boolean {
  if (a.cols !== b.cols || a.rows !== b.rows || a.front !== b.front || a.cells.length !== b.cells.length) return false;
  const cells = new Set(a.cells);
  return b.cells.every((cell) => cells.has(cell));
}

/** The plan with *room*'s geometry; seats (and today's) on cells the room no longer has are dropped. Without a room the plan's cached copy stays. */
export function applyRoom(plan: SeatingPlan, room: Geometry | undefined): SeatingPlan {
  if (!room || sameGeometry(plan, room)) return plan;
  const cells = new Set(room.cells);
  const keep = (seats: Seats): Seats => Object.fromEntries(Object.entries(seats).filter(([cell]) => cells.has(cell)));
  return mapSeats({ ...plan, ...geometryOf(room) }, keep);
}

/** An empty plan on *room*'s tables. */
export function newPlan(name: string, room: Geometry & { id: string }): SeatingPlan {
  return { id: crypto.randomUUID(), name, ...geometryOf(room), roomId: room.id, seats: {} };
}

/** Seats with every student id replaced through *map*; ids missing from it (students that did not arrive) lose their seat. */
function remapped(seats: Seats, map: ReadonlyMap<string, string>): Seats {
  return Object.fromEntries(Object.entries(seats).flatMap(([cell, id]) => (map.has(id) ? [[cell, map.get(id)!]] : [])));
}

/** Plans with their student ids moved onto new ones (backup import, like `remapTeams`). */
export function remapSeats(plans: readonly SeatingPlan[] | undefined, map: ReadonlyMap<string, string>): SeatingPlan[] {
  return (plans ?? []).map((plan) => mapSeats(plan, (s) => remapped(s, map)));
}

/** Plans without *studentId* in any seat or day change (GDPR erasure). */
export function stripStudent(plans: readonly SeatingPlan[] | undefined, studentId: string): SeatingPlan[] {
  const strip = (seats: Seats): Seats => Object.fromEntries(Object.entries(seats).filter(([, id]) => id !== studentId));
  return (plans ?? []).map((plan) => mapSeats(plan, strip));
}

/** A course's seating: its plans and its seat names. */
export type CourseSeating = Pick<CourseRecord, 'seatingPlans' | 'seatNames'>;

/** Seat names of only the students *keep* accepts; undefined when none is left. */
function filterSeatNames(names: SeatNames | undefined, keep: (id: string) => boolean): SeatNames | undefined {
  const next = Object.fromEntries(Object.entries(names ?? {}).filter(([id]) => keep(id)));
  return Object.keys(next).length ? next : undefined;
}

/** Every student a course's seats, day changes and seat names hold. */
export function seatedStudents(course: CourseSeating): Set<string> {
  const seated = (course.seatingPlans ?? []).flatMap((plan) => [...Object.values(plan.seats), ...Object.values(plan.dayChange?.seats ?? {})]);
  return new Set([...seated, ...Object.keys(course.seatNames ?? {})]);
}

/** The course's seating without *studentIds* in any seat, day change or seat name (student delete, GDPR erasure). */
export function seatingWithout(course: CourseSeating, studentIds: ReadonlySet<string>): CourseSeating {
  const plans = [...studentIds].reduce((p, id) => stripStudent(p, id), course.seatingPlans ?? []);
  return { seatingPlans: course.seatingPlans ? plans : undefined, seatNames: filterSeatNames(course.seatNames, (id) => !studentIds.has(id)) };
}

/** The course's seating with student ids moved onto new ones (backup import); students that did not arrive lose seat and seat name. */
export function remapSeating(course: CourseSeating, map: ReadonlyMap<string, string>): CourseSeating {
  const names = Object.entries(course.seatNames ?? {}).flatMap(([id, name]) => (map.has(id) ? [[map.get(id)!, name]] : []));
  return { seatingPlans: course.seatingPlans ? remapSeats(course.seatingPlans, map) : undefined, seatNames: names.length ? Object.fromEntries(names) : undefined };
}

/** The editor's seat names laid over the *stored* ones: only names changed against *opened* replace theirs (an emptied one goes), so names edited elsewhere meanwhile stay; only students in *ids* keep one. */
export function mergeSeatNames(stored: SeatNames | undefined, local: SeatNames | undefined, opened: SeatNames | undefined, ids: ReadonlySet<string>): SeatNames | undefined {
  const next: SeatNames = { ...stored };
  for (const id of new Set([...Object.keys(local ?? {}), ...Object.keys(opened ?? {})])) {
    if (local?.[id] === opened?.[id]) continue;
    const name = local?.[id]?.trim();
    if (name) next[id] = name;
    else delete next[id];
  }
  return filterSeatNames(next, (id) => ids.has(id));
}

/** Students (ids, once each) seated in the usual seats or today's change at a table not in *cells*. */
export function freedStudents(plan: SeatingPlan, cells: readonly string[]): string[] {
  const kept = new Set(cells);
  const lost = (seats: Seats) => Object.entries(seats).flatMap(([cell, id]) => (kept.has(cell) ? [] : [id]));
  return [...new Set([...lost(plan.seats), ...lost(plan.dayChange?.seats ?? {})])];
}

/** Plans with only the seats of *ids* (the course's current students): a student who left or was removed gives up the seat. */
export function keepStudents(plans: readonly SeatingPlan[], ids: ReadonlySet<string>): SeatingPlan[] {
  const keep = (seats: Seats): Seats => Object.fromEntries(Object.entries(seats).filter(([, id]) => ids.has(id)));
  return plans.map((plan) => mapSeats(plan, keep));
}

/** The editor's plans laid over the *stored* ones: only plans the editor changed (against *opened*) or added replace theirs, deleted ones go, plans changed elsewhere meanwhile stay as stored. */
export function mergePlans(stored: readonly SeatingPlan[], local: readonly SeatingPlan[], opened: readonly SeatingPlan[]): SeatingPlan[] {
  const before = new Map(opened.map((p) => [p.id, JSON.stringify(p)]));
  const changed = new Map(local.filter((p) => before.get(p.id) !== JSON.stringify(p)).map((p) => [p.id, p]));
  const kept = new Set(local.map((p) => p.id));
  const deleted = new Set(opened.filter((p) => !kept.has(p.id)).map((p) => p.id));
  const known = new Set(stored.map((p) => p.id));
  return [...stored.filter((p) => !deleted.has(p.id)).map((p) => changed.get(p.id) ?? p), ...local.filter((p) => changed.has(p.id) && !known.has(p.id))];
}

/** Plans without seats or day changes (rollover into a new school year). */
export function emptySeats(plans: readonly SeatingPlan[] | undefined): SeatingPlan[] {
  return (plans ?? []).map(({ dayChange: _day, ...plan }) => ({ ...plan, seats: {} }));
}

/** Every cell of the grid, row by row. */
export function gridCells(plan: Pick<SeatingPlan, 'cols' | 'rows'> | undefined): { c: number; r: number }[] {
  if (!plan) return [];
  return Array.from({ length: plan.rows * plan.cols }, (_, i) => ({ c: i % plan.cols, r: Math.floor(i / plan.cols) }));
}

/** The cells inside the tables' bounding box, with its column count: the view leaves out empty outer rows and columns; empty without tables. */
export function usedCells(plan: Pick<SeatingPlan, 'cols' | 'rows' | 'cells'> | undefined): { cols: number; cells: { c: number; r: number }[] } {
  const all = gridCells(plan);
  const toggled = new Set(plan?.cells ?? []);
  const used = all.filter(({ c, r }) => toggled.has(cellKey(c, r)));
  if (!used.length) return { cols: 0, cells: [] };
  const [cs, rs] = [used.map((p) => p.c), used.map((p) => p.r)];
  const [c0, c1, r0, r1] = [Math.min(...cs), Math.max(...cs), Math.min(...rs), Math.max(...rs)];
  return { cols: c1 - c0 + 1, cells: all.filter(({ c, r }) => c >= c0 && c <= c1 && r >= r0 && r <= r1) };
}

/** The table index (`tablesOf` order) of every toggled cell. */
export function tableIndex(cells: readonly string[]): Map<string, number> {
  return new Map(tablesOf(cells).flatMap((table, i) => table.map((cell) => [cell, i] as const)));
}

export type Edge = 'top' | 'bottom' | 'start' | 'end';

/** The sides of a table cell that are its table's outer edge: where the neighbour belongs to no or another table. */
export function outerEdges(tables: ReadonlyMap<string, number>, c: number, r: number): Edge[] {
  const own = tables.get(cellKey(c, r));
  const open = (cc: number, rr: number) => tables.get(cellKey(cc, rr)) !== own;
  const sides: [Edge, boolean][] = [['top', open(c, r - 1)], ['bottom', open(c, r + 1)], ['start', open(c - 1, r)], ['end', open(c + 1, r)]];
  return sides.filter(([, isOpen]) => isOpen).map(([edge]) => edge);
}
