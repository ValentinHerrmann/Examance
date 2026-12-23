/** `annotations:write`: the agent marks a scan like the teacher (stamps, pen, line). Its marks stay orange and unconfirmed until the teacher confirms the exercise; it never changes teacher marks or confirmed AI marks, and every write comes with the unconfirmed score row its stamps add up to. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { recalculateAutoScores } from '#lib/grading/autoScore';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { isMcQuestion } from '#lib/grading/mcScore';
import { exerciseParts, hasPartValues, REST_KEY } from '#lib/grading/partScores';
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, SubmissionRecord } from '#lib/db/schema';
import { markLines, TEXT_MARK_LINES, TEXT_MARK_MAX } from '#lib/grading/strokeGeometry';
import { findRemark, REMARK_MAX, remarkAnchor, setRemark } from '#lib/grading/closingRemark';
import { isUnconfirmedAgentStroke } from '#lib/grading/agentSuggestions';
import { renderPages } from '../raster';
import { INK_SCALE, clearRects, inkMap, inkWarnings, writingNear, type InkMap } from '../ink';
import { MAX_ANSWER_GAP_MM, freeZones, hasDetailedLayout, layoutAreas, overlapWarnings, pageAlignment, pageLayout, placementWarnings, type FracRect } from '../layout';
import { LINE_TOOLS, marksToStrokes, replaceAgentMarks, STAMP_TOOLS, strokesToMarks, TEXT_SIZE, type Mark, type PagePixels } from '../marks';
import { loadScores } from '../results';
import { loadTarget, pinnedLayout, readScan, writeLayer } from '../scanAccess';
import { answer, READ_TOOL } from './common';
import { blockedExercise, blockedPart, CHANGED_MEANWHILE, keepConfirmedParts, writeAgentRows } from './scores';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';
import { errorText } from '#lib/utils/errorText';

/** Stamp meanings for the agent, with the points the app counts for them (`autoScore.ts`). */
const STAMP_HELP = 'Stamps: check_full +1, check_half +0.5, check_quarter +0.25 points; minus_full -1, minus_half -0.5, minus_quarter -0.25; wrong ("f", an error), missing (something is missing), wf (Wiederholungsfehler: the same error again), ff (Folgefehler: a follow-up error from an earlier mistake), question ("?": unclear or questionable, for the teacher to look at) count nothing.';

const fraction = z.number().min(0).max(1);
const point = z.object({ x: fraction, y: fraction });
const page = z.number().int().min(1);
// Plain text of up to three lines: line breaks allowed, no tabs or other control characters.
export const markText = z
  .string()
  .min(1, 'text must not be empty')
  .max(TEXT_MARK_MAX * TEXT_MARK_LINES, `text has at most ${TEXT_MARK_MAX * TEXT_MARK_LINES} characters`)
  .refine((v) => !/[^\P{Cc}\n]/u.test(v), 'text is plain text: line breaks are allowed, other control characters are not')
  .refine((v) => v.trim().length > 0, 'text must not be blank')
  .refine((v) => markLines(v).length <= TEXT_MARK_LINES, `text wraps at ${TEXT_MARK_MAX} characters per line onto at most ${TEXT_MARK_LINES} lines; shorten it`);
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
  const next = stamped ? { score: auto.scoreInputs[ex.id] ?? undefined, partScores: hasPartValues(parts) ? parts : undefined } : { score: existing?.score, partScores: existing?.partScores };
  // Parts the teacher confirmed alone keep their points and confirmation (issue #460).
  const { partsReviewedAt, earlierReview, ...score } = keepConfirmedParts(ex, existing, next);
  return {
    id: existing?.id ?? randomUUID(),
    submissionId,
    exerciseId: ex.id,
    ...score,
    omrMeta: { source: 'agent', confidence: meta.sure ? 'high' : 'ambiguous', agentNote: meta.note, partsReviewedAt, earlierReview },
  };
}

