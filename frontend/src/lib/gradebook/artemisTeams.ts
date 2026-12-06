/** Groups to and from Artemis team files (issue #387): `[{teamName, username, firstName, lastName}]`, one row per member. Pure: matching by the stored Artemis login first, then by name. */
import type { GradeTeam } from '#lib/db/schema';
import { nameKey } from '#lib/lms/contacts';

export interface ArtemisTeamRow {
  teamName: string;
  username: string;
  firstName: string;
  lastName: string;
}

/** Why a file is not a team file, as a stable code. */
export type ArtemisTeamsProblem = 'json' | 'shape' | 'empty';

export class ArtemisTeamsError extends Error {
  constructor(readonly code: ArtemisTeamsProblem) {
    super(code);
  }
}

/** The members a match works on: id, name as stored ("Last, First") and the stored login. */
export interface TeamStudent {
  id: string;
  name: string;
  login?: string;
}

export interface ArtemisTeamsMatch {
  /** The groups of the file, in file order, with the matched students. */
  teams: GradeTeam[];
  /** Student id → login of the file, for students matched by name whose stored login differs or is missing. */
  logins: Map<string, string>;
  /** Rows no course student matches. */
  unmatched: ArtemisTeamRow[];
  /** Rows whose name fits several course students. */
  ambiguous: ArtemisTeamRow[];
  /** Course students in no group of the file. */
  ungrouped: TeamStudent[];
}

const text = (value: unknown): value is string => typeof value === 'string';

/** The rows of a team file; throws `ArtemisTeamsError`. */
export function parseArtemisTeams(raw: string): ArtemisTeamRow[] {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    throw new ArtemisTeamsError('json');
  }
  if (!Array.isArray(data)) throw new ArtemisTeamsError('shape');
  const rows = data.map((row: unknown) => {
    const r = row as Record<string, unknown> | null;
    if (!r || typeof r !== 'object' || !text(r.teamName) || !r.teamName.trim()) throw new ArtemisTeamsError('shape');
    return { teamName: r.teamName.trim(), username: text(r.username) ? r.username.trim() : '', firstName: text(r.firstName) ? r.firstName.trim() : '', lastName: text(r.lastName) ? r.lastName.trim() : '' };
  });
  if (rows.length === 0) throw new ArtemisTeamsError('empty');
  return rows;
}

/** The file's groups over the course students: a row meets the student with its login, else the one student with its name. Group ids are kept for names the current groups already use. */
export function matchArtemisTeams(rows: readonly ArtemisTeamRow[], students: readonly TeamStudent[], current: readonly GradeTeam[] = []): ArtemisTeamsMatch {
  const byLogin = new Map(students.filter((s) => s.login).map((s) => [s.login?.toLowerCase(), s]));
  const byName = new Map<string, TeamStudent[]>();
  for (const s of students) byName.set(nameKey(s.name), [...(byName.get(nameKey(s.name)) ?? []), s]);
  const teams = new Map<string, GradeTeam>();
  const logins = new Map<string, string>();
  const unmatched: ArtemisTeamRow[] = [];
  const ambiguous: ArtemisTeamRow[] = [];
  const placed = new Set<string>();
  /** The students the row may be: the one with its login, else every one with its name. */
  const find = (row: ArtemisTeamRow): TeamStudent[] => {
    const known = row.username ? byLogin.get(row.username.toLowerCase()) : undefined;
    if (known) return [known];
    const named = byName.get(nameKey(`${row.lastName}, ${row.firstName}`)) ?? [];
    if (named.length === 1 && row.username && named[0].login !== row.username) logins.set(named[0].id, row.username);
    return named;
  };
  for (const row of rows) {
    const team = teams.get(row.teamName) ?? { id: current.find((t) => t.name === row.teamName)?.id ?? crypto.randomUUID(), name: row.teamName, memberIds: [] };
    teams.set(row.teamName, team);
    const found = find(row);
    const student = found.length === 1 ? found[0] : undefined;
    if (found.length > 1) {
      ambiguous.push(row);
      continue;
    }
    if (!student) {
      unmatched.push(row);
      continue;
    }
    if (placed.has(student.id)) continue;
    placed.add(student.id);
    team.memberIds.push(student.id);
  }
  return { teams: [...teams.values()], logins, unmatched, ambiguous, ungrouped: students.filter((s) => !placed.has(s.id)) };
}

/** "Last, First" (as stored) or "First Last" into the file's two fields. */
export function splitName(name: string): { firstName: string; lastName: string } {
  const comma = name.indexOf(',');
  if (comma >= 0) return { lastName: name.slice(0, comma).trim(), firstName: name.slice(comma + 1).trim() };
  const parts = name.trim().split(/\s+/);
  return { lastName: parts.at(-1) ?? '', firstName: parts.slice(0, -1).join(' ') };
}

/** The groups as a team file; a student without a stored login gets an empty `username`. */
export function artemisTeamsJson(teams: readonly GradeTeam[], students: readonly TeamStudent[]): { json: string; missingLogins: number } {
  const byId = new Map(students.map((s) => [s.id, s]));
  const rows: ArtemisTeamRow[] = [];
  let missingLogins = 0;
  for (const team of teams) {
    for (const id of team.memberIds) {
      const s = byId.get(id);
      if (!s) continue;
      if (!s.login) missingLogins++;
      rows.push({ teamName: team.name, username: s.login ?? '', ...splitName(s.name) });
    }
  }
  return { json: JSON.stringify(rows), missingLogins };
}
