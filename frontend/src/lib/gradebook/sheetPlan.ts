/** The plan of a sheet use (issue #387, docs/dev/criterion_sheets.md): groups and students presenting alone as one ordered list of slots with date and topic. Pure: every edit returns a new plan. */
import type { GradeTeam, SheetSlot } from '#lib/db/schema';

export interface SheetPlan {
  teams: GradeTeam[];
  schedule: SheetSlot[];
}

/** One slot as shown: a group with its members, or one student. */
export interface PlanRow {
  slot: SheetSlot;
  team?: GradeTeam;
  /** The group's members, or the one student. */
  studentIds: string[];
}

/** A group's slot id. */
export const teamSlotId = (teamId: string) => `team:${teamId}`;
const soloSlotId = (studentId: string) => `student:${studentId}`;

/** The plan's slots, normalised: one per group and one per active student without a group, in the stored order; missing ones are appended, stale ones dropped. */
export function planRows(plan: SheetPlan, activeIds: readonly string[]): PlanRow[] {
  const teams = new Map(plan.teams.map((t) => [t.id, t]));
  const active = new Set(activeIds);
  const grouped = new Set(plan.teams.flatMap((t) => t.memberIds));
  const rows: PlanRow[] = [];
  const seen = new Set<string>();
  const push = (slot: SheetSlot) => {
    const team = slot.teamId ? teams.get(slot.teamId) : undefined;
    rows.push({ slot, team, studentIds: team ? team.memberIds.filter((id) => active.has(id)) : [slot.studentId ?? ''] });
    seen.add(slot.teamId ? teamSlotId(slot.teamId) : soloSlotId(slot.studentId ?? ''));
  };
  /** A stored slot stays while its group exists, or while its student is active and in no group. */
  const valid = (slot: SheetSlot) => (slot.teamId ? teams.has(slot.teamId) : !!slot.studentId && active.has(slot.studentId) && !grouped.has(slot.studentId));
  const keyOf = (slot: SheetSlot) => (slot.teamId ? teamSlotId(slot.teamId) : soloSlotId(slot.studentId ?? ''));
  for (const slot of plan.schedule) if (!seen.has(keyOf(slot)) && valid(slot)) push(slot);
  for (const team of plan.teams) if (!seen.has(teamSlotId(team.id))) push({ id: teamSlotId(team.id), teamId: team.id });
  for (const id of activeIds) if (!grouped.has(id) && !seen.has(soloSlotId(id))) push({ id: soloSlotId(id), studentId: id });
  return rows;
}

const scheduleOf = (rows: readonly PlanRow[]): SheetSlot[] => rows.map((r) => r.slot);

/** Moves a student into a group, or out of every group into a slot of their own right after their former group's (with its date). */
export function moveStudent(plan: SheetPlan, activeIds: readonly string[], studentId: string, toTeamId: string | null): SheetPlan {
  const rows = planRows(plan, activeIds);
  const from = rows.findIndex((r) => r.studentIds.includes(studentId));
  const former = rows[from];
  if ((former?.team?.id ?? null) === toTeamId) return plan;
  const teams = plan.teams.map((t) => {
    const others = t.memberIds.filter((id) => id !== studentId);
    return { ...t, memberIds: t.id === toTeamId ? [...others, studentId] : others };
  });
  const schedule = scheduleOf(rows).filter((s) => s.studentId !== studentId);
  if (toTeamId === null) schedule.splice(from + 1, 0, { id: soloSlotId(studentId), studentId, date: former?.slot.date });
  return { teams, schedule: scheduleOf(planRows({ teams, schedule }, activeIds)) };
}

/** Moves the slot *slotId* to position *to* of the list (the agent connector's `move_slot`). */
export function moveSlot(plan: SheetPlan, activeIds: readonly string[], slotId: string, to: number): SheetPlan {
  const schedule = scheduleOf(planRows(plan, activeIds));
  const from = schedule.findIndex((s) => s.id === slotId);
  if (from < 0) return plan;
  const [slot] = schedule.splice(from, 1);
  schedule.splice(Math.max(0, Math.min(to, schedule.length)), 0, slot);
  return { teams: plan.teams, schedule };
}

