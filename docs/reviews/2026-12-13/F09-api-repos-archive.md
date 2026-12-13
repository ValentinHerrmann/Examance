# F09 review: api / repositories / archive / export / gdpr / trash

Slice: every non-test file under `frontend/src/lib/{api,repositories,archive,export,gdpr,trash}/` (71 files, 10,315 lines). Docs consulted: `docs/dev/storage_modes.md`, `docs/dev/trash.md`, `docs/data_flow_and_security.md`, `frontend/CLAUDE.md`. Cross-checked against: `services/examSync.ts`, `db/db.ts`, `db/submissionRows.ts`, `crypto/pseudonymKey.ts`, `stores/editorSession.svelte.ts`, `ExerciseResourcePanel`, `archive/tests/conflicts.test.ts`, backend `routers/exercises/resources.py`, `routers/submissions.py` (`_upsert_existing`), backend shared-list endpoints, `routers/webauthn.py`.

Not re-reported (known or confirmed elsewhere): items already covered by the consolidated review; archive import zip-bomb/zip-slip/prototype checks; the brief's list of known duplication items (defaultRetentionUntil bypasses, sha256 scatter, err-message extraction, etc.).

## Coverage

All files read completely.

| File | Lines |
|---|---|
| api/accessExpiry.ts | 42 |
| api/account.ts | 40 |
| api/admin.ts | 107 |
| api/agentTokens.ts | 80 |
| api/client.ts | 386 |
| api/criterionSheets.ts | 88 |
| api/examContributions.ts | 224 |
| api/examSharing.ts | 281 |
| api/exerciseContributions.ts | 141 |
| api/exerciseSharing.ts | 152 |
| api/integrations.ts | 101 |
| api/keyEnvelopes.ts | 87 |
| api/layoutReports.ts | 102 |
| api/maintenance.ts | 48 |
| api/mfa.ts | 106 |
| api/origin.ts | 42 |
| api/registration.ts | 22 |
| api/resultShares.ts | 310 |
| api/teamSignups.ts | 129 |
| api/webauthn.ts | 65 |
| archive/binary.ts | 53 |
| archive/conflicts.ts | 340 |
| archive/format.ts | 73 |
| archive/libraryImport.ts | 102 |
| archive/packer.ts | 400 |
| archive/pseudonyms.ts | 56 |
| archive/report.ts | 124 |
| archive/rosterImport.ts | 283 |
| archive/serverImport.ts | 314 |
| archive/unpacker.ts | 601 |
| archive/zipImport.ts | 154 |
| export/examExport.ts | 425 |
| export/examExportOptions.ts | 51 |
| export/examTimer.ts | 128 |
| export/exerciseExport.ts | 174 |
| export/fileName.ts | 79 |
| export/gradedPdf.ts | 235 |
| export/latexAssets.ts | 18 |
| export/pdfCollector.ts | 23 |
| export/progress.ts | 28 |
| export/reviewPrint.ts | 401 |
| export/reviewPrintDefaults.ts | 4 |
| export/reviewPrintPrefs.ts | 31 |
| export/runZipExport.ts | 15 |
| export/summaryPdf.ts | 301 |
| export/zip.ts | 70 |
| export/zipManifest.ts | 107 |
| gdpr/audit.ts | 17 |
| gdpr/erasure.ts | 80 |
| gdpr/exportAudit.ts | 27 |
| gdpr/retention.ts | 21 |
| gdpr/rosterSubject.ts | 222 |
| gdpr/subjectAccess.ts | 110 |
| repositories/examRepository.ts | 254 |
| repositories/exerciseRepository.ts | 96 |
| repositories/exerciseResourceRepository.ts | 289 |
| repositories/gradebookRepository.ts | 168 |
| repositories/participationRepository.ts | 155 |
| repositories/resultMapping.ts | 58 |
| repositories/reviewRepository.ts | 74 |
| repositories/rosterRepository.ts | 202 |
| repositories/scoreRepository.ts | 87 |
| repositories/sealedMapping.ts | 100 |
| repositories/serverWrite.ts | 34 |
| repositories/statisticsRepository.ts | 77 |
| repositories/studentRepository.ts | 183 |
| repositories/submissionRepository.ts | 323 |
| trash/api.ts | 45 |
| trash/group.ts | 23 |
| trash/localTrash.ts | 344 |
| trash/trashService.ts | 183 |
| **Total** | **10,315** |

