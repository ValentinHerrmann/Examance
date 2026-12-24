# Storage modes: strategy and invariants

Issue #47 ("Ensure consistent mode switching") reported that modes got mixed up, that server data appeared in local mode, and that the mode changed on its own. It took three rounds:

1. **Round 1** bound the data in each browser to an owner and a mode.
2. **Round 2** made the UI state-accurate.
3. **Round 3** (the current design) reshaped the product: local mode is gone, the mode belongs to the account, and switching is a fluent move of the results.

## Model

- **Every session is an account session.** The local passphrase vault and the `all-local` mode were discontinued; there is no migration (see "Legacy local data").
- **Exams and exercises always live on the server.** The storage mode only decides where grading results live. Grading results are students, submissions with their scans and annotations, and per-exercise scores. Courses' sealed details, persistent students and their enrolments (issue #374, `docs/dev/courses.md`) count as results too; only course titles stay on the server in both modes.

  | Mode | Results live in |
  |---|---|
  | `all-server` | On the server, client-side encrypted except `total_score` |
  | `hybrid` | Only in the browser where they were recorded (IndexedDB, encrypted) |

  Only data about pupils (identities, scans, ink, per-student scores) stays in the browser in `hybrid`. The anonymised **statistics record** of each exam lives on the server in both modes and outlives the results (`docs/dev/statistics_snapshots.md`, issue #238).

- **The mode belongs to the account.** It is stored in `teachers.storage_mode` (Alembic `0024`) and every browser of the account follows it.
  - It is nullable, with **no default**. Nothing ever sets it implicitly.
  - Until the account chooses, `openWorkspace()` returns `needs-choice`. The root layout then keeps routes unmounted and opens the non-dismissible `storage/StorageChoiceModal` (the storage card of `/settings`). Changing the mode later happens only on `/settings`; both request the root layout's one `StorageModeSwitchWizard` through `requestedModeSwitch` (`services/storageModeSwitch.ts`).
  - **Admin accounts have no mode** (issue #58): they hold no exams or results. `openWorkspace()` returns `admin` for them: it loads the capabilities only to bind the tab to its account, never checks, claims or replaces this browser's workspace and never asks for a mode. Everything gated on the `ok` state (offline-queue replay, the result banners) therefore skips admins.
- **Capabilities** (`GET /user/capabilities` returns `{account_id, storage_mode, allowed_storage_modes, features}`). It is built by the single function `capabilities_for(teacher)` in `backend/app/services/capabilities.py`. Since issue #53 an admin sets two switches per account, stored as `teachers.allow_server_results` and `allow_server_latex` (both default to on, and accounts that existed before kept everything); the Admin UI (`/admin/users`) and `PATCH /admin/users/{id}/features` change them, and new accounts get them from the invitation, the approval or the always-allowed domain they registered with. They are **enforced** on both sides: the UI offers only what `frontend/src/lib/stores/capabilities.ts` allows, and the server refuses what the account may not use.
  - `server_results`: whether `all-server` is allowed. `hybrid` is always allowed, so a teacher's `allowed_storage_modes` is never empty (an admin's is, along with every feature). `capabilities_for` reports `["hybrid"]` without it.
  - `server_latex`: whether LaTeX may be compiled on the server; always off on a server without the LaTeX worker (`settings.server_latex_available`), which `server_latex_installed` reports to every account, admins included, so texts and the admin's switch name that reason (`serverLatexInstalled`). Exams and exercises always live on the server and have **no** switch.
  - **Freshness and ownership.** The frontend asks at every unlock, again whenever the tab comes back into view (at most every 30 s, `refreshCapabilities()` in `lib/db/workspace.ts`) and when the settings page opens, so an admin's change applies without signing in again. A changed answer re-runs `openWorkspace()`. The answer carries `account_id`; the per-tab cache is only used for the same account and is cleared at sign-out. If the server answers for a different account than the tab signed in as (another tab of the same browser signed in as someone else, and the access cookie is shared), the tab locks itself instead of showing that account's options or data.
  - The frontend renders every mode and server-feature option from `stores/capabilities.ts`, never from a hard-coded list. A disallowed option shows "not enabled for your account". Compile sites pick their engine through `effectiveLatexCompilation()` (never the raw preference), so without `server_latex` they compile locally in the browser.
  - `PUT /user/storage-mode {mode, expected}` is compare-and-set in one conditional `UPDATE` (issue #288): 409 `ERR_STORAGE_MODE_CHANGED` when another browser changed it, 403 `ERR_STORAGE_MODE_NOT_ALLOWED` when the mode is not allowed.
  - Server-side gates (`ERR_FEATURE_NOT_ALLOWED`, 403): `POST /compile/latex/jobs` (and its poll) needs `server_latex`. The result **write** endpoints follow the account's mode, see "The server follows the mode" below. A trash restore brings everything except the result rows of an account whose results live in the browser; those stay in the trash (`results_in_browser`). The Trash page (`/trash`, `docs/dev/trash.md`) replaced the old Settings card "Restore results deleted from the server" (issues #125 and #196). In `hybrid` the browser keeps a matching local trash, restorable only while the account is in hybrid mode.

## The server follows the mode

`require_server_results_writable` (`services/capabilities.py`) guards every endpoint that writes results: exam students, submissions, scores, annotations, grading reviews, the pseudonym re-key, roster students and enrolments, sealed course details, grade items and entries, participation notes. `backend/tests/test_results_home.py` pins the list; a new result endpoint takes the dependency and joins it.

| Stored mode | `server_results` | Result writes |
|---|---|---|
| `all-server` | any | taken (a revoked account keeps writing until it has moved, below) |
| none yet | on | taken |
| `hybrid` | on | `503 ERR_RESULTS_IN_BROWSER`, unless the request carries `X-Results-Write: move` or `erasure` |
| `hybrid` or none | off | `403 ERR_FEATURE_NOT_ALLOWED`, with or without the header |

- **The header is a safeguard for the app's own saves, not an access check:** the account's own client sets it, and the server turns away results sent without it, so none end up there by mistake. It (`RESULTS_MOVE`, `RESULTS_ERASURE` in `repositories/serverWrite.ts`) announces each single request, so there is no state on the server that an interrupted move could leave behind. Only `resultsMover.ts` sends `move` (the mode changes last, so its writes arrive while the account is still hybrid), and only the GDPR erasure sends `erasure` (it takes one person out of a kept server copy). Every other writer goes through the repositories without it.
- **Never gated:** reads, deletes, exams and exercises, course titles and archiving, clearing course details, statistics records, scan layouts, result shares and sign-up links.
- **Why 503:** every version of the web app keeps a write that failed with a 5xx and drops one refused with a 4xx.
- **Held writes.** The code reaches a browser when the mode was changed on another device, or `403 ERR_FEATURE_NOT_ALLOWED` when `server_results` was switched off too. A 403 that names a `module` in its detail comes from an app module an admin blocked instead: a direct save then shows the error dialog, a queued write is held too. The offline queue marks such a write `held` with its `heldReason` (storage, module, a student erased since ([trash](trash.md#changes-that-arrive-after-an-erasure)) or the refusal's message), which the notice names: it stays stored in this browser, does not hold back later writes (except those to the same row and deletes of it, `behindHeld`), does not block a move and is never sent again on its own. `HeldWritesBanner.svelte` tells the teacher, takes over the current mode, and offers to send the changes (once the account is `all-server` again) or to discard them. A write sent this way is marked `released`: whatever the server then refuses (404, 409, validation) is held again, so only the teacher discards it. A GDPR erasure runs while no tab replays the queue and drops every queued write that names the person, held or waiting (`dropWritesAbout`).

## Revoking `server_results`

An admin can switch `server_results` off for an account whose results already live on the server. Nothing is deleted or moved by the switch itself, and nothing is lost:

1. The account's stored mode stays `all-server`, but `capabilities_for` no longer lists it as allowed. On the next unlock `openWorkspace()` sees a mode that is not allowed and returns `needs-choice` (the same path as a first choice), so routes stay unmounted and the storage modal opens, non-dismissible.
2. The choice offers only the allowed modes, i.e. `hybrid`. Choosing it runs the normal move (below) from the **server's recorded mode**: `StorageModeSwitchWizard` takes `from` from the capabilities answer when the workspace has published no mode, because the compare-and-set compares against the server's value. The results are read from the server (reads are never gated), written to the browser and verified, then the mode is committed and the old server copy is kept or soft-deleted, as asked.
3. Until that move has happened the account keeps its write access to the server. The gate on result writes lets an account through while its stored mode is `all-server`, because refusing those writes would strand grading done in the meantime in the offline queue. Once the mode is `hybrid` the writes are refused, a move's included; in that mode the client keeps results in the browser and does not send them to the server anyway.
4. Offline with no cached capabilities, a tab trusts the mode its browser last worked in instead of allowing nothing, so it is not stranded in a choice it cannot make.

Revoking `server_latex` needs no move: the compile sites fall back to local compilation, and the server refuses a compile request that still arrives.

## Why the switch is fluent now

Round 1 rejected fluent mixing. Two things made it unsafe then: local mode had its own passphrase key, and exams lived in two different stores. Both are gone.

Both modes now seal under the same account data key, and only the results move. A move therefore needs no re-encryption, no export/wipe/import, and no data-loss window.

## The move (`frontend/src/lib/services/resultsMover.ts`)

1. **Preconditions.** Flush the offline queue; refuse while writes for this workspace are still pending (`PendingWritesError`, "send now"). Record the move in `bg_pending_mode_switch`, so other tabs show a blocking overlay (`stores/workspaceSync.ts`).
2. **Copy, per exam.** Read the results from the source side, then write them to the destination:
   - **Server → browser:** `GET` students, `submissions?include_annotations=true` plus each scan from `GET …/submissions/{id}/scan` (`fetchServerSubmissions`; a flagged scan that cannot be read aborts the move), and scores.
   - **Browser → server:** students by `POST` (upsert on pseudonym), submissions by `POST` with id (upsert), scores by `PUT` (upsert on submission+exercise).

   A record that fails to decrypt aborts the move rather than being re-sealed as blanks.
3. **Verify** by identity, never by count (`MoveVerificationError`): every exam's records by id (students by join key); course rows towards the browser by id, towards the server by id and seal (IV), so an older server copy under the same id does not pass (#474).
4. **Commit.** Write the account's mode with compare-and-set on `from`, publish it, remember it in the manifest, and announce it (`bg_mode_changed`) so other tabs reload.
5. **Old copy, asked each time.** The user keeps it or deletes it:
   - **To the browser:** `POST /user/purge-server-student-data` soft-deletes, with a 7-day grace period. Results still waiting in the server's trash first move into this browser's trash for their remaining days (`docs/dev/trash.md`, "Moving to the browser").
   - **To the server:** the local results of the exams that moved and verified (`movedExams`) are cleared in one Dexie transaction. A skipped exam keeps them, since they exist nowhere else (F11). Course data likewise: only the course rows that verified (`movedCourseRows`) are deleted; rows of a course gone from the server stay, and so does a persistent student that a kept row still points at (#474). An older duplicate grade of a pair whose newest grade verified counts as moved, because the server keeps one grade per pair.
6. **Reload** the page, because every list was loaded under the old mode.

**Interruptions and leftovers:**
- **Interrupted move:** every write is an idempotent upsert, so it is simply run again. The layout shows "run again" when a pending record exists that this tab does not own.
- **Stray local results:** an `all-server` browser that still holds local results (for example a former hybrid browser after another browser switched the account) shows a banner. It runs the same mover towards the server. Until then the all-server lock wipe (`lockSession()`) keeps the result tables and the browser trash (issue #450); it drops only the server cache.
- **Clearing the workspace:** the settings "clear all session data" button and the workspace menu's "clear" share `confirmWorkspaceClear()` + `clearWorkspace()` (`services/archiveService.ts`); the confirm names how many rows exist only in this browser (`localOnlyCount()`).
- **Hybrid browser without results:** shows a hint that results live only in the browser where they were recorded.

**The first choice** runs through the same dialog with `from = null`. If neither side holds results, the choice is just the compare-and-set write.

## Workspace manifest and owner binding (`frontend/src/lib/db/workspace.ts`)

**The manifest** is a single-row `workspace` table holding `workspaceId`, the last known mode (an offline copy only), the owner (account id, e-mail, backend), and a key canary.

**Owner check.** `openWorkspace()` runs after every unlock and before routes mount:
- The canary must decrypt, and the account and backend must match.
- An unclaimed manifest is claimed if its existing data opens with the session key.
- Data without local results (only a cache) of another owner is replaced silently.
- Otherwise the session is blocked:
  - `foreign-account` / `foreign-key`, with a confirmed reset;
  - `pending-writes` when another account's offline writes wait.
- Unbound offline-queue entries are stamped only after the owner check passes.

**The offline queue** (`services/offlineQueue.ts`) lives in IndexedDB (`services/queueStore.ts`, see [Offline queue](offline_queue.md)) with an in-memory mirror, so queued writes survive a reload. Tabs share it; a Web Lock (`examance-offline-queue`) serializes their flushes, so one write is never replayed twice. A replayed write refused as stale (`utils/saveConflict.ts` `isSaveConflict`, #465) is not dropped as refused: the replay stops there (order), the entry stays stored with `awaitingDecision` and holds back everything behind it, and after the lock is released the teacher is asked (`settleQueuedConflict`). Keep mine sends it again in its place without its precondition, take theirs deletes it (for a graded sheet both answers count for all of its waiting saves, see below), deciding later leaves it flagged: background replays (timer, `online`, tab visible) stop at it unsent, and only `flushOfflineQueue({ ask: true })` (workspace opened, the switch wizard's "sync now", "Decide now" in `HeldWritesBanner`, shown while `undecidedWritesCount` > 0) asks again. The question stays open across navigation (`staysOnNavigation`; not shown on `/unlock`), closes unanswered on lock, sign-out and when a storage mode must be chosen, and is never asked over that choice by itself. An answer counts only while the change still awaits it, since another tab may have settled it. The saves of a graded sheet carry one; note writes drop theirs when queued (`docs/dev/participation.md`).

**Two devices** on one graded sheet: a page left open must neither overwrite nor delete points entered elsewhere since.

- **What is compared.** Every save of the grading page (`GradingSession`, also in an exercise pass) sends all rows of the sheet with `if_payload_iv_b64`: the changed ones sealed anew, the others exactly as stored, and `null` without a payload for "nothing stored here". The server only compares the last two kinds and leaves those rows alone. The server writes all or nothing and answers 412 `ERR_SCORES_CHANGED`; hybrid compares in one Dexie transaction (two tabs). The total is saved after the rows it belongs to. A row the sheet never saw is never deleted.
- **What counts as own.** `grading/scoreVersions.ts` knows the version each open sheet read and this tab's last write of each row, whichever view made it (MC check, donation, re-read), also a queued one. The same `PUT` sent twice (its answer was lost) is no change. So one tab alone is never asked; a second tab counts as another device.
- **The question** is the usual one (`utils/saveConflict.ts`). Keep mine (`grading/openSheet.ts` `rebase`) keeps the exercises changed on this page and takes every other one as stored; take theirs reloads points and marks. New suggestions of an AI agent on exercises the teacher left alone join the sheet without a question.
- **Waiting saves.** `services/sheetWrites.ts` names the queued writes of one sheet. A new save of the sheet waits behind them (`mustQueueBehind`), reading the scores or marks applies them first (`withQueuedScores`, `withQueuedLayer`), and one answer settles them all: keep mine sends the rows changed here without the comparison, drops those only compared, and then writes the total of the points as they are stored (`refreshTotal`); take theirs drops all of them. A page still open on that sheet may ask once more at its next change.
- **Without a comparison:** the score grid and the paste import read the rows just before writing and write only cells that were changed; the MC check writes the one answer the teacher set. The last one wins there. Marks: only the AI agent's are merged (`docs/dev/agent_bridge.md`).
- Tests: `tests/ui/gradingTwoDevices.test.ts`, `tests/ui/scoreGridStale.test.ts`.

**Submission blobs** (issue #414). A hybrid submission is stored in two tables: the `submissions` row (metadata, the sealed total, plain `hasScan`/`hasAnnotations` flags) and its `submissionBlobs` row (same id; `scanCt`, `scanIv`, `annotationCt`, `annotationIv`, sealed as before). List reads (dashboards, sidebars, statistics) used to structured-clone every scan out of IndexedDB just to read totals.
- Only `db/submissionRows.ts` reads, writes and deletes the two together, each in one Dexie transaction; a transaction that writes submissions must cover `submissionTables()`. `putSubmissionRows` writes whole rows (an absent blob field erases it, as the former single-row put did) and refuses a row read without its blobs (flags set, bytes missing). `SUBMISSION_CODEC` keeps the flags as plain fields, so a list row that went through `encryptSubmission` still carries them to that guard; the hybrid save (`mergeStoredRow`) joins the stored blobs first and then sets the flags from the merged bytes.
- `submissionRepository` list reads (`getAll`, `getByExamId`) carry no scan and no annotation layer in **either** mode unless asked: `includeScans` adds `scanCt`/`scanIv`, `includeAnnotations` adds `annotationCt`/`annotationIv` (server: `include_annotations=true`; scans come one submission at a time as raw bytes from `GET …/submissions/{id}/scan`, never inside JSON). The flags are always set. Only export/archive, MC re-runs (which skip the fetch for `hasScan === false`) and the grading session's strokes ask for blobs; `getById` returns the whole record in both modes. The mover, archive export and trash capture read everything, and `fetchServerSubmissions` throws for a row flagged with a scan it cannot read, so an integrity caller never carries it without its scan.
- Dexie v21 moves existing rows in its upgrade transaction, ten rows at a time, ciphertext as is (no key needed). A throw aborts the whole upgrade and leaves v20 intact. IndexedDB has no downgrade: once a browser has opened v21, an older build cannot open the database, so this bump is one-way.

**Resetting the workspace** (`replaceWorkspace`) is one transaction: every data table is cleared and the new manifest written. It also clears the offline queue and the compile cache.

**Cross-tab coherence:** a change of `bg_workspace_id` or `bg_mode_changed` reloads every other tab.

**`teacherId` in the multi-tab handover:** it is part of the `PROVIDE_KEYS` broadcast. Without it, a restored tab compared an e-mail against a teacher id and treated the account as foreign.

## Legacy local data

A pre-#47 browser has no manifest. One is created from what the browser had cached (`legacyCachedMode()`), and the old per-browser key `bg_storage_policy` is then removed:
- **No cache, or `all-local`, with data:** the manifest gets the mode `all-local`, which marks legacy local data.
- **A cached `hybrid` or `all-server` with data:** kept as the offline copy, so the results of a former hybrid browser stay recognised. The account still has to choose its mode on the server.
- **Leftover passphrase parameters** (`bg_anon_*`) next to unclaimed data are also treated as legacy local data.

Legacy local data is never opened. The blocked screen (`legacy-local`) offers only "delete and continue", which removes the data and the `bg_anon_*` keys.

## Results without an exam

Hybrid results outlive their exam when it is deleted in another browser or its retention period ends. `syncExamMirror` compares the exams this browser holds results of with a complete `GET /exams` (queued creations excepted) and hands the missing ones to `services/orphanedResults.ts`:

- It never deletes by itself: these are the only copies. `OrphanedResultsNotice.svelte` asks per exam; "Later" and "Keep" change nothing, and the question returns after the next start.
- It asks only about an exam whose `GET /exams/{id}` answers 404 and that is not in the server's trash, from where it could come back to its results. A failed read asks nothing.
- A yes checks again, then `examRepository.deleteLocalCascade` moves the results into this browser's trash. Without the exam they cannot be restored from there; the dialog says so.
- Until the answer the exam's mirror row stays, so the question can name it.
- Only in hybrid. Local results in an `all-server` browser are strays with their own banner (above).

## Archives (`frontend/src/lib/archive/`)

- **Bytes are base64.** They are encoded as `{ $b64 }` (`binary.ts`). Plain `JSON.stringify` had turned every `Uint8Array` into an object nobody could read, so scans were lost. Old numbered-key objects are still decoded.
- **Scans travel decrypted.** Scans, annotations and audit notes go inside the password envelope (Argon2id + AES-GCM), like names, scores and resource files already did. The importer re-seals them under its own key, so an archive opens for another account.
- **Results-only export.** The export dialog's "Without exercise texts" option (`ExportOptionsModal`, backup format) calls `packProject(…, { includeExerciseCode: false })`. It keeps exams, students, scans, annotations, scores, exercise names, points and MC answer keys, but no LaTeX and no resource files.
  - The imported exercises carry `exercises.code_withheld` (Alembic `0025`).
  - Grading, verification and statistics work.
  - Compiling, editing and building the OMR template are refused with a message, and the exercise library hides these exercises.
- **Fresh ids on remapped exams.** When an exam gets a fresh id on import, its submissions and their score rows get fresh ids too. This prevents cross-account collisions on the same server, which used to 409 silently into the offline queue.
- **Import links, it does not duplicate.**
  - Identical records (`detectConflicts` → `identical`) are dropped by `applyResolutions` and reported as "already present"; re-POSTing them used to 409 and come back as duplicates.
  - Conflict probes for students and submissions run only for exams the account owns (`ownExamIds`). A foreign exam id answered 401, which opened an error pop-up and triggered a token refresh.
  - An archived exercise this account owns on the server (`GET /exercises/{id}` returns its `teacher_id`) is linked instead of created; another teacher's exercise, shared or not, never is. Exam links to exercises the archive lacks are probed the same way.
  - Conflicts offer "keep existing" and "import as a copy". "Take the archive version" exists only for students and submissions, whose POST upserts by id; for exams, exercises and MC groups the create-only POST turned it into a hidden duplicate (issue #145).
  - Resource files are no conflicts of their own: they follow their exercise (kept or identical → dropped, copy → re-keyed). The importer uploads them to the server only and never mirrors them into Dexie, because resource reads are local-first and a local row hides the server's set.
  - A link that cannot be resolved is dropped and listed as missing; scores for that exercise are not sent (they would 404 per submission).
- **Export collects what the exams link.** Linked exercises missing from `GET /exercises` (older versions) are fetched one by one. A results-only export holds only linked exercises, never the rest of the library. A scan that does not decrypt is skipped and reported instead of failing the export.
- **Resource files come per exported exercise** through `exerciseResourceRepository.listForExport` (the server's list; a failed read throws) + `getBytes`, never from a Dexie dump: the cache is empty in all-server mode, misses files added in another browser, and held staging rows. An unreadable or empty file is reported (`resourceUnavailable`), never packed as 0 bytes.
- **Exam layout travels with the exam.** `nameLine`, `extraNotes` (issue #156) and the logo are part of the exam record; the conflict check compares `nameLine` and `extraNotes`, so a layout-only difference is asked about instead of skipped as identical. Page breaks are not compared yet.
- **File extensions** (`archive/format.ts`): `.examance` for the whole workspace, `.examance-exam` for one exam; same format, so the importer accepts both plus legacy `.bgproj` (`IMPORT_ACCEPT`). The header magic stays as it is.
- **ZIP exports import again** (`archive/zipImport.ts`): `readZipExport` turns the `manifest.json` of an exam ZIP (written with the "LaTeX source" part) or a library ZIP into an archive payload, which then runs through `detectConflicts` → `applyResolutions` → `applyArchive` like an archive. Settings and exercises only, never results. Ids travel, so re-importing an unchanged ZIP is "identical"; the ZIP carries no retention date (`optional` field in the exam conflict spec), and `serverImport` gives such an exam a new exam's default. Library ZIPs from before ids were written get one fresh group per folder.
- **Single-exam archive.** The exam page passes `packProject(…, { examIds: [id] })`: that exam, its linked exercises with their files, its students, submissions, scores, logo and audit entries; not the rest of the library.
- **Reports, not pop-ups.** Import and export fill an `ArchiveReport` (`archive/report.ts`: counts per kind and outcome, missing items, withheld items, technical problems). `ArchiveReportModal` (driven by `stores/archiveReport.ts`) shows it once the work is done; callers reload only after it is closed. Both run inside `collectHttpErrors` (`stores/httpErrorStore.ts`), which records HTTP errors into the report's technical details instead of opening the global error modal.

## Tests

- **Unit tests:** `frontend/tests/storageModeSwitch.test.ts`, `submissionBlobs*.test.ts` (v21 upgrade, list/whole reads, the move), `storagePolicy.test.ts`, `archive.test.ts` (round trips, linking, reports; `tests/helpers/fakeServer.ts` logs requests), `archiveBinary.test.ts`, `backend/tests/test_storage_mode.py`.
- **The e2e suite** (`frontend/e2e/`) still signs in through the removed passphrase vault and runs without a backend. It needs a backend or API-mock fixture before it can run again; it is not part of CI.