/** Puts the slot *slotId* where *targetId* is, on its day: after it when dragged down, before it when dragged up; a slot moved to another day takes that day's date or none (#430). */
export function moveSlotTo(plan: SheetPlan, activeIds: readonly string[], slotId: string, targetId: string): SheetPlan {
  const schedule = scheduleOf(planRows(plan, activeIds));
  const from = schedule.findIndex((s) => s.id === slotId);
  const to = schedule.findIndex((s) => s.id === targetId);
  if (from < 0 || to < 0 || from === to) return plan;
  const target = schedule[to];
  const [slot] = schedule.splice(from, 1);
  schedule.splice(schedule.indexOf(target) + (from < to ? 1 : 0), 0, { ...slot, date: target.date });
  return { teams: plan.teams, schedule };
}

/** What a drop on the group editor does (#430): a student onto a group, onto "new" or back to the students; a group card onto another card. A chip from the students dropped on the students changes nothing. */
export type PlanDrop = { kind: 'place'; studentId: string; teamId: string | null } | { kind: 'new'; studentId: string } | { kind: 'move'; slotId: string; targetId: string };

const text = (value: unknown): string | undefined => (typeof value === 'string' && value ? value : undefined);
const fromStudents = (sourceId: string) => sourceId.startsWith('pool:') || sourceId.startsWith('seat:');

function studentDrop(sourceId: string, studentId: string, target: { id: string; data?: Record<string, unknown> }): PlanDrop | null {
  if (target.id === 'pool') return fromStudents(sourceId) ? null : { kind: 'place', studentId, teamId: null };
  if (target.id === 'new') return { kind: 'new', studentId };
  const teamId = text(target.data?.teamId);
  return teamId ? { kind: 'place', studentId, teamId } : null;
}

export function planDrop(source: { id: string; type?: string; data: Record<string, unknown> }, target: { id: string; data?: Record<string, unknown> }): PlanDrop | null {
  const studentId = text(source.data.studentId);
  if (source.type === 'student') return studentId ? studentDrop(source.id, studentId, target) : null;
  const slotId = text(source.data.slotId);
  const targetId = text(target.data?.slotId);
  return source.type === 'card' && slotId && targetId && slotId !== targetId ? { kind: 'move', slotId, targetId } : null;
}

