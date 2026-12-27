/** Editing a criterion sheet use beyond its plan (`gradebook:write`, issue #440, docs/dev/criterion_sheets.md "Agent scopes"): column settings always; the library's changes, weights for the course and deleting only while nobody has a grade on the use, so the agent never rewrites or drops a grade. */
import { z } from 'zod';
import type { GradeItemRecord, GradeItemType, RubricContent } from '#lib/db/schema';
import { defaultSelection, diffRubric, mergeRubric, withRowWeights } from '#lib/gradebook/rubricDiff';
import { rowsOf, validateRubric } from '#lib/gradebook/rubrics';
import { resheetItems } from '#lib/gradebook/sheetUse';
import type { EntryApi, ItemApi } from '#lib/repositories/sealedMapping';
import { sheetScopeKeyOf } from '#lib/crypto/stickerMac';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { ApiError } from '../api';
import { RUBRIC_TYPES, loadCourseBook, putItem, schemeOf, useItems, type CourseBook } from '../gradebook';
import { answer, idPart, READ_TOOL } from './common';
import { requireStudentScope, type StudentContext } from './student';
import { errorText } from '#lib/utils/errorText';

const GRADED = 'Students already have grades on this sheet use, and the agent never changes or deletes grades: the teacher does this in Examance on the sheet use page (Sheet or Settings tab).';
const STALE = 'The sheet use changed since it was read (edited in Examance meanwhile); nothing was saved. Read it again and retry.';

interface LibrarySheet {
  id: string;
  name: string;
  content: RubricContent;
}

/** Refuses while any grade (an AI suggestion included) sits on the use's columns. */
function requireUngraded(book: CourseBook, items: readonly GradeItemRecord[]): void {
  const ids = new Set(items.map((i) => i.id));
  if (book.entries.some((e) => ids.has(e.itemId))) throw new Error(GRADED);
}

/** The library sheet the use was made from; null when it was deleted. */
async function librarySheet(ctx: StudentContext, sheetId: string | undefined): Promise<LibrarySheet | null> {
  if (!sheetId) return null;
  try {
    return await ctx.api.get<LibrarySheet>(`/criterion-sheets/${idPart(sheetId)}`);
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

async function loadUse(ctx: StudentContext, courseId: string, useId: string) {
  const book = await loadCourseBook(ctx, ctx.keys, courseId);
  return { book, items: useItems(book, useId) };
}

/** Re-reads the use right before writing, so a column edited or a grade given since the load refuses the whole save instead of half of it. */
async function recheck(ctx: StudentContext, before: readonly GradeItemRecord[], ungraded: boolean): Promise<void> {
  const query = `?course_id=${idPart(before[0].courseId)}`;
  const [items, entries] = await Promise.all([
    ctx.api.get<ItemApi[]>(`/gradebook/items${query}`),
    ungraded ? ctx.api.get<EntryApi[]>(`/gradebook/entries${query}`) : Promise.resolve([]),
  ]);
  const stamps = new Map(items.map((i) => [i.id, i.updated_at]));
  if (before.some((i) => stamps.get(i.id) !== i.updatedAt)) throw new Error(STALE);
  const ids = new Set(before.map((i) => i.id));
  if (entries.some((e) => ids.has(e.item_id))) throw new Error(GRADED);
}

/** Stores the new columns and moves the left-over ones to the trash as one group; *ungraded* re-checks that no grade arrived since the load. */
export async function saveColumns(ctx: StudentContext, before: readonly GradeItemRecord[], next: readonly GradeItemRecord[], removed: readonly GradeItemRecord[], ungraded: boolean): Promise<void> {
  if (!next.length && !removed.length) return;
  await recheck(ctx, before, ungraded);
  const stamps = new Map(before.map((i) => [i.id, i.updatedAt]));
  const done: string[] = [];
  try {
    for (const item of next) {
      await putItem(ctx, ctx.keys, item, stamps.get(item.id)); // NOSONAR: one column at a time, like the app
      done.push(`saved "${item.title}"`);
    }
    const headers = trashHeaders({ group: newTrashGroup() });
    for (const item of removed) {
      await ctx.api.delete(`/gradebook/items/${idPart(item.id)}`, headers); // NOSONAR: one trash group
      done.push(`trashed "${item.title}"`);
    }
  } catch (err: unknown) {
    if (!done.length) throw err;
    const reason = errorText(err);
    throw new Error(`Stopped part way (${reason}); already done: ${done.join(', ')}. Read the use again with sheet_use_get and finish or undo it.`);
  }
}

const columnsOut = (items: readonly GradeItemRecord[]) => items.map((i) => ({ item_id: i.id, title: i.title, grade_id: i.rubric?.gradeId, max_points: i.maxPoints, adjusted_rows: i.rubric?.adjusted }));

function registerChanges(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_use_changes',
    {
      title: "Library changes for a sheet use",
      description: "What changed in the library sheet since the use took its copy (keys for sheet_use_resync). Rows whose weight was set for this course are marked adjusted and not taken by default.",
      inputSchema: { course_id: z.string(), use_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'sheet_use_changes', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const { book, items } = await loadUse(ctx, args.course_id, args.use_id);
        const snap = items[0].rubric;
        const library = await librarySheet(ctx, snap?.sheetId);
        if (!snap || !library) return { library_sheet: 'deleted', changes: [] };
        const changes = diffRubric(snap.content, library.content, snap.adjusted);
        return {
          library_sheet: library.name,
          graded: book.entries.some((e) => items.some((i) => i.id === e.itemId)) || undefined,
          changes: changes.map((c) => ({ key: c.key, kind: c.kind, title: c.title, fields: c.fields, from: c.from, to: c.to, adjusted: c.adjusted })),
        };
      }),
  );
}

function registerResync(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_use_resync',
    {
      title: 'Take library changes into a sheet use',
      description: `Puts changes of the library sheet (all but adjusted weights by default, or the keys from sheet_use_changes) or another library sheet (sheet_id, taken whole) on the use. Columns of grades no longer on the sheet go to the trash. Only while nobody has a grade on the use.`,
      inputSchema: {
        course_id: z.string(),
        use_id: z.string(),
        keys: z.array(z.string()).optional().describe('Change keys to take; default: all but adjusted weights.'),
        sheet_id: z.string().optional().describe('Another library sheet instead of the own one.'),
      },
    },
    (args) =>
      answer(ctx, 'sheet_use_resync', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const { book, items } = await loadUse(ctx, args.course_id, args.use_id);
        requireUngraded(book, items);
        const snap = items[0].rubric;
        const other = args.sheet_id && args.sheet_id !== snap?.sheetId;
        if (other && args.keys) throw new Error('keys pick changes of the own library sheet; another sheet_id is taken whole, so leave keys out');
        const library = await librarySheet(ctx, other ? args.sheet_id : snap?.sheetId);
        if (!snap || !library) throw new Error(other ? `No criterion sheet ${args.sheet_id}. Call rubrics_list.` : 'The library sheet of this use was deleted.');
        let content = library.content;
        if (!other) {
          const changes = diffRubric(snap.content, library.content, snap.adjusted);
          const known = new Set(changes.map((c) => c.key));
          const unknown = (args.keys ?? []).filter((k) => !known.has(k));
          if (unknown.length) throw new Error(`unknown change keys: ${unknown.join(', ')}. Call sheet_use_changes.`);
          if (!changes.length) return { changed: false };
          content = mergeRubric(snap.content, library.content, args.keys ? new Set(args.keys) : defaultSelection(changes));
        }
        const problem = validateRubric(content);
        if (problem) throw new Error(`the merged sheet is invalid (${problem}); choose other changes`);
        const { items: next, removed } = resheetItems(items, { id: library.id, name: library.name, content }, schemeOf(book.course));
        await saveColumns(ctx, items, next, removed, true);
        return { columns: columnsOut(next), removed_to_trash: removed.length ? removed.map((i) => i.title) : undefined };
      }),
  );
}

