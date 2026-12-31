/** The demo's trash (issue #608): a delete is recorded as the rows it took out of `memoryApi.ts`, so a restore puts exactly those back (docs/dev/trash.md). */
import type { ServerTrashEntry, ServerTrashLabel } from '#lib/trash/api';
import type { FakeApi, FakeApiState, FakeResponse } from './memoryApi';
import { fail, noContent, ok, type DemoRequest, type DemoRoute, type Row } from './responses';

const GRACE_DAYS = 7;

/** A table of the in-memory state: rows by id, or lists of rows by their parent's id. */
interface Table {
  name: string;
  rows: (state: FakeApiState) => Map<string, Row> | Map<string, Row[]>;
  /** The key of a row inside its parent's list; without it the map holds the rows themselves. */
  key?: string;
  /** Where the parent of a row lives, checked before a restore. */
  parent?: { table: string; id: (row: Row, listKey: string) => unknown };
}

/** Parents first, so a restore finds them. */
const TABLES: Table[] = [
  { name: 'courses', rows: (s) => s.courses },
  { name: 'exams', rows: (s) => s.exams },
  { name: 'exercises', rows: (s) => s.exercises },
  { name: 'exam_mc_groups', rows: (s) => s.mcGroups, key: 'id', parent: { table: 'exams', id: (_, list) => list } },
  { name: 'exam_exercises', rows: (s) => s.links as Map<string, Row[]>, key: 'exercise_id', parent: { table: 'exams', id: (_, list) => list } },
  { name: 'omr_template_pins', rows: (s) => s.omrPins, key: 'layout_hash', parent: { table: 'exams', id: (_, list) => list } },
  { name: 'student_identities', rows: (s) => s.students, key: 'pseudonym_hmac', parent: { table: 'exams', id: (_, list) => list } },
  { name: 'scan_submissions', rows: (s) => s.submissions, key: 'id', parent: { table: 'exams', id: (_, list) => list } },
  { name: 'exercise_scores', rows: (s) => s.scores, key: 'exercise_id', parent: { table: 'scan_submissions', id: (_, list) => list } },
  { name: 'grading_reviews', rows: (s) => s.gradingReviews, parent: { table: 'scan_submissions', id: (row) => row.submission_id } },
  { name: 'roster_students', rows: (s) => s.rosterStudents },
  { name: 'course_enrolments', rows: (s) => s.enrolments, parent: { table: 'courses', id: (row) => row.course_id } },
  { name: 'grade_items', rows: (s) => s.gradeItems, parent: { table: 'courses', id: (row) => row.course_id } },
  { name: 'grade_entries', rows: (s) => s.gradeEntries, parent: { table: 'grade_items', id: (row) => row.item_id } },
  { name: 'participation_notes', rows: (s) => s.participationNotes, parent: { table: 'courses', id: (row) => row.course_id } },
  { name: 'criterion_sheets', rows: (s) => s.criterionSheets },
  { name: 'exercise_resources', rows: (s) => new Map([['', s.resources]]), key: 'id', parent: { table: 'exercises', id: (row) => row.exercise_id } },
];

interface Found {
  row: Row;
  /** The parent's id for a list table, '' otherwise. */
  list: string;
}
type Snapshot = Map<string, Map<string, Found>>;

/** Every row by table and key; copies, so a field cleared in place shows as a difference. */
function snapshot(state: FakeApiState): Snapshot {
  return new Map(TABLES.map((table) => {
    const found = new Map<string, Found>();
    for (const [id, value] of table.rows(state)) {
      if (!table.key) found.set(id, { row: { ...value }, list: '' });
      // The version too: an exercise may be linked in several versions of one exam.
      else (value as Row[]).forEach((row) => found.set([id, row[table.key as string], row.version_id ?? ''].join('/'), { row: { ...row }, list: id }));
    }
    return [table.name, found];
  }));
}

interface Entry extends ServerTrashEntry {
  group: string;
  removed: { table: string; key: string; found: Found }[];
  /** Fields a delete emptied in a row that stayed (cleared grading, an exam that lost its course). */
  cleared: { table: string; key: string; field: string; value: unknown }[];
}

type Described = { kind: string; label: ServerTrashLabel } | null;
type RowOf = (table: string, key: unknown) => Row | undefined;