## Findings

### High

**1. high · data-loss · CONFIRMED** — `frontend/src/lib/archive/conflicts.ts:311-315` + `frontend/src/lib/archive/unpacker.ts:441-446`
Defect: when an exam conflict is resolved "import as copy", `applyResolutions` already rewrites each submission's `examId` to the copy's fresh id, so `importResults`' check `ctx.remap(sub.examId) !== sub.examId` never fires and the submissions keep their archived ids.
Failure scenario: a teacher re-imports their own backup, chooses "copy" for the exam and "take imported" for a conflicting submission. Hybrid: `putSubmissionRows` overwrites the row with the same primary key, so the submission (and, via `saveMany` reusing score ids, its scores) moves out of the original exam into the copy; the original exam silently loses it. All-server: the backend's `_upsert_existing` answers 409 "Submission belongs to another exam" for every such submission, so the copy's results fail to import. `archive/tests/conflicts.test.ts` pins the id staying `'sub-1'`, so tests do not catch this.
Fix: decide "fresh id" by whether the exam was remapped anywhere (the `applyResolutions` idMap as well as the server-import idMap), i.e. carry the copy mapping into `ApplyContext.remap`, and mint fresh ids for the submission plus its scores and review; or disallow "take" for submissions of a copied exam. Keeper: the existing `submissionIdMap` in `importResults`.

**2. high · data-loss · CONFIRMED** — `frontend/src/lib/repositories/exerciseResourceRepository.ts:164-199` (`commit()`)
Defect: stale remote files are DELETEd before the staged rows are uploaded, but a renamed row that came from `seedStaging` (metadata copied from the server, no local bytes, e.g. all-server mode or a fresh browser) fetches its bytes from its old `remoteId` during upload, which the delete just removed.
Failure scenario: teacher renames a resource file in the editor and saves (or autosave runs `commit(base.id, …, true)`): old filename is stale and deleted, the upload's byte fetch 404s, the save reports "upload failed"; the file is gone from the exercise (only reachable in the trash) and the local row now points at a deleted resource.
Fix: load/upload all staged bytes first and delete stale remote rows only after every upload succeeded (or fetch bytes of every staged row lacking `data` before the delete pass).

### Medium

3. **medium** — Security/privacy finding, tracked in a private security advisory (A09).

**4. medium · integrity · CONFIRMED** — `frontend/src/lib/repositories/examRepository.ts:25-54` (`getStructure`), callers `frontend/src/lib/archive/packer.ts:270`, `frontend/src/lib/export/examExport.ts:174`
Defect: `getStructure` catches any server error (429, timeout, 5xx) and returns the Dexie mirror, which can be stale or empty; this violates the rule "Repository list reads throw on a failed server read … integrity callers let it propagate".
Failure scenario: a rate-limited or timed-out structure read during archive/export packs no or outdated exercise links and MC groups; the archive/ZIP looks fine but restores an exam without its exercises.
Fix: add a `{ fallback: false }` option (or a separate strict read) used by packer and examExport; keep the mirror fallback only for display. Side note: the link/MC-group mapping here is also hand-rolled again in `services/examSync.ts` (`flattenRemoteStructure`) and `exam/examContext` (`mapRemoteMcGroups`); keeper: one mapper in examRepository.

5. **medium** — Security/privacy finding, tracked in a private security advisory (A10).

6. **medium** — Security/privacy finding, tracked in a private security advisory (A10).

**7. medium · robustness · CONFIRMED** — `frontend/src/lib/api/client.ts:205-229` (`sendOnce`) with `parseBody`
Defect: the abort timer is cancelled in `finally` as soon as headers arrive, so `r.json()`/`r.arrayBuffer()` (scan downloads with the 150 s budget) run without any timeout, contrary to the file header comment.
Failure scenario: a stalled body (proxy hiccup mid-transfer) hangs a scan load, export or archive pack indefinitely with no error.
Fix: cancel the timer after the body is read (move body parsing inside the timed section or pass the signal on to `parseBody`).

