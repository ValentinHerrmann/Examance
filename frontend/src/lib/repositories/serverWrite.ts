/** Server writes that the offline queue may replay (the endpoints are idempotent): a write that fails for lack of a connection waits in the queue, any other failure throws. */
import { api } from '#lib/api/client';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';

/** Announces a write of results to the server copy of an account that keeps them in the browser: the results move, or a GDPR erasure. Never on an ordinary save. */
export const RESULTS_MOVE = { 'X-Results-Write': 'move' };
export const RESULTS_ERASURE = { 'X-Results-Write': 'erasure' };

/** Error codes the caller handles itself: rethrown without the error dialog. */
const handledCode = (err: unknown, codes: readonly string[] | undefined) => !!codes?.length && codes.includes((err as { code?: unknown })?.code as string);

/** True when the server refused a results write because the account may not store results there (`server_results` off); deletes stay allowed. */
export const resultWriteRefused = (err: unknown): boolean => handledCode(err, ['ERR_FEATURE_NOT_ALLOWED']);

/** One write; *noQueue* throws instead of queueing; a *retryCode* answer is sent once more (a racing first insert), *quietCodes* go back to the caller without the dialog. */
export async function serverWrite(
  method: 'PUT' | 'PATCH' | 'DELETE',
  path: string,
  body?: unknown,
  opts: { headers?: Record<string, string>; noQueue?: boolean; retryCode?: string; quietCodes?: readonly string[] } = {}
): Promise<void> {
  const { headers, noQueue = false, retryCode, quietCodes } = opts;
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
export function serverDelete(path: string, opts: DeleteOptions = {}): Promise<void> {
  return serverWrite('DELETE', deleteUrl(path, opts), undefined, { headers: trashHeaders(opts) });
}
