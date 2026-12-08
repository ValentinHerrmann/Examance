/** Read and write side of the seating tools (issue #389, docs/dev/participation.md "Agent tools"): a course's plans live in its sealed details, so a save re-reads the course, merges only the changed plans (`mergePlans`, as the app), reseals it and sends `expected_updated_at`; rooms are the plaintext `/rooms` library. Pure helpers are exported for the tests. */
import { COURSE_CODEC, openRecord, sealRecord } from '#lib/crypto/recordCodec';
import type { CourseRecord, SeatingPlan } from '#lib/db/schema';
import { today } from '#lib/courses/enrolment';
import { mapApiToCourse, sealedApiWith, type CourseApi } from '#lib/repositories/sealedMapping';
import type { Room } from '#lib/participation/rooms';
import { applyRoom, cellKey, doubleSeated, geometryOf, keepStudents, mergePlans, pruneDayChange, type Seats } from '#lib/participation/seating';
import { ApiError } from './api';
import { isMember, loadMembers, type Member } from './gradebook';
import type { KeyRing } from './keys';
import { idPart, type ToolContext } from './tools/common';

export interface SeatingCourse {
  course: CourseRecord;
  /** The `updated_at` the course was read with; the save expects it. */
  updatedAt: string | undefined;
  members: Member[];
  rooms: Room[];
}

/** A seat as the agent sees it: 1-based row and column, as the app labels them. */
export interface SeatIn {
  student_id: string;
  row: number;
  col: number;
}

export async function loadRooms(ctx: ToolContext): Promise<Room[]> {
  return (await ctx.api.get<{ rooms: Room[] }>('/rooms')).rooms;
}

async function loadCourse(ctx: ToolContext, keys: KeyRing, courseId: string): Promise<{ course: CourseRecord; updatedAt?: string }> {
  const row = (await ctx.api.get<CourseApi[]>('/courses')).find((c) => c.id === courseId);
  if (!row) throw new Error(`No course ${courseId}. Call courses_list.`);
  const k = await keys.get();
  const course = await openRecord(mapApiToCourse(row), k.key, COURSE_CODEC, { fallbackKeys: k.fallbackKeys });
  if (course.decryptFailed) throw new Error('The course details could not be opened.');
  return { course, updatedAt: row.updated_at };
}

export async function loadSeating(ctx: ToolContext, keys: KeyRing, courseId: string): Promise<SeatingCourse> {
  const [{ course, updatedAt }, members, rooms] = await Promise.all([loadCourse(ctx, keys, courseId), loadMembers(ctx, keys, courseId), loadRooms(ctx)]);
  return { course, updatedAt, members, rooms };
}

/** The plans as the app shows them: each on its room's current tables (an archived course keeps its copy). */
export function shownPlans(course: CourseRecord, rooms: readonly Room[]): SeatingPlan[] {
  const plans = course.seatingPlans ?? [];
  return course.archivedAt ? plans : plans.map((p) => applyRoom(p, rooms.find((r) => r.id === p.roomId)));
}

/** Seats from the agent's list; throws on a seat that is no table or a student not in the course (nothing is saved then). */
export function seatsFromList(plan: Pick<SeatingPlan, 'cells' | 'cols' | 'rows'>, list: readonly SeatIn[], studentIds: ReadonlySet<string>): Seats {
  const tables = new Set(plan.cells);
  const seats: Seats = {};
  list.forEach((s, i) => {
    const cell = cellKey(s.col - 1, s.row - 1);
    if (!tables.has(cell)) throw new Error(`seat ${i + 1}: row ${s.row}, column ${s.col} is no table in this room; nothing was saved`);
    if (!studentIds.has(s.student_id)) throw new Error(`seat ${i + 1}: ${s.student_id} is no active student of this course; nothing was saved`);
    if (seats[cell]) throw new Error(`seat ${i + 1}: row ${s.row}, column ${s.col} is given twice; nothing was saved`);
    seats[cell] = s.student_id;
  });
  return seats;
}

