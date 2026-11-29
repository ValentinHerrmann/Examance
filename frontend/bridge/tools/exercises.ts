/** Exercise tools (`exercises:read`, `exercises:write`): the own library through the app's endpoints and mappers; an edit always makes a new version, a delete goes to the trash. */
import { z } from 'zod';
import { mapApiToExerciseRecord, mapExerciseRecordToApi } from '#lib/exercise-library/exerciseMapping';
import { variantPoints } from '#lib/exercise-library/groupExercises';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { answer, changesOf, has, idPart, READ_TOOL, type ToolContext } from './common';

/** The fields an agent needs to pick an exercise; the full record comes from `exercise_get`. */
function summary(raw: any) {
  return {
    id: raw.id,
    name: raw.name,
    max_points: raw.max_points,
    question_type: raw.question_type === 'free_text' ? undefined : raw.question_type,
    topic_tag: raw.topic_tag,
    grade: raw.grade,
    subject: raw.subject,
    version: raw.version,
    exercise_group_id: raw.exercise_group_id,
    variant_key: raw.variant_key,
    favorite: raw.group_favorite || undefined,
    archived: raw.group_archived_at ? true : undefined,
  };
}

/** The answer-key fields the app's mapper reads from the LaTeX, exactly as in the editor. */
function mapped(fields: { name?: string; latex_body: string; topic_tag?: string; grade?: string; subject?: string }) {
  return mapExerciseRecordToApi(mapApiToExerciseRecord({ ...fields, id: crypto.randomUUID() }));
}

const content = {
  name: z.string().min(1).max(200).describe('Title shown in the library and printed as the exercise heading.'),
  latex_body: z.string().min(1).describe(String.raw`The exercise LaTeX without preamble (see the examance://guide/exercise-writing resource). The points follow from its \BE marks; there is no separate points field.`),
  topic_tag: z.string().max(200).optional(),
  grade: z.string().max(50).optional().describe('School year, e.g. "9".'),
  subject: z.string().max(100).optional(),
};

const filters = { search: z.string().optional(), subject: z.string().optional(), grade: z.string().optional(), topic_tag: z.string().optional() };

async function getFull(ctx: ToolContext, id: string) {
  const [raw, resources] = await Promise.all([ctx.api.get<any>(`/exercises/${idPart(id)}`), ctx.api.get<{ filename: string }[]>(`/exercises/${idPart(id)}/resources`)]);
  return { ...raw, resources: resources.map((r) => r.filename) };
}

/** One group: its variants (current versions, with LaTeX and points) and, on request, the older versions. */
async function groupView(ctx: ToolContext, groupId: string, history: boolean) {
  const rows = await ctx.api.get<any[]>('/exercises', { group_id: idPart(groupId), current_only: !history });
  if (rows.length === 0) throw new Error(`No exercise group ${groupId} in the library.`);
  const current = rows.filter((r) => r.is_current !== false);
  return {
    group_id: groupId,
    name: current[0]?.name ?? rows[0].name,
    topic_tag: current[0]?.topic_tag,
    grade: current[0]?.grade,
    subject: current[0]?.subject,
    variants: current.map((r) => ({ id: r.id, variant_key: r.variant_key, version: r.version, points: variantPoints(mapApiToExerciseRecord(r)), question_type: r.question_type, latex_body: r.latex_body })),
    history: history ? rows.filter((r) => r.is_current === false).map((r) => ({ id: r.id, variant_key: r.variant_key, version: r.version })) : undefined,
  };
}

