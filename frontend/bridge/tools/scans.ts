/** `scans:read`: one submission's scan, opened locally and written as a PDF file (never inline, never into the persistent cache), plus a summary of the marks on it. */
import path from 'node:path';
import { z } from 'zod';
import { PDFDocument } from 'pdf-lib';
import { base64ToUint8Array } from '#lib/crypto/aesGcm';
import { BYTES_AAD, openBytes, openJson } from '#lib/crypto/recordCodec';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { privateTempDir, writeLocalFile } from '../files';
import { answer, idPart } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

interface SubmissionRow {
  id: string;
  scan_ciphertext_b64?: string | null;
  scan_iv_b64?: string | null;
  annotation_ciphertext_b64?: string | null;
  annotation_iv_b64?: string | null;
}

type MarkAuthor = 'teacher' | 'ai_unconfirmed' | 'ai_confirmed';

function authorOf(s: VectorStroke): MarkAuthor {
  if (s.source !== 'agent') return 'teacher';
  return s.confirmedAt ? 'ai_confirmed' : 'ai_unconfirmed';
}

/** Marks per exercise, part, page and author (the teacher, AI marks still to confirm, confirmed AI marks), counted by tool (stamps such as check_full, pen strokes); coordinates stay out. */
export function summarizeStrokes(strokes: VectorStroke[]) {
  const groups = new Map<string, { exercise_id?: string; part?: string; page?: number; by: MarkAuthor; tools: Record<string, number> }>();
  for (const s of strokes) {
    const by = authorOf(s);
    const key = `${s.exerciseId ?? ''}|${s.partLabel ?? ''}|${s.pageNumber ?? ''}|${by}`;
    const g = groups.get(key) ?? { exercise_id: s.exerciseId, part: s.partLabel, page: s.pageNumber, by, tools: {} };
    g.tools[s.tool] = (g.tools[s.tool] ?? 0) + 1;
    groups.set(key, g);
  }
  return [...groups.values()];
}

export function registerScanTools(ctx: StudentContext): void {
  if (!ctx.requested.has('scans:read')) return;
  ctx.server.registerTool(
    'scan_get',
    {
      title: 'Save a submission\'s scan as PDF',
      description: `Decrypts the scanned answer sheets locally and writes them to a PDF file; answers with the path, the page count and the marks per exercise, page and author (teacher, your unconfirmed marks, confirmed AI marks). Without pdf_path the file goes to a private temporary folder that is deleted when the connector stops. A pdf_path (a new .pdf under the working directory) keeps the file until the teacher deletes it, so give one only when the teacher asks; an existing file is never replaced. ${LOCAL_ONLY}`,
      inputSchema: { exam_id: z.string(), submission_id: z.string(), pdf_path: z.string().optional() },
      // Writes a file, though never over an existing one.
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (args) =>
      answer(ctx, 'scan_get', async () => {
        requireStudentScope(ctx, 'scans:read');
        const [row, k] = await Promise.all([ctx.api.get<SubmissionRow>(`/exams/${idPart(args.exam_id)}/submissions/${idPart(args.submission_id)}`), ctx.keys.get()]);
        if (!row.scan_ciphertext_b64 || !row.scan_iv_b64) throw new Error('This submission has no scan.');
        const pdf = await openBytes(k.key, base64ToUint8Array(row.scan_ciphertext_b64), base64ToUint8Array(row.scan_iv_b64), BYTES_AAD.scan(row.id), k.fallbackKeys);
        // Decrypted scans never go to the persistent cache: only the temporary folder or a path the teacher chose.
        const temp = await privateTempDir();
        const file = args.pdf_path
          ? await writeLocalFile(ctx.config, args.pdf_path, ['.pdf'], 'pdf_path', pdf, { overwrite: false, cache: false })
          : await writeLocalFile(ctx.config, path.join(temp, `${row.id}.pdf`), ['.pdf'], 'pdf_path', pdf, { extraRoot: temp, cache: false });
        const pages = (await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
        let marks: ReturnType<typeof summarizeStrokes> | undefined;
        if (row.annotation_ciphertext_b64 && row.annotation_iv_b64) {
          const strokes = await openJson<VectorStroke[]>(k.key, base64ToUint8Array(row.annotation_ciphertext_b64), base64ToUint8Array(row.annotation_iv_b64), BYTES_AAD.annotation(row.id), k.fallbackKeys);
          marks = summarizeStrokes(Array.isArray(strokes) ? strokes : []);
        }
        return { pdf_path: file, pages, marks };
      }),
  );
}
