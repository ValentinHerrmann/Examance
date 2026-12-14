/** One submission's scan and mark layer for the connector's scan tools (issue #361): opened locally, written back only by compare-and-set. */
import { PDFDocument } from 'pdf-lib';
import { exercisesOfRecord } from '#lib/analytics/examResults';
import { base64ToUint8Array, uint8ArrayToBase64 } from '#lib/crypto/aesGcm';
import { BYTES_AAD, openBytes, openJson, sealBytes } from '#lib/crypto/recordCodec';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { findVersion, pageCodeLabel } from '#lib/exam/versions';
import type { ExamRecord, OmrTemplatePayload, SubmissionRecord } from '#lib/db/schema';
import { mapApiToSubmissionRecord } from '#lib/repositories/resultMapping';
import { ApiError } from './api';
import type { RecordKeys } from './keys';
import { pagePixels, type PagePixels } from './marks';
import { loadExam } from './results';
import { idPart } from './tools/common';
import type { StudentContext } from './tools/student';

interface SubmissionRow {
  id: string;
  annotation_ciphertext_b64?: string | null;
  annotation_iv_b64?: string | null;
}

interface PinRow {
  layout_hash: string;
  payload_ciphertext_b64: string;
  payload_iv_b64: string;
}

export const submissionPath = (examId: string, subId: string) => `/exams/${idPart(examId)}/submissions/${idPart(subId)}`;

/** The sealed scan as raw bytes with its IV header (issue #414); null when the submission has none. */
async function sealedScan(ctx: StudentContext, examId: string, subId: string): Promise<{ ct: Uint8Array; iv: string } | null> {
  try {
    const res = await ctx.api.bytes(`${submissionPath(examId, subId)}/scan`);
    const iv = res.headers.get('X-Scan-Iv');
    if (!iv) throw new Error('The scan arrived without its IV.');
    return { ct: res.bytes, iv };
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 404) return null;
    throw err;
  }
}

/** The submission's JSON row without the scan: its metadata and the sealed mark layer. */
const submissionRow = (ctx: StudentContext, examId: string, subId: string) => ctx.api.get<SubmissionRow>(submissionPath(examId, subId), { include_scan: false });

async function openLayer(row: SubmissionRow, k: RecordKeys): Promise<VectorStroke[]> {
  if (!row.annotation_ciphertext_b64 || !row.annotation_iv_b64) return [];
  const layer = await openJson<VectorStroke[]>(k.key, base64ToUint8Array(row.annotation_ciphertext_b64), base64ToUint8Array(row.annotation_iv_b64), BYTES_AAD.annotation(row.id), k.fallbackKeys);
  return Array.isArray(layer) ? layer : [];
}

/** The stored marks alone, without downloading the scan. */
export async function readStrokes(ctx: StudentContext, examId: string, subId: string): Promise<VectorStroke[]> {
  const [row, k] = await Promise.all([submissionRow(ctx, examId, subId), ctx.keys.get()]);
  return openLayer(row, k);
}

/** The decrypted scan bytes, the stored marks and the layer's IV (the compare-and-set precondition). */
export async function openScan(ctx: StudentContext, examId: string, subId: string) {
  // The layer from the JSON (without the scan), the scan from its binary endpoint, side by side.
  const [row, scan, k] = await Promise.all([submissionRow(ctx, examId, subId), sealedScan(ctx, examId, subId), ctx.keys.get()]);
  if (!scan) throw new Error('This submission has no scan.');
  const pdf = await openBytes(k.key, scan.ct, base64ToUint8Array(scan.iv), BYTES_AAD.scan(row.id), k.fallbackKeys);
  return { id: row.id, pdf, strokes: await openLayer(row, k), iv: row.annotation_iv_b64 ?? null };
}

/** The scan as a PDF document; throws for an old image scan. */
export async function scanDocument(pdf: Uint8Array): Promise<PDFDocument> {
  try {
    return await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false });
  } catch {
    throw new Error('This scan is an old image scan; marks can be placed only on PDF scans.');
  }
}

/** The scan's pages in stroke pixels plus its marks. */
export async function readScan(ctx: StudentContext, examId: string, subId: string) {
  const scan = await openScan(ctx, examId, subId);
  const doc = await scanDocument(scan.pdf);
  const pages: PagePixels[] = doc.getPages().map((p) => {
    const box = p.getCropBox();
    return pagePixels(box.width, box.height, p.getRotation().angle);
  });
  return { ...scan, doc, pages };
}

/** The newest pinned print layout of the submission's version with score boxes, or null. */
export async function pinnedLayout(ctx: StudentContext, exam: ExamRecord, sub: SubmissionRecord): Promise<OmrTemplatePayload | null> {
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

/** The one submission's row (needs scans:read), not the exam's whole list: a class run calls this per submission. */
async function loadSubmission(ctx: StudentContext, examId: string, subId: string): Promise<SubmissionRecord> {
  try {
    return mapApiToSubmissionRecord(await submissionRow(ctx, examId, subId), examId);
  } catch (err: unknown) {
    if (err instanceof ApiError && err.status === 404) throw new Error(`No submission ${subId} in this exam.`);
    throw err;
  }
}

/** The exam, the submission and the exercises of its version. */
export async function loadTarget(ctx: StudentContext, examId: string, subId: string) {
  const [{ exam, exercises }, sub] = await Promise.all([loadExam(ctx, examId), loadSubmission(ctx, examId, subId)]);
  return { exam, sub, own: exercisesOfRecord(exam, exercises, sub) };
}

/** Seals and writes the layer by compare-and-set; false when it changed since it was read (412). */
export async function writeLayer(ctx: StudentContext, examId: string, subId: string, strokes: VectorStroke[], ifIv: string | null): Promise<boolean> {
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
