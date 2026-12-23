/** Shared-exam tools (`library:shared`, issue #251): browse and read exams other teachers shared, copy one as an own fork, update an own fork from its original, and list and read exam proposals. Sharing, unsharing, proposing and deciding stay the teacher's consent, so there is no tool for them. */
import { z } from 'zod';
import type { ApiSchemas, ExamApi } from '#lib/api/schemas';
import { NEW_EXAM } from '#lib/exam/examMapping';
import { defaultRetentionUntil } from '#lib/exam/retention';
import { answer, has, idPart, READ_TOOL, type ToolContext } from './common';

const CONTENT_FIELDS = ['title', 'testart', 'fach', 'grade', 'klasse', 'course', 'datum', 'duration_minutes', 'topic', 'nr', 'lehrernachname'] as const;
type SharedExam = ApiSchemas['SharedExamDetail'];
const header = (e: Pick<SharedExam, (typeof CONTENT_FIELDS)[number]>) => Object.fromEntries(CONTENT_FIELDS.map((f) => [f, e[f]]));

/** A shared exam's items per version in print order, with each exercise's code. */
function sharedView(e: SharedExam) {
  const groups = new Map((e.mc_groups ?? []).map((g) => [g.id, g]));
  return {
    id: e.id,
    ...header(e),
    versions: (e.versions ?? []).map((v) => ({
      id: v.id,
      label: v.label,
      kind: v.kind,
      exercises: (e.exercises ?? [])
        .filter((x) => x.version_id === v.id)
        .sort((a, b) => a.order_index - b.order_index || (a.sub_index ?? 0) - (b.sub_index ?? 0))
        .map((x) => ({ id: x.id, name: x.name, max_points: x.max_points, question_type: x.question_type, mc_group: x.mc_group_id ? groups.get(x.mc_group_id)?.title : undefined, latex_body: x.latex_body })),
    })),
  };
}

/** A proposal's own fields for the agent: never the other teacher's address. */
const proposalHead = (p: ApiSchemas['ExamContributionSummary']) => ({
  id: p.id,
  direction: p.direction,
  exam_title: p.exam_title,
  own_exam_id: p.own_exam_id,
  message: p.message,
  status: p.status,
  decision_note: p.decision_note,
  created_at: p.created_at,
  decided_at: p.decided_at,
  header_proposed: p.header_proposed,
  part_count: p.part_count,
  stale: p.stale,
  target_gone: p.target_gone,
  result_exam_id: p.result_exam_id,
});

