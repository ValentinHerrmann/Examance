/** Exam tools (`exams:read`, `exams:write`): metadata, versions and the exercise order per version, built with the app's own helpers (`buildExamLinkPayload`, `newVersion`, `deriveVersion`); there is no exam delete, since it takes results with it. */
import { z } from 'zod';
import { mapApiToExamRecord, NEW_EXAM } from '#lib/exam/examMapping';
import { buildExamItems, mapRemoteMcGroups, type ExamItemRef } from '#lib/exam/examContext';
import { buildExamLinkPayload, deriveVersion, splitByVersion } from '#lib/exam/versionContent';
import { findVersion, newVersion, structureIssues, versionIdOf, versionShape, versionsOf, type VersionContent } from '#lib/exam/versions';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { defaultRetentionUntil } from '#lib/exam/retention';
import type { ApiSchemas, ExamApi, ExerciseApi } from '#lib/api/schemas';
import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
import { DEFAULT_MC_GROUP_SCORING_TEXT, DEFAULT_MC_GROUP_TITLE } from '#lib/exam/mcGroupStaging';
import { isMcQuestion } from '#lib/grading/mcScore';
import { MC_DEFAULT_PENALTY } from '#lib/exercise-library/exerciseDraft';
import { answer, changesOf, has, idPart, READ_TOOL, type ToolContext } from './common';

const metadata = {
  title: z.string().min(1).max(500).optional(),
  testart: z.string().max(100).optional().describe('Kind of test as printed, e.g. "Schulaufgabe", "Kurzarbeit".'),
  fach: z.string().max(100).optional().describe('Subject as printed.'),
  klasse: z.string().max(50).optional().describe('Class, e.g. "9b".'),
  grade: z.string().max(50).optional(),
  datum: z.string().max(100).optional().describe('Date as printed, e.g. "12.03.2027".'),
  duration_minutes: z.number().int().min(1).max(1440).optional(),
  topic: z.string().max(200).optional(),
  nr: z.string().max(10).optional(),
};

const versionArg = z.string().optional().describe('Version id or label, e.g. "B" (default: the first).');

interface Loaded {
  exam: ExamRecord;
  exercises: ExerciseRecord[];
  groups: McGroup[];
  contents: Map<string, VersionContent>;
  /** The server's `updated_at` as read, sent back so an exam changed since is refused (#465). */
  updatedAt?: string;
}

function load(remote: ExamApi): Loaded {
  const exam = mapApiToExamRecord(remote);
  const exercises: ExerciseRecord[] = (remote.exercises ?? []).map(mapApiToExerciseRecord);
  const groups = Array.isArray(remote.mc_groups) ? mapRemoteMcGroups(remote.mc_groups) : [];
  return { exam, exercises, groups, contents: splitByVersion(exam, exercises, groups), updatedAt: remote.updated_at ?? undefined };
}

const points = (content: VersionContent | undefined) => (content ? versionShape(content).reduce((sum, p) => sum + p.points, 0) : 0);

/** Per version its points and, against the first version, where positions or points differ (a warning, as in the app). */
function versionSummary(loaded: Loaded) {
  const versions = versionsOf(loaded.exam);
  const base = loaded.contents.get(versions[0].id);
  return versions.map((v, i) => {
    const content = loaded.contents.get(v.id);
    const issues = i > 0 && base && content ? structureIssues(versionShape(base), versionShape(content)) : [];
    return { id: v.id, label: v.label, kind: v.kind, datum: v.datum, points: points(content), structure_warnings: issues.length ? issues : undefined };
  });
}

function describeItem(item: ExamItemRef, exercises: ExerciseRecord[], groups: McGroup[]) {
  if (item.type === 'exercise') {
    const ex = exercises.find((e) => e.id === item.id);
    return { exercise_id: item.id, name: ex?.name, max_points: ex?.maxPoints, variant_key: ex?.variantKey, question_type: ex && isMcQuestion(ex) ? ex.questionType : undefined };
  }
  const group = groups.find((g) => g.id === item.id);
  return { mc_group: { id: item.id, title: group?.title, scoring_text: group?.scoringText, exercise_ids: group?.memberIds ?? [] } };
}

