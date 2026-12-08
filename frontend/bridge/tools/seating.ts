/** Seating plans and rooms (issue #389, docs/dev/participation.md "Agent tools"): `seating:read` reads a course's plans and the room library; `seating:write` creates, reseats, renames, activates and deletes plans and edits rooms. A room edit that would take students' tables only goes through with `force`, as the app asks first. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { SeatingPlan } from '#lib/db/schema';
import { today } from '#lib/courses/enrolment';
import { lostSeats, roomUsage, type Room } from '#lib/participation/rooms';
import { MAX_GRID, MAX_PLANS, applyRoom, newPlan, withDayChange } from '#lib/participation/seating';
import { isMember, loadCourses } from '../gradebook';
import type { KeyRing } from '../keys';
import { loadRooms, loadSeating, planOut, roomFrom, roomOut, savePlans, seatsFromList, shownPlans, type SeatingCourse } from '../seating';
import { answer, idPart, READ_TOOL, type ToolContext } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

const namesOf = (seating: Pick<SeatingCourse, 'members'>) => new Map(seating.members.filter(isMember).map((m) => [m.student.id, m.student.studentName ?? `Student ${m.student.id.slice(0, 8)}`]));

function plansOut(seating: SeatingCourse) {
  const names = namesOf(seating);
  const day = today();
  return {
    course_id: seating.course.id,
    archived: seating.course.archivedAt ? true : undefined,
    plans: shownPlans(seating.course, seating.rooms).map((p) => planOut(p, names, seating.rooms, seating.course.activeSeatingPlanId, day, seating.course.seatNames)),
  };
}

const seatSchema = z.object({ student_id: z.string(), row: z.number().int().min(1).max(MAX_GRID), col: z.number().int().min(1).max(MAX_GRID) });
const cellSchema = z.object({ row: z.number().int().min(1).max(MAX_GRID), col: z.number().int().min(1).max(MAX_GRID) });

function registerReadTools(ctx: StudentContext): void {
  ctx.server.registerTool(
    'seating_plans_get',
    {
      title: "A course's seating plans",
      description: `Every seating plan of the course on its room's current tables: rows and columns (1-based, row 1 is the first row of the grid; board says where the board is), who sits where (seat_name: the name the teacher shows on that seat instead, e.g. a nickname), today's one-day changes, free tables and unseated students. The active plan is the one used in class. ${LOCAL_ONLY}`,
      inputSchema: { course_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'seating_plans_get', async () => {
        requireStudentScope(ctx, 'seating:read');
        return plansOut(await loadSeating(ctx, ctx.keys, args.course_id));
      }),
  );
  ctx.server.registerTool(
    'rooms_list',
    { title: 'List rooms', description: 'The room library: each room\'s tables (1-based rows and columns) and the courses and plans that use it. A room is shared by every plan that uses it.', inputSchema: {}, ...READ_TOOL },
    () =>
      answer(ctx, 'rooms_list', async () => {
        requireStudentScope(ctx, 'seating:read');
        const [rooms, courses] = await Promise.all([loadRooms(ctx), loadCourses(ctx, ctx.keys)]);
        const live = courses.filter((c) => !c.archivedAt && !c.decryptFailed);
        return rooms.map((room) => ({ ...roomOut(room), used_by: roomUsage(live, room.id).map((u) => ({ course_id: u.course.id, course: u.course.title, plans: u.plans.map((p) => p.name) })) }));
      }),
  );
}

type PlanArgs = { course_id: string; plan_id?: string; name?: string; room_id?: string; seats?: z.infer<typeof seatSchema>[]; today_only?: boolean; active?: boolean };

const planInput = {
  course_id: z.string(),
  plan_id: z.string().optional().describe('Omit to create a new plan.'),
  name: z.string().min(1).max(60).optional(),
  room_id: z.string().optional().describe('Puts the plan on this room (seats at tables the room lacks are freed). Required for a new plan unless the library has a room (the newest is used).'),
  seats: z.array(seatSchema).max(400).optional().describe('Replaces all seats of the plan (or today\'s seats with today_only). Students not listed are unseated.'),
  today_only: z.boolean().optional().describe('The seats apply today only; tomorrow the usual seats return.'),
  active: z.boolean().optional().describe('Make this the plan used in class.'),
};

/** The plan after the agent's change; pure, so the tests run it. */
export function changedPlan(base: SeatingPlan, args: { name?: string; room_id?: string; seats?: z.infer<typeof seatSchema>[]; today_only?: boolean }, rooms: readonly Room[], studentIds: ReadonlySet<string>, day: string): SeatingPlan {
  let plan = base;
  if (args.name) plan = { ...plan, name: args.name.trim() };
  if (args.room_id) {
    const room = rooms.find((r) => r.id === args.room_id);
    if (!room) throw new Error(`No room ${args.room_id}. Call rooms_list.`);
    plan = applyRoom({ ...plan, roomId: room.id }, room);
  }
  if (args.seats) {
    const seats = seatsFromList(plan, args.seats, studentIds);
    plan = args.today_only ? withDayChange(plan, day, seats) : { ...plan, seats };
  }
  return plan;
}

