/** Exercise tools (`exercises:read`, `exercises:write`): the own library through the app's endpoints and mappers; an edit always makes a new version, a delete goes to the trash. */
import { z } from 'zod';
import { mapApiToExerciseRecord, mapExerciseRecordToApi } from '#lib/exercise-library/exerciseMapping';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { answer, has, idPart, type ToolContext } from './common';

/** The fields an agent needs to pick an exercise; the full record comes from `exercise_get`. */
function summary(raw: any) {
  return {
    id: raw.id,
    name: raw.name,
    max_points: raw.max_points,
    question_type: raw.question_type,
    topic_tag: raw.topic_tag,
    grade: raw.grade,
    subject: raw.subject,
    version: raw.version,
    exercise_group_id: raw.exercise_group_id,
    variant_key: raw.variant_key,
  };
}

const content = {
  name: z.string().min(1).max(200).describe('Title shown in the library and printed as the exercise heading.'),
  latex_body: z.string().min(1).describe(String.raw`The exercise LaTeX without preamble (see the examance://guide/exercise-writing resource). The points follow from its \BE marks; there is no separate points field.`),
  topic_tag: z.string().max(200).optional(),
  grade: z.string().max(50).optional().describe('School year, e.g. "9".'),
  subject: z.string().max(100).optional(),
};

export function registerExerciseTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'exercises:read')) {
    server.registerTool(
      'exercises_list',
      {
        title: 'List exercises',
        description: "The teacher's own exercise library (current versions). Filter by text, subject, grade or topic.",
        inputSchema: { search: z.string().optional(), subject: z.string().optional(), grade: z.string().optional(), topic_tag: z.string().optional(), group_id: z.string().optional() },
        annotations: { readOnlyHint: true },
      },
      (args) => answer(ctx, async () => (await api.get<any[]>('/exercises', args)).map(summary)),
    );
    server.registerTool(
      'exercise_get',
      { title: 'Get an exercise', description: 'One exercise with its LaTeX and the names of its resource files.', inputSchema: { exercise_id: z.string() }, annotations: { readOnlyHint: true } },
      ({ exercise_id }) =>
        answer(ctx, async () => {
          const raw = await api.get<any>(`/exercises/${idPart(exercise_id)}`);
          const resources = await api.get<{ filename: string }[]>(`/exercises/${idPart(exercise_id)}/resources`);
          return { ...raw, resources: resources.map((r) => r.filename) };
        }),
    );
    server.registerTool(
      'exercise_usage',
      { title: 'Exercise usage', description: 'Which exams use an exercise.', inputSchema: { exercise_id: z.string() }, annotations: { readOnlyHint: true } },
      ({ exercise_id }) => answer(ctx, () => api.get(`/exercises/${idPart(exercise_id)}/usage`)),
    );
  }
  if (!has(ctx, 'exercises:write')) return;
  server.registerTool(
    'exercise_create',
    { title: 'Create an exercise', description: 'Adds a new exercise to the library. Compile it first with compile_exercise (latex_body).', inputSchema: content },
    (args) =>
      answer(ctx, async () => {
        // Through the app's mappers, so MC options and answers are read from the LaTeX exactly as in the editor.
        const record = mapApiToExerciseRecord({ ...args, id: crypto.randomUUID() });
        return summary(await api.post('/exercises', mapExerciseRecordToApi(record)));
      }),
  );
  server.registerTool(
    'exercise_update',
    {
      title: 'Update an exercise (new version)',
      description: "Saves changes as a new version of the exercise; the teacher's earlier version stays in its history. Only the given fields change.",
      inputSchema: { exercise_id: z.string(), ...Object.fromEntries(Object.entries(content).map(([k, v]) => [k, v.optional()])) },
    },
    ({ exercise_id, ...changes }) =>
      answer(ctx, async () => {
        const body = Object.fromEntries(Object.entries(changes).filter(([, v]) => v !== undefined));
        if (Object.keys(body).length === 0) throw new Error('Nothing to change.');
        return summary(await api.post(`/exercises/${idPart(exercise_id)}/new-version`, body));
      }),
  );
  server.registerTool(
    'exercise_delete',
    { title: 'Delete an exercise (to the trash)', description: 'Moves the exercise to the trash; the teacher can restore it for 7 days. Exams that use it lose it.', inputSchema: { exercise_id: z.string() }, annotations: { destructiveHint: true } },
    ({ exercise_id }) =>
      answer(ctx, async () => {
        await api.delete(`/exercises/${idPart(exercise_id)}`, trashHeaders({ group: newTrashGroup() }));
        return 'Moved to the trash.';
      }),
  );
}