/** One exam for the agent: metadata, versions with points and per version the items in print order. */
function examView(remote: ExamApi) {
  const loaded = load(remote);
  const { exam, exercises, groups, contents } = loaded;
  return {
    id: exam.id,
    title: exam.title,
    testart: exam.testart,
    fach: exam.fach,
    klasse: exam.klasse,
    datum: exam.datum,
    duration_minutes: exam.durationMinutes,
    versions: versionSummary(loaded).map((v) => ({ ...v, items: (contents.get(v.id)?.items ?? []).map((item) => describeItem(item, exercises, groups)) })),
  };
}

const mcBlockFields = {
  title: z.string().min(1).max(200).optional().describe(`Printed heading of the block (default for a new block: "${DEFAULT_MC_GROUP_TITLE}").`),
  scoring_text: z.string().max(500).optional().describe("Printed scoring rule below the block (default for a new block: the app's rule, 1 BE per correct cross, -0.5 BE per wrong one, never below 0 per question)."),
  exercise_ids: z.array(z.string()).min(1).optional().describe('Its multiple-choice questions in print order (sub-questions a), b), …); required for a new block.'),
};

const itemSchema = z.union([
  z.object({ exercise_id: z.string() }),
  z.object({ mc_group: z.object({ id: z.string().optional().describe('An MC block of this version (from exam_get) to keep, move or change; omit for a new block.'), ...mcBlockFields }) }),
]);
type ItemIn = z.infer<typeof itemSchema>;
type BlockIn = Extract<ItemIn, { mc_group: unknown }>['mc_group'];
/** An item of the list being edited: a new one from the agent, or an MC block the version already has. */
type Item = ItemIn | { keep: McGroup };
/** An item once its MC block is resolved; `touched` marks a block that is new or got other questions or another scoring text. */
type Resolved = { exercise_id: string } | { keep: McGroup; touched?: boolean };

const touches = (spec: BlockIn) => !spec.id || spec.exercise_ids !== undefined || spec.scoring_text !== undefined;

/** The ids an agent's item places: an exercise, or a block and its questions. */
function placedIds(item: ItemIn): string[] {
  if ('exercise_id' in item) return [item.exercise_id];
  return [...(item.mc_group.id ? [item.mc_group.id] : []), ...(item.mc_group.exercise_ids ?? [])];
}

/** The block an item names: an existing one of the version with the given changes, or a new one with the app's default texts. */
function resolveBlock(spec: BlockIn, existing: readonly McGroup[]): McGroup {
  if (spec.id) {
    const kept = existing.find((g) => g.id === spec.id);
    if (!kept) throw new Error(`This exam version has no MC block ${spec.id}; exam_get lists its blocks.`);
    return { ...kept, title: spec.title ?? kept.title, scoringText: spec.scoring_text ?? kept.scoringText, memberIds: spec.exercise_ids ?? kept.memberIds };
  }
  if (!spec.exercise_ids) throw new Error('A new MC block needs exercise_ids.');
  return { id: crypto.randomUUID(), title: spec.title ?? DEFAULT_MC_GROUP_TITLE, scoringText: spec.scoring_text ?? DEFAULT_MC_GROUP_SCORING_TEXT, memberIds: spec.exercise_ids };
}

function exerciseIdsOf(item: Resolved): string[] {
  return 'exercise_id' in item ? [item.exercise_id] : item.keep.memberIds;
}

/** What may be wrong with a block the agent just made or changed: free-text questions in it, or the default scoring text over other deductions. */
function blockWarnings(group: McGroup, byId: ReadonlyMap<string, ExerciseRecord>): string[] {
  const members = group.memberIds.map((id) => byId.get(id));
  const name = (ex: ExerciseRecord | undefined, i: number) => ex?.name ?? group.memberIds[i];
  const warnings = members.flatMap((ex, i) => (ex && isMcQuestion(ex) ? [] : [`${name(ex, i)} is not a multiple-choice question: inside an MC block it prints as a sub-question whose ticks are not read from scans.`]));
  const other = members.filter((ex): ex is ExerciseRecord => !!ex && isMcQuestion(ex) && (ex.penalty ?? 0) !== MC_DEFAULT_PENALTY);
  if (group.scoringText === DEFAULT_MC_GROUP_SCORING_TEXT && other.length > 0) {
    const deductions = other.map((ex) => ex.name + ' deducts ' + String(ex.penalty ?? 0)).join(', ');
    warnings.push(`The block "${group.title}" prints the default scoring rule (-${MC_DEFAULT_PENALTY} BE per wrong cross), but ${deductions}: give a scoring_text that matches.`);
  }
  return warnings;
}

