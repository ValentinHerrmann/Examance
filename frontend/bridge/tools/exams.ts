/** Exam tools (`exams:read`, `exams:write`): metadata, versions and the exercise order per version, built with the app's own helpers (`buildExamLinkPayload`, `newVersion`, `deriveVersion`); there is no exam delete, since it takes results with it. */
import { z } from 'zod';
import { mapApiToExamRecord, NEW_EXAM } from '#lib/exam/examMapping';
import { buildExamItems, mapRemoteMcGroups, type ExamItemRef } from '#lib/exam/examContext';
import { buildExamLinkPayload, deriveVersion, splitByVersion } from '#lib/exam/versionContent';
import { findVersion, newVersion, structureIssues, versionShape, versionsOf, type VersionContent } from '#lib/exam/versions';
import { mapApiToExerciseRecord } from '#lib/exercise-library/exerciseMapping';
import { defaultRetentionUntil } from '#lib/exam/retention';
import type { ExamRecord, ExerciseRecord } from '#lib/db/schema';
import type { McGroup } from '#lib/db/dbEncryption';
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
}

function load(remote: any): Loaded {
  const exam = mapApiToExamRecord(remote);
  const exercises: ExerciseRecord[] = (remote.exercises ?? []).map(mapApiToExerciseRecord);
  const groups = Array.isArray(remote.mc_groups) ? mapRemoteMcGroups(remote.mc_groups) : [];
  return { exam, exercises, groups, contents: splitByVersion(exam, exercises, groups) };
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
    return { exercise_id: item.id, name: ex?.name, max_points: ex?.maxPoints, variant_key: ex?.variantKey };
  }
  const group = groups.find((g) => g.id === item.id);
  return { mc_group: { id: item.id, title: group?.title, scoring_text: group?.scoringText, exercise_ids: group?.memberIds ?? [] } };
}

