/** Where the offline queue stores new entries: `db.sealedQueue` (true) or `db.offlineQueue` (false). Both are always read and sent, in one order. Tabs of the previous release must be able to read what this one stores, so it is true only from the release after the one that brought the reading (docs/dev/offline_queue.md). */
export const STORES_SEALED: boolean = true;