**8. medium · partial import · CONFIRMED** — `frontend/src/lib/archive/rosterImport.ts:46-47, 107, 134-135`
Defect: the single retry after a 409/404 (course/roster upsert, `saveImportedNote`) is not wrapped; a second failure throws out of `applyArchive`.
Failure scenario: an import aborts midway with exams written but rosters/notes half-done, and the teacher gets an error instead of the import report listing what failed.
Fix: catch the retry's failure and push it into `report.problems` like the other sections.

### Low

9. **low** — Security/privacy finding, tracked in a private security advisory (A05).

**10. low · trash consistency · CONFIRMED** — `frontend/src/lib/trash/localTrash.ts:309-310` and `:249-263`
After a restore, all usable entries of the group are deleted even when rows were skipped (`parent_missing`, `changed_since`), although the comment says skipped ones stay; the refill writes back the whole old row including an old scan over a newer one. Fix: delete only restored entries; merge (never overwrite newer scan/annotation fields).

**11. low · trash consistency · CONFIRMED** — `frontend/src/lib/trash/trashService.ts:167`
`examExists` uses `examRepository.getById`, which falls back to the local mirror on a network error, so a restore proceeds against an exam that may be deleted on the server (doc: only 404 means gone). Fix: strict read that throws on non-404 failures.

**12. low · data-loss · CONFIRMED** — `frontend/src/lib/repositories/exerciseRepository.ts:89-93`
`delete` removes the local mirror and resource rows in `finally` even when the server refuses (non-transient 4xx), so the exercise vanishes locally while it still exists on the server until the next sync. Fix: clean up only after success or a queued transient failure.

