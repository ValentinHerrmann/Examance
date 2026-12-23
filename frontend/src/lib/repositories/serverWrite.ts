/** Server writes that the offline queue may replay (the endpoints are idempotent): a write that fails for lack of a connection waits in the queue, any other failure throws. */
import { api } from '#lib/api/client';
import { get } from 'svelte/store';
import { enqueueOrThrow, enqueueRequest, flushOfflineQueue, offlineQueue } from '#lib/services/offlineQueue';
import type { QueuedRequest } from '#lib/db/schema';
import { isSheetWrite } from '#lib/services/sheetWrites';
import { workspaceIdStore } from '#lib/stores/workspaceState';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';

/** Announces a write of results to the server copy of an account that keeps them in the browser: the results move (or a GDPR erasure, `RESULTS_ERASURE` in `trash/group.ts`). Never on an ordinary save. */
export const RESULTS_MOVE = { 'X-Results-Write': 'move' };

/** Error codes the caller handles itself: rethrown without the error dialog. */
const handledCode = (err: unknown, codes: readonly string[] | undefined) => !!codes?.length && codes.includes((err as { code?: unknown })?.code as string);

/** True when the server refused a results write because the account may not store results there (`server_results` off); deletes stay allowed. */
export const resultWriteRefused = (err: unknown): boolean => handledCode(err, ['ERR_FEATURE_NOT_ALLOWED']);

/** This workspace's queued writes, in order. Take them before a read: a write replayed meanwhile is then in both, never in neither. */
export function waitingWrites(): QueuedRequest[] {
  const workspaceId = get(workspaceIdStore) ?? undefined;
  return get(offlineQueue).filter((req) => req.workspaceId === workspaceId);
}

const sheetIsQueued = (submissionId: string): boolean => waitingWrites().some((req) => isSheetWrite(req, submissionId));

/** True when older saves of this sheet still wait in the queue after trying to send them: the next one must wait behind them, or the replay would write the older points last. */
export async function mustQueueBehind(submissionId: string): Promise<boolean> {
  if (!sheetIsQueued(submissionId)) return false;
  if (typeof navigator === 'undefined' || navigator.onLine !== false) await flushOfflineQueue();
  return sheetIsQueued(submissionId);
}

/** One write; *behindSheet* queues it behind that submission's waiting saves; *noQueue* throws instead of queueing; a *retryCode* answer is sent once more (a racing first insert), *quietCodes* go back to the caller without the dialog. */
export async function serverWrite(
  method: 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  opts: { headers?: Record<string, string>; noQueue?: boolean; behindSheet?: string; retryCode?: string; quietCodes?: readonly string[] } = {}
): Promise<void> {
  const { headers, noQueue = false, behindSheet, retryCode, quietCodes } = opts;
  if (behindSheet && !noQueue && (await mustQueueBehind(behindSheet))) return enqueueRequest(path, method, body, headers);
  try {
    if (method === 'PUT') await api.put(path, body, { silentError: true });
    else if (method === 'PATCH') await api.patch(path, body, { silentError: true });
    else await api.delete(path, { silentError: true, headers });
  } catch (err) {
    if (retryCode && handledCode(err, [retryCode])) return serverWrite(method, path, body, { headers, noQueue, quietCodes });
    if (noQueue || handledCode(err, quietCodes)) throw err;
    enqueueOrThrow(err, path, method, body, headers);
  }
}

/** A delete that goes to the trash of `opts.group` unless permanent (issue #125). */
export function serverDelete(path: string, opts: DeleteOptions = {}, behindSheet?: string): Promise<void> {
  return serverWrite('DELETE', deleteUrl(path, opts), undefined, { headers: trashHeaders(opts), behindSheet });
}
