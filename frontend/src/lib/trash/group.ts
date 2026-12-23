/** One UI action's trash group (issue #125): every delete it sends shares the group, so the Trash page restores them together. */

/** How a repository delete treats the trash: `group` ties several deletes into one entry, `permanent` skips the trash (housekeeping), `'erasure'` does so for a GDPR erasure, which waiting changes of other devices must not undo. */
export interface DeleteOptions {
  group?: string;
  permanent?: boolean | 'erasure';
}

/** Announces a GDPR erasure to the server: it may change a server copy the account keeps no results in, and changes made before it are not applied after it. */
export const RESULTS_ERASURE = { 'X-Results-Write': 'erasure' };

export function newTrashGroup(): string {
  return crypto.randomUUID();
}

/** Request headers of a delete: a trashed one names its group, a GDPR erasure says so; none for another permanent one or without a group (the server then makes one per request). */
export function trashHeaders(opts: DeleteOptions = {}): Record<string, string> | undefined {
  if (opts.permanent === 'erasure') return RESULTS_ERASURE;
  return opts.group && !opts.permanent ? { 'X-Trash-Group': opts.group } : undefined;
}

/** Appends `permanent=true` to a delete URL when the delete must skip the trash. */
export function deleteUrl(path: string, opts: DeleteOptions = {}): string {
  if (!opts.permanent) return path;
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}permanent=true`;
}
