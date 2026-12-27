/** Criterion-sheet tools (`rubrics:read`, `rubrics:write`; shared ones with `library:shared`, issues #387, #440): the account's library of sheets for presentations and projects. Sheets hold no student data. */
import { z } from 'zod';
import type { ApiSchemas } from '#lib/api/schemas';
import type { RubricContent } from '#lib/db/schema';
import { applyRubricOps, type RubricOp } from '#lib/gradebook/rubricEdit';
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
  weight: z.number().positive().optional().describe('Grades mode: weight in the mean (default 1).'),
  scored: z.boolean().optional().describe('Comment rows only: the row carries a score.'),
  teamMode,
  maxLevel: z.number().optional().describe('Points mode: the level that counts as full marks; higher levels are bonus. Default: the highest level with a text.'),
});
const contentSchema = z
  .object({
    mode: z.enum(['points', 'grades']).describe('points: a level per criterion, total = sum of level × factor, turned into a grade by the column\'s grading key; grades: a grade per criterion, weighted mean.'),
    levels: z.array(z.number()).optional().describe('Points mode: ascending levels, e.g. [0,1,2,3].'),
    intro: z.string().max(4000).optional().describe('Shown on top of the printed sheet. All sheet texts take Markdown: "# " and "## " headings, **bold**, *italic*, line breaks, "- " and "1. " lists.'),
    showTeamModes: z.boolean().optional().describe('false: printed sheets do not tag criteria as group/individual (default true).'),
    grades: z
      .array(z.object({ id: z.string().min(1), title: z.string().min(1).max(500), sections: z.array(z.object({ id: z.string().min(1), title: z.string().max(500), teamMode: teamMode.describe('Overrides the mode of every row in the section.'), rows: z.array(row) })) }))
      .min(1)
      .describe('Each grade becomes its own gradebook column; most sheets have one.'),
  })
  .describe('The sheet. Ids are free short strings, unique within the sheet.');

const rowFields = row.omit({ id: true });
const rowPatch = z
  .object({
    kind: z.enum(['criterion', 'comment']).optional(),
    title: z.string().min(1).max(500).optional(),
    description: z.string().max(4000).nullable().optional(),
    levelTexts: z.array(z.string().max(1000)).nullable().optional(),
    factor: z.number().nullable().optional(),
    weight: z.number().positive().nullable().optional(),
    scored: z.boolean().nullable().optional(),
    teamMode: z.enum(['common', 'individual', 'commonDeviation']).nullable().optional(),
    maxLevel: z.number().nullable().optional(),
  })
  .describe('Only the fields to change; null removes an optional field (factor/weight back to 1, team mode and maxLevel back to the default).');
/** Piecewise edits (`rubricEdit.ts`); ids of new parts are generated unless given. */
const editOp = z.discriminatedUnion('op', [
  z.object({ op: z.literal('setMode'), mode: z.enum(['points', 'grades']).describe('Switching to points keeps the levels or sets 0–3.') }),
  z.object({ op: z.literal('setLevels'), levels: z.array(z.number()).min(1).describe('Points mode: ascending.') }),
  z.object({ op: z.literal('setIntro'), intro: z.string().max(4000).describe('"" removes it.') }),
  z.object({ op: z.literal('setShowTeamModes'), show: z.boolean().describe('Whether printed sheets tag criteria as group/individual.') }),
  z.object({ op: z.literal('addGrade'), title: z.string().min(1).max(500), id: z.string().min(1).optional(), index: z.number().int().min(0).optional() }).describe('A new gradebook column; add sections and rows to it in the same call.'),
  z.object({ op: z.literal('updateGrade'), gradeId: z.string(), title: z.string().min(1).max(500) }),
  z.object({ op: z.literal('removeGrade'), gradeId: z.string() }),
  z.object({ op: z.literal('addSection'), gradeId: z.string(), title: z.string().max(500), id: z.string().min(1).optional(), teamMode, index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal('updateSection'), sectionId: z.string(), title: z.string().max(500).optional(), teamMode: z.enum(['common', 'individual', 'commonDeviation']).nullable().optional().describe('null: the rows decide again.') }),
  z.object({ op: z.literal('removeSection'), sectionId: z.string() }),
  z.object({ op: z.literal('addRow'), sectionId: z.string(), row: rowFields.extend({ id: z.string().min(1).optional() }), index: z.number().int().min(0).optional() }),
  z.object({ op: z.literal('updateRow'), rowId: z.string(), fields: rowPatch }),
  z.object({ op: z.literal('removeRow'), rowId: z.string() }),
  z.object({ op: z.literal('move'), id: z.string().describe('A grade, section or row.'), index: z.number().int().min(0).describe('Position in the target list, 0 = first.'), toParentId: z.string().optional().describe('A section into another grade (grade id), a row into another section (section id).') }),
]);

/** Rejects a sheet the app would refuse, with the reason. */
function checked(content: unknown): RubricContent {
  const sheet = content as RubricContent;
  const problem = validateRubric(sheet);
  if (problem) throw new Error(`invalid sheet: ${problem}`);
  return sheet;
}

const brief = (s: ApiSchemas['CriterionSheetResponse']) => ({ id: s.id, name: s.name, mode: s.content?.mode, is_public: s.is_public, copied_from_id: s.copied_from_id, update_available: s.update_available, updated_at: s.updated_at });

