# Offline queue

A server write that fails for want of a connection waits in the browser and is sent later, in order. `services/offlineQueue.ts` holds the logic (what is queued, replay, conflicts, held writes, see [storage modes](storage_modes.md)); `services/queueStore.ts` is the only file that touches storage.

## Two tables

`readQueue` merges both tables and the replay follows `timestamp` across them, so it does not matter where an entry waits. `services/queueTarget.ts` names the table that takes new entries.

- **Neighbouring releases work side by side.** Tabs of two releases can be open at once, and a web app can be rolled back by one release: either way each finds everything the other stored.
- **A table is written only when the previous release reads it.** Keep this for every later change of the format, and do not roll the web app back by more than one release while changes wait.
- An entry is in exactly one place, and stays in its table unless `withQueueHeld` moves it.

## Moving entries

`withQueueHeld` moves entries that wait in a former place (`bg_offline_queue` in localStorage) and deletes the source row in the same transaction. Entries of another workspace stay untouched.

## Rules

- **One worker.** Every read-change-write runs in `withQueueHeld` (Web Lock `examance-offline-queue`); storage steps within a tab run one after another (`nextStep`).
- **Never bring back what another tab sent.** A changed entry is written only if it is still stored, and always from the queue as it is now, never from an older snapshot.
- **Remove through `removeWrites`**, which also deletes entries this tab does not know as stored.
