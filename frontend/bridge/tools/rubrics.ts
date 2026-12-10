/** Criterion-sheet tools (`rubrics:read`, `rubrics:write`; shared ones with `library:shared`, issue #387): the account's library of sheets for presentations and projects. Sheets hold no student data. */
import { z } from 'zod';
import type { RubricContent } from '#lib/db/schema';
import { validateRubric } from '#lib/gradebook/rubrics';
import { newTrashGroup, trashHeaders } from '#lib/trash/group';
import { answer, has, idPart, READ_TOOL, type ToolContext } from './common';

const teamMode = z.enum(['common', 'individual', 'commonDeviation']).optional().describe('Groups: common = one score for the whole group, individual = per student, commonDeviation (the default) = the group score, changeable per student.');
const row = z.object({
  id: z.string().min(1),
  kind: z.enum(['criterion', 'comment']).describe('A comment row holds free text per student and, with scored, a score.'),
  title: z.string().min(1).max(500),
  description: z.string().max(4000).optional(),
  levelTexts: z.array(z.string().max(1000)).optional().describe('Points mode: one text per level, in the order of levels.'),
  factor: z.number().optional().describe('Points mode: multiplies the level (default 1); negative factors deduct, e.g. -5 for lateness.'),
  weight: z.number().min(0).optional().describe('Grades mode: weight in the mean (default 1).'),
  scored: z.boolean().optional().describe('Comment rows only: the row carries a score.'),
  teamMode,
});
const contentSchema = z
  .object({
    mode: z.enum(['points', 'grades']).describe('points: a level per criterion, total = sum of level × factor, turned into a grade by the column\'s grading key; grades: a grade per criterion, weighted mean.'),
    levels: z.array(z.number()).optional().describe('Points mode: ascending levels, e.g. [0,1,2,3].'),
    intro: z.string().max(4000).optional(),
    grades: z
      .array(z.object({ id: z.string().min(1), title: z.string().min(1).max(500), sections: z.array(z.object({ id: z.string().min(1), title: z.string().max(500), teamMode: teamMode.describe('Overrides the mode of every row in the section.'), rows: z.array(row) })) }))
      .min(1)
      .describe('Each grade becomes its own gradebook column; most sheets have one.'),
  })
  .describe('The sheet. Ids are free short strings, unique within the sheet.');

/** Rejects a sheet the app would refuse, with the reason. */
function checked(content: unknown): RubricContent {
  const sheet = content as RubricContent;
  const problem = validateRubric(sheet);
  if (problem) throw new Error(`invalid sheet: ${problem}`);
  return sheet;
}

const brief = (s: any) => ({ id: s.id, name: s.name, mode: s.content?.mode, is_public: s.is_public, copied_from_id: s.copied_from_id, update_available: s.update_available, updated_at: s.updated_at });

export function registerRubricTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'rubrics:read')) {
    server.registerTool('rubrics_list', { title: 'List criterion sheets', description: "The teacher's criterion sheets (Bewertungsbögen) for presentations and projects.", inputSchema: {}, ...READ_TOOL }, () =>
      answer(ctx, 'rubrics_list', async () => (await api.get<any[]>('/criterion-sheets')).map(brief)),
    );
    server.registerTool('rubric_get', { title: 'Get a criterion sheet', description: 'One criterion sheet with its whole content.', inputSchema: { sheet_id: z.string() }, ...READ_TOOL }, ({ sheet_id }) =>
      answer(ctx, 'rubric_get', () => api.get(`/criterion-sheets/${idPart(sheet_id)}`)),
    );
  }
  if (has(ctx, 'rubrics:write')) {
    server.registerTool('rubric_create', { title: 'Create a criterion sheet', description: 'Adds a criterion sheet to the library. Grade columns made from it later keep their own copy.', inputSchema: { name: z.string().min(1).max(200), content: contentSchema } }, ({ name, content }) =>
      answer(ctx, 'rubric_create', async () => brief(await api.post('/criterion-sheets', { name, content: checked(content) }))),
    );
    server.registerTool(
      'rubric_update',
      { title: 'Update a criterion sheet', description: 'Changes name and/or the whole content of a sheet. Grades already given are not changed.', inputSchema: { sheet_id: z.string(), name: z.string().min(1).max(200).optional(), content: contentSchema.optional() } },
      ({ sheet_id, name, content }) =>
        answer(ctx, 'rubric_update', async () => brief(await api.patch(`/criterion-sheets/${idPart(sheet_id)}`, { ...(name ? { name } : {}), ...(content ? { content: checked(content) } : {}) }))),
    );
    server.registerTool('rubric_delete', { title: 'Delete a criterion sheet', description: 'Moves a sheet to the trash (restorable there).', inputSchema: { sheet_id: z.string() } }, ({ sheet_id }) =>
      answer(ctx, 'rubric_delete', async () => {
        await api.delete(`/criterion-sheets/${idPart(sheet_id)}`, trashHeaders({ group: newTrashGroup() }));
        return { deleted: sheet_id };
      }),
    );
  }
  if (has(ctx, 'library:shared')) {
    server.registerTool('rubrics_shared_search', { title: 'Shared criterion sheets', description: 'Criterion sheets other teachers of this installation shared. Read-only: copy one with rubric_copy.', inputSchema: {}, ...READ_TOOL }, () =>
      answer(ctx, 'rubrics_shared_search', async () => (await api.get<any[]>('/criterion-sheets/shared')).map((s) => ({ id: s.id, name: s.name, content: s.content, network: s.network ?? null }))),
    );
    server.registerTool('rubric_copy', { title: 'Copy a shared criterion sheet', description: 'Copies a shared sheet into the own library.', inputSchema: { sheet_id: z.string() } }, ({ sheet_id }) =>
      answer(ctx, 'rubric_copy', async () => brief(await api.post(`/criterion-sheets/${idPart(sheet_id)}/copy`))),
    );
    server.registerTool(
      'rubric_resync',
      { title: 'Update a copied criterion sheet', description: 'Takes the current version of the shared sheet a copy came from (update_available in rubrics_list). Refused when the copy was changed since, unless force; uses already in a course keep their own copy.', inputSchema: { sheet_id: z.string(), force: z.boolean().optional() } },
      ({ sheet_id, force }) => answer(ctx, 'rubric_resync', async () => brief(await api.post(`/criterion-sheets/${idPart(sheet_id)}/resync`, { force: force ?? false }))),
    );
  }
}
