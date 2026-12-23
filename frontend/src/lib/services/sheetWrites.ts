/** Queued writes of one graded sheet (its score rows, total and annotation layer): sent in order, and settled together when the sheet was saved elsewhere meanwhile (docs/dev/storage_modes.md "Two devices"). */
import type { QueuedRequest } from '#lib/db/schema';

type Write = Pick<QueuedRequest, 'url' | 'method' | 'body'>;
type Body = Record<string, unknown>;

const SCORES = /^\/exams\/([^/]+)\/submissions\/([^/?]+)\/scores(?:\/([^/?]+))?(?:\?|$)/;
const bodyOf = (req: Write): Body => (req.body && typeof req.body === 'object' ? (req.body as Body) : {});

/** Whether *req* is a grading save of this submission; an upload of its scan is not. */
export function isSheetWrite(req: Write, submissionId: string): boolean {
  if (SCORES.exec(req.url)?.[2] === submissionId || req.url.endsWith(`/submissions/${submissionId}/score`)) return true;
  const body = bodyOf(req);
  return req.method === 'POST' && req.url.endsWith('/submissions') && body.id === submissionId && !body.scan_ciphertext_b64;
}

/** The sheet whose scores *req* writes; null for any other write. */
export function sheetOf(req: Write): { examId: string; submissionId: string } | null {
  const [, examId, submissionId] = SCORES.exec(req.url) ?? [];
  return submissionId ? { examId, submissionId } : null;
}

/** Whether both belong to one sheet whose scores *asked* writes; a refused write of anything else stands alone. */
export function sameSheet(asked: Write, req: Write): boolean {
  const sheet = sheetOf(asked);
  return sheet !== null && isSheetWrite(req, sheet.submissionId);
}

/** A write's body without its compare-and-set preconditions. Score rows sent only to be compared (nothing sealed, or the version already stored) are left out, so they never replace what another device stored. */
export function unconditionalBody(body: unknown): unknown {
  if (!body || typeof body !== 'object') return body;
  const { expected_updated_at: _at, if_annotation_iv_b64: _iv, ...rest } = body as Body;
  if (!Array.isArray(rest.scores)) return rest;
  const scores = (rest.scores as Body[])
    .filter((row) => !('if_payload_iv_b64' in row) || (row.payload_iv_b64 ?? null) !== row.if_payload_iv_b64)
    .map(({ if_payload_iv_b64: _row, ...row }) => row);
  return { ...rest, scores };
}

export interface QueuedScoreRow {
  submission_id: string;
  exercise_id: string;
  id?: string;
  payload_ciphertext_b64?: string | null;
  payload_iv_b64?: string | null;
}

type Layer = { id: string; annotation_ciphertext_b64?: string | null; annotation_iv_b64?: string | null; has_annotations?: boolean | null };

/** A submission's row with the marks still waiting in the queue; the next save must name that layer, not the older stored one. */
export function withQueuedLayer<T extends Layer>(row: T, queue: readonly Write[]): T {
  let latest = row;
  for (const req of queue) {
    if (req.method !== 'POST' || !isSheetWrite(req, row.id)) continue;
    const { annotation_ciphertext_b64: ct, annotation_iv_b64: iv, clear_annotations: cleared } = bodyOf(req) as Partial<Layer> & Body;
    if (iv) latest = { ...latest, annotation_ciphertext_b64: ct, annotation_iv_b64: iv, has_annotations: true };
    else if (cleared) latest = { ...latest, annotation_ciphertext_b64: null, annotation_iv_b64: null, has_annotations: false };
  }
  return latest;
}

type Rows<T> = Map<string, T | QueuedScoreRow>;

/** Applies one waiting PUT or DELETE of a submission's score rows. */
function applyWrite<T extends QueuedScoreRow>(rows: Rows<T>, req: Write, submission: string, exercise: string | undefined): void {
  if (req.method === 'DELETE') {
    if (exercise) rows.delete(`${submission}:${exercise}`);
    return;
  }
  const { scores } = bodyOf(req);
  if (!Array.isArray(scores)) return;
  for (const row of scores as Omit<QueuedScoreRow, 'submission_id'>[]) {
    const key = `${submission}:${row.exercise_id}`;
    if (row.payload_iv_b64) rows.set(key, { ...row, submission_id: submission, id: rows.get(key)?.id ?? row.id });
  }
}

/** Stored score rows of an exam (or of one *submissionId*) with the writes still waiting in the queue applied: a sheet opened again must not show, or save over, older points. */
export function withQueuedScores<T extends QueuedScoreRow>(rows: readonly T[], queue: readonly Write[], examId: string, submissionId?: string): (T | QueuedScoreRow)[] {
  const byKey: Rows<T> = new Map(rows.map((row) => [`${row.submission_id}:${row.exercise_id}`, row]));
  for (const req of queue) {
    const [, exam, submission, exercise] = SCORES.exec(req.url) ?? [];
    if (exam === examId && (submissionId === undefined || submission === submissionId)) applyWrite(byKey, req, submission, exercise);
  }
  return [...byKey.values()];
}
