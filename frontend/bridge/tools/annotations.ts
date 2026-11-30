/** `annotations:write`: the agent marks a scan like the teacher (stamps, pen, line). Its marks stay orange and unconfirmed until the teacher confirms the exercise; it never changes teacher marks or confirmed AI marks, and every write comes with the unconfirmed score row its stamps add up to. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recalculateAutoScores } from '#lib/grading/autoScore';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { isMcQuestion } from '#lib/grading/mcScore';
import { exerciseParts, hasPartValues } from '#lib/grading/partScores';
import type { ExerciseRecord, ExerciseScoreRecord } from '#lib/db/schema';
import { TEXT_MARK_MAX } from '#lib/grading/strokeGeometry';
import { layoutAreas, LINE_TOOLS, marksToStrokes, replaceAgentMarks, STAMP_TOOLS, strokesToMarks, TEXT_SIZE, type Mark } from '../marks';
import { loadScores } from '../results';
import { loadTarget, pinnedLayout, readScan, writeLayer } from '../scanAccess';
import { answer, READ_TOOL } from './common';
import { blockedBy, writeAgentRows } from './scores';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

/** Stamp meanings for the agent, with the points the app counts for them (`autoScore.ts`). */
const STAMP_HELP = 'Stamps: check_full +1, check_half +0.5, check_quarter +0.25 points; minus_full -1, minus_half -0.5, minus_quarter -0.25; wrong ("f", an error), missing (something is missing), wf (follow-up error), ff (consequential error) count nothing.';

const fraction = z.number().min(0).max(1);
const point = z.object({ x: fraction, y: fraction });
const page = z.number().int().min(1);
// One line of plain text: no line breaks, tabs or other control characters.
const markText = z
  .string()
  .min(1, 'text must not be empty')
  .max(TEXT_MARK_MAX, `text has at most ${TEXT_MARK_MAX} characters`)
  .refine((v) => !/\p{Cc}/u.test(v), 'text is one line of plain text, without control characters')
  .refine((v) => v.trim().length > 0, 'text must not be blank');
const mark = z.union([
  z.object({ tool: z.enum(STAMP_TOOLS), page, x: fraction, y: fraction }),
  z.object({
    tool: z.literal('text'),
    page,
    x: fraction,
    y: fraction,
    text: markText,
    size: z.number().min(TEXT_SIZE.min, `size is at least ${TEXT_SIZE.min}`).max(TEXT_SIZE.max, `size is at most ${TEXT_SIZE.max}`).optional(),
  }),
  z.object({ tool: z.enum(LINE_TOOLS), page, points: z.array(point).min(2).max(400) }),
]);

/** The score row the exercise's marks add up to: stamps give the points like the teacher's; without stamps the row keeps its points. */
export function rowFromMarks(ex: ExerciseRecord, layer: readonly VectorStroke[], existing: ExerciseScoreRecord | undefined, submissionId: string, meta: { note: string; sure: boolean }): ExerciseScoreRecord {
  const own = layer.filter((s) => s.exerciseId === ex.id);
  const auto = recalculateAutoScores([ex], own, {}, {}, {});
  const parts = auto.partInputs[ex.id];
  const stamped = auto.scoreInputs[ex.id] != null || hasPartValues(parts);
  return {
    id: existing?.id ?? randomUUID(),
    submissionId,
    exerciseId: ex.id,
    ...(stamped
      ? { score: auto.scoreInputs[ex.id] ?? undefined, partScores: hasPartValues(parts) ? parts : undefined }
      : { score: existing?.score, partScores: existing?.partScores }),
    omrMeta: { source: 'agent', confidence: meta.sure ? 'high' : 'ambiguous', agentNote: meta.note },
  };
}

/** Checks the target exercise and part; throws the reason it may not be marked. */
function checkTarget(own: ExerciseRecord[], rows: ExerciseScoreRecord[], exerciseId: string, part: string | undefined): ExerciseRecord {
  const ex = own.find((e) => e.id === exerciseId);
  if (!ex) throw new Error('not an exercise of this submission\'s version');
  if (isMcQuestion(ex)) throw new Error('MC questions are graded from the scan, not marked by AI');
  const labels = exerciseParts(ex).map((p) => p.label);
  if (part && !labels.includes(part)) throw new Error(labels.length ? `no part "${part}"; parts: ${labels.join(', ')}` : 'this exercise has no parts');
  const reason = blockedBy(rows.find((r) => r.exerciseId === exerciseId));
  if (reason) throw new Error(`${reason} (exercise ${exerciseId}); results_get shows locked_for_ai before any write`);
  return ex;
}

