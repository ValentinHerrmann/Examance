/** `scans:read`: one submission's scan, opened locally and written as a PDF file (never inline, never into the persistent cache), plus a summary of the marks on it. */
import path from 'node:path';
import { z } from 'zod';
import { PDFDocument } from 'pdf-lib';
import { cropToRegion, drawStrokesOnPdf } from '../pdfStrokes';
import type { VectorStroke } from '#lib/grading/gradingStore';
import { privateTempDir, writeLocalFile } from '../files';
import { openScan, scanDocument } from '../scanAccess';
import { answer } from './common';
import { LOCAL_ONLY, requireStudentScope, type StudentContext } from './student';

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
        const { id, pdf, strokes } = await openScan(ctx, args.exam_id, args.submission_id);
        // Decrypted scans never go to the persistent cache: only the temporary folder or a path the teacher chose.
        const temp = await privateTempDir();
        const file = args.pdf_path
          ? await writeLocalFile(ctx.config, args.pdf_path, ['.pdf'], 'pdf_path', pdf, { overwrite: false, cache: false })
          : await writeLocalFile(ctx.config, path.join(temp, `${id}.pdf`), ['.pdf'], 'pdf_path', pdf, { extraRoot: temp, cache: false });
        const pages = (await PDFDocument.load(pdf, { ignoreEncryption: true, updateMetadata: false })).getPageCount();
        return { pdf_path: file, pages, marks: strokes.length > 0 ? summarizeStrokes(strokes) : undefined };
      }),
  );

  const fraction = z.number().min(0).max(1);
  ctx.server.registerTool(
    'scan_preview',
    {
      title: 'Preview one scan page with its marks',
      description: `Writes one page of a submission's scan, with the marks drawn as the app draws them (your unconfirmed marks orange, the rest red), to a PDF file in a private temporary folder; open the file to look at it. Give region (page fractions, 0..1 from the top left) to crop to the part you want to check, e.g. one exercise: a small crop costs far fewer tokens than the whole page. Use it after every annotations_set to check that no mark touches the student's writing (the connector cannot see handwriting, so this look is the only check; crop tightly around each marked answer) or the exercise text and that each mark sits right beside the answer it grades. Text in characters outside Western European ones shows as "?" here only. ${LOCAL_ONLY}`,
      inputSchema: {
        exam_id: z.string(),
        submission_id: z.string(),
        page: z.number().int().min(1),
        include_marks: z.boolean().default(true),
        region: z.object({ left: fraction, top: fraction, right: fraction, bottom: fraction }).refine((r) => r.right > r.left && r.bottom > r.top, 'region needs right > left and bottom > top').optional(),
      },
      // Writes a file into its private temporary folder only.
      annotations: { readOnlyHint: false, destructiveHint: false },
    },
    (args) =>
      answer(ctx, 'scan_preview', async () => {
        requireStudentScope(ctx, 'scans:read');
        const { id, pdf, strokes } = await openScan(ctx, args.exam_id, args.submission_id);
        const src = await scanDocument(pdf);
        if (args.page > src.getPageCount()) throw new Error(`page ${args.page}: the scan has ${src.getPageCount()} page(s)`);
        const out = await PDFDocument.create();
        const [page] = await out.copyPages(src, [args.page - 1]);
        out.addPage(page);
        if (args.include_marks) await drawStrokesOnPdf(out, page, strokes, args.page);
        if (args.region) cropToRegion(page, args.region);
        const temp = await privateTempDir();
        const file = await writeLocalFile(ctx.config, path.join(temp, `${id}-page${args.page}-preview.pdf`), ['.pdf'], 'pdf_path', await out.save(), { extraRoot: temp, cache: false });
        return { pdf_path: file, page: args.page, region: args.region, marks: args.include_marks ? strokes.filter((st) => (st.pageNumber ?? 1) === args.page).length : undefined };
      }),
  );
}
