/** Courses and criterion sheet uses (issue #387, docs/dev/criterion_sheets.md "Agent scopes"): `gradebook:read` reads courses, students, plans and grades; `gradebook:write` puts a library sheet into a course and edits its plan (more use edits in `sheetUses.ts`, #440); `grades:suggest` writes criterion SUGGESTIONS the teacher confirms per student. Never writes, rewrites or deletes a grade; deletes only ungraded sheet uses, to the trash. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import type { GradeEntryRecord, GradeItemRecord, GradeItemType, GradingScheme, RubricCell, RubricContent, RubricRow } from '#lib/db/schema';
import { agentEntryBlocked, isUnconfirmedAgentEntry } from '#lib/gradebook/agentGrades';
import { countsRow, gradeOf, rowsOf, usableLevels, rubricProgress, teamCells, teamModes, DEFAULT_TEAM_MODE } from '#lib/gradebook/rubrics';
import { formatEntry } from '#lib/gradebook/scales';
import { addGroup, makeGroups, moveSlot, moveStudent, removeGroup, setSlot, shuffled, type PlanRow, type SheetPlan } from '#lib/gradebook/sheetPlan';
import { newRubricItems, rubricEntryValue, withPlan } from '#lib/gradebook/sheetUse';
import { RUBRIC_TYPES, activeIds, entryOf, isMember, loadCourseBook, loadCourses, loadMembers, planOf, putEntry, putItem, schemeOf, useItems, useRows, type CourseBook } from '../gradebook';
import { answer, idPart, READ_TOOL } from './common';
import { registerSheetUseTools, saveColumns } from './sheetUses';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

const nameOf = (book: CourseBook, sid: string) => book.members.find((m) => m.student.id === sid)?.student.studentName ?? `Student ${sid.slice(0, 8)}`;

/** The rows that count for progress, as the app's `studentDone`: none while an AI suggestion is open, null (done) for a typed result. */
function countedCells(e: GradeEntryRecord | undefined): Record<string, RubricCell> | null | undefined {
  if (!e || isUnconfirmedAgentEntry(e)) return undefined;
  return e.override ? null : e.criteria;
}

/** A sheet use in one line: its columns, dates and how far grading got. */
function useSummary(book: CourseBook, useId: string, items: GradeItemRecord[]) {
  const first = items[0];
  const ids = activeIds(book);
  const done = ids.filter((sid) => rubricProgress(items, (itemId) => countedCells(entryOf(book, itemId, sid))) === 'done').length;
  const aiOpen = ids.filter((sid) => items.some((i) => isUnconfirmedAgentEntry(entryOf(book, i.id, sid)))).length;
  return {
    use_id: useId,
    sheet: first.rubric?.sheetName,
    sheet_id: first.rubric?.sheetId,
    type: first.type,
    mode: first.rubric?.content.mode,
    date: first.date,
    columns: items.map((i) => ({ item_id: i.id, title: i.title, grade_id: i.rubric?.gradeId })),
    graded: `${done}/${ids.length}`,
    ai_suggestions_open: aiOpen || undefined,
  };
}

function uses(book: CourseBook): Map<string, GradeItemRecord[]> {
  const out = new Map<string, GradeItemRecord[]>();
  for (const item of book.items) if (item.rubric && item.rubricGroup && !item.decryptFailed) out.set(item.rubricGroup, [...(out.get(item.rubricGroup) ?? []), item]);
  return out;
}

const slotOut = (book: CourseBook, row: PlanRow) => ({
  slot_id: row.slot.id,
  group: row.team ? { group_id: row.team.id, name: row.team.name } : undefined,
  students: row.studentIds.map((sid) => ({ student_id: sid, name: nameOf(book, sid) })),
  date: row.slot.date,
  topic: row.slot.topic,
});

