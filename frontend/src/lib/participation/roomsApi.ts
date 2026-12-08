/** The room library on the server (`/rooms`, docs/dev/participation.md "Rooms"); the pure helpers are in `rooms.ts`. */
import { api } from '#lib/api/client';
import type { Room } from './rooms';
import { geometryOf } from './seating';

const QUIET = { silentError: true } as const;

export async function fetchRooms(): Promise<Room[]> {
  return (await api.get<{ rooms: Room[] }>('/rooms', QUIET)).rooms;
}

export async function saveRoom(room: Room): Promise<Room> {
  return api.put<Room>(`/rooms/${encodeURIComponent(room.id)}`, { id: room.id, name: room.name, ...geometryOf(room) }, QUIET);
}

export async function deleteRoom(id: string): Promise<void> {
  await api.delete(`/rooms/${encodeURIComponent(id)}`, QUIET);
}