/** Checks the target exercise and part; throws the reason it may not be marked (also a part the teacher confirmed alone). */
function checkTarget(own: ExerciseRecord[], rows: ExerciseScoreRecord[], exerciseId: string, part: string | undefined): ExerciseRecord {
  const ex = own.find((e) => e.id === exerciseId);
  if (!ex) throw new Error('not an exercise of this submission\'s version');
  if (isMcQuestion(ex)) throw new Error('MC questions are graded from the scan, not marked by AI');
  const labels = exerciseParts(ex).map((p) => p.label);
  if (part && !labels.includes(part)) throw new Error(labels.length ? `no part "${part}"; parts: ${labels.join(', ')}` : 'this exercise has no parts');
  const row = rows.find((r) => r.exerciseId === exerciseId);
  const reason = blockedExercise(ex, row) ?? (labels.length ? blockedPart(row, part ?? REST_KEY) : null);
  if (reason) throw new Error(`${reason} (exercise ${exerciseId}); results_get shows locked_for_ai before any write`);
  return ex;
}

const isPointStamp = (s: VectorStroke) => STAMP_POINT_TOOLS.has(s.tool);
const STAMP_POINT_TOOLS = new Set<string>(['check_full', 'check_half', 'check_quarter', 'minus_full', 'minus_half', 'minus_quarter']);

/** The pinned layout of the submission's pages as fractions, with alignment, answer fields, printed lines and free zones; null without a pin. */
async function layoutOf(ctx: StudentContext, exam: ExamRecord, sub: SubmissionRecord, pages: PagePixels[], rows: ExerciseScoreRecord[]) {
  const payload = await pinnedLayout(ctx, exam, sub);
  if (!payload) return null;
  const areas = layoutAreas(payload);
  const alignment = pageAlignment(payload.pages, pages, rows);
  const layout = pageLayout(payload, areas, alignment);
  const zones = new Map<number, FracRect[]>();
  alignment.forEach((a, i) => {
    if (a.aligned !== 'mismatch' && a.aligned !== 'uncertain') zones.set(i + 1, freeZones(layout.obstacles.filter((o) => o.page === i + 1)));
  });
  return { payload, areas, alignment, layout, zones };
}

type FoundLayout = NonNullable<Awaited<ReturnType<typeof layoutOf>>>;

/** The ink check of new marks on the rendered scan; never fails the write: a renderer error comes back as the reason it did not run. */
async function inkCheck(ctx: StudentContext, pdf: Uint8Array, pages: PagePixels[], placed: VectorStroke[], found: FoundLayout) {
  const wanted = new Map<number, PagePixels>();
  for (const s of placed) {
    const page = s.pageNumber ?? 1;
    const size = pages[page - 1];
    const aligned = found.alignment[page - 1]?.aligned;
    if (size && (aligned === 'measured' || aligned === 'unmeasured')) wanted.set(page, { width: size.width * INK_SCALE, height: size.height * INK_SCALE });
  }
  const maps = new Map<number, InkMap>();
  if (wanted.size === 0) return { warnings: [], maps, ink_check: 'skipped: the layout does not fit these pages; check the writing on scan_preview' };
  try {
    const rasters = await renderPages(ctx.config, pdf, wanted);
    for (const [page, raster] of rasters) maps.set(page, inkMap(raster, clearRects(found.layout, page, pages[page - 1])));
    return { warnings: inkWarnings(placed, pages, maps, found.layout), maps, ink_check: 'done' };
  } catch (err) {
    return { warnings: [], maps, ink_check: `failed (${errorText(err)}); check the writing on scan_preview` };
  }
}