**13. low · ordering · CONFIRMED** — `frontend/src/lib/repositories/rosterRepository.ts:107-126`
`courseRepository.delete` deletes locally before the server delete (opposite of `examRepository`'s order); a refused server delete leaves the course gone locally. `courseRepository.save` for a new course lacks `silentError` while it handles 409 itself. Fix: server first, as examRepository.

**14. low · storage-mode dispatch · CONFIRMED** — `frontend/src/lib/repositories/studentRepository.ts:113`
Uses `storageMode !== 'all-server'` while every other results repository uses `resultsAreLocal()`; with the mode still `null` students go to Dexie while submissions/scores go to the server. Fix: use `resultsAreLocal()` everywhere (keeper).

**15. low · rule (#414) · CONFIRMED** — `frontend/src/lib/repositories/reviewRepository.ts:60-73`
`save` never calls `emitExamChanged(examId)`, so the exam sidebar does not refresh after a review write. Fix: emit after both branches.

**16. low · export completeness · PLAUSIBLE** — `frontend/src/lib/repositories/exerciseResourceRepository.ts:248-251` (`listForExport`)
Local-first: a non-empty but stale local set hides files added on the server (another browser), so exports miss them silently. Fix: server list first, local fallback only offline.

**17. low · import duplication · CONFIRMED** — `frontend/src/lib/archive/serverImport.ts:69-77`
`exerciseOwned` turns transient errors into "not owned", so the import takes the 409-retry path and creates a duplicate exercise. Fix: rethrow non-404 errors.

**18. low · import mapping · PLAUSIBLE** — `frontend/src/lib/archive/rosterImport.ts` (`importExamGradeItems`)
Grade items' `examId` is not remapped through the copy ids from `applyResolutions`, so gradebook settings of a copied exam attach to the original. Fix: remap via `ctx.remap`. Also `importEnrolments` failures are not counted in the report.

19. **low** — Security/privacy finding, tracked in a private security advisory (A10).

**20. low · paging · CONFIRMED** — `frontend/src/lib/api/admin.ts:49-58`, `frontend/src/lib/api/layoutReports.ts:84`
Offset paging over a newest-first list duplicates/skips rows on concurrent inserts; layout reports fetch `limit=200` with no paging, so older reports are invisible beyond 200.

**21. low · audit consistency/reuse · CONFIRMED** — `frontend/src/lib/gdpr/exportAudit.ts`
Hashes `targetId` with sha256 while erasure/subjectAccess store the raw join key, so packer's scoped audit filter never matches export entries; it also re-implements `gdpr/audit.ts` `sealAuditEntry` (keeper). Multi-line JSDoc header against the comment rule.

**22. low · reuse · CONFIRMED**
Five hand-rolled local `YYYY-MM-DD` formatters (`api/account.ts:38`, `courses/enrolment.ts:7`, `export/fileName.ts:65` `isoDay`, `home/homeData.ts:133`, `sharing/reviewItems.ts:47`) plus a UTC one, `export/zip.ts:68` `exportDateStamp`, that is off by a day near midnight in Europe. Merge into one local-date helper (keeper: `fileName.ts` `isoDay`).

**23. low · dead code · CONFIRMED** — `frontend/src/lib/repositories/participationRepository.ts:144-145`
`enqueueOrThrow` after the transient check is unreachable for its queue branch (transient already thrown), so it is a disguised `throw err`. Write `throw err`.

**24. low · output completeness · PLAUSIBLE** — `frontend/src/lib/export/reviewPrint.ts:160-182` (`layoutBlocks`/`drawBlocks`)
When even the one-line cap does not fit, `drawBlocks` silently skips lines below the bottom margin: whole review items vanish from the strip without a "truncated" marker; with `attach` off they appear nowhere in the PDF. Fix: mark overflow or force the summary page when items are dropped.

### Nit

25. `archive/format.ts`: dead exports `MAGIC_BYTES`, `FORMAT_VERSION`, `ARCHIVE_SECRET_PURPOSE` (doc still claims the `bgproj-link` HKDF is used), `RecordType`, `ArchiveManifest`, `ArchiveRecord`, `ProgressEventData`, `BgprojHeader`; the header comment "7 bytes magic, 1 version" is wrong (byte 6 is the version), same in `packer.ts:357`.
26. Orphaned/stacked doc comments: `archive/unpacker.ts:576` (documents a removed function), `repositories/exerciseResourceRepository.ts:246-247` (`collectForCompile` doc above `listForExport`, misindented), `api/integrations.ts:85-86`, `export/zipManifest.ts:43-44`.
27. `api/keyEnvelopes.ts:67-87`: `saveEnvelopes` re-builds the body that `envelopeSetToDto` builds; `toDto` exported but used only internally.
28. `repositories/rosterRepository.ts:191` says "used only by resultsMover" but `gdpr/rosterSubject.ts` uses `rosterServerWriters`; same for `gradebookServerWriters`.
29. `frontend/CLAUDE.md` says `mapApiToExerciseRecord` lives in `repositories/exerciseRepository.ts`; it is in `exercise-library/exerciseMapping.ts`.
30. `export/progress.ts` hosts `paceServerCompile` (unrelated to export progress); `export/examExportOptions.ts` uses 4-space indent and `any` params; misindented comments in `api/mfa.ts:29`, `repositories/examRepository.ts:24, 194`.
31. `export/gradedPdf.ts:233` parses the scan PDF a second time with pdf-lib just to carry attachments; could reuse one load.

## Clean

- Token refresh: in-tab dedupe plus a cross-tab `navigator.locks` lock; one retry per request, no loops. `dedupedGet` clones results so callers can't mutate a shared object.
- Payload encryption: `resultShares`, `teamSignups`, `keyEnvelopes`, `criterionSheets`, contributions and submission/score/review/student/gradebook/participation writes carry only ciphertext/base64 and HMAC hex keys; no plaintext names or scores.
- Storage-mode dispatch: score, submission, student, review, gradebook, participation and roster repositories branch on `resultsAreLocal()` (except finding 14) and never send hybrid results to the server; `serverImport` sends no results; erasure removes the server copy in hybrid first.
- Scan fetch throws on a flagged unreadable scan instead of returning empty bytes; `gradedPdf` filters unconfirmed agent strokes and blocks on an open agent remark; extra scanned pages and the original A3 attachment are kept.
- `ZipBuilder` dedupes paths, so graded PDFs of students with the same name never overwrite each other.
- Archive import: decrypt before write, conflict resolution before write, zip-bomb/slip/prototype guards (per coordinator); `purgeLocalStudent`/roster subject purge cover all local tables.
- WebAuthn credential ids use urlsafe base64 matching the backend; shared-list paging respects the backend `limit le=200`.
- `summaryPdf.ts`, `reviewPrint.ts` geometry, `fileName.ts` sanitising, `trash/api.ts`, `trash/group.ts`: no defects found.
