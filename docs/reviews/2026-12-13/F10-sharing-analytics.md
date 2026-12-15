# F10 deep review: sharing, result page, analytics, stats, forks, LMS, layout reports

Reviewer slice F10. Read-only review. Confidence: CONFIRMED = traced through caller and callee; PLAUSIBLE = the code reads that way but needs a runtime check.

## Coverage

All 69 non-test files in the slice, 9,436 lines in total, were read completely, top to bottom.

- `lib/sharing/`: channels.ts 97, classInfo.ts 47, delivery.ts 187, deliveryBadge.ts 11, forkNetwork.ts 61, reviewItems.ts 53, reviewOverview.ts 124, reviewRecord.ts 68, reviewService.ts 393, reviewStatus.ts 29, sendForm.svelte.ts 177, sendRun.ts 323, shareCrypto.ts 315, shareService.ts 276, sharingPause.ts 19, sheetShare.ts 109, signupCrypto.ts 37, slipsPdf.ts 93, stickerEntries.ts 59, studentPage.ts 136.
- `lib/components/sharing/`: DeliveryPreview 99, DeliverySetup 45, ObjectionPasses 60, ResultClassInfo 83, ReviewForm 154, ReviewOverview 80, ReviewOverviewRow 75, SendSteps 261, ShareChannel 68, ShareOptions 151, ShareStudents 142, SharingButtons 53, SharingMenu 37, SharingPauseBanner 23, StepHeading 17, StickerSheetDialog 22, StickerSheetForm 381.
- `routes/result/+page.svelte` 248.
- `lib/analytics/`: analyticsTypes 32, csvExport 79, examResults 109, gradeChartModel 88, gradingKey 338, keptStatistics 64, overallScores 65, statisticsDirty 13, statisticsRebuild 44, statisticsSnapshot 169, statisticsSync 158, stats 295, versionFairness 101.
- `lib/components/stats/`: BorderlineCases 94, ChartCard 103, ColumnChart 467, GradingKeyPanel 81, KeepStatisticsOption 53, StatsCards 65, StatsPage 195, VersionFairnessCard 79, chartColumns.ts 180, chartExport.ts 269, renderChart.ts 28.
- `lib/components/analytics/`: AnalyticsStateBanner 26, ExerciseQualityTable 106, KpiSummaryBar 54, OverallScoreHistogram 98, VariantFairnessTable 124.
- `routes/analytics/+page.svelte` 539.
- `lib/components/forks/ForkNetworkList.svelte` 69.
- `lib/lms/contacts.ts` 156. `lib/components/lms/`: ArtemisConnect 91, ClassListFile 78.
- `lib/layout-report/`: collect.ts 80, markdown.ts 62. `lib/components/layout-report/LayoutReportButton.svelte` 171.

Context read outside the slice to verify findings: docs/dev/result_sharing.md, statistics_snapshots.md, exam_sharing.md, the reuse map, `export/examExport.ts` (`forEachGradedPdf`), `repositories/exerciseRepository.ts`, `examRepository.ts`, `services/examSync.ts`, `gradebook/rubricPrint.ts`, `components/admin/LayoutReports.svelte`, `exam/examDocument.ts`, `exam/examMapping.ts`, `backend/app/models/exam_statistics.py`, and the de/en i18n catalogs.

Not re-reported (already known): items already covered by the consolidated review; the `pdfBytesToUrl` bypass in `routes/result` `pdfUrl`; the `err instanceof Error` message extraction; `Math.round(x*100)/100`.

## Findings

1. **medium-high** — Security/privacy finding, tracked in a private security advisory (A11).

2. **medium** — Security/privacy finding, tracked in a private security advisory (A12).

### 3. medium · correctness/perf · PLAUSIBLE — `routes/analytics/+page.svelte:112,137`
**Defect:** The cross-exam analytics join exercises to exams through the Dexie mirror (`db.examExercises.toArray()`, plus `db.exercises.toArray()` decrypted by hand) instead of the server.
- **Why it can be empty:** `examRepository.getStructure` itself warns that "the local tables can be empty (e.g. after a lock)". The mirror is filled only by `loadExam.ts`, `examSync` (a background refresh from home or `/exams`) and a few dialogs.
- **Failure:** The teacher opens `/analytics` directly in a fresh tab or browser before the mirror refresh has run. `examMapByExercise` is then empty for live exams, every exercise hits `group.examIds.size === 0`, and it is skipped as an "unlinked library item". The exercise-quality and variant tables show nothing or only record-backed exams, with no error shown.
- **Fix:** Read links through `examRepository.getStructure` / `exerciseRepository.getByExamId` for the exams in scope (which `loadScoreDistribution` already calls per exam). Drop the raw Dexie reads, which also bypass the repository's `decryptExercise` error handling.