/** A plan for the agent: geometry, seats with names and the tables still free. */
export function planOut(plan: SeatingPlan, names: ReadonlyMap<string, string>, rooms: readonly Room[], activeId: string | undefined, day: string, seatNames?: Record<string, string>) {
  const seatsNow = plan.dayChange?.date === day ? plan.dayChange.seats : plan.seats;
  const at = (cell: string) => {
    const [c, r] = cell.split(',').map(Number);
    return { row: r + 1, col: c + 1 };
  };
  const seatList = (seats: Seats) => Object.entries(seats).map(([cell, id]) => ({ ...at(cell), student_id: id, name: names.get(id) ?? `Student ${id.slice(0, 8)}`, seat_name: seatNames?.[id] }));
  const twice = [...doubleSeated(seatsNow)].map((id) => names.get(id) ?? id);
  return {
    plan_id: plan.id,
    name: plan.name,
    active: plan.id === activeId || undefined,
    room: plan.roomId ? { room_id: plan.roomId, name: rooms.find((r) => r.id === plan.roomId)?.name } : undefined,
    rows: plan.rows,
    cols: plan.cols,
    board: plan.front,
    seats: seatList(plan.seats),
    today_only: plan.dayChange?.date === day ? seatList(plan.dayChange.seats) : undefined,
    free_tables: plan.cells.filter((cell) => !seatsNow[cell]).map(at),
    unseated: [...names.keys()].filter((id) => !Object.values(seatsNow).includes(id)).map((id) => names.get(id)),
    seated_twice: twice.length ? twice : undefined,
  };
}

export const roomOut = (room: Room) => ({ room_id: room.id, name: room.name, rows: room.rows, cols: room.cols, board: room.front, tables: room.cells.map((cell) => {
  const [c, r] = cell.split(',').map(Number);
  return { row: r + 1, col: c + 1 };
}) });

/** The room *in* on its grid: tables as 1-based cells, inside the grid. */
export function roomFrom(input: { room_id?: string; name: string; rows: number; cols: number; board: 'top' | 'bottom'; tables: readonly { row: number; col: number }[] }, newId: () => string): Room {
  const cells = [...new Set(input.tables.map((t) => cellKey(t.col - 1, t.row - 1)))];
  const outside = input.tables.find((t) => t.col > input.cols || t.row > input.rows);
  if (outside) throw new Error(`table at row ${outside.row}, column ${outside.col} lies outside the ${input.rows}×${input.cols} grid`);
  return { id: input.room_id ?? newId(), name: input.name.trim(), ...geometryOf({ cols: input.cols, rows: input.rows, front: input.board, cells }) };
}

/** Re-reads the course, applies *change* to its plans and stores them with `expected_updated_at`; a course written meanwhile (412) is read again once. */
export async function savePlans(
  ctx: ToolContext,
  keys: KeyRing,
  courseId: string,
  change: (plans: SeatingPlan[], activeId: string | undefined, seating: SeatingCourse) => { plans: SeatingPlan[]; activeId: string | undefined },
): Promise<SeatingCourse> {
  for (let attempt = 0; ; attempt++) {
    const seating = await loadSeating(ctx, keys, courseId); // NOSONAR: a retry reads the course again
    const { course } = seating;
    if (course.archivedAt) throw new Error('This course is archived; its seating plans are read-only.');
    const stored = course.seatingPlans ?? [];
    const next = change(structuredClone(stored), course.activeSeatingPlanId, seating);
    const ids = new Set(seating.members.filter(isMember).map((m) => m.student.id));
    const day = today();
    const plans = keepStudents(mergePlans(stored, next.plans, stored), ids).map((p) => pruneDayChange(p, day));
    const activeId = plans.some((p) => p.id === next.activeId) ? next.activeId : plans[0]?.id;
    const saved: CourseRecord = { ...course, seatingPlans: plans, activeSeatingPlanId: activeId };
    const k = await keys.get();
    const sealed = await sealRecord(saved, k.key, COURSE_CODEC);
    try {
      await ctx.api.patch(`/courses/${idPart(courseId)}`, { details: sealedApiWith(sealed, k.keyId), expected_updated_at: seating.updatedAt });
      return { ...seating, course: saved };
    } catch (err: unknown) {
      if (!(err instanceof ApiError && err.status === 412) || attempt > 0) throw err;
    }
  }
}