function registerWeights(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_use_weights',
    {
      title: 'Weights of a sheet use',
      description: 'Sets weights (grades mode) or factors (points mode) of rows for this course only; the library sheet stays as it is. reset takes the library value back. Only while nobody has a grade on the use.',
      inputSchema: {
        course_id: z.string(),
        use_id: z.string(),
        weights: z.record(z.string(), z.number()).optional().describe('row_id → weight or factor; a negative factor deducts.'),
        reset: z.array(z.string()).optional().describe('Row ids back to the library sheet\'s value.'),
      },
    },
    (args) =>
      answer(ctx, 'sheet_use_weights', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const { book, items } = await loadUse(ctx, args.course_id, args.use_id);
        requireUngraded(book, items);
        const weights = args.weights ?? {};
        const content = items[0].rubric?.content;
        const rowIds = new Set((content?.grades ?? []).flatMap(rowsOf).map((r) => r.id));
        const unknown = [...Object.keys(weights), ...(args.reset ?? [])].filter((id) => !rowIds.has(id));
        if (unknown.length) throw new Error(`no rows ${unknown.join(', ')} on this use. Call sheet_use_get.`);
        if (content?.mode === 'grades' && Object.values(weights).some((w) => w < 0)) throw new Error('grades mode: weights must not be negative');
        const library = args.reset?.length ? await librarySheet(ctx, items[0].rubric?.sheetId) : null;
        if (args.reset?.length && !library) throw new Error('The library sheet of this use was deleted, so there is no value to reset to.');
        const next = withRowWeights(items, weights, args.reset ?? [], library?.content);
        await saveColumns(ctx, items, next, [], true);
        return { columns: columnsOut(next) };
      }),
  );
}

const settingsSchema = {
  course_id: z.string(),
  use_id: z.string(),
  item_id: z.string().optional().describe('One column; default: every column of the use.'),
  title: z.string().min(1).max(200).optional().describe('Needs item_id when the use has several columns.'),
  type: z.enum(RUBRIC_TYPES).optional(),
  custom_type: z.string().max(100).optional().describe('Name of an "other" type.'),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  weight: z.number().positive().optional().describe('Weight within its category.'),
  excluded: z.boolean().optional().describe('Kept in the list but left out of every average.'),
  category_id: z.string().optional(),
  term_id: z.string().optional(),
};
type SettingsArgs = { [K in keyof typeof settingsSchema]: z.infer<(typeof settingsSchema)[K]> };

