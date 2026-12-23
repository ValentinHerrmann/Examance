/** Where the offline queue stores new entries: `db.sealedQueue` (true) or `db.offlineQueue` (false). Both are always read and sent, in one order. Tabs of the previous release must be able to read what this one stores, so it turns true one release after reading arrived (docs/dev/offline_queue.md). */
export const STORES_SEALED: boolean = false;
