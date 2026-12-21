/** The grade page's reads and writes of one submission's annotation layer (the marks on the scan). */
import { openAnnotation, sealAnnotation } from '#lib/db/dbEncryption';
import type { SubmissionRecord } from '#lib/db/schema';
import { submissionRepository } from '#lib/repositories/submissionRepository';
import type { VectorStroke } from './gradingStore';

type LayerFields = Pick<SubmissionRecord, 'annotationCt' | 'annotationIv' | 'hasAnnotations'>;

/** The submission's marks; the layer comes without the scan when the list row lacks it, and `sub` takes over its IV so a save's compare-and-set names this layer. @throws when the stored layer does not open: reading it as "no strokes" would let a save drop stamp-derived scores. */
export async function loadSubmissionStrokes(
  examId: string,
  sub: SubmissionRecord,
  keys: { sessionKey: CryptoKey | null; fallbackSessionKey: CryptoKey | null },
): Promise<VectorStroke[]> {
  // A row read without its layer must never read as "no strokes"; the layer comes without the scan (the viewer reads that).
  const layer = sub.annotationCt || sub.hasAnnotations === false ? sub : await submissionRepository.getById(examId, sub.id, keys.sessionKey, { scan: false });
  if (layer && layer !== sub) {
    sub.annotationCt = layer.annotationCt;
    sub.annotationIv = layer.annotationIv;
    sub.hasAnnotations = Boolean(layer.annotationCt);
  }
  if (!layer?.annotationCt || !layer.annotationIv || !keys.sessionKey) return [];
  const bytes = await openAnnotation(layer.id, layer.annotationCt, layer.annotationIv, keys.sessionKey, keys.fallbackSessionKey);
  return JSON.parse(new TextDecoder().decode(bytes));
}

/** What a save writes to the layer: the sealed marks, a clear of a stored layer, or nothing (strokes still from another student, or no marks and none stored). */
export async function annotationWrite(sub: SubmissionRecord, strokes: VectorStroke[], ownsStrokes: boolean, key: CryptoKey): Promise<{ annotation?: LayerFields; clearAnnotations: boolean }> {
  if (ownsStrokes && strokes.length > 0) {
    const sealed = await sealAnnotation(sub.id, new TextEncoder().encode(JSON.stringify(strokes)), key);
    return { annotation: { annotationCt: sealed.ct, annotationIv: sealed.iv, hasAnnotations: true }, clearAnnotations: false };
  }
  // Only a stored layer is cleared: every autosave of a mark-free student would otherwise put an empty entry into the trash.
  if (ownsStrokes && (sub.annotationCt || sub.hasAnnotations)) return { annotation: { annotationCt: undefined, annotationIv: undefined, hasAnnotations: false }, clearAnnotations: true };
  return { clearAnnotations: false };
}