/** Refuses what the app never saves (an exercise or block twice in one version); warns only about the blocks this edit made or changed. */
function checkItems(items: readonly Resolved[], byId: ReadonlyMap<string, ExerciseRecord>): string[] {
  const seen = new Set<string>();
  for (const id of [...items.flatMap(exerciseIdsOf), ...items.flatMap((i) => ('keep' in i ? [i.keep.id] : []))]) {
    if (seen.has(id)) throw new Error(`${byId.get(id)?.name ?? id} appears twice in this exam version.`);
    seen.add(id);
  }
  return items.flatMap((item) => ('keep' in item && item.touched ? blockWarnings(item.keep, byId) : []));
}

async function fetchExam(ctx: ToolContext, examId: string): Promise<Loaded> {
  return load(await ctx.api.get<ExamApi>(`/exams/${idPart(examId)}`));
}

/** Saves every version's links (and *extra* exam fields) as the Exam step does: `PATCH /exams/{id}` replaces versions, MC groups and links wholesale, so only onto the exam as read at *updatedAt* (a teacher's edit since answers 412). */
async function save(ctx: ToolContext, exam: ExamRecord, updatedAt: string | undefined, contents: ReadonlyMap<string, VersionContent>, extra: Record<string, unknown> = {}) {
  const payload = buildExamLinkPayload(exam, contents);
  return examView(await ctx.api.patch(`/exams/${idPart(exam.id)}`, { ...payload.body, ...extra, ...(updatedAt ? { expected_updated_at: updatedAt } : {}) }));
}

/** Appended to every tool that saves through `save`: its 412 needs a fresh read, never a blind resend. */
const RETRY_ON_CHANGE = ' Refused when the exam changed since this call read it (the teacher edited it, or the app saved it meanwhile): read it again with exam_get and retry once.';

const UNCHECKED = "Whether students have points on the removed exercises was not checked (the token cannot read results, or they live in the teacher's browser). Points stay stored but count again only when the exercise is back in this version.";

/** Exercises of *removed* that a submission of *versionId* has a score row for; such rows would drop out of the results. */
async function gradedRemovals(ctx: ToolContext, exam: ExamRecord, versionId: string, removed: readonly string[]): Promise<string[]> {
  const [rows, subs] = await Promise.all([ctx.api.get<{ submission_id: string; exercise_id: string }[]>(`/exams/${idPart(exam.id)}/scores`), ctx.api.get<ApiSchemas['SubmissionResponse'][]>(`/exams/${idPart(exam.id)}/submissions`)]);
  const inVersion = new Set(subs.filter((s) => versionIdOf({ versionId: s.version_id }, exam) === versionId).map((s) => s.id));
  const gone = new Set(removed);
  return [...new Set(rows.filter((r) => gone.has(r.exercise_id) && inVersion.has(r.submission_id)).map((r) => r.exercise_id))];
}