export function registerRubricTools(ctx: ToolContext): void {
  const { server, api } = ctx;
  if (has(ctx, 'rubrics:read')) {
    server.registerTool('rubrics_list', { title: 'List criterion sheets', description: "The teacher's criterion sheets (Bewertungsraster) for presentations and projects.", inputSchema: {}, ...READ_TOOL }, () =>
      answer(ctx, 'rubrics_list', async () => (await api.get<ApiSchemas['CriterionSheetResponse'][]>('/criterion-sheets')).map(brief)),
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
      {
        title: 'Update a criterion sheet',
        description: 'Changes name and/or the whole content of a sheet. Grades already given are not changed. A new content needs updated_at from rubric_get: a sheet changed since is refused instead of overwritten (read it again and retry).',
        inputSchema: { sheet_id: z.string(), name: z.string().min(1).max(200).optional(), content: contentSchema.optional(), updated_at: z.string().optional().describe('updated_at of the sheet as read with rubric_get; required with content.') },
      },
      ({ sheet_id, name, content, updated_at }) =>
        answer(ctx, 'rubric_update', async () => {
          // A whole content replaces the stored one: only on top of the version the agent read (#465).
          if (content && !updated_at) throw new Error('updated_at from rubric_get is required to replace the content');
          return brief(await api.patch(`/criterion-sheets/${idPart(sheet_id)}`, { ...(name ? { name } : {}), ...(content ? { content: checked(content) } : {}), ...(updated_at ? { expected_updated_at: updated_at } : {}) }));
        }),
    );
    server.registerTool(
      'rubric_edit',
      {
        title: 'Edit parts of a criterion sheet',
        description: 'Applies edits in order (mode, levels, intro, add/change/remove/move grades, sections and rows) without resending the whole sheet; nothing is saved when one fails or the result is invalid. Ids from rubric_get. Grades already given are not changed.',
        inputSchema: { sheet_id: z.string(), name: z.string().min(1).max(200).optional(), ops: z.array(editOp).max(50) },
      },
      ({ sheet_id, name, ops }) =>
        answer(ctx, 'rubric_edit', async () => {
          const sheet = await api.get<{ content: RubricContent; updated_at: string }>(`/criterion-sheets/${idPart(sheet_id)}`);
          const content = ops.length ? checked(applyRubricOps(sheet.content, ops as RubricOp[])) : undefined;
          if (!content && !name) throw new Error('nothing to change');
          const saved = await api.patch<ApiSchemas['CriterionSheetResponse']>(`/criterion-sheets/${idPart(sheet_id)}`, { ...(name ? { name } : {}), ...(content ? { content } : {}), expected_updated_at: sheet.updated_at });
          return { ...brief(saved), content: saved.content };
        }),
    );
    server.registerTool('rubric_duplicate', { title: 'Duplicate a criterion sheet', description: 'Copies an own sheet into a new one, e.g. to make a variant.', inputSchema: { sheet_id: z.string(), name: z.string().min(1).max(200).optional().describe('Default: "<name> (copy)".') } }, ({ sheet_id, name }) =>
      answer(ctx, 'rubric_duplicate', async () => {
        const sheet = await api.get<{ name: string; content: RubricContent }>(`/criterion-sheets/${idPart(sheet_id)}`);
        return brief(await api.post('/criterion-sheets', { name: name ?? `${sheet.name} (copy)`.slice(0, 200), content: sheet.content }));
      }),
    );
    server.registerTool('rubric_delete', { title: 'Delete a criterion sheet', description: 'Moves a sheet to the trash (restorable there).', inputSchema: { sheet_id: z.string() }, annotations: { destructiveHint: true } }, ({ sheet_id }) =>
      answer(ctx, 'rubric_delete', async () => {
        await api.delete(`/criterion-sheets/${idPart(sheet_id)}`, trashHeaders({ group: newTrashGroup() }));
        return { deleted: sheet_id };
      }),
    );
  }
  if (has(ctx, 'library:shared')) {
    server.registerTool('rubrics_shared_search', { title: 'Shared criterion sheets', description: 'Criterion sheets other teachers of this installation shared. Read-only: copy one with rubric_copy.', inputSchema: {}, ...READ_TOOL }, () =>
      answer(ctx, 'rubrics_shared_search', async () => (await api.get<ApiSchemas['SharedCriterionSheet'][]>('/criterion-sheets/shared')).map((s) => ({ id: s.id, name: s.name, content: s.content, network: s.network ?? null }))),
    );
    server.registerTool('rubric_copy', { title: 'Copy a shared criterion sheet', description: 'Copies a shared sheet into the own library.', inputSchema: { sheet_id: z.string() } }, ({ sheet_id }) =>
      answer(ctx, 'rubric_copy', async () => brief(await api.post(`/criterion-sheets/${idPart(sheet_id)}/copy`))),
    );
    server.registerTool(
      'rubric_resync_preview',
      { title: 'Preview a criterion sheet update', description: 'The current version of the shared sheet an own copy came from (update_available in rubrics_list): source_content to compare with the copy, locally_modified when the copy was changed since its last update. Pass the returned source_fingerprint to rubric_resync.', inputSchema: { sheet_id: z.string() }, ...READ_TOOL },
      ({ sheet_id }) => answer(ctx, 'rubric_resync_preview', () => api.get(`/criterion-sheets/${idPart(sheet_id)}/resync-preview`)),
    );
    server.registerTool(
      'rubric_resync',
      { title: 'Update a copied criterion sheet', description: 'Takes the version of the shared sheet a copy came from that rubric_resync_preview showed (source_fingerprint). Refused when the original changed since the preview, or when the copy was changed since its last update unless force; uses already in a course keep their own copy.', inputSchema: { sheet_id: z.string(), source_fingerprint: z.string(), force: z.boolean().optional() }, annotations: { destructiveHint: true } },
      ({ sheet_id, source_fingerprint, force }) => answer(ctx, 'rubric_resync', async () => brief(await api.post(`/criterion-sheets/${idPart(sheet_id)}/resync`, { force: force ?? false, source_fingerprint }))),
    );
  }
}
