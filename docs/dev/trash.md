# Trash: capture, restore, purge (issues #125 and #196)

Every teacher delete first copies exactly the rows it removes into `trash_items`, then hard-deletes them. For `RETENTION_GRACE_DAYS` (7) the teacher can bring the group back on the Trash page (`/trash`, account menu) or erase it at once. Code: `backend/app/services/trash.py` (capture scope, restore, purge) and `services/trash_snapshots.py` (`Snapshot`, `snapshot_*`, labels, `TABLE_ORDER`), model `models/trash_item.py`, router `routers/trash.py`, migration `0049_trash_items`. Rules that must hold are in `backend/CLAUDE.md`.

## What it replaces

- The soft delete of exams and submissions (a row with `deleted_at` that retention erased later). Both are now a capture plus a hard delete. Exam *expiry* through retention (`retention_until`) is unchanged and does not use the trash.
- `POST /user/restore-server-data` and the Settings card "Restore results deleted from the server". It reported 0 because the UI's scan delete called `DELETE /students/{hmac}` (the GDPR hard delete), which also removed the soft-deleted submission it was meant to restore (issue #196).

## Entries and groups

One `trash_items` row is an *entry*: the copy of one delete. The client sends `X-Trash-Group: <uuid>` on every request of one UI action (deleting a student whose scans are also cleared, "delete all submissions"), so the Trash page shows one item and restore or purge acts on the whole group. Without the header (or with an invalid one) each request is its own group (`trash_scope`).

Columns: `id`, `teacher_id` (FK, cascade), `group_id`, `kind`, `exam_id` (no FK, label only), `label`, `payload`, `blob_refs`, `deleted_at`, `purge_after`.

- `label` (JSON) is what the list shows: ids, the plaintext exam title or exercise name, row counts per table under `counts`. Result entries also carry the sealed student identity (`pii_ciphertext_b64`, `iv_b64`, `encryption_salt_b64`, plus `pseudonym_hmac` and `pseudonym_version`) that the browser decrypts to show the name. The server never sees that name.
- `payload` is zlib-compressed JSON `{"rows": {table: [row]}, "fills": [...], "meta": {...}}`. Columns are copied as stored: encrypted columns stay ciphertext, bytes are base64, datetimes ISO strings, UUIDs strings (`_decode` turns them back by the column type, so no type tags). The copy reads the Core table, so deferred columns (`scan_ciphertext`) are included.
- `blob_refs` lists the scan files (blob store refs) of the captured `scan_submissions`.
- `meta` holds what a restore needs to judge the rows: `pseudonym_versions` for result kinds, `promoted` for exercises.

## Kinds and what they capture

