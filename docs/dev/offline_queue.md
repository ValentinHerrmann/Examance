# Offline queue

A server write that fails for want of a connection waits in the browser and is sent later, in order. `services/offlineQueue.ts` holds the logic (what is queued, replay, conflicts, held writes, see [storage modes](storage_modes.md)); `services/queueStore.ts` is the only file that touches storage.

## At rest

`db.sealedQueue` (Dexie v22) holds one row per write. The body is sealed with AES-256-GCM under the data key, AAD `queue:v1:<id>`. Plain are the id, method, path, headers, order, workspace, the flags, and `rowId`: the id (or pseudonym) of the row a POST creates. The exam mirror and the replay order need these while no key is there.

- **Not one of `vaultTables()`.** A lock clears those tables in `all-server`; the queue is work that exists nowhere else.
- **In memory** bodies are readable while the tab is unlocked. A lock replaces every stored entry by its closed form (`closed`); the next unlock opens it again. `lockSession` waits for `queueStored()` before it leaves the page.
- **Sealing outlives the lock.** The queue keeps an encrypt-only, non-extractable copy of the key, so a save that fails while the tab locks is still stored. It cannot open anything.
- **Without a key nothing with a body is stored**; the entry stays in this tab's memory. A body is never written in plain.
- **An entry that does not open** (`unreadable`, after the account started over with a new key) stays stored, is never sent, holds nothing back, does not block a move and is shown by `HeldWritesBanner.svelte`, which offers to discard it.

## Entries of older versions

Before v22 entries lay unsealed in `db.offlineQueue`, before that in localStorage (`bg_offline_queue`). `withQueueHeld` seals those of the current workspace each time it runs, once the session has proved that it owns the workspace; the old row goes in the same transaction. Entries of another workspace stay untouched, because this account's key would lock their owner out. A tab still running an older version keeps using the old table and never sees a sealed row, so it cannot send one without its body; what it writes moves over at the next replay.

## Rules

- **One worker.** Every read-change-write runs in `withQueueHeld` (Web Lock `examance-offline-queue`); storage steps within a tab run one after another (`nextStep`).
- **Never bring back what another tab sent.** A changed entry is written only if it is still stored, and always from the queue as it is now, never from an older snapshot.
- **Seal before the transaction.** Awaiting WebCrypto inside a Dexie transaction ends it.
- **Remove through `removeWrites`**, which also deletes entries this tab does not know as stored.
- A closed entry stops the replay like a lost connection: without its body it is not the write.