/** *name*, or "name 2", "name 3", … when a group already has it. */
export function uniqueTeamName(name: string, teams: readonly GradeTeam[]): string {
  const taken = new Set(teams.map((t) => t.name));
  if (!taken.has(name)) return name;
  let n = 2;
  while (taken.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}

/** A new group, placed before the students presenting alone; *memberIds* leave their former group or solo slot (a group of one, #430). */
export function addGroup(plan: SheetPlan, activeIds: readonly string[], name: string, id: string = crypto.randomUUID(), memberIds: readonly string[] = []): SheetPlan {
  const schedule = scheduleOf(planRows(plan, activeIds));
  const firstSolo = schedule.findIndex((s) => !s.teamId);
  schedule.splice(firstSolo < 0 ? schedule.length : firstSolo, 0, { id: teamSlotId(id), teamId: id });
  const added = { teams: [...plan.teams, { id, name, memberIds: [] }], schedule };
  return memberIds.reduce((next, sid) => moveStudent(next, activeIds, sid, id), added);
}

/** *target* plus the groups *source* gained over *base* (sign-up teams added while an edit was pending), with their slot; members *target* already grouped stay where they are. */
export function carryNewGroups(target: SheetPlan, base: SheetPlan, source: SheetPlan, activeIds: readonly string[]): SheetPlan {
  const known = new Set([...base.teams, ...target.teams].map((t) => t.id));
  let next = target;
  for (const team of source.teams.filter((t) => !known.has(t.id))) {
    const grouped = new Set(next.teams.flatMap((t) => t.memberIds));
    const memberIds = team.memberIds.filter((id) => !grouped.has(id));
    if (memberIds.length === 0) continue;
    const slot = source.schedule.find((s) => s.teamId === team.id);
    next = addGroup(next, activeIds, team.name, team.id, memberIds);
    if (slot) next = setSlot(next, activeIds, teamSlotId(team.id), { date: slot.date, topic: slot.topic ?? '', note: slot.note ?? '' });
  }
  return next;
}

/** Each grouped student's group number: the position of the group among the plan's groups, from 1. */
export function groupNumbers(rows: readonly PlanRow[]): Map<string, number> {
  const out = new Map<string, number>();
  rows.filter((r) => r.team).forEach((r, i) => r.studentIds.forEach((sid) => out.set(sid, i + 1)));
  return out;
}

/** Removes a group; its members present alone, in its place and on its date. */
export function removeGroup(plan: SheetPlan, activeIds: readonly string[], teamId: string): SheetPlan {
  const rows = planRows(plan, activeIds);
  const schedule: SheetSlot[] = [];
  for (const row of rows) {
    if (row.team?.id !== teamId) schedule.push(row.slot);
    else for (const id of row.studentIds) schedule.push({ id: soloSlotId(id), studentId: id, date: row.slot.date });
  }
  return { teams: plan.teams.filter((t) => t.id !== teamId), schedule };
}

/** Changes a slot's date, topic, note or (for a group) name; an empty value clears it. */
export function setSlot(plan: SheetPlan, activeIds: readonly string[], slotId: string, change: { date?: string; topic?: string; note?: string; name?: string }): SheetPlan {
  const rows = planRows(plan, activeIds);
  const row = rows.find((r) => r.slot.id === slotId);
  if (!row) return plan;
  const slot = { ...row.slot };
  if (change.date !== undefined) slot.date = change.date || undefined;
  if (change.topic !== undefined) slot.topic = change.topic || undefined;
  if (change.note !== undefined) slot.note = change.note || undefined;
  const teams = change.name !== undefined && row.team ? plan.teams.map((t) => (t.id === row.team?.id ? { ...t, name: change.name ?? t.name } : t)) : plan.teams;
  return { teams, schedule: rows.map((r) => (r === row ? slot : r.slot)) };
}

/** Groups of *size* over the students in *order* (class list or shuffled), replacing every group; a single student left over joins the last group. */
export function makeGroups(activeIds: readonly string[], size: number, nameOf: (n: number) => string, newId: () => string = () => crypto.randomUUID()): SheetPlan {
  const n = Math.max(1, Math.floor(size));
  const chunks: string[][] = [];
  for (let i = 0; i < activeIds.length; i += n) chunks.push(activeIds.slice(i, i + n));
  if (n > 1 && chunks.length > 1 && chunks.at(-1)?.length === 1) chunks.at(-2)?.push(...(chunks.pop() ?? []));
  const teams = chunks.map((memberIds, i) => ({ id: newId(), name: nameOf(i + 1), memberIds }));
  return { teams, schedule: teams.map((t) => ({ id: teamSlotId(t.id), teamId: t.id })) };
}

/** A shuffled copy (Fisher–Yates); *random* in [0, 1). */
export function shuffled<T>(list: readonly T[], random: () => number = Math.random): T[] {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** Replaces the groups (an Artemis import); slots of groups kept by id and of students still alone keep their date and topic. */
export function withTeams(plan: SheetPlan, activeIds: readonly string[], teams: readonly GradeTeam[]): SheetPlan {
  // Solo slots stay too (their date and topic); planRows drops the ones whose student is now grouped.
  const next = { teams: [...teams], schedule: plan.schedule };
  return { teams: next.teams, schedule: scheduleOf(planRows(next, activeIds)) };
}

/** The slots by date, undated last as graded; `undatedFirst` for the plan editor and its PDF, where undated still has to be planned. A day keeps the plan's order. */
export function scheduleOrder<T extends { slot: SheetSlot }>(rows: readonly T[], { undatedFirst = false }: { undatedFirst?: boolean } = {}): T[] {
  const none = undatedFirst ? '' : '9999';
  return rows
    .map((row, i) => ({ row, i }))
    .sort((a, b) => (a.row.slot.date || none).localeCompare(b.row.slot.date || none) || a.i - b.i)
    .map((x) => x.row);
}

/** The first presentation day of the plan, if any slot is dated. */
export function columnDate(slots: readonly SheetSlot[]): string | undefined {
  return slots.map((s) => s.date).filter((d): d is string => !!d).sort((a, b) => a.localeCompare(b))[0];
}

/** A group's members still in the plan: its stored list may hold departed or deleted students. */
export function planMembers(rows: readonly PlanRow[], team: GradeTeam): string[] {
  const planned = new Set(rows.flatMap((r) => r.studentIds));
  return team.memberIds.filter((id) => planned.has(id));
}

/** The slot a student presents in. */
export const slotOf = (rows: readonly PlanRow[], studentId: string): PlanRow | undefined => rows.find((r) => r.studentIds.includes(studentId));
