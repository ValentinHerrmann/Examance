import { describe, expect, it } from 'vitest';
import type { SeatingPlan } from '../src/lib/db/schema';
import type { Room } from '../src/lib/participation/rooms';
import { planOut, roomFrom, seatsFromList } from '../bridge/seating';
import { changedPlan } from '../bridge/tools/seating';

const plan = (over: Partial<SeatingPlan> = {}): SeatingPlan => ({ id: 'p1', name: 'Plan 1', cols: 3, rows: 2, front: 'top', cells: ['0,0', '1,0', '2,1'], seats: {}, roomId: 'r1', ...over });
const room = (over: Partial<Room> = {}): Room => ({ id: 'r2', name: 'Lab', cols: 2, rows: 1, front: 'bottom', cells: ['0,0'], ...over });
const ids = new Set(['a', 'b']);

describe('seating connector', () => {
  it('takes 1-based rows and columns and refuses seats off the tables or for strangers', () => {
    expect(seatsFromList(plan(), [{ student_id: 'a', row: 1, col: 2 }, { student_id: 'b', row: 2, col: 3 }], ids)).toEqual({ '1,0': 'a', '2,1': 'b' });
    expect(() => seatsFromList(plan(), [{ student_id: 'a', row: 2, col: 1 }], ids)).toThrow(/no table/);
    expect(() => seatsFromList(plan(), [{ student_id: 'x', row: 1, col: 1 }], ids)).toThrow(/no active student/);
    expect(() => seatsFromList(plan(), [{ student_id: 'a', row: 1, col: 1 }, { student_id: 'b', row: 1, col: 1 }], ids)).toThrow(/twice/);
  });

  it('moves a plan to another room and frees seats at tables it lacks', () => {
    const next = changedPlan(plan({ seats: { '0,0': 'a', '2,1': 'b' } }), { room_id: 'r2' }, [room()], ids, '2026-12-08');
    expect(next.roomId).toBe('r2');
    expect(next.seats).toEqual({ '0,0': 'a' });
    expect(() => changedPlan(plan(), { room_id: 'nope' }, [room()], ids, '2026-12-08')).toThrow(/No room/);
  });

  it('puts today-only seats into the day change and keeps the usual seats', () => {
    const next = changedPlan(plan({ seats: { '0,0': 'a' } }), { seats: [{ student_id: 'b', row: 1, col: 1 }], today_only: true }, [], ids, '2026-12-08');
    expect(next.seats).toEqual({ '0,0': 'a' });
    expect(next.dayChange).toEqual({ date: '2026-12-08', seats: { '0,0': 'b' } });
  });

  it('reports free tables, unseated students and today\'s seats', () => {
    const names = new Map([['a', 'Ada'], ['b', 'Bob']]);
    const out = planOut(plan({ seats: { '0,0': 'a' } }), names, [room({ id: 'r1', name: 'R101' })], 'p1', '2026-12-08', { a: 'Ani' });
    expect(out.active).toBe(true);
    expect(out.room).toEqual({ room_id: 'r1', name: 'R101' });
    expect(out.seats).toEqual([{ row: 1, col: 1, student_id: 'a', name: 'Ada', seat_name: 'Ani' }]);
    expect(out.free_tables).toEqual([{ row: 1, col: 2 }, { row: 2, col: 3 }]);
    expect(out.unseated).toEqual(['Bob']);
  });

  it('builds a room from 1-based tables and refuses tables outside the grid', () => {
    const made = roomFrom({ name: ' Lab ', rows: 2, cols: 2, board: 'top', tables: [{ row: 2, col: 2 }, { row: 2, col: 2 }] }, () => 'new');
    expect(made).toEqual({ id: 'new', name: 'Lab', rows: 2, cols: 2, front: 'top', cells: ['1,1'] });
    expect(() => roomFrom({ name: 'X', rows: 1, cols: 1, board: 'top', tables: [{ row: 2, col: 1 }] }, () => 'x')).toThrow(/outside/);
  });
});

const COURSE = '0b7e9a52-0000-4000-8000-000000000001';

describe('seating_plan_save after a conflicting edit', () => {
  it('reads the course again once and still creates the new plan', async () => {
    const { COURSE_CODEC, openRecord, sealRecord } = await import('../src/lib/crypto/recordCodec');
    const { mapApiToCourse, sealedApiWith } = await import('../src/lib/repositories/sealedMapping');
    const { ApiError } = await import('../bridge/api');
    const { saveSeatingPlan } = await import('../bridge/tools/seating');
    const key = await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
    const keyId = new Uint8Array(16);
    const sealed = await sealRecord({ id: COURSE, title: '10a', archivedAt: null, seatingPlans: [] }, key, COURSE_CODEC);
    const courseRow = { id: COURSE, title: '10a', updated_at: 't1', details: sealedApiWith(sealed, keyId) };
    const patches: { details: Parameters<typeof mapApiToCourse>[0]['details']; expected_updated_at: string }[] = [];
    const api = {
      requests: 0,
      get: async (path: string) => {
        if (path === '/courses') return [courseRow];
        if (path === '/rooms') return { rooms: [room({ id: 'r1', cols: 2, rows: 1, cells: ['0,0', '1,0'] })] };
        return [];
      },
      patch: async (_path: string, body: (typeof patches)[number]) => {
        patches.push(body);
        if (patches.length === 1) throw new ApiError(412, 'ERR_SEALED_ROW_STALE', 'stale');
        return {};
      },
    };
    const keys = { get: async () => ({ key, keyId, fallbackKeys: [] }) };
    const ctx = { api } as unknown as Parameters<typeof saveSeatingPlan>[0];
    const { planId } = await saveSeatingPlan(ctx, keys as unknown as Parameters<typeof saveSeatingPlan>[1], { course_id: COURSE, name: 'Lab' });
    expect(patches).toHaveLength(2);
    const stored = await openRecord(mapApiToCourse({ id: COURSE, title: '10a', details: patches[1].details }), key, COURSE_CODEC);
    expect(stored.seatingPlans?.map((p) => [p.id, p.name, p.roomId])).toEqual([[planId, 'Lab', 'r1']]);
  });
});
