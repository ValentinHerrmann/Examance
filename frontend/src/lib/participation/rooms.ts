/** Room layouts of the seating plans (docs/dev/participation.md "Rooms"): stored per account on the server in plain (`/user/rooms`), linked from plans through `roomId`. */
import { api } from '#lib/api/client';
import type { CourseRecord, SeatingPlan } from '#lib/db/schema';
import { geometryOf, sameGeometry, type Geometry, type Seats } from './seating';

export interface Room extends Geometry {
  id: string;
  name: string;
}

/** Most rooms per account (mirrors `MAX_ROOMS` in `app/schemas/rooms.py`). */
export const MAX_ROOMS = 100;

const QUIET = { silentError: true } as const;

export async function fetchRooms(): Promise<Room[]> {
  return (await api.get<{ rooms: Room[] }>('/user/rooms', QUIET)).rooms;
}

export async function saveRoom(room: Room): Promise<Room> {
  return api.put<Room>(`/user/rooms/${encodeURIComponent(room.id)}`, { id: room.id, name: room.name, ...geometryOf(room) }, QUIET);
}

export async function deleteRoom(id: string): Promise<void> {
  await api.delete(`/user/rooms/${encodeURIComponent(id)}`, QUIET);
}

/** A new room on *layout* (an empty 6×5 grid by default). */
export function newRoom(name: string, layout?: Geometry): Room {
  return { id: crypto.randomUUID(), name, ...geometryOf(layout ?? { cols: 6, rows: 5, front: 'top', cells: [] }) };
}

/** A room with the plan's exact tables, so linking old plans never duplicates a room. */
export function matchRoom(plan: Geometry, rooms: readonly Room[]): Room | undefined {
  return rooms.find((room) => sameGeometry(plan, room));
}

export interface RoomUse {
  course: CourseRecord;
  plans: SeatingPlan[];
}

/** The courses whose plans use *roomId*, with those plans. */
export function roomUsage(courses: readonly CourseRecord[], roomId: string): RoomUse[] {
  return courses.flatMap((course) => {
    const plans = (course.seatingPlans ?? []).filter((p) => p.roomId === roomId);
    return plans.length ? [{ course, plans }] : [];
  });
}

export interface LostSeats {
  course: CourseRecord;
  /** Students (ids) who sit at a removed table in some plan or today's change. */
  studentIds: string[];
}

/** Per course, the students who would lose their table if *roomId* kept only *nextCells*. */
export function lostSeats(courses: readonly CourseRecord[], roomId: string, nextCells: readonly string[]): LostSeats[] {
  const kept = new Set(nextCells);
  const lost = (seats: Seats) => Object.entries(seats).flatMap(([cell, id]) => (kept.has(cell) ? [] : [id]));
  return roomUsage(courses, roomId).flatMap(({ course, plans }) => {
    const ids = new Set(plans.flatMap((p) => [...lost(p.seats), ...lost(p.dayChange?.seats ?? {})]));
    return ids.size ? [{ course, studentIds: [...ids] }] : [];
  });
}