### 4. medium · perf · CONFIRMED — `routes/analytics/+page.svelte:64-81,440-444`
**Defect:** Three triggers start the full analytics load on mount: `$effect.pre` (at init when unlocked), `onMount` (after `awaitSessionReady`) and `afterNavigate`. `triggerAnalyticsLoad` coalesces them into "current + one pending", so every visit runs at least two complete loads.
- **Cost per load:** `GET /exams` (the full list, not summaries), `GET /exercises`, all submissions and scores for every exam, `GET /statistics`, and one exercise read per graded exam.
- **Extra re-runs:** The `$effect.pre` reads `$sessionStore`, so any later emission of the session store (any field) re-runs a whole load.
- **Also:** `onSave={() => loadAnalytics()}` at line 538 bypasses the coalescing, so two loads can interleave their writes to page state.
- **Fix:** Use one trigger, an `$effect.pre` keyed on `sessionKey` identity only, plus a `createLoadGuard`. Route `onSave` through `triggerAnalyticsLoad`.

### 5. medium · correctness (device) · CONFIRMED logic / PLAUSIBLE runtime — `components/stats/chartExport.ts:26,66-86`, `ChartCard.svelte:266-282`
**Defect:** The default PNG target `PNG_FIT` is 7680×4320. A 1200-unit-wide export (`renderChart.ts`) scales by 6.4, giving roughly 7680×3500 ≈ 27 Mpx, which is above the iOS/iPadOS canvas limit (about 16.7 Mpx) and about 110 MB of RGBA.
- **Project rule:** The frontend CLAUDE.md asks for `lowMemoryDevice()` and `releaseCanvas()`; neither is used here.
- **Failure:** On an iPad, `toBlob` gives `null` and `svgToPng` rejects. `ChartCard.download` has no `catch`, so the rejection is unhandled and the teacher gets no feedback, just a spinner that stops.
- **Fix:** Pick `PNG_4K` (already used by `SeatingExportDialog`) when `lowMemoryDevice()`, call `releaseCanvas(canvas)` in a `finally`, and show an error state in `ChartCard`.

### 6. medium · correctness · PLAUSIBLE — `components/stats/GradingKeyPanel.svelte:43-45`
**Defect:** Each autosave of the grading key sends two writes:
1. A direct `api.patch('/exams/{id}', { grading_key })`.
2. `saveExamEncrypted({ ...exam, gradingKey })`, which goes to `examRepository.save`, which PATCHes the whole `mapExamRecordToApi` payload (title, lehrernachname, print layout, page codes and so on) from the stats page's `exam` prop.
- **Failure:** A header edit made in another tab or device after the stats page loaded is overwritten, i.e. a lost update.
- **Also:** The direct PATCH bypasses the offline queue. When offline it throws, so autosave reports an error, even though the repository path would have queued the change.
- **Fix:** Add an `examRepository.saveGradingKey(examId, key)` that PATCHes only `grading_key`, like `saveStepChecks`/`saveFlags` (queue, `emitExamChanged`). Remove both current writes.

### 7. low-medium · correctness · PLAUSIBLE — `ResultClassInfo.svelte:206`
**Defect:** `{#each gradingKey as row (row.grade)}` is keyed by the grade string. `gradingKey.ts:220` notes that "a custom key may label two brackets alike", so duplicate keys are expected.
- **Failure:** In dev, Svelte 5 throws `each_key_duplicate` on the public student page. In production, rows can be dropped or reused.
- **Fix:** Key by index, or don't key the list at all.

### 8. low-medium · correctness · CONFIRMED — `lib/analytics/gradingKey.ts:255-262`
**Defect:** `calculatePassRate` counts `g <= 4` as passing, whatever the key.
- **Failure:** A custom key on the 0–15 Oberstufe point scale (grades "15" … "0"; the gradebook already knows `bavaria_oberstufe`) counts the failing grades 0–4 as passed and everything ≥ 5 as failed. The stats card and the summary PDF then show an inverted pass rate.
- **Second problem:** Non-numeric grades (NaN) stay in the denominator of a mixed key.
- **Fix:** Derive "pass" from the key. Either add a pass threshold to the key, or treat the 4th-best bucket as the pass line for German 1–6 keys and return null for keys that are not plainly 1–6. Filter out NaN before dividing.

### 9. low · correctness · CONFIRMED — `routes/analytics/+page.svelte:158-161`, `KpiSummaryBar.svelte:170`
**Defect:** "Ø Punktzahl … Pkt." averages raw `totalScore` across all exams, record rows included, rounded to a whole number. Exams have different maxima, so the figure has no meaning.
- **Fix:** Show the mean percentage, which `scoreDistribution.stats.summary.mean` already holds.