function describeExam([, id, sub, subId, action]: string[], row: RowOf): Described {
  const label: ServerTrashLabel = { exam_id: id, exam_title: row('exams', id)?.title };
  if (!sub) return { kind: 'exam', label };
  if (sub === 'students') return { kind: 'student', label: { ...label, ...row('student_identities', `${id}/${subId}/`) } };
  if (sub !== 'submissions') return null;
  const paper = row('scan_submissions', `${id}/${subId}/`);
  const student = row('student_identities', `${id}/${paper?.pseudonym_hmac}/`);
  const kind = { grading: 'grading', scores: 'scores' }[action ?? ''] ?? 'submission';
  return { kind, label: { ...label, ...student, submission_id: subId } as ServerTrashLabel };
}

function describeExercise([, id, sub, subId]: string[], row: RowOf): Described {
  const exercise_name = row('exercises', id)?.name;
  if (!sub) return { kind: 'exercise', label: { exercise_name } };
  return { kind: 'resource', label: { exercise_name, filename: row('exercise_resources', `/${subId}/`)?.filename } };
}

const courseLabel = (row: RowOf, courseId: unknown) => ({ course_title: row('courses', courseId)?.title as string | undefined });

function describeRoster([, area, id]: string[], row: RowOf): Described {
  const enrolment = row('course_enrolments', id);
  const student = row('roster_students', area === 'students' ? id : enrolment?.student_id);
  const label = student ? { student_id: student.id, payload_ciphertext_b64: student.payload_ciphertext_b64, payload_iv_b64: student.payload_iv_b64 } : {};
  return area === 'students' ? { kind: 'roster_student', label } : { kind: 'enrolment', label: { ...label, ...courseLabel(row, enrolment?.course_id) } };
}

function describeGradebook([, area, id]: string[], row: RowOf): Described {
  if (area === 'items') return { kind: 'grade_item', label: courseLabel(row, row('grade_items', id)?.course_id) };
  return { kind: 'grade_entry', label: courseLabel(row, row('grade_items', row('grade_entries', id)?.item_id)?.course_id) };
}

/** What the deleted thing is called, by the path's first part: the entry's kind and the fields the Trash page reads. */
const DESCRIBE: Record<string, (parts: string[], row: RowOf) => Described> = {
  exams: describeExam,
  exercises: describeExercise,
  courses: ([, id, sub], row) => (sub ? null : { kind: 'course', label: courseLabel(row, id) }),
  'criterion-sheets': ([, id], row) => ({ kind: 'criterion_sheet', label: { sheet_name: row('criterion_sheets', id)?.name } }),
  roster: describeRoster,
  gradebook: describeGradebook,
};

/** The rows that are gone and the fields that were emptied since *before*. */
function difference(before: Snapshot, after: Snapshot): Pick<Entry, 'removed' | 'cleared'> {
  const removed: Entry['removed'] = [];
  const cleared: Entry['cleared'] = [];
  const all = [...before].flatMap(([table, rows]) => [...rows].map(([key, found]) => ({ table, key, found })));
  for (const { table, key, found } of all) {
    const left = after.get(table)?.get(key)?.row;
    if (!left) {
      removed.push({ table, key, found });
      continue;
    }
    const emptied = Object.entries(found.row).filter(([field, value]) => value != null && left[field] == null);
    cleared.push(...emptied.map(([field, value]) => ({ table, key, field, value })));
  }
  return { removed, cleared };
}

/** `PATCH`ed-away rows are no delete; an erasure and housekeeping skip the trash. */
const isTrashed = (req: DemoRequest) =>
  req.verb === 'DELETE' && req.query.get('permanent') !== 'true' && req.headers.get('X-Results-Write') !== 'erasure';

export interface DemoTrash {
  route: DemoRoute;
  /** Runs a delete on the memory API and keeps what it removed; other requests pass through. */
  run(req: DemoRequest, call: () => FakeResponse): FakeResponse;
}

