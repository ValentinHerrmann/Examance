/** Shared-library tools (`library:shared`): search what other teachers shared and copy it into the own library; a shared exercise is never used directly. */
import { z } from 'zod';
import type { ApiSchemas } from '#lib/api/schemas';
import { answer, has, idPart, READ_TOOL, type ToolContext } from './common';

export function registerLibraryTools(ctx: ToolContext): void {
  if (!has(ctx, 'library:shared')) return;
  const { server, api } = ctx;
  server.registerTool(
    'shared_search',
    {
      title: 'Search shared exercises',
      description: 'Exercises other teachers of this installation shared. Read-only: copy one with shared_copy before using it. network groups forks of one original (root_id; role head, fork or last_shared); forks without own changes are left out.',
      inputSchema: { search: z.string().optional(), subject: z.string().optional(), grade: z.string().optional(), topic_tag: z.string().optional(), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'shared_search', async () =>
        (await api.get<ApiSchemas['SharedExerciseResponse'][]>('/exercises/shared', args)).map((e) => ({ id: e.id, name: e.name, max_points: e.max_points, question_type: e.question_type, subject: e.subject, grade: e.grade, topic_tag: e.topic_tag, latex_body: e.latex_body, network: e.network ?? null })),
      ),
  );
  server.registerTool(
    'shared_copy',
    { title: 'Copy a shared exercise', description: 'Copies a shared exercise (with its variants) into the own library and returns the new ids.', inputSchema: { exercise_id: z.string() } },
    ({ exercise_id }) =>
      answer(ctx, 'shared_copy', async () => {
        const res = await api.post<ApiSchemas['CopyResponse']>(`/exercises/${idPart(exercise_id)}/copy`);
        return { group_id: res.group_id, exercises: res.exercises.map((e) => ({ id: e.id, name: e.name, variant_key: e.variant_key })) };
      }),
  );
}
