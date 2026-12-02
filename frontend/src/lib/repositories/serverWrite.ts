/** Server writes that the offline queue may replay (the endpoints are idempotent): a write that fails for lack of a connection waits in the queue, any other failure throws. */
import { api } from '#lib/api/client';
import { enqueueOrThrow } from '#lib/services/offlineQueue';
import { deleteUrl, trashHeaders, type DeleteOptions } from '#lib/trash/group';

/** One write; *noQueue* throws instead of queueing. */
export async function serverWrite(method: 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown, opts: { headers?: Record<string, string>; noQueue?: boolean } = {}): Promise<void> {
  const { headers, noQueue = false } = opts;
  try {
    if (method === 'PUT') await api.put(path, body, { silentError: true });
    else if (method === 'PATCH') await api.patch(path, body, { silentError: true });
    else await api.delete(path, { silentError: true, headers });
  } catch (err) {
    if (noQueue) throw err;
    enqueueOrThrow(err, path, method, body, headers);
  }
}

/** A delete that goes to the trash of `opts.group` unless permanent (issue #125). */
export function serverDelete(path: string, opts: DeleteOptions = {}): Promise<void> {
  return serverWrite('DELETE', deleteUrl(path, opts), undefined, { headers: trashHeaders(opts) });
}
