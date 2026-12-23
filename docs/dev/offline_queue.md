# Offline queue

A server write that fails for want of a connection waits in the browser and is sent later, in order. `services/offlineQueue.ts` holds the logic (what is queued, replay, conflicts, held writes, see [storage modes](storage_modes.md)); `services/queueStore.ts` is the only file that touches storage.

## Two tables

`readQueue` merges both tables and the replay follows `timestamp` across them, so it does not matter where an entry waits. `services/queueTarget.ts` (`STORES_SEALED`) names the one that takes new entries: `offlineQueue` for now, `sealedQueue` from the release after the one that brought the reading.

- **Neighbouring releases work side by side.** Tabs of two releases can be open at once, and a web app can be rolled back by one release: either way each finds everything the other stored.
- **A table is written only when the previous release reads it.** Keep this for every later change of the format, and do not roll the web app back by more than one release while changes wait.
- An entry is in exactly one place, and a sealed one stays sealed whichever table takes new entries.

## The sealed table

`db.sealedQueue` (Dexie v22) holds one row per write. The body is sealed with AES-256-GCM under the data key, AAD `queue:v1:<id>`. Plain are the id, method, path, headers, order, workspace, the flags, and `rowId`: the id (or pseudonym) of the row a POST creates. The exam mirror and the replay order need these while no key is there.

- **Not one of `vaultTables()`.** A lock clears those tables in `all-server`; the queue is work that exists nowhere else.
- **In memory** bodies are readable while the tab is unlocked. A lock replaces every stored entry by its closed form (`closed`); the next unlock opens it again. `lockSession` waits for `queueStored()` before it leaves the page. An entry of `offlineQueue` is not closed.
- **Sealing outlives the lock.** The queue keeps an encrypt-only, non-extractable copy of the key, so a save that fails while the tab locks is still stored. It cannot open anything.
- **Without a key nothing with a body is stored here**; the entry stays in this tab's memory.
- **An entry that does not open** (`unreadable`) stays stored, is never sent, holds nothing back, does not block a move and is shown by `HeldWritesBanner.svelte`, which offers to discard it. A GDPR erasure matches it by its path and `rowId` only. After starting over with a new key the owner check comes first and blocks the browser while such entries wait.

## Moving entries

`withQueueHeld` moves entries that wait in a former place and deletes the source row in the same transaction: `bg_offline_queue` (localStorage) always, `offlineQueue` once `STORES_SEALED` is true. Into `sealedQueue` only entries of the current workspace move, and only once its owner is confirmed; those of another workspace stay untouched, because this account's key would lock their owner out.

## Rules

- **One worker.** Every read-change-write runs in `withQueueHeld` (Web Lock `examance-offline-queue`); storage steps within a tab run one after another (`nextStep`).
- **Never bring back what another tab sent.** A changed entry is written only if it is still stored, and always from the queue as it is now, never from an older snapshot.
- **Seal before the transaction.** Awaiting WebCrypto inside a Dexie transaction ends it.
- **Remove through `removeWrites`**, which also deletes entries this tab does not know as stored.
- A closed entry stops the replay like a lost connection: without its body it is not the write.