function gradesOf(book: CourseBook, items: GradeItemRecord[], scheme: GradingScheme, sid: string) {
  return items.map((item) => {
    const e = entryOf(book, item.id, sid);
    return {
      item_id: item.id,
      rows: e?.criteria,
      result: e?.value === undefined ? undefined : formatEntry(e, item, scheme),
      typed_by_teacher: e?.override || undefined,
      ai: e?.agent ? { note: e.agent.note, confirmed: !!e.agent.confirmedAt } : undefined,
      unreadable: e?.decryptFailed || undefined,
    };
  });
}

// --- plan edits ------------------------------------------------------------------------------------

const planOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('make_groups'), size: z.number().int().min(1).max(20), shuffle: z.boolean().optional(), name_prefix: z.string().max(40).optional().describe('Default "Gruppe".') }).describe('Replaces every group with groups of size over the active students (class-list order or shuffled).'),
  z.object({ op: z.literal('add_group'), name: z.string().min(1).max(100), student_ids: z.array(z.string()).optional() }),
  z.object({ op: z.literal('move_student'), student_id: z.string(), group_id: z.string().nullable().describe('null: the student presents alone.') }),
  z.object({ op: z.literal('remove_group'), group_id: z.string() }),
  z.object({ op: z.literal('move_slot'), slot_id: z.string(), to: z.number().int().min(0).describe('0-based position in the schedule.') }),
  z.object({ op: z.literal('set_slot'), slot_id: z.string(), date: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/).optional().describe('YYYY-MM-DD; "" clears.'), topic: z.string().max(300).optional(), name: z.string().max(100).optional().describe('Group name.') }),
]);
type PlanOp = z.infer<typeof planOp>;

/** Applies one edit with the app's own plan functions; throws on an unknown student, group or slot. */
export function applyOp(plan: SheetPlan, active: string[], op: PlanOp): SheetPlan {
  const needStudent = (sid: string) => { if (!active.includes(sid)) throw new Error(`${sid} is not an active student of this course`); };
  const needGroup = (id: string) => { if (!plan.teams.some((t) => t.id === id)) throw new Error(`no group ${id}`); };
  switch (op.op) {
    case 'make_groups':
      return makeGroups(op.shuffle ? shuffled(active) : active, op.size, (n) => `${op.name_prefix ?? 'Gruppe'} ${n}`);
    case 'add_group': {
      const id = randomUUID();
      let next = addGroup(plan, active, op.name, id);
      for (const sid of op.student_ids ?? []) {
        needStudent(sid);
        next = moveStudent(next, active, sid, id);
      }
      return next;
    }
    case 'move_student':
      needStudent(op.student_id);
      if (op.group_id) needGroup(op.group_id);
      return moveStudent(plan, active, op.student_id, op.group_id);
    case 'remove_group':
      needGroup(op.group_id);
      return removeGroup(plan, active, op.group_id);
    case 'move_slot':
    case 'set_slot': {
      if (!plan.schedule.some((s) => s.id === op.slot_id)) throw new Error(`no slot ${op.slot_id}; call sheet_use_get`);
      return op.op === 'move_slot' ? moveSlot(plan, active, op.slot_id, op.to) : setSlot(plan, active, op.slot_id, { date: op.date, topic: op.topic, name: op.name });
    }
  }
}

// --- criterion suggestions -------------------------------------------------------------------------

const rowValue = z.object({ row_id: z.string(), value: z.number().optional(), text: z.string().max(2000).optional() });
const suggestionSchema = z.object({
  student_id: z.string().optional().describe('One student; rows a group shares (mode common) go through slot_id.'),
  slot_id: z.string().optional().describe("A group's slot: shared rows reach every member still on the group's value; individual rows need student_id."),
  item_id: z.string().optional().describe('The column (one grade of the sheet); may be left out when the sheet has one grade.'),
  rows: z.array(rowValue).min(1),
  note: z.string().min(1).max(500).describe('Short reason the teacher reads beside the suggestion.'),
});
type Suggestion = z.infer<typeof suggestionSchema>;