export function createTrash(api: FakeApi): DemoTrash {
  let entries: Entry[] = [];

  function record(req: DemoRequest, before: Snapshot): void {
    const described = DESCRIBE[req.parts[0]]?.(req.parts, (table, key) => before.get(table)?.get(String(key))?.row);
    if (!described) return;
    const { removed, cleared } = difference(before, snapshot(api.state));
    if (removed.length === 0 && cleared.length === 0) return;
    const counts: Record<string, number> = {};
    for (const { table } of removed) counts[table] = (counts[table] ?? 0) + 1;
    const at = Date.now();
    entries.push({
      id: crypto.randomUUID(),
      group: req.headers.get('X-Trash-Group') ?? crypto.randomUUID(),
      kind: described.kind,
      label: { ...described.label, counts },
      deleted_at: new Date(at).toISOString(),
      purge_after: new Date(at + GRACE_DAYS * 86_400_000).toISOString(),
      removed,
      cleared,
    });
  }

  function groups() {
    const byGroup = new Map<string, Entry[]>();
    for (const entry of entries) byGroup.set(entry.group, [...(byGroup.get(entry.group) ?? []), entry]);
    return [...byGroup].reverse().map(([group_id, list]) => ({
      group_id,
      deleted_at: list[0].deleted_at,
      purge_after: list[0].purge_after,
      entries: list.map(({ id, kind, label, deleted_at, purge_after }) => ({ id, kind, label, deleted_at, purge_after })),
    }));
  }

  const lives = (now: Snapshot, table: string, id: unknown) => {
    const rows = now.get(table);
    // A paper is keyed below its exam; its scores and reviews only know its own id.
    return table === 'scan_submissions' ? [...(rows?.values() ?? [])].some((f) => f.row.id === id) : Boolean(rows?.has(String(id)));
  };

  function putBack(table: Table, { row, list }: Found): void {
    const { state } = api;
    if (table.name === 'exercise_resources') state.resources.push(row);
    else if (table.key) {
      const lists = table.rows(state) as Map<string, Row[]>;
      lists.set(list, [...(lists.get(list) ?? []), row]);
    } else (table.rows(state) as Map<string, Row>).set(String(row.id ?? row.submission_id), row);
  }

  function whyNot({ name, parent }: Table, key: string, { row, list }: Found, now: Snapshot): string | null {
    if (now.get(name)?.has(key)) return 'already_exists';
    return parent && !lives(now, parent.table, parent.id(row, list)) ? 'parent_missing' : null;
  }

  /** Never overwrites: what lives again or lost its parent stays out and is reported. */
  function restore(group: string): FakeResponse {
    const mine = entries.filter((e) => e.group === group);
    if (mine.length === 0) return fail(404, 'Trash entry not found.', 'ERR_TRASH_NOT_FOUND');
    const restored: Record<string, number> = {};
    const skipped: { table: string; id: string | null; reason: string }[] = [];
    for (const table of TABLES) {
      // Taken anew per table: the parents restored before count.
      const now = snapshot(api.state);
      for (const { key, found } of mine.flatMap((e) => e.removed.filter((r) => r.table === table.name))) {
        const reason = whyNot(table, key, found, now);
        if (reason) {
          skipped.push({ table: table.name, id: found.row.id ?? null, reason });
          continue;
        }
        putBack(table, found);
        restored[table.name] = (restored[table.name] ?? 0) + 1;
      }
    }
    for (const { table, key, field, value } of mine.flatMap((e) => e.cleared)) {
      const row = liveRow(table, key);
      if (row && row[field] == null) row[field] = value;
    }
    entries = entries.filter((e) => e.group !== group);
    return ok({ restored, skipped });
  }

  /** The stored row itself, not a copy. */
  function liveRow(name: string, key: string): Row | undefined {
    const table = TABLES.find((t) => t.name === name);
    if (!table) return undefined;
    if (!table.key) return (table.rows(api.state) as Map<string, Row>).get(key);
    const [list, id] = key.split('/');
    return (table.rows(api.state) as Map<string, Row[]>).get(list)?.find((row) => row[table.key as string] === id);
  }

  return {
    route: ({ verb, parts }) => {
      if (parts[0] !== 'trash') return undefined;
      if (verb === 'GET') return ok(parts[1] === 'results' ? [] : { grace_days: GRACE_DAYS, groups: groups() });
      if (verb === 'POST' && parts[2] === 'restore') return restore(parts[1]);
      if (verb !== 'DELETE') return undefined;
      entries = entries.filter((e) => e.group !== parts[1]);
      return noContent();
    },
    run(req, call) {
      if (!isTrashed(req)) return call();
      const before = snapshot(api.state);
      const res = call();
      if (res.status < 400) record(req, before);
      return res;
    },
  };
}