/** The one edit path of a version's items: *edit* turns the current list into the new one, which is then saved. */
async function editItems(ctx: ToolContext, examId: string, version: string | undefined, edit: (current: Item[]) => Item[]) {
  const { exam, exercises: all, groups, contents, updatedAt } = await fetchExam(ctx, examId);
  const target = findVersion(exam, version).id;
  const existing = contents.get(target)?.mcGroups ?? [];
  const current: Item[] = (contents.get(target)?.items ?? []).map((ref) => (ref.type === 'exercise' ? { exercise_id: ref.id } : { keep: groups.find((g) => g.id === ref.id)! })).filter((i) => !('keep' in i) || i.keep);
  const items: Resolved[] = edit(current).map((item) => ('mc_group' in item ? { keep: resolveBlock(item.mc_group, existing), touched: touches(item.mc_group) } : item));
  const byId = new Map(all.map((e) => [e.id, e]));
  const wanted = items.flatMap(exerciseIdsOf);
  const missing = [...new Set(wanted)].filter((id) => !byId.has(id));
  for (const raw of await Promise.all(missing.map((id) => ctx.api.get<ExerciseApi>(`/exercises/${idPart(id)}`)))) byId.set(raw.id, mapApiToExerciseRecord(raw));
  const warnings = checkItems(items, byId);
  const mcGroups: McGroup[] = [];
  const exercises: ExerciseRecord[] = [];
  const refs: ExamItemRef[] = [];
  for (const item of items) {
    if ('exercise_id' in item) {
      exercises.push({ ...byId.get(item.exercise_id)!, versionId: target });
      refs.push({ type: 'exercise', id: item.exercise_id });
      continue;
    }
    const group: McGroup = { ...item.keep, versionId: target };
    mcGroups.push(group);
    for (const memberId of group.memberIds) exercises.push({ ...byId.get(memberId)!, versionId: target, mcGroupId: group.id });
    refs.push({ type: 'mc_group', id: group.id });
  }
  const kept = new Set(exercises.map((e) => e.id));
  const removed = [...new Set((contents.get(target)?.exercises ?? []).map((e) => e.id))].filter((id) => !kept.has(id));
  if (removed.length && has(ctx, 'results:read')) {
    const graded = await gradedRemovals(ctx, exam, target, removed);
    if (graded.length) throw new Error(`${graded.map((id) => byId.get(id)?.name ?? id).join(', ')} already has points of students in this version; removing it would drop them from the results, so nothing was saved. The teacher can remove it in the app.`);
  } else if (removed.length) warnings.push(UNCHECKED);
  contents.set(target, { exercises, mcGroups, items: refs.length ? refs : buildExamItems(exercises, mcGroups) });
  const view = await save(ctx, exam, updatedAt, contents);
  return warnings.length ? { warnings, ...view } : view;
}

/** Removes exercises (also from inside MC blocks) and whole MC blocks by id; a block left empty goes too. */
function without(ids: ReadonlySet<string>) {
  return (current: Item[]): Item[] =>
    current.flatMap((item): Item[] => {
      if ('exercise_id' in item) return ids.has(item.exercise_id) ? [] : [item];
      if (!('keep' in item)) return [item];
      if (ids.has(item.keep.id)) return [];
      const memberIds = item.keep.memberIds.filter((id) => !ids.has(id));
      return memberIds.length ? [{ keep: { ...item.keep, memberIds } }] : [];
    });
}