export function registerAnnotationTools(ctx: StudentContext): void {
  if (!ctx.requested.has('annotations:write')) return;
  ctx.server.registerTool(
    'scan_layout',
    {
      title: 'Where exercises sit on a scan',
      description: `Pages of one submission's scan and, from the pinned print layout, the area of every exercise and part as page fractions (page 1-based; top and bottom from the page top, 0 to 1). Positions are from the printed layout, not aligned to the scan, so they can be a few millimetres off on a skewed scan: look at the scan (scan_get) before placing marks. Without a pinned layout only the page count comes back. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'scan_layout', async () => {
        requireStudentScope(ctx, 'scans:read');
        const [{ exam, sub, own }, scan] = await Promise.all([loadTarget(ctx, args.exam_id, args.submission_id), readScan(ctx, args.exam_id, args.submission_id)]);
        const layout = await pinnedLayout(ctx, exam, sub);
        const titles = new Map(own.map((ex) => [ex.id, ex.title || ex.name || '']));
        return {
          pages: scan.pages.length,
          areas: layout ? layoutAreas(layout).map((a) => ({ ...a, exercises: a.exercise_ids.map((id) => titles.get(id) ?? id) })) : undefined,
          note: layout ? undefined : 'No pinned print layout: place marks from what the scan shows.',
        };
      }),
  );

  ctx.server.registerTool(
    'annotations_get',
    {
      title: 'Read the marks on a scan',
      description: `Every mark stored on one submission's scan, optionally of one exercise: tool, page, position as page fractions (x/y of a stamp or text, points of pen and line), text and size of text marks, exercise and part, who placed it (teacher or ai) and whether it is confirmed. Use it to check your own marks after annotations_set. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string(), exercise_id: z.string().optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'annotations_get', async () => {
        requireStudentScope(ctx, 'scans:read');
        const scan = await readScan(ctx, args.exam_id, args.submission_id);
        const strokes = args.exercise_id ? scan.strokes.filter((st) => st.exerciseId === args.exercise_id) : scan.strokes;
        return { pages: scan.pages.length, marks: strokesToMarks(strokes, scan.pages) };
      }),
  );

  ctx.server.registerTool(
    'annotations_set',
    {
      title: 'Mark one exercise on a scan',
      description: `Replaces YOUR unconfirmed marks on one exercise (or one part) of a submission's scan; the teacher's marks and marks they confirmed are never touched. Marks are orange in the app until the teacher confirms the exercise. Place each mark by page and x/y as fractions of the page (0..1 from the top left). ${STAMP_HELP} A stamp's x/y is its anchor: the tick's bend, the text's start on its baseline. text writes one line (1 to ${TEXT_MARK_MAX} characters, e.g. the correct value next to a wrong answer) starting at x on baseline y; size is its height as a page fraction (${TEXT_SIZE.min} to ${TEXT_SIZE.max}, default ${TEXT_SIZE.default}); it counts no points. pen draws a freehand path through its points, line a straight line between two points. The stamps add up to an unconfirmed point suggestion for the exercise (per part, when given), exactly as the teacher's stamps would; without stamps its points stay as they are (scores_suggest sets them). marks: [] removes your marks. Free-text exercises only, never MC questions. Read scan_get and scan_layout first. ${LOCAL_ONLY}`,
      inputSchema: {
        exam_id: z.string(),
        submission_id: z.string(),
        exercise_id: z.string(),
        part: z.string().max(8).optional().describe('Part letter the marks belong to, e.g. "a"; leave out for the exercise as a whole.'),
        marks: z.array(mark).max(200),
        confidence: z.enum(['sure', 'unsure']).describe('"unsure" when the teacher should look closely.'),
        note: z.string().min(1).max(500).describe('Short reason the teacher reads beside the suggestion.'),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      answer(ctx, 'annotations_set', async () => {
        for (const scope of ['scans:read', 'scores:write', 'results:read', 'annotations:write']) requireStudentScope(ctx, scope);
        const [{ exam, sub, own }, rows] = await Promise.all([loadTarget(ctx, args.exam_id, args.submission_id), loadScores(ctx, ctx.keys, args.exam_id, args.submission_id)]);
        const ex = checkTarget(own, rows, args.exercise_id, args.part);
        const target = { exerciseId: ex.id, partLabel: args.part };
        let layer: VectorStroke[] = [];
        // The teacher may save between our read and write: then read again and retry once.
        for (let attempt = 0; ; attempt++) {
          const scan = await readScan(ctx, exam.id, sub.id); // NOSONAR: at most two rounds
          layer = replaceAgentMarks(scan.strokes, target, marksToStrokes(args.marks as Mark[], scan.pages, target, randomUUID));
          if (await writeLayer(ctx, exam.id, sub.id, layer, scan.iv)) break; // NOSONAR
          if (attempt > 0) throw new Error('The scan\'s marks keep changing (the teacher is grading this submission); try again later.');
        }
        const row = rowFromMarks(ex, layer, rows.find((r) => r.exerciseId === ex.id), sub.id, { note: args.note, sure: args.confidence === 'sure' });
        await writeAgentRows(ctx, exam.id, sub.id, [row]);
        return {
          marks: args.marks.length,
          points: row.score,
          part_points: row.partScores,
          next: 'The teacher checks the orange marks and confirms the exercise in Examance (step "Check MC", AI point suggestions).',
        };
      }),
  );
}