export function registerExerciseTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'exercises:read')) {
    server.registerTool(
      'exercises_list',
      {
        title: 'List exercises',
        description: "The teacher's own exercise library (current versions, one row per variant; rows with the same exercise_group_id are variants of one exercise). Filter by text, subject, grade or topic; archived groups only with include_archived.",
        inputSchema: { ...filters, group_id: z.string().optional(), include_archived: z.boolean().optional() },
        ...READ_TOOL,
      },
      ({ include_archived, group_id, ...args }) =>
        answer(ctx, 'exercises_list', async () => {
          const rows = await api.get<any[]>('/exercises', { ...args, group_id: group_id ? idPart(group_id) : undefined });
          return rows.filter((r) => include_archived || !r.group_archived_at).map(summary);
        }),
    );
    server.registerTool(
      'exercise_get',
      { title: 'Get an exercise', description: 'One exercise with its LaTeX and the names of its resource files.', inputSchema: { exercise_id: z.string() }, ...READ_TOOL },
      ({ exercise_id }) => answer(ctx, 'exercise_get', () => getFull(ctx, exercise_id)),
    );
    server.registerTool(
      'exercises_get',
      { title: 'Get several exercises', description: 'Like exercise_get for up to 20 exercises at once (one call instead of many).', inputSchema: { exercise_ids: z.array(z.string()).min(1).max(20) }, ...READ_TOOL },
      ({ exercise_ids }) => answer(ctx, 'exercises_get', () => Promise.all([...new Set(exercise_ids)].map((id) => getFull(ctx, id)))),
    );
    server.registerTool(
      'exercise_group_get',
      {
        title: 'Get an exercise with all its variants',
        description: 'An exercise group: every variant (e.g. A/B or different numbers) with its LaTeX and points. Give group_id or the id of any variant; include_history also lists older versions.',
        inputSchema: { group_id: z.string().optional(), exercise_id: z.string().optional(), include_history: z.boolean().optional() },
        ...READ_TOOL,
      },
      ({ group_id, exercise_id, include_history }) =>
        answer(ctx, 'exercise_group_get', async () => {
          let id = group_id;
          if (!id && exercise_id) id = (await api.get<any>(`/exercises/${idPart(exercise_id)}`)).exercise_group_id;
          if (!id) throw new Error('Give group_id or exercise_id.');
          return groupView(ctx, id, include_history === true);
        }),
    );
    server.registerTool(
      'exercise_usage',
      { title: 'Exercise usage', description: 'Which exams use an exercise.', inputSchema: { exercise_id: z.string() }, ...READ_TOOL },
      ({ exercise_id }) => answer(ctx, 'exercise_usage', () => api.get(`/exercises/${idPart(exercise_id)}/usage`)),
    );
  }
  if (!has(ctx, 'exercises:write')) return;
  server.registerTool(
    'exercise_create',
    { title: 'Create an exercise', description: 'Adds a new exercise (a new group) to the library. Compile it first with compile_exercise (latex_body). For another variant of an existing exercise use exercise_create_variant.', inputSchema: content },
    (args) => answer(ctx, 'exercise_create', async () => summary(await api.post('/exercises', mapped(args)))),
  );
  server.registerTool(
    'exercise_create_variant',
    {
      title: 'Add a variant to an exercise',
      description: 'Adds a parallel variant (e.g. "B", other numbers or context) to the group of an existing exercise; name and details are the group\'s. Variants with equal points let exam_add_version swap them in. Compile the LaTeX first.',
      inputSchema: { exercise_id: z.string().describe('Any current variant of the group.'), variant_key: z.string().min(1).max(100).describe('Label of the new variant, e.g. "B".'), latex_body: content.latex_body },
    },
    ({ exercise_id, variant_key, latex_body }) =>
      answer(ctx, 'exercise_create_variant', async () => {
        const created = await api.post<any>(`/exercises/${idPart(exercise_id)}/new-variant`, { latex_body, variant_key });
        // The server copies the base variant's answer key; the new LaTeX may differ, so set the key the app's mapper reads from it.
        const key = mapped({ latex_body });
        if (key.question_type !== created.question_type || JSON.stringify(key.correct_answers ?? null) !== JSON.stringify(created.correct_answers ?? null)) {
          return summary(await api.patch(`/exercises/${idPart(created.id)}`, { question_type: key.question_type, correct_answers: key.correct_answers, penalty: key.penalty }));
        }
        return summary(created);
      }),
  );
  server.registerTool(
    'exercise_update',
    {
      title: 'Update an exercise (new version)',
      description: "Saves changes as a new version of the exercise; the teacher's earlier version stays in its history. Only the given fields change. For name, topic, grade or subject of all variants at once use exercise_group_update.",
      inputSchema: { exercise_id: z.string(), ...Object.fromEntries(Object.entries(content).map(([k, v]) => [k, v.optional()])) },
    },
    ({ exercise_id, ...changes }) => answer(ctx, 'exercise_update', async () => summary(await api.post(`/exercises/${idPart(exercise_id)}/new-version`, changesOf(changes)))),
  );
  server.registerTool(
    'exercise_group_update',
    {
      title: 'Update an exercise group',
      description: 'Changes name, topic, grade or subject of every variant of a group at once, or marks the group as favourite or archived (archived groups are hidden in the library, not deleted).',
      inputSchema: { group_id: z.string(), name: content.name.optional(), topic_tag: content.topic_tag, grade: content.grade, subject: content.subject, favorite: z.boolean().optional(), archived: z.boolean().optional() },
    },
    ({ group_id, favorite, ...changes }) =>
      answer(ctx, 'exercise_group_update', async () => {
        await api.patch(`/exercises/groups/${idPart(group_id)}`, changesOf({ ...changes, is_favorite: favorite }));
        return groupView(ctx, group_id, false);
      }),
  );
  server.registerTool(
    'exercise_duplicate',
    { title: 'Duplicate an exercise', description: 'Copies an exercise group (current version of every variant, with its files) into a new, independent group, e.g. as the start of a similar exercise.', inputSchema: { exercise_id: z.string() } },
    ({ exercise_id }) =>
      answer(ctx, 'exercise_duplicate', async () => {
        const res = await api.post<{ group_id: string; exercises: any[] }>(`/exercises/${idPart(exercise_id)}/duplicate`);
        return { group_id: res.group_id, exercises: res.exercises.map(summary) };
      }),
  );
  server.registerTool(
    'exercise_delete',
    { title: 'Delete an exercise (to the trash)', description: 'Moves the exercise to the trash; the teacher can restore it for 7 days. Exams that use it lose it.', inputSchema: { exercise_id: z.string() }, annotations: { destructiveHint: true } },
    ({ exercise_id }) =>
      answer(ctx, 'exercise_delete', async () => {
        await api.delete(`/exercises/${idPart(exercise_id)}`, trashHeaders({ group: newTrashGroup() }));
        return 'Moved to the trash.';
      }),
  );
}