/** Throws unless *value* fits the row: a level in points mode, a whole grade of the course scale in grades mode. */
function checkValue(content: RubricContent, scheme: GradingScheme, row: RubricRow, value: number): void {
  if (!countsRow(row)) throw new Error(`row ${row.id} is a comment without a score: give text only`);
  if (content.mode === 'points') {
    const usable = usableLevels(content, row);
    if (!usable.includes(value)) throw new Error(`row ${row.id}: value must be one of the levels ${usable.join(', ')}`);
    return;
  }
  const grades = scheme.scale === 'grades';
  const [lo, hi] = grades ? [1, 6] : [0, 15];
  if (!Number.isInteger(value) || value < lo || value > hi) throw new Error(`row ${row.id}: value must be a whole ${grades ? 'grade 1–6' : 'number of points 0–15'}`);
}

/** The cell of one row, checked against the sheet: points mode takes a level, grades mode a whole grade of the course scale; comments take text. */
function checkedCell(content: RubricContent, scheme: GradingScheme, row: RubricRow, v: z.infer<typeof rowValue>): RubricCell {
  if (v.value === undefined && !v.text) throw new Error(`row ${row.id}: give a value or a text`);
  if (v.value !== undefined) checkValue(content, scheme, row, v.value);
  if (v.text && row.kind !== 'comment') throw new Error(`row ${row.id} is a criterion: texts go into comment rows`);
  return { ...(v.value !== undefined ? { value: v.value } : {}), ...(v.text ? { text: v.text } : {}) };
}

interface Write {
  entry: GradeEntryRecord;
  expected?: string;
}

/** The column a suggestion is for: the one named, or the only one. */
function columnOf(items: GradeItemRecord[], itemId: string | undefined): GradeItemRecord & { rubric: NonNullable<GradeItemRecord['rubric']> } {
  const item = itemId ? items.find((i) => i.id === itemId) : items[0];
  if (!itemId && items.length > 1) throw new Error(`this sheet has ${items.length} grades: give item_id`);
  if (!item?.rubric) throw new Error(`no column ${itemId} in this sheet use`);
  return item as GradeItemRecord & { rubric: NonNullable<GradeItemRecord['rubric']> };
}

/** The slot of the suggestion's target, and the group it writes for (only through slot_id). */
function targetOf(rows: PlanRow[], s: Suggestion): { slot: PlanRow; team: PlanRow['team'] } {
  if (Boolean(s.student_id) === Boolean(s.slot_id)) throw new Error('give either student_id or slot_id');
  if (s.slot_id) {
    const slot = rows.find((r) => r.slot.id === s.slot_id);
    if (!slot) throw new Error(`no slot ${s.slot_id}`);
    return { slot, team: slot.team };
  }
  const slot = rows.find((r) => r.studentIds.includes(s.student_id ?? ''));
  if (!slot) throw new Error(`${s.student_id} is not an active student of this sheet use`);
  return { slot, team: undefined };
}

/** Group writes take no per-student rows; a student in a group takes no rows the group shares. */
function checkTeamModes(patch: Record<string, RubricCell>, modes: ReadonlyMap<string, string>, slot: PlanRow, forTeam: boolean): void {
  const modeOf = (rowId: string) => modes.get(rowId) ?? DEFAULT_TEAM_MODE;
  if (forTeam) {
    const own = Object.keys(patch).filter((id) => modeOf(id) === 'individual');
    if (own.length) throw new Error(`rows ${own.join(', ')} are graded per student: suggest them with student_id`);
    return;
  }
  const shared = slot.team ? Object.keys(patch).filter((id) => modeOf(id) === 'common') : [];
  if (shared.length) throw new Error(`rows ${shared.join(', ')} hold one value for the whole group: suggest them with slot_id ${slot.slot.id}`);
}

