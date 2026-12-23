/** Team sign-up links (issue #434, docs/dev/team_signup.md), pure: the sealed header students read, sanitising what they send, adding submitted teams to the plan and the claim diff. No I/O. */
import { addGroup, planRows, setSlot, teamSlotId, uniqueTeamName, type SheetPlan } from './sheetPlan';

export const SIGNUP_TEXT_MAX = 200;
export const SIGNUP_QUESTION_MAX = 120;
export const SIGNUP_MAX_TEAM = 50;

/** A free student as students see them: the link's handle and the display name. */
export interface SignupStudent {
  h: string;
  name: string;
}

/** The teacher's settings plus the free students, sealed under the link key. */
export interface SignupHeader {
  v: 1;
  title: string;
  courseTitle: string;
  students: SignupStudent[];
  minSize: number;
  maxSize: number;
  askTopic: boolean;
  /** The teacher's own question; absent = none. */
  question?: string;
}

/** One team as a student sends it. */
export interface SignupTeam {
  members: string[];
  topic?: string;
  note?: string;
}

const str = (v: unknown, max: number): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined);
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const HANDLE = /^[0-9a-f]{64}$/;
const size = (v: unknown, fallback: number) => (typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= SIGNUP_MAX_TEAM ? v : fallback);

/** The only way an opened header is read (anyone with the link could have forged one only with the key, but stay strict). */
export function sanitizeHeader(payload: unknown): SignupHeader | null {
  if (!isRecord(payload) || payload.v !== 1 || !Array.isArray(payload.students)) return null;
  const students = payload.students.flatMap((s) => (isRecord(s) && typeof s.h === 'string' && HANDLE.test(s.h) && typeof s.name === 'string' ? [{ h: s.h, name: s.name.slice(0, SIGNUP_TEXT_MAX) }] : []));
  const minSize = size(payload.minSize, 1);
  return {
    v: 1,
    title: str(payload.title, SIGNUP_TEXT_MAX) ?? '',
    courseTitle: str(payload.courseTitle, SIGNUP_TEXT_MAX) ?? '',
    students,
    minSize,
    maxSize: Math.max(minSize, size(payload.maxSize, SIGNUP_MAX_TEAM)),
    askTopic: payload.askTopic === true,
    question: str(payload.question, SIGNUP_QUESTION_MAX),
  };
}

/** A team is student-written: handles only, texts cut to the limit; a malformed payload is null. */
export function sanitizeTeam(payload: unknown): SignupTeam | null {
  if (!isRecord(payload) || !Array.isArray(payload.members)) return null;
  const members = [...new Set(payload.members.filter((m): m is string => typeof m === 'string' && HANDLE.test(m)))].slice(0, SIGNUP_MAX_TEAM);
  if (members.length === 0) return null;
  return { members, topic: str(payload.topic, SIGNUP_TEXT_MAX), note: str(payload.note, SIGNUP_TEXT_MAX) };
}

/** Students the teacher has not put into a group, in class-list order. */
export function freeStudentIds(plan: SheetPlan, activeIds: readonly string[], graded: ReadonlySet<string> = new Set()): string[] {
  const grouped = new Set(planRows(plan, activeIds).flatMap((r) => (r.team ? r.studentIds : [])));
  return activeIds.filter((id) => !grouped.has(id) && !graded.has(id));
}

export interface AppliedTeams {
  plan: SheetPlan;
  /** Teams that became groups, as they are in the plan. */
  added: { name: string; memberIds: string[] }[];
  /** Teams left out: every member was already in a group or left the course. */
  skipped: number;
  /** Members left out of an added or skipped team because they got a grade on the use meanwhile; the teacher places them. */
  graded: number;
}

/** Adds each submitted team as a new group with its topic and note; members the teacher has grouped meanwhile, and students with a grade on the use (*graded*), stay where they are. */
export function applyTeams(plan: SheetPlan, activeIds: readonly string[], teams: readonly SignupTeam[], studentOf: ReadonlyMap<string, string>, nameOf: (n: number) => string, graded: ReadonlySet<string> = new Set()): AppliedTeams {
  let next = plan;
  const added: AppliedTeams['added'] = [];
  let skipped = 0;
  let leftGraded = 0;
  for (const team of teams) {
    leftGraded += team.members.filter((h) => graded.has(studentOf.get(h) ?? '')).length;
    const free = new Set(freeStudentIds(next, activeIds, graded));
    const memberIds = team.members.map((h) => studentOf.get(h)).filter((id): id is string => !!id && free.has(id));
    if (memberIds.length === 0) {
      skipped++;
      continue;
    }
    const id = crypto.randomUUID();
    const name = uniqueTeamName(nameOf(next.teams.length + 1), next.teams);
    next = addGroup(next, activeIds, name, id, memberIds);
    next = setSlot(next, activeIds, teamSlotId(id), { topic: team.topic ?? '', note: team.note ?? '' });
    added.push({ name, memberIds });
  }
  return { plan: next, added, skipped, graded: leftGraded };
}

/** The claim changes against what the server listed: grouped students are taken, everyone else is free. */
export function claimDiff(serverClaims: readonly string[], grouped: readonly string[]): { add: string[]; remove: string[] } {
  const server = new Set(serverClaims);
  const target = new Set(grouped);
  return { add: [...target].filter((h) => !server.has(h)), remove: [...server].filter((h) => !target.has(h)) };
}