/** The `seating_plan_save` write: create or change one plan through `savePlans`, which retries once after a 412. */
export async function saveSeatingPlan(ctx: ToolContext, keys: KeyRing, args: PlanArgs): Promise<{ saved: SeatingCourse; planId: string | undefined }> {
  let planId = args.plan_id;
  const day = today();
  const saved = await savePlans(ctx, keys, args.course_id, (stored, activeId, seating) => {
    const shown = shownPlans(seating.course, seating.rooms);
    const ids = new Set(seating.members.filter(isMember).map((m) => m.student.id));
    // Every attempt starts from the request: a retry after a 412 creates the new plan again rather than looking for the one that was never stored.
    planId = args.plan_id;
    let base = shown.find((p) => p.id === planId);
    let plans = stored;
    if (!planId) {
      if (stored.length >= MAX_PLANS) throw new Error(`A course holds at most ${MAX_PLANS} seating plans.`);
      const room = seating.rooms.find((r) => r.id === args.room_id) ?? seating.rooms[seating.rooms.length - 1];
      if (!room) throw new Error('There is no room yet. Create one with room_save first.');
      base = newPlan(args.name?.trim() || `Plan ${stored.length + 1}`, room);
      planId = base.id;
      plans = [...stored, base];
    }
    if (!base) throw new Error(`No seating plan ${planId} in this course. Call seating_plans_get.`);
    const next = changedPlan(base, args, seating.rooms, ids, day);
    return { plans: plans.map((p) => (p.id === planId ? next : p)), activeId: args.active ? planId : activeId };
  });
  return { saved, planId };
}

function registerWriteTools(ctx: StudentContext): void {
  ctx.server.registerTool(
    'seating_plan_save',
    {
      title: 'Create or change a seating plan',
      description: `Creates a plan (no plan_id) or changes one: name, room, seats, today-only seats, active. Seats sit only at tables of the plan's room; read seating_plans_get first for the grid and rooms_list for rooms. A student may sit at two tables (e.g. a computer room). ${LOCAL_ONLY}`,
      inputSchema: planInput,
      annotations: { destructiveHint: false },
    },
    (args) =>
      answer(ctx, 'seating_plan_save', async () => {
        requireStudentScope(ctx, 'seating:write');
        const { saved, planId } = await saveSeatingPlan(ctx, ctx.keys, args);
        return plansOut(saved).plans.find((p) => p.plan_id === planId);
      }),
  );
  ctx.server.registerTool(
    'seating_plan_delete',
    { title: 'Delete a seating plan', description: 'Deletes one seating plan of the course with all its seats. The room stays in the library.', inputSchema: { course_id: z.string(), plan_id: z.string() }, annotations: { destructiveHint: true } },
    (args) =>
      answer(ctx, 'seating_plan_delete', async () => {
        requireStudentScope(ctx, 'seating:write');
        await savePlans(ctx, ctx.keys, args.course_id, (stored, activeId) => {
          if (!stored.some((p) => p.id === args.plan_id)) throw new Error(`No seating plan ${args.plan_id} in this course.`);
          return { plans: stored.filter((p) => p.id !== args.plan_id), activeId: activeId === args.plan_id ? undefined : activeId };
        });
        return { deleted: args.plan_id };
      }),
  );
  ctx.server.registerTool(
    'room_save',
    {
      title: 'Create or change a room',
      description: 'Creates a room (no room_id) or replaces its name, grid and tables. Touching tables form one table. A change applies to EVERY plan that uses the room (see rooms_list). When students would lose their table, nothing is saved and the answer lists them; repeat with force: true only after the teacher agreed.',
      inputSchema: {
        room_id: z.string().optional(),
        name: z.string().min(1).max(60),
        rows: z.number().int().min(1).max(MAX_GRID),
        cols: z.number().int().min(1).max(MAX_GRID),
        board: z.enum(['top', 'bottom']).describe('Where the board is: above row 1 or below the last row.'),
        tables: z.array(cellSchema).max(MAX_GRID * MAX_GRID),
        force: z.boolean().optional(),
      },
      annotations: { destructiveHint: true },
    },
    (args) =>
      answer(ctx, 'room_save', async () => {
        requireStudentScope(ctx, 'seating:write');
        const room = roomFrom(args, randomUUID);
        if (args.room_id && !args.force) {
          const [all, rooms] = await Promise.all([loadCourses(ctx, ctx.keys), loadRooms(ctx)]);
          const courses = all.filter((c) => !c.archivedAt && !c.decryptFailed);
          const lost = lostSeats(courses, room.id, room.cells, rooms.find((r) => r.id === room.id));
          if (lost.length) {
            return {
              saved: false,
              students_losing_their_table: lost.map((l) => ({ course: l.course.title, count: l.studentIds.length })),
              next: 'Ask the teacher; repeat with force: true to save anyway (those students become unseated).',
            };
          }
        }
        return { saved: true, room: roomOut(await ctx.api.put<Room>(`/rooms/${idPart(room.id)}`, room)) };
      }),
  );
  ctx.server.registerTool(
    'room_delete',
    { title: 'Delete a room', description: 'Removes a room from the library. Plans that used it keep a copy of its tables.', inputSchema: { room_id: z.string() }, annotations: { destructiveHint: true } },
    (args) =>
      answer(ctx, 'room_delete', async () => {
        requireStudentScope(ctx, 'seating:write');
        await ctx.api.delete(`/rooms/${idPart(args.room_id)}`);
        return { deleted: args.room_id };
      }),
  );
}

export function registerSeatingTools(ctx: StudentContext): void {
  if (ctx.requested.has('seating:read')) registerReadTools(ctx);
  if (ctx.requested.has('seating:write')) registerWriteTools(ctx);
}