/** The grades one suggestion writes, and the students it skips with their reason. */
export function planSuggestion(book: CourseBook, items: GradeItemRecord[], rows: PlanRow[], scheme: GradingScheme, s: Suggestion, now: string) {
  const item = columnOf(items, s.item_id);
  const grade = gradeOf(item.rubric.content, item.rubric.gradeId);
  const byId = new Map(rowsOf(grade).map((r) => [r.id, r]));
  const modes = teamModes(grade);
  const patch: Record<string, RubricCell> = {};
  for (const v of s.rows) {
    const row = byId.get(v.row_id);
    if (!row) throw new Error(`no row ${v.row_id} in this grade`);
    patch[row.id] = checkedCell(item.rubric.content, scheme, row, v);
  }
  const { slot, team } = targetOf(rows, s);
  checkTeamModes(patch, modes, slot, !!team);
  const writes: Write[] = [];
  const skipped: { student: string; reason: string }[] = [];
  // A slot (a group's or a solo student's) writes for everyone in it; student_id for that one student.
  for (const sid of s.slot_id ? slot.studentIds : [s.student_id ?? '']) {
    const current = entryOf(book, item.id, sid);
    const blocked = agentEntryBlocked(current);
    const criteria = team ? teamCells(team.id, modes, patch, current?.criteria) : { ...current?.criteria, ...patch };
    if (blocked) skipped.push({ student: nameOf(book, sid), reason: blocked });
    if (blocked || !criteria) continue;
    const value = rubricEntryValue(item, criteria, current?.override ? current.value : undefined);
    writes.push({
      entry: { ...(current ?? { id: randomUUID(), itemId: item.id, studentId: sid }), criteria, value, agent: { note: s.note, at: now } },
      expected: current?.updatedAt,
    });
  }
  return { writes, skipped };
}

// --- registration ----------------------------------------------------------------------------------

/** Scopes that read courses and their students (gradebook, seating plans, participation). */
const COURSE_SCOPES = ['gradebook:read', 'seating:read', 'participation:read'] as const;

/** Throws the reason unless one of the course scopes is in effect. */
function requireCourseScope(ctx: StudentContext): void {
  const held = COURSE_SCOPES.filter((s) => ctx.requested.has(s));
  if (held.some((s) => ctx.scopes.has(s))) return;
  requireStudentScope(ctx, held[0] ?? 'gradebook:read');
}

function registerCourseTools(ctx: StudentContext): void {
  const { server } = ctx;
  server.registerTool('courses_list', { title: 'List courses', description: `The teacher's courses (title, subject, school year). ${LOCAL_ONLY}`, inputSchema: { include_archived: z.boolean().optional() }, ...READ_TOOL }, (args) =>
    answer(ctx, 'courses_list', async () => {
      requireCourseScope(ctx);
      const courses = (await loadCourses(ctx, ctx.keys)).filter((c) => args.include_archived || !c.archivedAt);
      return courses.map((c) => ({ course_id: c.id, title: c.title, subject: c.subject, school_year: c.schoolYear, archived: c.archivedAt ? true : undefined, unreadable: c.decryptFailed || undefined }));
    }),
  );
  server.registerTool('course_students', { title: "A course's students", description: `Active students in class-list order (name, class position, student_id); never contact data. ${LOCAL_ONLY}`, inputSchema: { course_id: z.string(), include_left: z.boolean().optional() }, ...READ_TOOL }, (args) =>
    answer(ctx, 'course_students', async () => {
      requireCourseScope(ctx);
      const [courses, members] = await Promise.all([loadCourses(ctx, ctx.keys), loadMembers(ctx, ctx.keys, args.course_id)]);
      if (!courses.some((c) => c.id === args.course_id)) throw new Error(`No course ${args.course_id}. Call courses_list.`);
      return members
        .filter((m) => args.include_left || isMember(m))
        .map((m) => ({ student_id: m.student.id, name: m.student.studentName, class_position: m.enrolment.classPosition, left_on: m.enrolment.leftOn, unreadable: m.student.decryptFailed || undefined }));
    }),
  );
}