### 10. low · correctness · CONFIRMED — `routes/analytics/+page.svelte:235,253,318,359`
**Defect:** Exercises with `maxPoints` 0 or missing get an invented maximum of 10 (`ex.maxPoints || 10`), which skews their average percentage and the problem flag.
- **Related (PLAUSIBLE):** In the variant table, only the first exercise row of each `variantKey` contributes its `maxPoints`. Scores of later rows with the same group and key (exercise versions with changed points) are divided by the wrong maximum.
- **Fix:** Skip maxima ≤ 0 (as `calculateSubmissionPercentage` does), and pair each score with its own row's maximum, as the quality table already does.

### 11. low · i18n rule · CONFIRMED — `routes/analytics/+page.svelte:206,299,300`
**Defect:** Visible fallback labels are hard-coded English: `` `${topicTag} Question` ``, `` `Question ${id}` ``, `'Default Variant'`, `'Untitled Exercise'`.
- **Fix:** Use `translate()` keys.

### 12. low · correctness · CONFIRMED — `lib/sharing/reviewService.ts:26,293`
**Defect:** The reply mail is always German (`MAIL_LANGUAGE = 'de'`), while the result message was sent in the language the teacher picked (`SendForm.language`, `ShareRequest.language`).
- **Failure:** A student who got an English result mail gets a German "your objection was answered" mail.
- **Fix:** Store or choose the language per send and reuse it, or offer the choice in the reply panel.

### 13. low · correctness · CONFIRMED — `lib/analytics/keptStatistics.ts:302-339`
**Defect:** For a live exam with only ungraded live submissions (e.g. fresh scans) and a kept record, both the live submissions and the record's rows are merged.
- **Failure:** `totalSubmissionsCount` on the analytics page counts the paper twice.
- **Fix:** For exams in `statsOnlyExamIds`, drop that exam's live submissions and scores before merging.

### 14. low · correctness · PLAUSIBLE — `lib/analytics/statisticsSync.ts:41-42`
**Defect:** `hadLocalRows.delete(examId)` runs before the `!key` early return.
- **Failure:** A debounced rebuild that fires while the workspace is locked (idle lock within about 3 s of a write) drops both the rebuild and the "had rows" mark. The record then misses the last grading change until the next write. The backfill does not help, because it skips exams that already have a record.
- **Fix:** Re-schedule, or keep the mark, when there is no key.

### 15. low · robustness · CONFIRMED — `lib/sharing/delivery.ts:214-229`, `sendRun.ts:289-305`
**Defect:** An Artemis auth failure (`ERR_ARTEMIS_AUTH`, bad or expired JWT) is handled per student.
- **Failure:** The run still seals and uploads every remaining student's share, and calls Artemis once for each, before reporting N identical warnings.
- **Fix:** Abort the run on the first `ERR_ARTEMIS_AUTH`.

### 16. low · UX/correctness · CONFIRMED — `StickerSheetForm.svelte:190-193`
**Defect:** Suppose `versionPlan` is given for a single-version exam without `loadExamPdf`. Then `deliverCopies(list, undefined)` returns silently and `download()` ends with no file and no error.
- **Fix:** Throw a translated error, or fall back to `versionPlan.loadPdf(defaultVersion)`.

### 17. nit · dead code / duplication · CONFIRMED — `lib/analytics/overallScores.ts:26`
`examMaxPoints` is used only by `tests/overallScores.test.ts`. It duplicates `sumMax` in `examResults.ts:17`. Delete it, or export one sum helper from `examResults.ts`.

### 18. nit · duplication · CONFIRMED — `lib/sharing/signupCrypto.ts:17`
The `aesKey` here is a byte-for-byte copy of the one in `shareCrypto.ts:134`. Export it from `shareCrypto.ts`, as `hkdf` already is.

### 19. nit · duplication · CONFIRMED — `routes/analytics/+page.svelte:251-257,373-378`, `VariantFairnessTable.svelte:381,393`
The problem threshold `60` appears three times as a literal. Export one constant next to `FAIRNESS_GAP_PERCENT` (`versionFairness.ts`).

### 20. nit · misleading comment · CONFIRMED — `lib/sharing/shareCrypto.ts:41`
`ShareClassStats.count` is documented as "fully and partly graded papers", but `classInfo.ts:156` counts only complete ones.

### 21. nit · runes rule · CONFIRMED — `ReviewOverview.svelte:73,97-99`
- A plain `$effect` triggers the load. The rule asks for `$effect.pre` with the trigger read first and the body in `untrack`.
- `rows` is deep `$state` although it holds loaded records; the rule asks for `$state.raw`.

