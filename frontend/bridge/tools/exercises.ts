/** Exercise tools (`exercises:read`, `exercises:write`): the own library through the app's endpoints and mappers; an edit always makes a new version, a delete goes to the trash. MC questions get their answer key from the LaTeX exactly as in the editor (issue #378). */
import { z } from 'zod';
import type { ApiSchemas, ExerciseApi } from '#lib/api/schemas';
import { mapApiToExerciseRecord, mapExerciseRecordToApi } from '#lib/exercise-library/exerciseMapping';
import { draftPenalty, MC_DEFAULT_PENALTY, mcAnswerKey, mcBodyError, withoutMetaTags } from '#lib/exercise-library/exerciseDraft';
import { isMcQuestion } from '#lib/grading/mcScore';
import { mapComments, MC_MAX_OPTIONS, parseMcOptions, printedMcOptions } from '#lib/latex/mcOptions';
import { loadLocale, translateIn } from '#lib/i18n';
import { variantPoints } from '#lib/latex/scoreParser';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { answer, changesOf, has, idPart, READ_TOOL, type ToolContext } from './common';

// Agent-facing errors are English whatever the machine's language; checkBody below translates synchronously.
await loadLocale('en');

/** The fields an agent needs to pick an exercise; the full record comes from `exercise_get`. */
function summary(raw: ExerciseApi) {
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

type QuestionType = 'free_text' | 'mc';

/** The editor's two kinds; a legacy single-choice or true/false row stays a choice question with the same key format. */
const kindOf = (questionType: string | undefined): QuestionType => (isMcQuestion({ questionType }) ? 'mc' : 'free_text');

const MC_SYNTAX = String.raw`Options go into one \LoesungMulti{…} block: \multi{wrong option}, \Lmulti{correct option}.`;

/** How many \LoesungMulti blocks the body has outside comments. */
function blockCount(latex: string): number {
  return mapComments(latex, (comment) => ' '.repeat(comment.length)).match(/\\LoesungMulti(?![A-Za-z])/g)?.length ?? 0;
}

/** Refuses a body the app would refuse for *kind*; returns warnings about a body it would save but probably not as meant. */
function checkBody(kind: QuestionType, latex: string): string[] {
  const parsed = parseMcOptions(withoutMetaTags(latex));
  if (kind === 'free_text') {
    return parsed.options.length > 0 ? [String.raw`The body has \LoesungMulti options but is saved as a free-text exercise, so the app does not read its ticks from scans. Use question_type "mc" for a multiple-choice question.`] : [];
  }
  if (parsed.malformed) throw new Error(String.raw`The \LoesungMulti{ block is never closed.`);
  const problem = mcBodyError(latex);
  if (problem) throw new Error(`${translateIn('en', problem)} ${MC_SYNTAX}`);
  // The key is read from the block, but the scan reader numbers every option of the body: both must be the same options.
  if (blockCount(latex) > 1 || printedMcOptions(latex).length !== parsed.options.length) throw new Error(`A multiple-choice question has exactly one block and no options outside it. ${MC_SYNTAX}`);
  if (parsed.options.length > MC_MAX_OPTIONS) throw new Error(`A multiple-choice question has at most ${MC_MAX_OPTIONS} options.`);
  return [];
}

/** The create body as the editor saves it: the app's mapper for the fields, the editor's answer key from the LaTeX. */
function createBody(fields: { name?: string; latex_body: string; topic_tag?: string; grade?: string; subject?: string }, kind: QuestionType, penalty: number) {
  const body = mapExerciseRecordToApi(mapApiToExerciseRecord({ ...fields, id: crypto.randomUUID(), question_type: kind, penalty }));
  return { ...body, correct_answers: mcAnswerKey({ questionType: kind, latexBody: fields.latex_body }) };
}

function sameKey(a: { options?: unknown; correct?: unknown } | null | undefined, b: { options?: unknown; correct?: unknown } | null | undefined): boolean {
  return JSON.stringify([a?.options, a?.correct]) === JSON.stringify([b?.options, b?.correct]);
}

/** A saved exercise for the agent: the summary plus, for an MC question, its answer key and deduction, and the warnings. */
function written(raw: ExerciseApi, warnings: string[]) {
  const mc = isMcQuestion({ questionType: raw.question_type });
  const correct = mc ? ((raw.correct_answers as { correct?: unknown[] } | null | undefined)?.correct?.length ?? 0) : 0;
  // Each correct option is one point; a stray \BE raises the maximum the ticks can never reach.
  if (raw.question_type === 'mc' && raw.max_points !== correct) warnings.push(String.raw`The question is worth ${raw.max_points} points but has ${correct} correct option(s): a multiple-choice question gets one point per correct option, so remove other point marks such as \BE.`);
  return { ...summary(raw), penalty: mc ? raw.penalty : undefined, answer_key: mc ? raw.correct_answers : undefined, warnings: warnings.length ? warnings : undefined };
}

const content = {
  name: z.string().min(1).max(200).describe('Title shown in the library and printed as the exercise heading.'),
  latex_body: z.string().min(1).describe(String.raw`The exercise LaTeX without preamble (see the examance://guide/exercise-writing resource). The points follow from its \BE marks (multiple choice: one per \Lmulti); there is no separate points field.`),
  topic_tag: z.string().max(200).optional(),
  grade: z.string().max(50).optional().describe('School year, e.g. "9".'),
  subject: z.string().max(100).optional(),
};

const mcFields = {
  question_type: z
    .enum(['free_text', 'mc'])
    .optional()
    .describe(String.raw`"mc" for a multiple-choice question: the body is the question, then one \LoesungMulti[columns]{ \multi{wrong} \Lmulti{correct} … } block and no other solution or point commands; the app reads the ticks from scans and scores them. Default on create: "free_text".`),
  penalty: z.number().min(0).max(10).optional().describe(`Multiple choice only: points deducted per wrong cross (0 = no negative marking; a question never drops below 0). Default for a new MC question: ${MC_DEFAULT_PENALTY}, as in the app.`),
};

const filters = { search: z.string().optional(), subject: z.string().optional(), grade: z.string().optional(), topic_tag: z.string().optional() };

async function getFull(ctx: ToolContext, id: string) {
  const [raw, resources] = await Promise.all([ctx.api.get<ExerciseApi>(`/exercises/${idPart(id)}`), ctx.api.get<{ filename: string }[]>(`/exercises/${idPart(id)}/resources`)]);
  return { ...raw, resources: resources.map((r) => r.filename) };
}

/** One group: its variants (current versions, with LaTeX and points) and, on request, the older versions. */
async function groupView(ctx: ToolContext, groupId: string, history: boolean) {
  const rows = await ctx.api.get<ExerciseApi[]>('/exercises', { group_id: idPart(groupId), current_only: !history });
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
        description: "The teacher's own exercise library (current versions, one row per variant; rows with the same exercise_group_id are variants of one exercise). Filter by text, subject, grade, topic or kind; archived groups only with include_archived.",
        inputSchema: { ...filters, group_id: z.string().optional(), question_type: z.enum(['free_text', 'mc']).optional().describe('Only free-text exercises or only multiple-choice questions.'), include_archived: z.boolean().optional() },
        ...READ_TOOL,
      },
      ({ include_archived, group_id, question_type, ...args }) =>
        answer(ctx, 'exercises_list', async () => {
          const rows = await api.get<ExerciseApi[]>('/exercises', { ...args, group_id: group_id ? idPart(group_id) : undefined });
          return rows.filter((r) => (include_archived || !r.group_archived_at) && (!question_type || kindOf(r.question_type) === question_type)).map(summary);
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
          let id: string | null | undefined = group_id;
          if (!id && exercise_id) id = (await api.get<ExerciseApi>(`/exercises/${idPart(exercise_id)}`)).exercise_group_id;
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
    {
      title: 'Create an exercise',
      description: 'Adds a new exercise (a new group) to the library: a free-text exercise or, with question_type "mc", one multiple-choice question. Compile it first with compile_exercise (latex_body). For another variant of an existing exercise use exercise_create_variant.',
      inputSchema: { ...content, ...mcFields },
    },
    ({ question_type, penalty, ...fields }) =>
      answer(ctx, 'exercise_create', async () => {
        const kind = question_type ?? 'free_text';
        if (kind !== 'mc' && penalty !== undefined) throw new Error('penalty applies only to multiple-choice questions (question_type "mc").');
        const warnings = checkBody(kind, fields.latex_body);
        return written(await api.post('/exercises', createBody(fields, kind, kind === 'mc' ? (penalty ?? draftPenalty(null)) : 0)), warnings);
      }),
  );
  // Both read the exercise first (its kind and answer key); tokens made before write needed read lack them.
  if (has(ctx, 'exercises:read')) {
    server.registerTool(
      'exercise_create_variant',
      {
        title: 'Add a variant to an exercise',
        description: 'Adds a parallel variant (e.g. "B", other numbers or context) to the group of an existing exercise; name and details are the group\'s. Variants with equal points let exam_add_version swap them in. Compile the LaTeX first.',
        inputSchema: { exercise_id: z.string().describe('Any current variant of the group.'), variant_key: z.string().min(1).max(100).describe('Label of the new variant, e.g. "B".'), latex_body: content.latex_body },
      },
      ({ exercise_id, variant_key, latex_body }) =>
        answer(ctx, 'exercise_create_variant', async () => {
          // A variant keeps the group's kind: an MC question gets MC variants, so exam_add_version can swap them in.
          const base = await api.get<ExerciseApi>(`/exercises/${idPart(exercise_id)}`);
          const kind = kindOf(base.question_type);
          const warnings = checkBody(kind, latex_body);
          const created = await api.post<ExerciseApi>(`/exercises/${idPart(exercise_id)}/new-variant`, { latex_body, variant_key });
          // The server copies the base variant's answer key; the new LaTeX has its own.
          const key = mcAnswerKey({ questionType: kind, latexBody: latex_body });
          if (key && !sameKey(key, created.correct_answers)) return written(await api.patch(`/exercises/${idPart(created.id)}`, { correct_answers: key }), warnings);
          return written(created, warnings);
        }),
    );
    server.registerTool(
      'exercise_update',
      {
        title: 'Update an exercise (new version)',
        description: "Saves changes as a new version of the exercise; the teacher's earlier version stays in its history. Only the given fields change; an MC question's answer key follows its LaTeX. question_type turns a free-text exercise into a multiple-choice question or back. For name, topic, grade or subject of all variants at once use exercise_group_update.",
        inputSchema: { exercise_id: z.string(), name: content.name.optional(), latex_body: content.latex_body.optional(), topic_tag: content.topic_tag, grade: content.grade, subject: content.subject, ...mcFields },
      },
      ({ exercise_id, question_type, penalty, ...changes }) =>
        answer(ctx, 'exercise_update', async () => {
          const body = changesOf({ ...changes, question_type, penalty });
          const warnings: string[] = [];
          if (changes.latex_body !== undefined || question_type !== undefined || penalty !== undefined) {
            const old = await api.get<ExerciseApi>(`/exercises/${idPart(exercise_id)}`);
            const kind = question_type ?? kindOf(old.question_type);
            const latex: string | null | undefined = changes.latex_body ?? old.latex_body;
            if (kind !== 'mc' && penalty !== undefined) throw new Error('penalty applies only to multiple-choice questions (question_type "mc").');
            if (!latex) throw new Error('The code of this exercise was withheld, so its LaTeX cannot be checked; edit it in the app.');
            warnings.push(...checkBody(kind, latex));
            // As the editor's "Save as new version": the kind and the key read from the LaTeX; a legacy choice question keeps its own kind.
            body.question_type = question_type ?? old.question_type ?? 'free_text';
            body.correct_answers = mcAnswerKey({ questionType: kind, latexBody: latex });
            if (kind === 'mc') body.penalty = penalty ?? draftPenalty(mapApiToExerciseRecord(old));
          }
          return written(await api.post(`/exercises/${idPart(exercise_id)}/new-version`, body), warnings);
        }),
    );
  }
  server.registerTool(
    'exercise_group_update',
    {
      title: 'Update an exercise group',
      description: 'Changes name, topic, grade or subject of every variant of a group at once (an empty string clears topic, grade or subject; omit a field to keep it), or marks the group as favourite or archived (archived groups are hidden in the library, not deleted).',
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
        const res = await api.post<ApiSchemas['CopyResponse']>(`/exercises/${idPart(exercise_id)}/duplicate`);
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