export function registerAnnotationTools(ctx: StudentContext): void {
  if (!ctx.requested.has('annotations:write')) return;
  ctx.server.registerTool(
    'scan_layout',
    {
      title: 'Where exercises, answer fields and free space sit on a scan',
      description: `From the pinned print layout, as page fractions (page 1-based; left/right from the left edge, top/bottom from the top, 0 to 1): per page its size and how well the layout fits the scan (aligned: measured = shifted by the offset the scan reader found and already applied, unmeasured = as printed, a few millimetres off on a skewed scan, uncertain or mismatch = do not trust the positions of that page); the area of every exercise and part; the answer fields the student writes in (gap = a gap line, line = a lined field, box = squared, dotted or blank space); printed exercise text and code; and free_zones without anything printed, where marks cover nothing. Students may write outside the fields too: look at the scan (scan_get, scan_preview) before placing marks. Give page to get one page only. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string(), page: z.number().int().min(1).optional() },
      ...READ_TOOL,
    },
    (args) =>
      answer(ctx, 'scan_layout', async () => {
        requireStudentScope(ctx, 'scans:read');
        const [{ exam, sub, own }, scan, rows] = await Promise.all([loadTarget(ctx, args.exam_id, args.submission_id), readScan(ctx, args.exam_id, args.submission_id), loadScores(ctx, ctx.keys, args.exam_id, args.submission_id)]);
        const found = await layoutOf(ctx, exam, sub, scan.pages, rows);
        const titles = new Map(own.map((ex) => [ex.id, ex.title || ex.name || '']));
        const onPage = <T extends { page: number }>(list: T[]) => (args.page ? list.filter((x) => x.page === args.page) : list);
        const pages = scan.pages.map((size, i) => ({ page: i + 1, width_px: Math.round(size.width), height_px: Math.round(size.height), ratio: Math.round((size.width / size.height) * 1000) / 1000, ...(found?.alignment[i] ?? { aligned: 'unmeasured' as const }) }));
        if (!found) return { pages: onPage(pages), note: 'No pinned print layout: place marks from what the scan shows.' };
        const detailed = hasDetailedLayout(found.payload);
        return {
          pages: onPage(pages),
          areas: onPage(found.areas).map((a) => ({ ...a, exercises: a.exercise_ids.map((id) => titles.get(id) ?? id) })),
          ...(detailed
            ? {
                fields: onPage(found.layout.fields),
                printed: onPage(found.layout.printed),
                free_zones: onPage([...found.zones].flatMap(([page, zones]) => zones.map((z) => ({ page, ...z })))),
              }
            : { note: 'This exam was printed before answer fields and printed text were recorded: only the exercise areas are known. Place marks from what the scan shows, in the margin beside the answer.' }),
        };
      }),
  );

  ctx.server.registerTool(
    'annotations_get',
    {
      title: 'Read the marks on a scan',
      description: `Every mark stored on one submission's scan, optionally of one exercise: tool, page, position as page fractions (x/y of a stamp or text, points of pen and line), text and size of text marks, exercise and part, who placed it (teacher or ai) and whether it is confirmed; the closing remark has remark: true. Use it to check your own marks after annotations_set, and read the teacher's marks on graded submissions to match their style. ${LOCAL_ONLY}`,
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
      description: `Replaces YOUR unconfirmed marks on one exercise (or one part) of a submission's scan; the teacher's marks and marks they confirmed are never touched. Marks are orange in the app until the teacher confirms the exercise. Place each mark by page and x/y as fractions of the page (0..1 from the top left). ${STAMP_HELP} A stamp's x/y is its anchor: the tick's bend, the text's start on its baseline. text writes a short correction, usually 1–2 words (e.g. the correct value next to a wrong answer; students also get the sample solution): it wraps at word boundaries at ${TEXT_MARK_MAX} characters per line (\\n breaks a line) onto at most ${TEXT_MARK_LINES} lines, the first starting at x on baseline y, the next ones below; size is its height as a page fraction (${TEXT_SIZE.min} to ${TEXT_SIZE.max}, default ${TEXT_SIZE.default}); it counts no points. pen draws a freehand path through its points, line a straight line between two points. The stamps' sum IS the point suggestion for the exercise (per part, when given), exactly as the teacher's stamps would count, and comes back as points/part_points: for stamped exercises scores_suggest is not needed. Without stamps its points stay as they are. Never place a mark on the student's writing; avoid the exercise text: use free_zones from scan_layout, right beside the answer. warnings name marks that touch the student's writing (the connector renders the scan and checks; ink_check says whether it ran) or cover printed text, each with the nearest clear spot, marks more than ${MAX_ANSWER_GAP_MM} mm from every answer field of their exercise, and wrong stamps without an underline. Every error gets three marks: a line just below the wrong part, the wrong stamp at its end, the correction right after. marks: [] removes your marks. Free-text exercises only, never MC questions or exercises with locked_for_ai. Read examance://guide/grading, scan_layout and the scan first; check the result with scan_preview. ${LOCAL_ONLY}`,
      inputSchema: {
        exam_id: z.string(),
        submission_id: z.string(),
        exercise_id: z.string(),
        part: z.string().max(8).optional().describe('Part letter the marks belong to, e.g. "a"; leave out for the exercise as a whole.'),
        marks: z.array(mark).max(200),
        confidence: z.enum(['sure', 'unsure']).describe('"unsure" when the teacher should look closely.'),
        note: z.string().min(1).max(500).describe('Short reason the teacher reads beside the suggestion: the sample solution\'s elements with ✓ or ✗, e.g. "EH: Ergebnis 84 ✓, Rechenweg 42*1+42 ✗".'),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      answer(ctx, 'annotations_set', async () => {
        for (const scope of ['scans:read', 'scores:write', 'results:read', 'annotations:write']) requireStudentScope(ctx, scope);
        const [{ exam, sub, own }, firstRows] = await Promise.all([loadTarget(ctx, args.exam_id, args.submission_id), loadScores(ctx, ctx.keys, args.exam_id, args.submission_id)]);
        let rows = firstRows;
        const ex = checkTarget(own, rows, args.exercise_id, args.part);
        const target = { exerciseId: ex.id, partLabel: args.part };
        let layer: VectorStroke[] = [];
        let placed: VectorStroke[] = [];
        let pages: PagePixels[] = [];
        let pdf: Uint8Array = new Uint8Array();
        // The teacher may save between our read and write: then read again and retry once.
        for (let attempt = 0; ; attempt++) {
          // A 412 may mean the teacher confirmed or scored the exercise meanwhile (issue #459).
          if (attempt > 0) {
            rows = await loadScores(ctx, ctx.keys, exam.id, sub.id); // NOSONAR
            checkTarget(own, rows, ex.id, args.part);
          }
          const scan = await readScan(ctx, exam.id, sub.id); // NOSONAR: at most two rounds
          pages = scan.pages;
          pdf = scan.pdf;
          placed = marksToStrokes(args.marks as Mark[], scan.pages, target, randomUUID);
          layer = replaceAgentMarks(scan.strokes, target, placed);
          if (await writeLayer(ctx, exam.id, sub.id, layer, scan.iv)) break; // NOSONAR
          if (attempt > 0) throw new Error('The scan\'s marks keep changing (the teacher is grading this submission); try again later.');
        }
        // Read the rows once more so a confirmation or teacher score saved meanwhile wins; the row PUT then carries the IV read here (issue #459).
        rows = await loadScores(ctx, ctx.keys, exam.id, sub.id);
        const graded = (reason: string) => new Error(`${reason}. The teacher graded it while you marked: your marks were stored, the points were not changed.`);
        try {
          checkTarget(own, rows, ex.id, args.part);
        } catch (err) {
          throw graded(errorText(err));
        }
        const existing = rows.find((r) => r.exerciseId === ex.id);
        const row = rowFromMarks(ex, layer, existing, sub.id, { note: args.note, sure: args.confidence === 'sure' });
        if ((await writeAgentRows(ctx, exam.id, sub.id, [row], rows)).length) throw graded(`${CHANGED_MEANWHILE} (exercise ${ex.id})`);
        const found = await layoutOf(ctx, exam, sub, pages, rows);
        const detailed = found && hasDetailedLayout(found.payload) ? found : undefined;
        const covering = detailed ? overlapWarnings(placed, pages, detailed.layout, detailed.zones) : [];
        const ink = detailed ? await inkCheck(ctx, pdf, pages, placed, detailed) : { warnings: [], maps: new Map<number, InkMap>(), ink_check: 'unavailable: this exam was printed without the detailed layout; check the writing on scan_preview' };
        // A mark beside writing outside the fields (OBE beside extra work) is where it belongs.
        const loose = detailed
          ? placementWarnings(placed, pages, detailed.layout).filter((w) => {
              const map = ink.maps.get(placed[w.mark_index].pageNumber ?? 1);
              return w.problem !== 'far_from_answer' || !map || !writingNear(map, placed[w.mark_index], MAX_ANSWER_GAP_MM / 2);
            })
          : [];
        const earlier = existing?.score;
        const differs = earlier != null && row.score != null && earlier !== row.score && placed.some(isPointStamp);
        return {
          marks: args.marks.length,
          points: row.score,
          part_points: row.partScores,
          ink_check: ink.ink_check,
          ...(covering.length || loose.length || ink.warnings.length || differs
            ? {
                warnings: [
                  ...covering.map((w) => ({ ...w, message: `mark ${w.mark_index} covers printed ${w.overlaps === 'code' ? 'code' : 'exercise text'}; it was stored anyway: move it${w.suggestion ? ' to the suggestion' : ''} with a new annotations_set` })),
                  ...ink.warnings.map((w) => ({ ...w, message: `mark ${w.mark_index} touches the student's writing; it was stored anyway: move it${w.suggestion ? ' to the suggestion' : ' onto clear paper'} with a new annotations_set` })),
                  ...loose.map((w) => ({
                    ...w,
                    message:
                      w.problem === 'far_from_answer'
                        ? `mark ${w.mark_index} is ${w.distance_mm} mm from the nearest answer field of this exercise (keep it within ${MAX_ANSWER_GAP_MM} mm, right beside the answer it grades); move it closer with a new annotations_set`
                        : `wrong stamp ${w.mark_index} has no underline: add a line just below the wrong part, ending at the stamp, and the correction right after it`,
                  })),
                  ...(differs ? [{ points_differ: { suggested: earlier, stamps: row.score }, message: 'your earlier point suggestion differs from the stamps; the stamps now give the points' }] : []),
                ],
              }
            : {}),
          next:
            ink.ink_check === 'done'
              ? 'Move every mark named in warnings with a new annotations_set (the connector checked your marks against the writing on the scan). When all exercises of this submission are marked, look once with scan_preview and regions around every marked answer; the teacher then confirms in Examance.'
              : 'The connector could not check your marks against the writing (see ink_check): look at each marked answer with scan_preview (regions, tight crops) and move any mark that touches a stroke. The teacher then confirms in Examance.',
        };
      }),
  );

  ctx.server.registerTool(
    'remark_set',
    {
      title: 'Write the closing remark of a submission',
      description: `Sets the submission's closing remark (Schlussbemerkung): one line of at most ${REMARK_MAX} characters, always placed one line below the printed score table on the cover page, ending flush with its right edge (no position to choose). Only for some submissions: an outstanding one (grade 1: one word of praise, e.g. "Hervorragend!") or one with a clear general weakness (what goes well, then a general hint, e.g. "Gute Ideen – rechne noch sorgfältiger."); most get none, and the same wording never repeats across the class. In German unless the teacher asked otherwise, never a detail of one exercise. It counts no points. It stays orange and keeps graded PDFs blocked until the teacher confirms or changes it. Replaces only your own unconfirmed remark; a remark by the teacher or one they confirmed is never changed. Empty text removes your remark. ${LOCAL_ONLY}`,
      inputSchema: {
        exam_id: z.string(),
        submission_id: z.string(),
        text: z
          .string()
          .max(REMARK_MAX, `text has at most ${REMARK_MAX} characters`)
          .refine((v) => !/\p{Cc}/u.test(v), 'the remark is one line of plain text, without control characters'),
      },
      annotations: { destructiveHint: false, idempotentHint: true },
    },
    (args) =>
      answer(ctx, 'remark_set', async () => {
        for (const scope of ['scans:read', 'annotations:write']) requireStudentScope(ctx, scope);
        const { exam, sub } = await loadTarget(ctx, args.exam_id, args.submission_id);
        const payload = await pinnedLayout(ctx, exam, sub);
        for (let attempt = 0; ; attempt++) {
          const scan = await readScan(ctx, exam.id, sub.id); // NOSONAR: at most two rounds
          const old = findRemark(scan.strokes);
          if (old && !isUnconfirmedAgentStroke(old)) throw new Error('already_confirmed: the teacher wrote or confirmed this closing remark; it is not changed.');
          const next = setRemark(scan.strokes, args.text, remarkAnchor(payload?.pages, scan.pages, args.text), { source: 'agent', id: randomUUID() });
          if (next === scan.strokes || (await writeLayer(ctx, exam.id, sub.id, next, scan.iv))) break; // NOSONAR
          if (attempt > 0) throw new Error('The scan\'s marks keep changing (the teacher is grading this submission); try again later.');
        }
        return {
          remark: args.text.trim() || null,
          placed: payload ? 'below the score table' : 'bottom right of page 1 (no printed score table known)',
          next: 'Check it with scan_preview. The teacher confirms or changes it in Examance; until then graded PDFs of this student are blocked.',
        };
      }),
  );
}