### 22. nit · style — `lib/sharing/stickerEntries.ts:10-58`, `deliveryBadge.ts:8-10`, analytics page lines 111-398
- The two files use 4-space indentation, unlike the rest of the code base.
- `stickerEntries.ts` has two stacked doc blocks on `stickerEntries`.
- The analytics page has an indentation break after line 110.

### 23. nit — `lib/sharing/delivery.ts:264-274`
`watchBounces` adds an `abort` listener on every poll iteration. They are removed only once the signal aborts. That is about 6 per run, so harmless, but `{ once: true }` does not clean up when the timer wins.

## Clean

- **Student result page (`routes/result`):**
  - The token lives only in the fragment and is parsed tolerantly (`parseShareLink`). Only `HKDF(token)`-derived lookup secrets are sent.
  - Decryption runs client-side: AES-GCM with AAD bound to the share id, and Argon2id for code factors.
  - Teacher-controlled text (exam title, grading key labels, reply texts) is rendered only through Svelte text interpolation. There is no `{@html}`/`innerHTML` anywhere in the slice.
  - `noindex` and `no-referrer` are set.
  - The error report (`reportStudentPageError`) sends no URL, link, code or cookies, and `errorRef` strips URLs, UUIDs and quoted data.
  - Object URLs are revoked on destroy, and the viewer stall timer is cleared.
- **shareCrypto:**
  - Wrapped keys are bound by AAD per share.
  - Objection and reply payloads are sanitised to known keys and cut to 500 characters before display. A `__proto__` key cannot get through unless it is a teacher item key.
  - The review key is derived from the content key, so a person who only has the link cannot forge objections.
- **Channels:** e-mail and Artemis refuse factor `none` (`channelCarries`, `openRun` throws). `includeCode` needs explicit opt-in, and the delivery preview warns about it. The downgrade to `none` on kept links needs confirmation.
- **Per-student failures:** In `forEachGradedPdf`, sealing, upload and delivery failures become warnings. A kept link that cannot be opened is skipped, and the old link stays.
- **Kept links:** `storeStudentShare`, `resealThread` and `ERR_SHARE_REVIEW_CHANGED` handling are traced and consistent with "a send never replaces a link".
- **Statistics snapshot:**
  - It holds no pseudonym, submission id, timestamp or OMR metadata, and rows are shuffled with CSPRNG Fisher–Yates (modulo bias negligible).
  - `rebuildAction` never writes from partial or unreadable views.
  - The v1/v2 reader, `remapSnapshot` and the server default `keep_after_exam_delete = true` match what `KeepStatisticsOption` assumes.
- **Stats math:**
  - `calculateSummaryStats` handles the empty set (null), a single value and all-equal values (`step || 1`), and puts the max value in the last bin.
  - The median is correct for both odd and even counts.
  - `calculateSubmissionPercentage` returns null when nothing is graded or the maximum is zero.
  - `clampPercentage` treats non-finite values as 0.
  - Histogram bins use cutoff rounding consistent with `cutoffIndex`.
  - `normalCurve` and `countAxis` handle `sd = 0` and empty input.
  - In `borderlineCases`, `!(gradedMaxPoints > 0)` skips NaN.
  - In `classInfo`, the multi-version mean points are scaled correctly to the student's maximum.
- **CSV export:** RFC 4180 quoting, protection against formula injection, and a BOM.
- **LMS:** `contacts.ts` checks e-mail addresses without a backtracking regex, the CSV parser is linear, and matching uses ids by source and then only unambiguous names. In ArtemisConnect, the JWT is kept in memory only; host and course are remembered, the token is not.
- **Module and capability gating:** Objections are gated by `$moduleOn('objections')`, and the borderline links use `$moduleOn('onscreen_grading')`. Channels come from capabilities (`channelUnavailable`, `result_mail`/`result_delivery`), with no hard-coded mode lists. `LayoutReportButton` uses `effectiveLatexCompilation()`.
- **Hybrid mode:** Results reach the server only as share ciphertext and as the sealed statistics record, as documented. Everything else goes through the repositories (`loadResults`, `scoreRepository`, `submissionRepository`, `reviewRepository`).
- **Fork networks:** `forkNetwork.ts` and `ForkNetworkList` are pure grouping, correct for missing network info, with forks keyed by `keyOf`.
- **Sheet sends:** `sheetShare.ts` keeps the chosen and sheet arrays index-aligned (`sheetStudents` preserves order), blocks unconfirmed agent grades before anything leaves, and `revokeSheetUse` runs before delete.
