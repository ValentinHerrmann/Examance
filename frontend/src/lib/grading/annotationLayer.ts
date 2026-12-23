/** The grade page's reads and writes of one submission's annotation layer (the marks on the scan). */
import { openAnnotation, sealAnnotation } from '#lib/db/dbEncryption';
import { isLayerUnchecked } from '#lib/db/agentWritten';
import type { SubmissionRecord } from '#lib/db/schema';
import { translate } from '#lib/i18n';
import type { VectorStroke } from './gradingStore';
import { parseStrokeLayer } from './strokeGeometry';

type LayerFields = Pick<SubmissionRecord, 'annotationCt' | 'annotationIv' | 'annotationAgentAt' | 'hasAnnotations'>;

/** The submission's marks; a list row without its layer is read through `readLayer` (the session's one shared read, #461). @throws when the stored layer does not open: reading it as "no strokes" would let a save drop stamp-derived scores. */
export async function loadSubmissionStrokes(
  sub: SubmissionRecord,
  readLayer: (sub: SubmissionRecord) => Promise<SubmissionRecord | null>,
  keys: { sessionKey: CryptoKey | null; fallbackSessionKey: CryptoKey | null },
): Promise<VectorStroke[]> {
  // A row read without its layer must never read as "no strokes"; the layer comes without the scan (the viewer reads that).
  const layer = sub.annotationCt || sub.hasAnnotations === false ? sub : await readLayer(sub);
  if (!layer?.annotationCt || !layer.annotationIv || !keys.sessionKey) return [];
  const bytes = await openAnnotation(layer.id, layer.annotationCt, layer.annotationIv, keys.sessionKey, keys.fallbackSessionKey);
  return parseStrokeLayer(bytes);
}

/** What a save writes to the layer: the sealed marks, a clear of a stored layer, or nothing (strokes still from another student, or no marks and none stored). The agent's time stays with the marks until *checked*: the teacher looked through the sheet. */
export async function annotationWrite(sub: SubmissionRecord, strokes: VectorStroke[], ownsStrokes: boolean, key: CryptoKey, checked = false): Promise<{ annotation?: LayerFields; clearAnnotations: boolean }> {
  if (ownsStrokes && strokes.length > 0) {
    const sealed = await sealAnnotation(sub.id, new TextEncoder().encode(JSON.stringify(strokes)), key);
    return { annotation: { annotationCt: sealed.ct, annotationIv: sealed.iv, annotationAgentAt: checked ? undefined : sub.annotationAgentAt, hasAnnotations: true }, clearAnnotations: false };
  }
  // Only a stored layer is cleared: every autosave of a mark-free student would otherwise put an empty entry into the trash.
  if (ownsStrokes && (sub.annotationCt || sub.hasAnnotations)) return { annotation: { annotationCt: undefined, annotationIv: undefined, annotationAgentAt: undefined, hasAnnotations: false }, clearAnnotations: true };
  return { clearAnnotations: false };
}

/** The graded PDF's gate: marks an AI agent wrote wait until the teacher has looked through the sheet (`AgentLayerNotice`). */
export function assertLayerChecked(sub: Pick<SubmissionRecord, 'annotationAgentAt'>, studentName?: string | null): void {
  if (isLayerUnchecked(sub)) throw new Error(translate('grading.agent.layerBlocked', { name: studentName ? ` (${studentName})` : '' }));
}