function registerReadTools(ctx: StudentContext): void {
  const { server } = ctx;
  server.registerTool('sheet_uses_list', { title: 'Criterion sheet uses of a course', description: 'Each use of a criterion sheet in the course (a presentation or project series): its columns, date and grading progress.', inputSchema: { course_id: z.string() }, ...READ_TOOL }, (args) =>
    answer(ctx, 'sheet_uses_list', async () => {
      requireStudentScope(ctx, 'gradebook:read');
      const book = await loadCourseBook(ctx, ctx.keys, args.course_id);
      return [...uses(book)].map(([id, items]) => useSummary(book, id, items));
    }),
  );
  server.registerTool(
    'sheet_use_get',
    {
      title: 'Get a criterion sheet use',
      description: `The sheet as used (rows with ids, levels, team modes), the plan (slots with group, students, date, topic) and, per student, each column's rows, result and AI state. Give student_id to read one student only. ${LOCAL_ONLY}`,
      inputSchema: { course_id: z.string(), use_id: z.string(), student_id: z.string().optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'sheet_use_get', async () => {
        requireStudentScope(ctx, 'gradebook:read');
        const book = await loadCourseBook(ctx, ctx.keys, args.course_id);
        const items = useItems(book, args.use_id);
        const scheme = schemeOf(book.course);
        const rows = useRows(book, items);
        const ids = args.student_id ? [args.student_id] : rows.flatMap((r) => r.studentIds);
        return {
          ...useSummary(book, args.use_id, items),
          course_scale: scheme.scale,
          sheet: items[0].rubric?.content,
          plan: rows.map((r) => slotOut(book, r)),
          grades: ids.map((sid) => ({ student_id: sid, name: nameOf(book, sid), columns: gradesOf(book, items, scheme, sid) })),
        };
      }),
  );
}

function registerWriteTools(ctx: StudentContext): void {
  const { server } = ctx;
  server.registerTool(
    'sheet_use_create',
    {
      title: 'Use a criterion sheet in a course',
      description: 'Puts a sheet of the library into a course: one gradebook column per grade of the sheet, with its own copy of the sheet. Then set groups and dates with sheet_use_plan.',
      inputSchema: { course_id: z.string(), sheet_id: z.string(), type: z.enum(RUBRIC_TYPES).describe('Kind of the grade, as in "New grade".'), date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('YYYY-MM-DD, default today.') },
    },
    (args) =>
      answer(ctx, 'sheet_use_create', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const [book, sheet] = await Promise.all([loadCourseBook(ctx, ctx.keys, args.course_id), ctx.api.get<{ id: string; name: string; content: RubricContent }>(`/criterion-sheets/${idPart(args.sheet_id)}`)]);
        const items = newRubricItems(book.course.id, args.type as GradeItemType, sheet, schemeOf(book.course), args.date ?? new Date().toISOString().slice(0, 10));
        for (const item of items) await putItem(ctx, ctx.keys, item); // NOSONAR: one column at a time, like the app
        return { ...useSummary({ ...book, items: [...book.items, ...items] }, items[0].rubricGroup ?? '', items), next: 'Plan groups, order and dates with sheet_use_plan.' };
      }),
  );
  server.registerTool(
    'sheet_use_plan',
    {
      title: "Edit a sheet use's plan",
      description: 'Applies plan edits in order (groups, who presents alone, order, dates, topics) and saves them to every column of the use. Slot ids come from sheet_use_get; a group\'s slot id is "team:<group_id>", a student\'s "student:<student_id>".',
      inputSchema: { course_id: z.string(), use_id: z.string(), changes: z.array(planOp).min(1).max(100) },
      annotations: { destructiveHint: false },
    },
    (args) =>
      answer(ctx, 'sheet_use_plan', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const book = await loadCourseBook(ctx, ctx.keys, args.course_id);
        const items = useItems(book, args.use_id);
        const active = activeIds(book);
        let plan = planOf(items[0]);
        args.changes.forEach((op, i) => {
          try {
            plan = applyOp(plan, active, op);
          } catch (err: unknown) {
            throw new Error(`change ${i + 1} (${op.op}): ${err instanceof Error ? err.message : String(err)}; nothing was saved`);
          }
        });
        const next = items.map((item) => withPlan(item, plan));
        // The keeper re-checks the columns first and names what was saved when a later column fails.
        await saveColumns(ctx, items, next.filter((n): n is GradeItemRecord => n !== null), [], false);
        const saved = items.map((item, i) => next[i] ?? item);
        return { plan: useRows({ ...book, items: saved }, saved).map((r) => slotOut(book, r)) };
      }),
  );
}