/** A YYYY-MM-DD string naming a day that exists (the regex alone takes 2026-02-30). */
export function realDate(date: string): boolean {
  const day = new Date(`${date}T00:00:00Z`);
  return !Number.isNaN(day.getTime()) && day.toISOString().startsWith(date);
}

function withSettings(item: GradeItemRecord, a: SettingsArgs): GradeItemRecord {
  const next: GradeItemRecord = { ...item };
  if (a.title !== undefined) next.title = a.title;
  if (a.type !== undefined) next.type = a.type as GradeItemType;
  if (next.type === 'other' && a.custom_type !== undefined) next.customType = a.custom_type.trim() || undefined;
  if (next.type !== 'other') delete next.customType;
  if (a.date !== undefined) next.date = a.date;
  if (a.weight !== undefined) next.weight = a.weight === 1 ? undefined : a.weight;
  if (a.excluded !== undefined) next.excluded = a.excluded || undefined;
  if (a.category_id !== undefined) next.categoryId = a.category_id;
  if (a.term_id !== undefined) next.termId = a.term_id;
  return next;
}

function registerSettings(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_use_settings',
    {
      title: "Settings of a sheet use's columns",
      description: "Changes title, type, date, weight, average exclusion, category or term of the use's columns (grades are not touched); without changes it returns the current settings and the course's categories and terms. The grading key and the scale stay in the app.",
      inputSchema: settingsSchema,
    },
    (args) =>
      answer(ctx, 'sheet_use_settings', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const { book, items } = await loadUse(ctx, args.course_id, args.use_id);
        const scheme = schemeOf(book.course);
        const targets = args.item_id ? items.filter((i) => i.id === args.item_id) : items;
        if (!targets.length) throw new Error(`No column ${args.item_id} on this use. Call sheet_use_get.`);
        if (args.title !== undefined && targets.length > 1) throw new Error('title needs item_id: each column has its own title');
        if (args.category_id !== undefined && !scheme.categories.some((c) => c.id === args.category_id)) throw new Error(`no category ${args.category_id}`);
        if (args.date !== undefined && !realDate(args.date)) throw new Error(`no such date ${args.date}`);
        if (args.custom_type !== undefined && targets.some((i) => (args.type ?? i.type) !== 'other')) throw new Error('custom_type names an "other" type; send type "other" with it');
        if (args.term_id !== undefined && !scheme.terms.some((t) => t.id === args.term_id)) throw new Error(`no term ${args.term_id}`);
        const changed = targets.map((i) => withSettings(i, args)).filter((n, k) => JSON.stringify(n) !== JSON.stringify(targets[k]));
        await saveColumns(ctx, items, changed, [], false);
        const now = items.map((i) => changed.find((c) => c.id === i.id) ?? i);
        return {
          columns: now.map((i) => ({ item_id: i.id, title: i.title, type: i.type, custom_type: i.customType, date: i.date, weight: i.weight ?? 1, excluded: i.excluded || undefined, category_id: i.categoryId, term_id: i.termId })),
          categories: scheme.categories.map((c) => ({ id: c.id, name: c.name })),
          terms: scheme.terms.map((t) => ({ id: t.id, name: t.name, start: t.start })),
        };
      }),
  );
}

/** Deletes an ungraded use; its team sign-up link ends first, so a failure leaves the use in place. */
export async function deleteUse(ctx: StudentContext, items: readonly GradeItemRecord[]): Promise<void> {
  await recheck(ctx, items, true);
  const { master } = await ctx.keys.get();
  const scope = await sheetScopeKeyOf(master, items[0].rubricGroup ?? items[0].id);
  await ctx.api.delete(`/courses/${idPart(items[0].courseId)}/sheet-shares/${scope}/signup`);
  await saveColumns(ctx, items, [], items, true);
}

function registerDelete(ctx: StudentContext): void {
  ctx.server.registerTool(
    'sheet_use_delete',
    {
      title: 'Delete a sheet use',
      description: 'Moves every column of the use, with its plan, to the trash as one entry (restorable there for a while), and closes its team sign-up link for good; teams that signed up but are not in the plan yet are deleted too. Result links sent for the use stay until they expire: the teacher ends them in the app. Only while nobody has a grade on the use. The library sheet stays.',
      inputSchema: { course_id: z.string(), use_id: z.string() },
      annotations: { destructiveHint: true },
    },
    (args) =>
      answer(ctx, 'sheet_use_delete', async () => {
        requireStudentScope(ctx, 'gradebook:write');
        const { book, items } = await loadUse(ctx, args.course_id, args.use_id);
        requireUngraded(book, items);
        await deleteUse(ctx, items);
        return { deleted: items.map((i) => i.title) };
      }),
  );
}

export function registerSheetUseTools(ctx: StudentContext): void {
  registerChanges(ctx);
  registerResync(ctx);
  registerWeights(ctx);
  registerSettings(ctx);
  registerDelete(ctx);
}
