# F13 — Agent connector (`frontend/bridge/`, #361) deep review

## Coverage

Every non-test file from `git ls-files frontend/bridge` was read in full, top to bottom: 42 files, 5,311 lines.

| File | Lines | File | Lines |
|---|---|---|---|
| api.ts | 96 | tools/annotations.ts | 285 |
| cache.ts | 46 | tools/common.ts | 67 |
| compile.ts | 144 | tools/compile.ts | 37 |
| config.ts | 63 | tools/examSharing.ts | 136 |
| engine.ts | 112 | tools/exams.ts | 339 |
| files.ts | 84 | tools/exercises.ts | 263 |
| globals.d.ts | 12 | tools/gradebook.ts | 394 |
| gradebook.ts | 130 | tools/library.ts | 30 |
| guide.ts | 126 | tools/participation.ts | 112 |
| index.ts | 144 | tools/resources.ts | 70 |
| ink.ts | 216 | tools/results.ts | 144 |
| keys.ts | 74 | tools/rubrics.ts | 139 |
| launcher.ts | 148 | tools/scans.ts | 102 |
| launcherCore.ts | 94 | tools/scores.ts | 171 |
| layout.ts | 274 | tools/seating.ts | 190 |
| log.ts | 4 | tools/sheetUses.ts | 276 |
| marks.ts | 108 | tools/status.ts | 49 |
| pdfStrokes.ts | 116 | tools/student.ts | 17 |
| raster.ts | 79 | tools/students.ts | 38 |
| results.ts | 57 | updates.ts | 83 |
| scanAccess.ts | 111 | seating.ts | 131 |

To check findings I also read the other side of each call: `backend/app/services/agent_scopes.py` (whole file), `routers/exercise_scores.py` (`put_scores`), `routers/gradebook.py` (`put_grade_entry`), `services/exam_versions.py` (`replace_versions`), `schemas/exam.py` (`ExerciseGroupUpdate`), `lib/crypto/recordCodec.ts` (`SCORE_CODEC`, `BYTES_AAD`), `lib/crypto/aesGcm.ts` (`base64ToUint8Array`), `lib/crypto/keyEnvelope.ts` (`deriveAgentKek`), `lib/grading/agentSuggestions.ts` (`confirmAgentPart`), `lib/stores/versionStore.ts`, `lib/exam/resultsInUse.ts`, `scripts/build-bridge.mjs` (signing and defines), `static/_headers`, `.gitignore`, and `docs/dev/agent_bridge.md` including its handoff.

## Findings

### 1. High · correctness / data integrity · CONFIRMED by tracing (the race itself needs a runtime check)
`frontend/bridge/tools/annotations.ts:187-207` (and `tools/scores.ts:259-263`)

**Defect:** `annotations_set` reads the score rows and runs the lock check (`checkTarget` → `blockedBy` / `blockedPart`) once, before the compare-and-set loop. A retry after a 412 reads the layer again but not the rows. Then `writeAgentRows` upserts the agent row with no precondition. The server's `PUT …/scores` resolves rows by `(submission_id, exercise_id)` and overwrites them.