type Skip = { suggestion: number; student?: string; reason: string };
const messageOf = (err: unknown) => (err instanceof Error ? err.message : String(err));

/** Stores one suggestion's grades; a refused write (a stale row: 412) is skipped with its reason, the rest still go in. */
async function writeSuggestion(ctx: StudentContext, book: CourseBook, plan: ReturnType<typeof planSuggestion>, n: number, written: string[], skipped: Skip[]): Promise<void> {
  for (const w of plan.writes) {
    try {
      const saved = await putEntry(ctx, ctx.keys, w.entry, w.expected); // NOSONAR: one grade at a time
      book.entries = [...book.entries.filter((e) => e.id !== saved.id), saved];
      written.push(nameOf(book, w.entry.studentId));
    } catch (err: unknown) {
      skipped.push({ suggestion: n, student: nameOf(book, w.entry.studentId), reason: messageOf(err) });
    }
  }
  skipped.push(...plan.skipped.map((x) => ({ suggestion: n, ...x })));
}

function registerSuggestTool(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_grades_suggest',
    {
      title: 'Suggest criterion values',
      description: `Stores SUGGESTIONS for the rows of a criterion sheet: a level (points mode) or a whole grade (grades mode) per criterion, texts for comment rows. The teacher confirms each student in the app; until then nothing counts or prints (EU AI Act high-risk use, GDPR Art. 22). Never over a grade the teacher gave, a suggestion the teacher changed or confirmed; an open suggestion is replaced row by row. Read sheet_use_get first. ${LOCAL_ONLY}`,
      inputSchema: { course_id: z.string(), use_id: z.string(), suggestions: z.array(suggestionSchema).min(1).max(60) },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      answer(ctx, 'sheet_grades_suggest', async () => {
        requireStudentScope(ctx, 'grades:suggest');
        requireStudentScope(ctx, 'gradebook:read');
        const book = await loadCourseBook(ctx, ctx.keys, args.course_id);
        const items = useItems(book, args.use_id);
        const scheme = schemeOf(book.course);
        const rows = useRows(book, items);
        const now = new Date().toISOString();
        const written: string[] = [];
        const skipped: Skip[] = [];
        for (const [i, s] of args.suggestions.entries()) {
          try {
            await writeSuggestion(ctx, book, planSuggestion(book, items, rows, scheme, s, now), i + 1, written, skipped); // NOSONAR: in order, each builds on the last
          } catch (err: unknown) {
            skipped.push({ suggestion: i + 1, reason: messageOf(err) });
          }
        }
        return {
          suggested_for: [...new Set(written)],
          skipped: skipped.length ? skipped : undefined,
          next: written.length ? 'The teacher confirms each student on the Grade tab of this sheet use in Examance.' : undefined,
        };
      }),
  );
}

export function registerGradebookTools(ctx: StudentContext): void {
  if (COURSE_SCOPES.some((s) => ctx.requested.has(s))) registerCourseTools(ctx);
  if (ctx.requested.has('gradebook:read')) registerReadTools(ctx);
  if (ctx.requested.has('gradebook:write')) {
    registerWriteTools(ctx);
    registerSheetUseTools(ctx);
  }
  if (ctx.requested.has('grades:suggest')) registerSuggestTool(ctx);
}