| Kind | Delete path | Captures |
|---|---|---|
| `exam` | `DELETE /exams/{id}` | exam, MC groups, exercise links, exam logo, the proposals sent to it (with their exercise parts and files, issue #475), student identities, submissions, their scores |
| `exam_links` | `PATCH /exams/{id}` | MC groups and exercise links the edit dropped |
| `student` | `DELETE /exams/{e}/students/{hmac}` | identity, the student's submissions and scores |
| `submission` | `DELETE .../submissions/{id}` | the submission and its scores |
| `scores` | `DELETE .../scores`, `.../scores/{exercise_id}` | the `exercise_scores` rows |
| `grading` | `DELETE .../submissions/{id}/grading` | fill: annotations and total score cleared in place, plus the scores deleted |
| `annotations` | `POST .../submissions` with `clear_annotations` | fill: annotation ciphertext and IV cleared in place |
| `exercise` | `DELETE /exercises/{id}` | the version, its resource files, exam links and scores on it |
| `resource` | `DELETE /exercises/{id}/resources/{rid}` | the resource file |
| `teacher_logo` | `PUT`/`DELETE /user/logo` dropping an own logo | fill/insert of the logo row |
| `exam_logo` | `PUT /exams/{id}/logo` (mode account or none dropping an own file) | fill/insert of the logo row |
| `contribution` | reject or withdraw a proposal | fill: LaTeX body, answers, status and decision cleared by the close, plus its resource files |
| `exam_contribution` | reject or withdraw an exam proposal | fill: header, structure, logo bytes, status and decision cleared by the close, plus each exercise part as for `contribution` |
| `course` | `DELETE /courses/{id}` | the course with its enrolments, grades and participation notes; fill: each exam's `course_id` (issue #374) |
| `roster_student` | `DELETE /roster/students/{id}` | the persistent student with every enrolment, grade and participation note |
| `enrolment` | `DELETE /roster/enrolments/{id}` | the enrolment |

Snapshot builders are `snapshot_*` in `services/trash_snapshots.py`. They only read; the router then deletes through `snap.delete(db)`, which removes exactly the copied rows (children first, chunked), so the capture and the delete can never differ. An empty snapshot stores nothing.

## Restore

`POST /trash/{group_id}/restore` runs `trash.restore` in one transaction:

1. All entries of the group are decoded. While the account keeps its results in the browser (`server_results_writable`, `docs/dev/storage_modes.md`), result rows, their fills and sealed course details are set aside as `results_in_browser` and stay in the trash; the rest of the group comes back. After a move to the server the same entry restores them. "Delete the copy on the server" moves what still waits into the browser's trash ("Moving to the browser" below).
2. Rows are inserted in `TABLE_ORDER` (parents first; exercises and their files come before the exam tables, so a restored exercise gets its exam links back, issue #451). A restore **never overwrites** a live row. Skips are reported, not errors. **Only the teacher's own rows** are parents, fill targets or link values: `_is_own` reads the owner from the live row (`_OWNED_BY`, `_OWNED_THROUGH`; a new table in `TABLE_ORDER` needs a rule there), before any check that skips a row for good. A proposal is its owner's and its contributor's. An exam from before issue #65 may link an exercise that is not the teacher's: the capture notes it (`meta.shared_exercises`, always written; an entry without the key accepts the link in an own exam) and the restore links it again. The same for a deleted exercise that such an exam of a colleague links: `meta.linked_exams` notes the exam and its owner, and only links and scores of exactly these exams come back, while the owner is the same. A proposal waits with its exam instead of coming back `detached` (`_KEPT_LINKS`).

| Reason | Meaning |
|---|---|
| `already_exists` | the primary key or a unique key is taken again (re-created since, or never deleted) |
| `parent_missing` | a required parent is gone (the exam, exercise or submission was erased afterwards) or is not the teacher's own |
| `detached` | a nullable link to a parent that is gone or not the teacher's own was cleared and the row restored without it |
| `pseudonym_changed` | the exam's `pseudonym_version` differs from the one at capture (a rekey renamed all values since); the old values would match nobody |
| `older_version` | see below |
| `changed_since` | a fill target is no longer empty |
| `gone` | a fill target no longer exists |
| `results_in_browser` | the account keeps its results in the browser; the row waits in the trash |
| `waiting` | the row's id is not free for this account at the moment; it stays in the trash with everything that belongs to it (rows whose parent stays are not listed on their own) |

3. **Fills** undo an in-place clear: the captured columns are written back only while the row is still empty (`null` columns are NULL, `equal` columns match, e.g. a logo still at mode `none`). A logo row that is gone is inserted again. Anything the teacher entered after the clear wins.
4. **Version promotion.** Deleting the current version of an exercise promotes another one (`meta.promoted`). The deleted version becomes current again only if that promoted version is still current (the promotion is undone); otherwise it comes back as a non-current older version (`older_version`). The group row is locked first (`_current_rival`).
5. The group's entries are removed from the trash (`purge`) and `TRASH_RESTORED` is audited, except an entry with a row skipped as `parent_missing`, `gone`, `waiting` or `results_in_browser` (or belonging to one): it stays until its `purge_after`, shrunk to the rows and fills still waiting (with their scan files and counts, so the list shows only what still waits; issue #475), so restoring the parent's group afterwards and then this one again brings the rest back. Erasing an entry for good never forgets the statistics of an exam that is live again. The browser trash keeps skipped entries the same way. Scan files stay on disk (they were kept for the entry).

The response is `{restored: {table: n}, skipped: [{table, id, reason}]}`; the page shows what could not come back.

## Purge, retention, accounts

- `DELETE /trash/{group_id}` (`TRASH_PURGED`) erases at once. `trash.purge` deletes the entries, then the scan files after the commit (`blob_store.delete_after_commit`) unless a live submission or another entry still references the file.
- Retention step 13 (`services/retention.py`) purges entries with `purge_after < now`. The orphan-blob sweep treats every trash `blob_ref` as referenced (`all_blob_refs`), so a file waits for its entry. `forget_scans_of_exams` is still used by retention step 11 (exam expiry); a teacher's exam delete leaves its files to the entry.
- Account deletion purges the account's trash first (`services/account_deletion.py`); the FK cascade would only remove the rows, not the files.
- Foreign or missing groups answer the same `404 ERR_TRASH_NOT_FOUND`. Expired-but-not-yet-purged entries are hidden from the list (`purge_after >= now`).
- A create with a client-chosen id (exam, exercise, course, criterion sheet) answers its usual 409 while a trash entry outside the teacher's own keeps that id for its restore (`trash.id_reserved`); an archive import then takes a new id.
- Audit actions: `TRASH_CAPTURED` (target = entry id), `TRASH_RESTORED`, `TRASH_PURGED` (target = group id). Audit entries hash their targets, as elsewhere.

## What bypasses the trash

- **A permanent delete also reaches copies.** `purge_student` and `purge_submission` erase the student's own entries and take the student's rows out of entries that hold others too: a whole exam, and a deleted exercise with everyone's scores (it names no exam, so papers are matched by submission id, those known only from the trash included). The rest stays restorable; `rewrite_entry` keeps rows, fills, counts and scan files in step. The entries are locked (`FOR UPDATE`) before the live rows are read, and `group_items` locks the same rows, so a restore and an erasure never overlap. It answers `204` also without a live row, because an account that keeps its results in the browser has only copies, links and delivery statuses here. `purge_copies` does the same for courses, enrolments, grade items, grades and criterion sheets.
- `?permanent=true` on `DELETE /exams/{e}/students/{hmac}`, `DELETE .../submissions/{id}` and `DELETE .../scores`: the GDPR Art. 17 erasure (`frontend/src/lib/gdpr/erasure.ts`). It stays immediate and is audited as `DELETE`. Never route an erasure through the trash.
- `DELETE /participation/notes/{id}?permanent=true` (issue #389, [participation](participation.md)): participation notes have no trash kind. The delete is permanent-only (`422 ERR_PERMANENT_REQUIRED` without the flag) and serves only the fresh-erase (a note deleted within 100 minutes and never edited; the server refuses one older than 105 minutes from its `created_at` with `422 ERR_NOTE_NOT_FRESH`); every other delete is a tombstone write, and a student's GDPR erasure removes the notes with the student. A course or student delete still carries its notes inside its entry.
- Account deletion and the storage-mode move (`POST /user/purge-server-student-data`, a soft delete erased by retention after the grace period): data leaves the account on purpose.
- Exam expiry through retention.
- Backups still hold erased data until their own retention ends (`docs/backup_and_restore.md`).

### Changes that arrive after an erasure

A device can hold changes from before an erasure (`services/offlineQueue.ts`). They are compared by age (`services/erasures.py`):

- **Age, not date.** Every replayed write carries `X-Waiting-Ms`, how long it waited. The server subtracts it from its own clock, so a wrong device clock makes no difference. A write sent at once carries no header and is never checked, and an unreadable value counts as none.
- **Erasures are noted in the audit log**, by exam and pseudonym or by roster id, hashed like every target, next to the ordinary `DELETE` entry. Only a delete announced with `X-Results-Write: erasure` (`permanent: 'erasure'` in `trash/group.ts`) counts, never housekeeping such as `removeOrphanedUnmatched`: a scan may still wait for such a student. A queued erasure counts from when the teacher asked for it, less a minute for the way, so the same person added right after it is taken. Entries live as long as the audit log (`AUDIT_LOG_RETENTION_DAYS`).
- **Creating the person** (`POST .../students`, `POST .../submissions`, `PUT /roster/students/{id}`) with an older write answers `410 ERR_PERSON_ERASED`; the queue drops it, and `RejectedWritesNotice.svelte` names the exam and what was refused, with the deletion as the reason. A newer write, or a new entry of the same name, is taken.
- **Seats and teams** (course details, grade items) are sealed, so the server cannot see whom they name. An older write after any roster erasure answers `409 ERR_ERASED_SINCE`; the queue holds it (`HeldWritesBanner.svelte`), and the teacher sends it (then without the header) or discards it. Before sending, `courses/heldCourseWrites.ts` reads the roster and leaves only its students, and those whose own row still waits here, in the held seats and teams; without the roster everything stays held. A write the server answers with 404 because its row waits there too (grades on a new grade item, enrolments in a new course) is held with it.
- **Order.** Erasure and checked write take the account lock (`erasures.begin`), the erasure after its trash locks, and it looks through the trash once more then: the write finishes first and is erased, with what it put into the trash, or it sees the erasure.

## Privacy

The trash holds only what the live tables held, in the same form: encrypted columns remain ciphertext under the teacher's key, plaintext fields (exam titles, exercise content that was never encrypted) remain plaintext. Nothing is decrypted or re-encrypted on the server. The retention period is the one already documented for soft-deleted results (7 days); `docs/data_flow_and_security.md` §3 and §5 and the Art. 30 record list the trash.

## Hybrid mode

In `hybrid` mode grading results live only in the browser, so the delete flows keep a matching local trash (`frontend/src/lib/trash/localTrash.ts`): Dexie table `trash` (version 13, in `vaultTables()` so a workspace wipe clears it), rows stored exactly as already sealed (`examStudents`, `submissions`, `exerciseScores`; their AAD binds to ids that never change, so a restore re-inserts them without re-encrypting), keyed by the same group id. An entry carries only index values the rows already hold in plain (`examId`, `pseudonymHmac`, `submissionId`); names are decrypted from the rows for display. A cleared grading keeps the stored submission under `cleared` and puts it back only while the live one is still cleared. Hybrid annotation clears through a save are not kept (the record is overwritten with a new total in the same write).

- Capture happens in the repositories (`submissionRepository.delete`/`clearGrading`, `studentRepository.delete`, `scoreRepository.deleteOne`, `examRepository.deleteLocalCascade`), which take `DeleteOptions` (`lib/trash/group.ts`: `group`, `permanent`). Each UI action creates one group with `newTrashGroup()` and passes it to every call; the server calls send it as `X-Trash-Group`, which the offline queue keeps (`QueuedRequest.headers`).
- `lib/trash/trashService.ts` merges server and local entries by group id, restores the server part first (it may bring back the exam the local rows belong to), sweeps local entries after 7 days (when the workspace opens and when Trash opens), and restores a local entry only while the account is in hybrid mode (otherwise results would land on the wrong side; see `resultsMover.ts`). A local restore removes only what it restored: an entry with rows skipped as `parent_missing`, `gone` or `locked` (a cleared grading that cannot be decrypted in this session) stays until its grace period ends, shrunk to those rows, and a failed exam check (`trashService.examExists` reads the server only; a 404 is gone, any other failure throws, never the local mirror) aborts the restore before anything leaves the trash. A refilled grading puts back only the total and the annotation layer onto the live row, so a scan replaced since stays. The GDPR erasure (`lib/gdpr/erasure.ts`) deletes with `permanent` and also drops the student's rows from the local trash (`purgeLocalStudent`); the server does the same for its trash on `DELETE /students/{hmac}?permanent=true`. A permanent `DELETE .../submissions/{id}` also erases that submission's earlier trash entries (cleared annotations, grading, scores), and a permanent score delete erases the same exercise's earlier `scores` entries (`trash.purge_submission`; score entries carry `exercise_id` in their label since issue #294; older ones are matched by their stored rows).

### Moving to the browser

An account that moves to `hybrid` and deletes the server copy keeps its recently deleted results undoable: `lib/trash/takeOver.ts` copies them into the browser's trash first, then the server erases exactly those.

1. `GET /trash/results` lists the entries that hold results (`services/trash_results.py`), `GET /trash/results/{id}` returns one entry's rows in the shape of the live endpoints, scans come one by one from `.../scans/{submission_id}`. Entries with scores of a colleague's exam (`meta.linked_exams`) are left out.
2. Each entry is opened with the data key, sealed for this browser (students and papers keyed to pseudonym version 2) and stored under the server entry's id, group and dates, so it lives only its remaining days and a repeated run never doubles it.
3. Only entries read back from IndexedDB with every row, scan and annotation byte are named in `POST /user/purge-server-student-data` (`trash_entries`). The server takes their results, in-place clears and course details out; the exam, exercise or course itself stays restorable in the same group.
4. Whatever could not be read, stored or fetched stays in the server's trash until its days are over, and the dialog says how many. If the list cannot be read, nothing is deleted. The choice is offered whenever the server still holds results, also when only its trash does (`serverCopyLeft`). A request that names no entry leaves the trash alone.

## Admin recovery of older entries

Entries past 7 days, or after an account deletion, are in the nightly `db` backups. `./restore-backup.sh trash list <db-snapshot|latest> [teacher-email]` lists them without touching data (a temp table in the live database), and `trash restore <db-snapshot|latest> <entry-id>... [--blobs <blobs-snapshot|latest>]` copies chosen entries back into the live trash with a fresh `purge_after`, only for accounts that still exist, never overwriting. The teacher then restores in the app. A snapshot from before migration `0049` holds no `trash_items` and the command says so. Steps: `docs/backup_and_restore.md`.

## Adding a delete

Take the `trash.Trash` dependency, build a snapshot with `snapshot_*` (add one if no existing builder fits), `await trash_scope.capture(db, kind, snap, label=..., exam_id=...)`, then `await snap.delete(db)`. A table reachable by the delete (directly or by cascade) must be in `TABLE_ORDER`, or its rows would be deleted by the database without a copy. The one deliberate exception is `result_shares` (students' result links, issue #207): an exam delete drops them outright (`result_shares.drop_exams`), because restoring an exam must not bring old links back. A new `kind` needs a label in the Trash page (`frontend`, i18n) and a row in the table above. Add a regression test that deletes, restores and compares.