export function registerExamTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'exams:read')) {
    server.registerTool(
      'exams_list',
      {
        title: 'List exams',
        description: "The teacher's exams with class, date and per version its label and points. Filter by text (title, class, subject, topic), grade or subject.",
        inputSchema: { search: z.string().optional(), grade: z.string().optional(), subject: z.string().optional(), include_archived: z.boolean().optional() },
        ...READ_TOOL,
      },
      ({ include_archived, ...filters }) =>
        answer(ctx, 'exams_list', async () =>
          (await api.get<ExamApi[]>('/exams', filters))
            .filter((e) => include_archived || !e.archived_at)
            .map((e) => {
              const loaded = load(e);
              return { id: e.id, title: e.title, klasse: e.klasse, fach: e.fach, datum: e.datum, archived: e.archived_at ? true : undefined, versions: versionSummary(loaded).map((v) => `${v.label}: ${v.points} P`).join(', ') };
            }),
        ),
    );
    server.registerTool(
      'exam_get',
      { title: 'Get an exam', description: 'Metadata, versions (with points and structure warnings against the first version) and each version’s exercises and MC blocks in print order.', inputSchema: { exam_id: z.string() }, ...READ_TOOL },
      ({ exam_id }) => answer(ctx, 'exam_get', async () => examView(await api.get(`/exams/${idPart(exam_id)}`))),
    );
  }
  if (!has(ctx, 'exams:write')) return;
  server.registerTool(
    'exam_create',
    { title: 'Create an exam', description: 'A new, empty exam; add exercises with exam_set_exercises or exam_add_items. Print layout and students are set in the app.', inputSchema: { ...metadata, title: z.string().min(1).max(500) } },
    (args) => answer(ctx, 'exam_create', async () => examView(await api.post('/exams', { ...NEW_EXAM, ...args, id: crypto.randomUUID(), retention_until: defaultRetentionUntil(Date.now(), ctx.retentionWindow) }))),
  );
  server.registerTool(
    'exam_duplicate',
    { title: 'Duplicate an exam', description: 'Copies an exam with its header, settings, versions and exercises into a new exam (never students or results), e.g. for another class.', inputSchema: { exam_id: z.string(), ...metadata } },
    ({ exam_id, ...changes }) =>
      answer(ctx, 'exam_duplicate', async () => {
        const copy = await api.post<ExamApi>(`/exams/${idPart(exam_id)}/duplicate`, { retention_until: defaultRetentionUntil(Date.now(), ctx.retentionWindow), ...NEW_EXAM });
        const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
        return examView(Object.keys(body).length ? await api.patch(`/exams/${idPart(copy.id)}`, body) : copy);
      }),
  );
  server.registerTool(
    'exam_update',
    { title: 'Update exam details', description: 'Changes only the given details of an exam.', inputSchema: { exam_id: z.string(), ...metadata } },
    ({ exam_id, ...changes }) => answer(ctx, 'exam_update', async () => examView(await api.patch(`/exams/${idPart(exam_id)}`, changesOf(changes)))),
  );
  // These read the exam (and the library) before they write; tokens made before write needed read lack them.
  if (has(ctx, 'exams:read') && has(ctx, 'exercises:read')) registerItemTools(ctx);
  if (!has(ctx, 'exams:read')) return;
  server.registerTool(
    'exam_remove_version',
    { title: 'Remove a version from an exam', description: 'Deletes one version (not the only one) with its exercise list; refused while it has results.' + RETRY_ON_CHANGE, inputSchema: { exam_id: z.string(), version: z.string().describe('Version id or label, e.g. "B".') }, annotations: { destructiveHint: true } },
    ({ exam_id, version }) =>
      answer(ctx, 'exam_remove_version', async () => {
        // Hybrid results live only in the teacher's browser, where neither the server nor the connector can see them.
        if (ctx.storageMode !== 'all-server') throw new Error('Results of this account live in the browser: remove the version in the app, which checks them.');
        const { exam, contents, updatedAt } = await fetchExam(ctx, exam_id);
        const all = versionsOf(exam);
        const target = all.find((v) => v.id === version || v.label === version);
        if (!target) throw new Error(`The exam has no version ${version}; it has ${all.map((v) => v.label).join(', ')}.`);
        if (all.length === 1) throw new Error('An exam keeps at least one version.');
        contents.delete(target.id);
        return save(ctx, { ...exam, versions: all.filter((v) => v.id !== target.id) }, updatedAt, contents);
      }),
  );
}