/** One exam for the agent: metadata, versions with points and per version the items in print order. */
function examView(remote: any) {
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

const itemSchema = z.union([
  z.object({ exercise_id: z.string() }),
  z.object({ mc_group: z.object({ title: z.string().min(1), scoring_text: z.string().optional(), exercise_ids: z.array(z.string()).min(1) }) }),
]);
type ItemIn = z.infer<typeof itemSchema>;
/** An item of the list being edited: a new one from the agent, or an MC block the version already has. */
type Item = ItemIn | { keep: McGroup };

function exerciseIdsOf(item: Item): string[] {
  if ('exercise_id' in item) return [item.exercise_id];
  return 'keep' in item ? item.keep.memberIds : item.mc_group.exercise_ids;
}

async function fetchExam(ctx: ToolContext, examId: string): Promise<Loaded> {
  return load(await ctx.api.get<any>(`/exams/${idPart(examId)}`));
}

/** Saves every version's links (and *extra* exam fields) as the Exam step does: `PATCH /exams/{id}` replaces versions, MC groups and links wholesale. */
async function save(ctx: ToolContext, exam: ExamRecord, contents: ReadonlyMap<string, VersionContent>, extra: Record<string, unknown> = {}) {
  const payload = buildExamLinkPayload(exam, contents);
  return examView(await ctx.api.patch(`/exams/${idPart(exam.id)}`, { ...payload.body, ...extra }));
}

/** The one edit path of a version's items: *edit* turns the current list into the new one, which is then saved. */
async function editItems(ctx: ToolContext, examId: string, version: string | undefined, edit: (current: Item[]) => Item[]) {
  const { exam, exercises: all, groups, contents } = await fetchExam(ctx, examId);
  const target = findVersion(exam, version).id;
  const current: Item[] = (contents.get(target)?.items ?? []).map((ref) => (ref.type === 'exercise' ? { exercise_id: ref.id } : { keep: groups.find((g) => g.id === ref.id)! })).filter((i) => !('keep' in i) || i.keep);
  const items = edit(current);
  const byId = new Map(all.map((e) => [e.id, e]));
  const wanted = items.flatMap(exerciseIdsOf);
  const missing = [...new Set(wanted)].filter((id) => !byId.has(id));
  for (const raw of await Promise.all(missing.map((id) => ctx.api.get<any>(`/exercises/${idPart(id)}`)))) byId.set(raw.id, mapApiToExerciseRecord(raw));
  const mcGroups: McGroup[] = [];
  const exercises: ExerciseRecord[] = [];
  const refs: ExamItemRef[] = [];
  for (const item of items) {
    if ('exercise_id' in item) {
      exercises.push({ ...byId.get(item.exercise_id)!, versionId: target });
      refs.push({ type: 'exercise', id: item.exercise_id });
      continue;
    }
    const group: McGroup = 'keep' in item ? { ...item.keep, versionId: target } : { id: crypto.randomUUID(), title: item.mc_group.title, scoringText: item.mc_group.scoring_text ?? '', memberIds: item.mc_group.exercise_ids, versionId: target };
    mcGroups.push(group);
    for (const memberId of group.memberIds) exercises.push({ ...byId.get(memberId)!, versionId: target, mcGroupId: group.id });
    refs.push({ type: 'mc_group', id: group.id });
  }
  contents.set(target, { exercises, mcGroups, items: refs.length ? refs : buildExamItems(exercises, mcGroups) });
  return save(ctx, exam, contents);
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
          (await api.get<any[]>('/exams', filters))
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
    (args) => answer(ctx, 'exam_create', async () => examView(await api.post('/exams', { ...NEW_EXAM, ...args, id: crypto.randomUUID(), retention_until: defaultRetentionUntil() }))),
  );
  server.registerTool(
    'exam_duplicate',
    { title: 'Duplicate an exam', description: 'Copies an exam with its header, settings, versions and exercises into a new exam (never students or results), e.g. for another class.', inputSchema: { exam_id: z.string(), ...metadata } },
    ({ exam_id, ...changes }) =>
      answer(ctx, 'exam_duplicate', async () => {
        const copy = await api.post<any>(`/exams/${idPart(exam_id)}/duplicate`, { retention_until: defaultRetentionUntil(), ...NEW_EXAM });
        const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
        return examView(Object.keys(body).length ? await api.patch(`/exams/${idPart(copy.id)}`, body) : copy);
      }),
  );
  server.registerTool(
    'exam_update',
    { title: 'Update exam details', description: 'Changes only the given details of an exam.', inputSchema: { exam_id: z.string(), ...metadata } },
    ({ exam_id, ...changes }) => answer(ctx, 'exam_update', async () => examView(await api.patch(`/exams/${idPart(exam_id)}`, changesOf(changes)))),
  );
  server.registerTool(
    'exam_set_exercises',
    {
      title: 'Set the exercises of an exam',
      description: 'Replaces the exercises of one exam version with the given list, in print order. An item is an exercise or an MC block of several multiple-choice exercises. Other versions stay as they are. To add or remove a few, use exam_add_items / exam_remove_items.',
      inputSchema: { exam_id: z.string(), version: versionArg, items: z.array(itemSchema) },
    },
    ({ exam_id, version, items }) => answer(ctx, 'exam_set_exercises', () => editItems(ctx, exam_id, version, () => items)),
  );
  server.registerTool(
    'exam_add_items',
    {
      title: 'Add exercises to an exam',
      description: 'Inserts exercises or MC blocks into one exam version, at a 1-based position (default: at the end), keeping everything else.',
      inputSchema: { exam_id: z.string(), version: versionArg, items: z.array(itemSchema).min(1), position: z.number().int().min(1).optional() },
    },
    ({ exam_id, version, items, position }) =>
      answer(ctx, 'exam_add_items', () =>
        editItems(ctx, exam_id, version, (current) => {
          const at = Math.min(position ? position - 1 : current.length, current.length);
          return [...current.slice(0, at), ...items, ...current.slice(at)];
        }),
      ),
  );
  server.registerTool(
    'exam_remove_items',
    { title: 'Remove exercises from an exam', description: 'Removes exercises (also from inside MC blocks) or whole MC blocks (by their id from exam_get) from one exam version. The exercises stay in the library.', inputSchema: { exam_id: z.string(), version: versionArg, ids: z.array(z.string()).min(1) } },
    ({ exam_id, version, ids }) => answer(ctx, 'exam_remove_items', () => editItems(ctx, exam_id, version, without(new Set(ids)))),
  );
  server.registerTool(
    'exam_add_version',
    {
      title: 'Add a version to an exam',
      description: 'Adds a group version (next of A–D, against copying) or a retake (N, N2…) filled from another version: every exercise is swapped for an unused variant of its group with equal points where the library has one, exactly as in the app. Create the variants first with exercise_create_variant. Returns the exam with structure warnings.',
      inputSchema: { exam_id: z.string(), kind: z.enum(['group', 'retake']), from_version: versionArg, datum: z.string().max(100).optional().describe('Date of a retake as printed.') },
    },
    ({ exam_id, kind, from_version, datum }) =>
      answer(ctx, 'exam_add_version', async () => {
        const [{ exam, contents }, library] = await Promise.all([fetchExam(ctx, exam_id), api.get<any[]>('/exercises')]);
        const version = newVersion(exam, kind, datum);
        if (!version) throw new Error(kind === 'group' ? 'This exam already has four groups (A–D).' : 'This exam already has the most retakes.');
        const source = contents.get(findVersion(exam, from_version).id) ?? { exercises: [], mcGroups: [], items: [] };
        const used = [...contents.values()].flatMap((c) => c.exercises.map((ex) => ex.id));
        const derived = deriveVersion(source, version.id, library.map(mapApiToExerciseRecord), used);
        contents.set(version.id, derived);
        const unchanged = derived.exercises.filter((ex) => source.exercises.some((s) => s.id === ex.id)).map((ex) => ex.name);
        // Several versions are told apart only by their page codes; the server forces them on too.
        const view = await save(ctx, { ...exam, versions: [...versionsOf(exam), version], pageCodes: true }, contents, { page_codes: true });
        return { added: version.label, same_as_source: unchanged.length ? unchanged : undefined, exam: view };
      }),
  );
  server.registerTool(
    'exam_remove_version',
    { title: 'Remove a version from an exam', description: 'Deletes one version (not the only one) with its exercise list; refused while it has results.', inputSchema: { exam_id: z.string(), version: z.string().describe('Version id or label, e.g. "B".') }, annotations: { destructiveHint: true } },
    ({ exam_id, version }) =>
      answer(ctx, 'exam_remove_version', async () => {
        // Hybrid results live only in the teacher's browser, where neither the server nor the connector can see them.
        if (ctx.storageMode !== 'all-server') throw new Error('Results of this account live in the browser: remove the version in the app, which checks them.');
        const { exam, contents } = await fetchExam(ctx, exam_id);
        const all = versionsOf(exam);
        const target = all.find((v) => v.id === version || v.label === version);
        if (!target) throw new Error(`The exam has no version ${version}; it has ${all.map((v) => v.label).join(', ')}.`);
        if (all.length === 1) throw new Error('An exam keeps at least one version.');
        contents.delete(target.id);
        return save(ctx, { ...exam, versions: all.filter((v) => v.id !== target.id) }, contents);
      }),
  );
}