**Failure scenario:** The teacher confirms exercise X on the grade page while the agent is marking X. That confirmation sets `reviewedAt` and `confirmedAt` on X's AI strokes and changes the layer IV.
- The agent's first `writeLayer` gets a 412.
- The retry reads the layer again (X's AI marks are now confirmed and kept) and adds the new unconfirmed marks.
- `rowFromMarks` adds up both the confirmed and the new stamps and writes `omrMeta` without `reviewedAt` over the confirmed row.

The result: the teacher's confirmation is undone, the points are inflated by the duplicated stamps, and X is open again. The same thing happens if the teacher only saves a score row (a manual grade) between the agent's read and its PUT. That window spans the whole scan download and decrypt. `scores_suggest` has the same read-then-unconditional-write gap, with a shorter window.

This is the reverse direction of handoff "known gap 5" and is not covered by it. Note the contrast with gradebook entries, which do carry `expected_updated_at`, and with the unique `(item, student)` constraint on `put_grade_entry`.

**Fix:**
- Read the rows again and run `checkTarget` again inside the retry loop, and read them once more right before the score PUT.
- Durable fix: a precondition on score rows, like the annotation layer has. For example, an `if_payload_iv_b64` per row in `PUT …/scores` that answers 412, which the bridge then treats as "skip with reason".

### 2. Medium-high · correctness · CONFIRMED
`frontend/bridge/tools/annotations.ts:50-63` (`rowFromMarks`)

**Defect:** `rowFromMarks` builds `omrMeta` as `{source, confidence, agentNote}` from scratch. It drops `partsReviewedAt` from an existing, partly confirmed agent row, and it recomputes the points of confirmed parts from the stamps.

**Failure scenario:** On an exercise with parts, the teacher confirms part a (`confirmAgentPart` stamps `partsReviewedAt.a`). The agent then marks part b: `blockedPart(row, 'b')` passes. The new row has no `partsReviewedAt`, so:
- part a shows as unconfirmed again and needs a second confirmation;
- `blockedPart(row, 'a')` no longer locks part a, so the agent can now write to the part the teacher confirmed (#237's per-part lock is undone).

`scores_suggest` handles this case through `keepConfirmedParts` (`tools/scores.ts:180-190`, tested in `tests/bridgeStudentTools.test.ts:94`). `annotations_set` does not.

**Fix:** Run the `rowFromMarks` result through `keepConfirmedParts(ex, existing, …)`, which is the keeper, and carry `partsReviewedAt` into `omrMeta`. Add a regression test to `tests/agentAnnotations.test.ts`.

3. **medium** — Security/privacy finding, tracked in a private security advisory (A14).

4. **medium** — Security/privacy finding, tracked in a private security advisory (A14).

### 5. Medium · correctness · CONFIRMED
`frontend/bridge/tools/compile.ts:226-236` with `compile.ts:149-157, 240-247`

**Defect:** `compile_exam` is registered with `exams:read` alone, but `resourcesOf` calls `GET /exercises/{id}/resources` for every exercise of the exam. That route needs `exercises:read` only (`agent_scopes.py:86`). MC members from the library also go through `GET /exercises/{id}` (`exercises:read`).

**Failure scenario:** A token with `exams:read` but without `exercises:read` gets `403 ERR_AGENT_SCOPE` on every `compile_exam` of a non-empty exam.

**Fix:** Register `compile_exam` only with both scopes, as `registerItemTools` does, or add `EXAMS_READ` to the two resource GET routes in `ROUTE_SCOPES` (the scope table says `exams:read` "also gives LaTeX tree/assets read").

### 6. Medium-low · correctness (grading quality) · CONFIRMED
`frontend/bridge/guide.ts:327, 372`, `tools/exams.ts:57-80`

**Defect:** The grading guide says the rubric (`\Loesung…`) can be read "with exercise_get or exam_get". `exam_get` (`examView` → `describeItem`) returns no `latex_body`. On top of that, a `results:read` token, which the backend lets read exam LaTeX on purpose, gets no tool that exposes it: `exam_get` is registered only under `exams:read`, and `results_get` returns only the maxima.

**Failure scenario:** A grading token with results, scans, scores and annotations but without `exercises:read` grades without the sample solution. The guide's fallback ("grade from the scan only") becomes the normal case.

**Fix:** Return each exercise's `latex_body` from `results_get` (or register `exam_get` with `latex_body` for `results:read`), and correct the guide.

7. **medium-low** — Security/privacy finding, tracked in a private security advisory (A14).

8. **low-medium** — Security/privacy finding, tracked in a private security advisory (A14).

### 9. Low-medium · correctness (lost update) · CONFIRMED
`frontend/bridge/tools/rubrics.ts:227-232`

**Defect:** `rubric_update` replaces the whole content without `expected_updated_at`; `rubric_edit` sends it (line 245).

**Failure scenario:** The teacher saves the sheet in the editor while the agent runs `rubric_update`, and the agent's write silently overwrites the teacher's save. The handoff's step 4c expects a stale refusal.

**Fix:** Read the sheet's `updated_at` and send it, as `rubric_edit` does.

### 10. Low · correctness / reuse · CONFIRMED
`frontend/bridge/tools/gradebook.ts:312-330` (`sheet_use_plan`)

**Defect:** The tool writes each column through `putItem` with its stamp but handles no partial failure. A 412 on column 2 leaves column 1 on the new plan, and the columns of one use disagree. The raw 412 text is returned without saying what was already saved.

**Fix:** `sheetUses.ts` `saveColumns` already does a recheck, writes one column at a time and reports "Stopped part way" (the keeper). Route `sheet_use_plan` through it.

### 11. Low · correctness · PLAUSIBLE
`frontend/bridge/tools/exams.ts:150-184, 243-244`

**Defect:** `editItems`, `exam_update` and `exam_add_version` read the exam, then `PATCH /exams/{id}` without a precondition, and the PATCH replaces versions, groups and links wholesale. A concurrent edit in the Exam step is lost (the same limitation as the app, but the agent makes it more likely).

`exam_set_exercises` and `exam_remove_items` can also drop graded exercises from a version that has results. The rebuild paths keep them through `lib/exam/resultsInUse.ts`; the connector does not warn.

**Fix:** Warn, or refuse, when a removed exercise has score rows (in `all-server` mode, from `GET /exams/{id}/scores`). Add `expected_updated_at` to `ExamUpdate` (outside this slice: file an issue).

12. **low** — Security/privacy finding, tracked in a private security advisory (A14).

### 13. Low · robustness · CONFIRMED
- `api.ts:117`: `fetch` has no timeout, so a hung API connection blocks the tool forever (`onServer`'s deadline does not help inside one request). Use `AbortSignal.timeout`, as the launcher and `updates.ts` do.
- `launcher.ts:25-34`: no size cap on the manifest or connector download (the host is trusted, so this is minor).
- `raster.ts:160-171`: the results of `malloc` and `FPDFBitmap_CreateEx` are not checked for 0.

### 14. Low · performance · CONFIRMED
- `tools/scores.ts:228-243` (`stampDisagreements`): after every `scores_suggest` it downloads and decrypts the whole scan again, just to count stamps.
- `scanAccess.ts:150-155` (`loadTarget`): fetches the exam's whole submission list on every scan or marking call. A class run is therefore O(N²) requests' worth of rows.

Both could reuse what the call already loaded, or read only the one submission.

### 15. Nit · reuse / duplication
- `index.ts:44-54` (`major`, `newer`) and `launcherCore.ts:228` (`newestFirst`) re-implement the version parsing in `lib/stores/versionStore.ts` (`majorOf`, `compareVersions`). That module is a store and cannot be imported. Extract a pure `lib/utils/version.ts` and use it in all three places.
- `files.ts:37, 78` repeat `cache.ts` `within()`'s containment test. Use `within`.
- `index.ts:56` `STUDENT_SCOPES` is a hand copy of the backend's `agent_scopes.STUDENT_SCOPES`, so a new student scope silently drops out of `studentNote`. `whoami` (or the per-scope `student_data` flag that `/user/agent-tokens` already returns) could supply it.

### 16. Nit
- `rubric_delete` (`tools/rubrics.ts:255`) has no annotation, while `exercise_delete` has `destructiveHint: true`. Make them consistent.
- `statistics_get` is blocked in hybrid mode, although the sealed statistics record always lives on the server.
- `updates.ts` `fetchOffered` reads the manifest unsigned, so a frontend host can cause a false "restart" notice. This is informational only; the launcher verifies before running anything.
- `guide.ts:276` says files go "only under the working directory", but `cacheDir` is allowed too.

## Clean

- **Token handling:**
  - Strict regex parse; the key part is split off before any request and never logged.
  - The bearer token goes only to the API origin: `Api.url` rejects `..`/`.` segments, `//` and origin changes. Every tool id goes through `idPart`, which allows hex and dashes only, or through `encodeURIComponent`, so `%2e%2e` cannot reach the path.
  - Frontend fetches (engine, pdfium, manifest) carry no token.
  - https is required except on loopback.
  - Logs go to stderr and carry only tool names, timings and the token name. No PII or arguments are logged.
- **Key material:**
  - `KeyRing` lives in memory only.
  - The HKDF agent KEK; `unwrapBundle` AAD binds teacher, kind and key id, so a server cannot forge an envelope without `keySecret`.
  - Every record opens through `openRecord`/`openJson` with codec AAD (scores bound to submission and exercise, the layer to the submission, pins to exam and hash, stats to the exam).
  - A `decryptFailed` row is never written back (`blockedBy`, `putItem`, `putEntry`, `savePlans`).
- **Scopes:**
  - Content tools register on `effective_scopes`; student tools on the requested scopes plus `requireStudentScope` on every call.
  - The server scope table was cross-checked for every route the bridge calls (all present, apart from finding 5).
  - `FORBIDDEN_PREFIXES` covers keys, auth, user, admin, trash, shares and integrations.
  - Hybrid mode is gated (`studentScopeBlocked`, `exam_remove_version`, `exam_resync`).
- **Distribution:**
  - The launcher verifies the Ed25519 signature against keys baked in at build time before anything touches disk.
  - The `file`/`version` regexes, hash checks for the cached and the downloaded copy, and the fallback rules match the docs.
  - The build embeds only public keys; `.bridge-signing-key` and `static/agent/` are gitignored; `/agent/*` is served as an attachment.
  - The engine, PDFium and LaTeX assets are checked against build-pinned or server-index SHA-256 sums.
- **Write rules:**
  - MC questions are refused for suggestions and marks.
  - Teacher and confirmed AI marks are never replaced (`replaceAgentMarks`).
  - The layer write is compare-and-set with one retry.
  - Remarks replace only the agent's own unconfirmed remark.
  - Gradebook writes carry `expected_updated_at`, and the unique `(item, student)` pair answers 409 on a race.
  - Sheet-use resync, weights and delete re-check "ungraded" right before writing.
  - Seating saves re-read, merge and compare-and-set with a retry.
  - Room edits that would cost students their seats need `force`.
- **Input validation:**
  - zod bounds on fractions, mark counts (200 marks, 400 points each), text (control characters, line count) and part labels.
  - Point maxima are checked in `wholeScore`/`scoreFromParts`.
  - The level and grade range is checked in `checkValue`.
  - Dates are checked in `realDate`.
- **Data minimisation:** students appear only as name, fallback code, class position and version (no e-mail, student number, LMS ids or pseudonyms); names appear only with `students:read`, otherwise `Submission <id8>`. Decrypted scans never go to the persistent cache.
- **Geometry:** `pdfStrokes.viewMapping` handles rotations 90/180/270 correctly; `pagePixels` matches `scanViewport`. The ink map and free-zone code look correct and stay within reasonable cost (`printShift` is about 35² shifts × rects with summed-area lookups).
- The bridge has no Svelte or `{@html}` surface.