/** The tools that edit a version's items or add a version: they read the exam and the library first. */
function registerItemTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  server.registerTool(
    'exam_set_exercises',
    {
      title: 'Set the exercises of an exam',
      description: 'Replaces the exercises of one exam version with the given list, in print order. An item is an exercise or an MC block of several multiple-choice exercises; list an existing block as {mc_group: {id}} to keep it (exam_get gives the ids), since a block left out is removed. Other versions stay as they are. To add or remove a few, use exam_add_items / exam_remove_items. Refused when students already have points on an exercise it would remove.' + RETRY_ON_CHANGE,
      inputSchema: { exam_id: z.string(), version: versionArg, items: z.array(itemSchema) },
    },
    ({ exam_id, version, items }) => answer(ctx, 'exam_set_exercises', () => editItems(ctx, exam_id, version, () => items)),
  );
  server.registerTool(
    'exam_add_items',
    {
      title: 'Add exercises to an exam',
      description: 'Inserts exercises or MC blocks into one exam version, at a 1-based position (default: at the end), keeping everything else. An exercise or block already in the version moves there (an exercise also out of its MC block).' + RETRY_ON_CHANGE,
      inputSchema: { exam_id: z.string(), version: versionArg, items: z.array(itemSchema).min(1), position: z.number().int().min(1).optional() },
    },
    ({ exam_id, version, items, position }) =>
      answer(ctx, 'exam_add_items', () =>
        editItems(ctx, exam_id, version, (current) => {
          const rest = without(new Set(items.flatMap(placedIds)))(current);
          const at = Math.min(position ? position - 1 : rest.length, rest.length);
          return [...rest.slice(0, at), ...items, ...rest.slice(at)];
        }),
      ),
  );
  server.registerTool(
    'exam_remove_items',
    { title: 'Remove exercises from an exam', description: 'Removes exercises (also from inside MC blocks) or whole MC blocks (by their id from exam_get) from one exam version. The exercises stay in the library. Refused when students already have points on one of them.' + RETRY_ON_CHANGE, inputSchema: { exam_id: z.string(), version: versionArg, ids: z.array(z.string()).min(1) } },
    ({ exam_id, version, ids }) => answer(ctx, 'exam_remove_items', () => editItems(ctx, exam_id, version, without(new Set(ids)))),
  );
  server.registerTool(
    'exam_update_mc_block',
    {
      title: 'Change an MC block of an exam',
      description: 'Changes the heading, the scoring text or the questions (in print order) of one MC block of an exam version, keeping its place and id; a question elsewhere in the version moves into the block. To move the block, use exam_add_items with {mc_group: {id}} and a position.' + RETRY_ON_CHANGE,
      inputSchema: { exam_id: z.string(), version: versionArg, mc_block_id: z.string().describe('The block id from exam_get.'), ...mcBlockFields },
    },
    ({ exam_id, version, mc_block_id, ...changes }) =>
      answer(ctx, 'exam_update_mc_block', () => {
        changesOf(changes);
        return editItems(ctx, exam_id, version, (current) => {
          if (!current.some((i) => 'keep' in i && i.keep.id === mc_block_id)) throw new Error(`This exam version has no MC block ${mc_block_id}; exam_get lists its blocks.`);
          const elsewhere = without(new Set(changes.exercise_ids ?? []));
          return current.flatMap((i) => ('keep' in i && i.keep.id === mc_block_id ? [{ mc_group: { id: mc_block_id, ...changes } }] : elsewhere([i])));
        });
      }),
  );
  server.registerTool(
    'exam_add_version',
    {
      title: 'Add a version to an exam',
      description: 'Adds a group version (next of A–D, against copying) or a retake (N, N2…) filled from another version: every exercise is swapped for an unused variant of its group with equal points where the library has one, exactly as in the app. Create the variants first with exercise_create_variant. Returns the exam with structure warnings.' + RETRY_ON_CHANGE,
      inputSchema: { exam_id: z.string(), kind: z.enum(['group', 'retake']), from_version: versionArg, datum: z.string().max(100).optional().describe('Date of a retake as printed.') },
    },
    ({ exam_id, kind, from_version, datum }) =>
      answer(ctx, 'exam_add_version', async () => {
        const [{ exam, contents, updatedAt }, library] = await Promise.all([fetchExam(ctx, exam_id), api.get<ExerciseApi[]>('/exercises')]);
        const version = newVersion(exam, kind, datum);
        if (!version) throw new Error(kind === 'group' ? 'This exam already has four groups (A–D).' : 'This exam already has the most retakes.');
        const source = contents.get(findVersion(exam, from_version).id) ?? { exercises: [], mcGroups: [], items: [] };
        const used = [...contents.values()].flatMap((c) => c.exercises.map((ex) => ex.id));
        const derived = deriveVersion(source, version.id, library.map(mapApiToExerciseRecord), used);
        contents.set(version.id, derived);
        const unchanged = derived.exercises.filter((ex) => source.exercises.some((s) => s.id === ex.id)).map((ex) => ex.name);
        // Several versions are told apart only by their page codes; the server forces them on too.
        const view = await save(ctx, { ...exam, versions: [...versionsOf(exam), version], pageCodes: true }, updatedAt, contents, { page_codes: true });
        return { added: version.label, same_as_source: unchanged.length ? unchanged : undefined, exam: view };
      }),
  );
}