export function registerExamSharingTools(ctx: ToolContext): void {
  if (!has(ctx, 'library:shared')) return;
  const { server, api } = ctx;
  server.registerTool(
    'shared_exams_search',
    {
      title: 'Search shared exams',
      description: 'Exams other teachers of this installation shared. Read-only: read one with shared_exam_get, copy it with shared_exam_copy. network groups forks of one original (root_id; role head, fork or last_shared); forks without own changes are left out.',
      inputSchema: { search: z.string().max(200).optional(), limit: z.number().int().min(1).max(200).optional(), offset: z.number().int().min(0).optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'shared_exams_search', async () =>
        (await api.get<ApiSchemas['SharedExamSummary'][]>('/exams/shared', args)).map((e) => ({ id: e.id, ...header(e), exercise_count: e.exercise_count, total_points: e.total_points, versions: e.version_labels, network: e.network ?? null })),
      ),
  );
  server.registerTool(
    'shared_exam_get',
    { title: 'Read a shared exam', description: 'One shared exam with its header and, per version, its exercises in print order with their LaTeX.', inputSchema: { exam_id: z.string() }, ...READ_TOOL },
    ({ exam_id }) => answer(ctx, 'shared_exam_get', async () => sharedView(await api.get(`/exams/shared/${idPart(exam_id)}`))),
  );
  server.registerTool(
    'shared_exam_copy',
    { title: 'Copy a shared exam', description: 'Copies a shared exam into the own exams as a fork (all versions, MC blocks, order, layout and logo; its exercises become own copies in the library). Results are never copied.', inputSchema: { exam_id: z.string() } },
    ({ exam_id }) =>
      answer(ctx, 'shared_exam_copy', async () => {
        const e = await api.post<ExamApi>(`/exams/shared/${idPart(exam_id)}/copy`, { retention_until: defaultRetentionUntil(Date.now(), ctx.retentionWindow), ...NEW_EXAM });
        return { id: e.id, title: e.title, copied_from_exam_id: e.copied_from_exam_id };
      }),
  );
  server.registerTool(
    'exam_sync_status',
    { title: 'Updates of copied exams', description: 'For each own exam copied from a shared one: whether its original changed (update_available), is unchanged, or is no longer shared; locally_modified when the copy was edited since its last update.', inputSchema: {}, ...READ_TOOL },
    () => answer(ctx, 'exam_sync_status', () => api.get('/exams/sync-status')),
  );
  server.registerTool(
    'exam_resync_preview',
    { title: 'Preview an exam update', description: "How an own copied exam differs from its original: changed_fields (header and layout fields, logo), structure_changed (order, versions, MC blocks, page breaks) and per exercise new, changed, unchanged or removed (graded ones are kept; droppable: the original removed it). Pass the returned source fingerprint to exam_resync.", inputSchema: { exam_id: z.string() }, ...READ_TOOL },
    ({ exam_id }) =>
      answer(ctx, 'exam_resync_preview', async () => {
        const p = await api.get<ApiSchemas['ExamResyncPreview']>(`/exams/${idPart(exam_id)}/resync-preview`);
        return { state: p.state, locally_modified: p.locally_modified, changed_fields: p.changed_fields, structure_changed: p.structure_changed, source_fingerprint: p.source?.fingerprint, exercises: p.exercises };
      }),
  );
  server.registerTool(
    'exam_resync',
    {
      title: 'Update a copied exam',
      description: "Takes the original into an own copied exam: with header (default) every changed header and layout field and the structure (versions, MC blocks, order, page breaks), plus the chosen exercises (take_exercise_ids: source_exercise_id of new or changed items from exam_resync_preview) and removals (drop_exercise_ids: own_exercise_id of droppable items). The copy's own added exercises always stay; exercises with scores always keep their row; results are never touched. Refused when the original changed since the preview, or when the copy was edited since its last update, unless force.",
      inputSchema: {
        exam_id: z.string(),
        source_fingerprint: z.string().length(64),
        take_exercise_ids: z.array(z.string()).max(500).optional(),
        keep_exercise_ids: z.array(z.string()).max(2000).optional().describe('Own exercise ids (own_exercise_id) whose rows must stay as they are.'),
        drop_exercise_ids: z.array(z.string()).max(500).optional().describe('Own exercise ids (own_exercise_id) of droppable items to remove too.'),
        header: z.boolean().optional().describe('Take over every changed header and layout field and the structure (default true).'),
        force: z.boolean().optional(),
      },
      annotations: { destructiveHint: true },
    },
    (args) =>
      answer(ctx, 'exam_resync', async () => {
        // Hybrid results live only in the browser: only the app can tell which exercises are graded and must stay.
        if (ctx.storageMode === 'hybrid') throw new Error('Results are stored only in your browser (hybrid mode), so this connector cannot tell which exercises are graded. Run "Update…" on the exam in the app instead.');
        const header = args.header ?? true;
        // The fields to take are those the original changed; the preview names them.
        const fields = header ? ((await api.get<ApiSchemas['ExamResyncPreview']>(`/exams/${idPart(args.exam_id)}/resync-preview`)).changed_fields ?? []) : [];
        const e = await api.post<ExamApi>(`/exams/${idPart(args.exam_id)}/resync`, {
          source_fingerprint: args.source_fingerprint,
          take_exercise_ids: args.take_exercise_ids ?? [],
          keep_exercise_ids: args.keep_exercise_ids ?? [],
          drop_exercise_ids: args.drop_exercise_ids ?? [],
          fields,
          structure: header,
          force: args.force ?? false,
        });
        return { id: e.id, title: e.title, updated: true };
      }),
  );
  server.registerTool(
    'list_exam_proposals',
    {
      title: 'List exam proposals',
      description: "Proposals for own shared exams (incoming, default) or sent from own copied exams (outgoing): status, message, header_proposed (header or layout fields, logo or structure), part_count (exercises), stale and target_gone (author only). Read-only: read one with read_exam_proposal; proposing and deciding stay the teacher's in the app.",
      inputSchema: { direction: z.enum(['incoming', 'outgoing']).optional() },
      ...READ_TOOL,
    },
    ({ direction }) => answer(ctx, 'list_exam_proposals', async () => (await api.get<ApiSchemas['ExamContributionSummary'][]>('/exam-contributions', { direction: direction ?? 'incoming' })).map(proposalHead)),
  );
  server.registerTool(
    'read_exam_proposal',
    {
      title: 'Read an exam proposal',
      description: 'One exam proposal: the proposed fields and their values (header), whether it proposes the structure, the removals (removed) and per exercise part its kind (version: changes an exercise of the original; group: adds one), name, proposed LaTeX and, for the author, the current LaTeX it changes.',
      inputSchema: { proposal_id: z.string() },
      ...READ_TOOL,
    },
    ({ proposal_id }) =>
      answer(ctx, 'read_exam_proposal', async () => {
        const raw = await api.get<ApiSchemas['ExamContributionDetail']>(`/exam-contributions/${idPart(proposal_id)}`);
        // The structure itself is opaque (keyed by internal ids) and left out.
        return {
          ...proposalHead(raw),
          fields: raw.fields,
          header: raw.header,
          logo_mode: raw.logo_mode,
          proposes_structure: raw.proposes_structure,
          removed: raw.removed,
          parts: (raw.parts ?? []).map((p) => ({ id: p.id, kind: p.kind, exercise_name: p.exercise_name, latex_body: p.latex_body, current_latex: p.base?.latex_body ?? null, stale: p.stale, target_gone: p.target_gone, files: p.files })),
        };
      }),
  );
}
