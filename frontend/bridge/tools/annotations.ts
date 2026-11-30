/** `annotations:write`: the agent marks a scan like the teacher (stamps, pen, line). Its marks stay orange and unconfirmed until the teacher confirms the exercise; it never changes teacher marks or confirmed AI marks, and every write comes with the unconfirmed score row its stamps add up to. */
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { PDFDocument } from 'pdf-lib';
import { exercisesOfRecord } from '#lib/analytics/examResults';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { BYTES_AAD, openBytes, openJson, sealBytes } from '#lib/crypto/recordCodec';
import { recalculateAutoScores } from '#lib/grading/autoScore';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { isMcQuestion } from '#lib/grading/mcScore';
import { exerciseParts, hasPartValues } from '#lib/grading/partScores';
import { findVersion, pageCodeLabel } from '#lib/exam/versions';
import type { ExamRecord, ExerciseRecord, ExerciseScoreRecord, OmrTemplatePayload, SubmissionRecord } from '#lib/db/schema';
import { ApiError } from '../api';
import { layoutAreas, LINE_TOOLS, marksToStrokes, pagePixels, replaceAgentMarks, STAMP_TOOLS, type Mark, type PagePixels } from '../marks';
import { loadExam, loadScores, loadSubmissions } from '../results';
import { answer, idPart, READ_TOOL } from './common';
import { blockedBy, writeAgentRows } from './scores';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

interface SubmissionRow {
  id: string;
  scan_ciphertext_b64?: string | null;
  scan_iv_b64?: string | null;
  annotation_ciphertext_b64?: string | null;
  annotation_iv_b64?: string | null;
}

interface PinRow {
  layout_hash: string;
  payload_ciphertext_b64: string;
  payload_iv_b64: string;
}

/** Stamp meanings for the agent, with the points the app counts for them (`autoScore.ts`). */
const STAMP_HELP = 'Stamps: check_full +1, check_half +0.5, check_quarter +0.25 points; minus_full -1, minus_half -0.5, minus_quarter -0.25; wrong ("f", an error), missing (something is missing), wf (follow-up error), ff (consequential error) count nothing.';

const point = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });
const mark = z.union([
  z.object({ tool: z.enum(STAMP_TOOLS), page: z.number().int().min(1), x: z.number().min(0).max(1), y: z.number().min(0).max(1) }),
  z.object({ tool: z.enum(LINE_TOOLS), page: z.number().int().min(1), points: z.array(point).min(2).max(400) }),
]);

const submissionPath = (examId: string, subId: string) => `/exams/${idPart(examId)}/submissions/${idPart(subId)}`;

/** The submission's pages in stroke pixels and its stored marks with the layer's IV (the compare-and-set precondition). */
async function readScan(ctx: StudentContext, examId: string, subId: string) {
  const [row, k] = await Promise.all([ctx.api.get<SubmissionRow>(submissionPath(examId, subId)), ctx.keys.get()]);
  if (!row.scan_ciphertext_b64 || !row.scan_iv_b64) throw new Error('This submission has no scan.');
  const pdf = await openBytes(k.key, base64ToUint8Array(row.scan_ciphertext_b64), base64ToUint8Array(row.scan_iv_b64), BYTES_AAD.scan(row.id), k.fallbackKeys);
  let pages: PagePixels[];
  try {
    const doc = await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
    pages = doc.getPages().map((p) => {
      const box = p.getCropBox();
      return pagePixels(box.width, box.height, p.getRotation().angle);
    });
  } catch {
    throw new Error('This scan is an old image scan; marks can be placed only on PDF scans.');
  }
  let strokes: VectorStroke[] = [];
  if (row.annotation_ciphertext_b64 && row.annotation_iv_b64) {
    const layer = await openJson<VectorStroke[]>(k.key, base64ToUint8Array(row.annotation_ciphertext_b64), base64ToUint8Array(row.annotation_iv_b64), BYTES_AAD.annotation(row.id), k.fallbackKeys);
    strokes = Array.isArray(layer) ? layer : [];
  }
  return { pages, strokes, iv: row.annotation_iv_b64 ?? null };
}

/** The newest pinned print layout of the submission's version with score boxes, or null. */
async function pinnedLayout(ctx: StudentContext, exam: ExamRecord, sub: SubmissionRecord): Promise<OmrTemplatePayload | null> {
  const [rows, k] = await Promise.all([ctx.api.get<PinRow[]>(`/exams/${idPart(exam.id)}/omr-template-pins`), ctx.keys.get()]);
  const label = pageCodeLabel(findVersion(exam, sub.versionId));
  for (const row of rows) {
    try {
      const payload = await openJson<OmrTemplatePayload>(k.key, base64ToUint8Array(row.payload_ciphertext_b64), base64ToUint8Array(row.payload_iv_b64), BYTES_AAD.omrPin(exam.id, row.layout_hash), k.fallbackKeys); // NOSONAR: a handful of small pins
      const usable = (payload.version ?? 1) >= 2 && payload.positions && payload.pages.some((p) => (p.scoreBoxes?.length ?? 0) > 0);
      if (usable && (payload.versionLabel ?? null) === label) return payload;
    } catch {
      // A pin that does not open is skipped, never read as another layout.
    }
  }
  return null;
}

async function loadTarget(ctx: StudentContext, examId: string, subId: string) {
  const [{ exam, exercises }, submissions] = await Promise.all([loadExam(ctx, examId), loadSubmissions(ctx, examId)]);
  const sub = submissions.find((s) => s.id === subId);
  if (!sub) throw new Error(`No submission ${subId} in this exam.`);
  return { exam, sub, own: exercisesOfRecord(exam, exercises, sub) };
}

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
  if (reason) throw new Error(reason);
  return ex;
}

/** Seals and writes the layer by compare-and-set; false when it changed since it was read (412). */
async function writeLayer(ctx: StudentContext, examId: string, subId: string, strokes: VectorStroke[], ifIv: string | null): Promise<boolean> {
  const k = await ctx.keys.get();
  const sealed = await sealBytes(k.key, new TextEncoder().encode(JSON.stringify(strokes)), BYTES_AAD.annotation(subId));
  try {
    await ctx.api.put(`${submissionPath(examId, subId)}/annotations`, { annotation_ciphertext_b64: uint8ArrayToBase64(sealed.ct), annotation_iv_b64: uint8ArrayToBase64(sealed.iv), if_annotation_iv_b64: ifIv });
    return true;
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 412) return false;
    throw err;
  }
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
    'annotations_set',
    {
      title: 'Mark one exercise on a scan',
      description: `Replaces YOUR unconfirmed marks on one exercise (or one part) of a submission's scan; the teacher's marks and marks they confirmed are never touched. Marks are orange in the app until the teacher confirms the exercise. Place each mark by page and x/y as fractions of the page (0..1 from the top left). ${STAMP_HELP} A stamp's x/y is its anchor: the tick's bend, the text's start on its baseline. pen draws a freehand path through its points, line a straight line between two points. The stamps add up to an unconfirmed point suggestion for the exercise (per part, when given), exactly as the teacher's stamps would; without stamps its points stay as they are (scores_suggest sets them). marks: [] removes your marks. Free-text exercises only, never MC questions. Read scan_get and scan_layout first. ${LOCAL_ONLY}`,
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
