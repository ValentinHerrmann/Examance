# Agent access through a local MCP bridge (issue #361)

Status: **in progress; backend, Settings UI, agent suggestions with their Verify queue, AI marks on scans, and the connector's content, compile, student and marking tools done; a real compile and a real student-data run are still to be tried** (rounds 1–4a: PR ValentinHerrmann/Examance#362, merged; rounds 5–6: branch `ccr-80f34b34-u79uet`, PR #365). The owner signed off the plan below on 2026-11-29. Read the [handoff](#handoff) section first if you continue this work.

## Goal
Teachers want AI agents (Claude Code, local LLM clients) to work with their account:
- write exercises and exams, and compile LaTeX;
- with a **local/self-hosted LLM only**, read results and suggest scores.

Security, privacy and authentication come first. Every feature is off until it is turned on explicitly and in fine-grained steps.

## Constraints found during research
- **Zero knowledge** (`docs/data_flow_and_security.md`):
  - Plaintext on the server: exams (title, template, metadata, grading key), exercises (`latex_body`, points, MC answers, tags), and `scan_submission.total_score` / `pseudonym_hmac`.
  - Ciphertext only the browser can open:
    - `student_identity.pii_ciphertext`
    - `scan_submission.scan_ciphertext` (or a file at `scan_path`) and `annotation_ciphertext`
    - `exercise_score.payload_ciphertext`
    - `exam_statistics.payload_ciphertext`
    - result shares and review threads
- **Key hierarchy:**
  - The DEK is random and wrapped once per factor in `key_envelopes` (`routers/keys.py`, `services/key_envelope.py`). The wrapped payload is a bundle `{dek, fallback, legacy}`, with AAD `teacher_id|kind|key_id|envelope_version`.
  - The password KEK is Argon2id (t=3, 64 MB, p=4) followed by HKDF.
  - Session key = HKDF(DEK, nonce from the email) (`frontend/src/lib/crypto/keyDerivation.ts` `getUserSessionNonce`, `sessionKey.ts` `deriveSessionKey`).
  - Records use AES-256-GCM, AAD `<kind>:v1:<ids>` lower-cased.
  - Pseudonyms are `HMAC(K_exam, SHA-256(raw))`, with `K_exam` = HKDF(DEK, examId).
  - The browser pins a SHA-256 fingerprint of the envelope set in localStorage. A new envelope therefore triggers the "did you make this change?" alarm unless the browser that created it updates the pin.
- **Hybrid mode:** students, submissions and scores live only in the browser's IndexedDB. No out-of-browser client can reach them.
- **Auth before this work:**
  - Cookie-only JWTs: access 15 min, refresh 7 days, rotating and single-use, where reuse revokes the whole family.
  - Multi-factor login through an `auth_pending` cookie (`services/auth_session.py`).
  - `_decode_session` in `backend/app/dependencies.py` reads the cookie, never an Authorization header.
  - There were no API tokens.
  - `middleware/origin_guard.py` lets requests without an `Origin` through, so a CLI is not blocked.
- **Passkey PRF** can't run in Node, so a headless client needs its own envelope.

## Decisions (owner, 2026-11-29)
| Topic | Decision |
|---|---|
| Where MCP runs | **Local bridge only**: a stdio MCP server on the teacher's machine. It calls the existing REST API with an agent token and decrypts locally. There is no MCP endpoint on the server. A remote endpoint plus OAuth 2.1 is a follow-up issue. |
| Distribution | The instance serves a small **launcher** `examance-mcp.mjs` for download (`node examance-mcp.mjs`); on every start it fetches the instance's current connector, checked against an Ed25519-signed manifest (owner, 2026-11-30; see [Distribution and updates](#distribution-and-updates)). Teachers download once. |
| Auth | Personal agent tokens now; OAuth later (follow-up issue). |
| Admin switches | `allow_agent_access` and `allow_agent_student_data`, both **default off**, on `teachers` and `allowed_email_domains`. |
| Scopes | Fine-grained per token, all off by default (table below). |
| Student data | All four student scopes can be toggled per token. Each needs the student admin switch, `all-server` mode, and an acknowledgement that it may be used only with a local/self-hosted LLM. `scores:write` shows a **loud legal warning**: the EU AI Act lists AI that evaluates learning outcomes as high-risk (Annex III), and GDPR Art. 22 applies. |
| Hybrid mode | Student scopes are greyed out with the reason. Bridge tools answer "results are stored only in your browser". There is no browser relay. Exception (issue #480): a token with `results:read` still reads the statistics routes (anonymised, always on the server) through the internal grant `statistics:anonymised` (`capabilities.agent_extra_scopes`, never on a token, not in `effective_scopes`); `statistics_get` runs (`requireStatisticsScope`). |
| Key transport | The token string is `exa_<id>.<serverSecret>[.<keySecret>]`. The server only ever receives `exa_<id>.<serverSecret>`. `keySecret` unwraps an `agent` key envelope that the browser created. |
| Compile | WASM engine in Node first, then a local `xelatex`, then the server (needs `compile:server` and `server_latex`). |
| Agent scores | Handled like semi-automatic MC readings: they count and show as open items in the verify step. **On top of that**, result links, e-mail/Artemis delivery and grade export are blocked until every agent suggestion is confirmed. |
| Lifetime | 1, 7, 30 or 90 days, default 30. |
| Creating a token | Requires re-entering a factor (step-up). Revoking needs no confirmation and takes effect at once. |
| UI | A new Settings section, "Agents (MCP)", in the Account group. |
| Envelope pin (2026-11-29, second session) | Agent wraps stay **out** of `GET /keys/envelopes` and the browser's fingerprint pin: the browser never unlocks with them, and a server cannot forge one (it never sees `keySecret`, so AES-GCM fails). |
| `scores:write` | Requires `results:read` (`SCOPE_REQUIRES`, multi-valued since round 6): suggestions sit in sealed rows, so the bridge must read a row before writing one. |
| `annotations:write` (round 6, 2026-11-30) | Requires `scans:read` and `scores:write`. The agent uses every stamp, pen and line on free-text exercises; its marks are orange (pen/line dashed) until the teacher confirms the exercise, then red. Confirming is per exercise and confirms all AI marks on it. Unconfirmed marks show only on the grade page. Stamps count like the teacher's. Concurrent saves check and merge. Marks are placed as page fractions. The agent never changes teacher marks or confirmed AI marks. |
| Hybrid switch | Switching to hybrid **keeps** the agent key copies; student scopes simply stop being effective and come back with "all-server". |
| Agent suggestions in the UI | Like unreviewed OMR items plus an "AI" badge that stays after confirming; each suggestion is confirmed on its own, never in bulk (GDPR Art. 22). |

### Scopes
| Scope | Needs | Allows |
|---|---|---|
| `exercises:read` | `agent_access` | list/get exercises and resources; read `/texlive/*` and `/latex-assets/*` |
| `exercises:write` | needs `exercises:read` (issue #378) | create/update exercises and resources; delete goes through the trash |
| `exams:read` | | list/get exams; also gives LaTeX tree/assets read |
| `exams:write` | needs `exams:read`, `exercises:read` (issue #378) | create/update exams, assign and reorder exercises |
| `rubrics:read` | | list/get criterion sheets (issue #387; no student data) |
| `rubrics:write` | needs `rubrics:read` | create/update/duplicate criterion sheets, also piecewise (`rubric_edit`, issue #440); delete goes through the trash |
| `library:shared` | `exercise_sharing` | search the shared library and copy exercises, criterion sheets and exams (also resync a copied sheet or exam); list and read exam proposals; never share, unshare, propose or decide |
| `compile:server` | `server_latex` | server compile jobs (fallback only) |
| `results:read` | `agent_student_data` + `all-server` | scores, totals, grades, statistics; also list/get exams, i.e. their exercises' LaTeX, MC options and answer keys (owner-visible content the agent needs to grade; results need the maxima and grading key) |
| `students:read` | same | decrypt student identities; the connector passes on only name, fallback code, class position and version (without it, only `Submission <id>`) |
| `scans:read` | same | scans and annotations |
| `scores:write` | same + legal warning | write score **suggestions** |
| `annotations:write` | same (needs `scans:read`, `scores:write`) | mark scans: the annotation layer by compare-and-set (`PUT …/submissions/{id}/annotations`) |
| `gradebook:read` | same | courses, roster names, criterion sheet uses with plan and grades (issue #387, `criterion_sheets.md`) |
| `gradebook:write` | same (needs `gradebook:read`, `rubrics:read`) | create sheet uses, edit their plan and column settings; while ungraded take library changes, set weights, delete to the trash, which closes the use's team sign-up link (issue #440) |
| `grades:suggest` | same (needs `gradebook:read`) + legal warning | criterion **suggestions** on grade entries, confirmed per student |
| `seating:read` | same | courses, roster names, seating plans and the room library (`GET /rooms`; issue #389, `participation.md` "Agent tools") |
| `seating:write` | same (needs `seating:read`) | reseal a course's details (`PATCH /courses/{id}`, only `details` and always with `expected_updated_at`), `PUT`/`DELETE /rooms/{id}` |
| `participation:read` | same | courses, roster names, participation periods (grade items) and notes; read only |

`scans:read` also reads `GET /exams/{id}/omr-template-pins` (sealed print layouts, opened locally) so the connector can say where exercises sit.

The bridge also has a local flag, `--allow-student-data`, that defaults to off. Without it, student tools are not registered even when the token has the scopes.

## Architecture

### Backend
- **Model:** `agent_tokens` table (`models/agent_token.py`, migration `0080_agent_tokens.py`) with columns:
  - `id` (uuid, the public `<id>`), `teacher_id` (cascade), `name`
  - `secret_hash` (SHA-256 via `services/tokens.sha256_hex`; the secret is high-entropy, so no Argon2)
  - `scopes` (JSON), `has_key_envelope`
  - `created_at`, `expires_at`, `revoked_at`
  - `last_used_at`, `last_bridge_version`
- **New envelope kind:** `key_envelope_kind` gains `agent`, with `credential_id` = the token id, so `uq_key_envelope_factor` still holds.
- **Audit actions:** `AGENT_TOKEN_CREATED` and `AGENT_TOKEN_REVOKED`.
- **Capabilities:**
  - `services/capabilities.py` gets the features `agent_access` and `agent_student_data`; admins are always false.
  - `agent_scope_allowed(teacher, scope) -> reason | None` is the single decision point.
- **`services/agent_scopes.py`:** scope constants, `SCOPE_REQUIRES` and a **default-deny table** mapping `(method, full path_format)` (no `:path` convertors) to the set of scopes that grant it, plus `FORBIDDEN_PREFIXES` (`/auth`, `/keys`, `/user`, `/admin`, trash purge, account deletion, result shares/deliveries, agent-token management).
  - `bind_routes(app.routes)` runs last in `create_app()`: it walks `fastapi.routing.iter_route_contexts`, resolves every entry to the route object FastAPI dispatches to and fails startup for a missing entry or an agent-reachable route mounted under two paths. `required_scopes(method, scope["route"])` then checks by route identity. FastAPI (0.162+) nests included routers, so `scope["route"].path_format` is relative (`/{exercise_id}`); the first WIP compared suffixes, which only matched by coincidence.
- **`services/agent_tokens.py`:**
  - `mint`, `parse` (regex `^exa_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$`, so a token with a key part is rejected and the key secret never reaches the server);
  - `authenticate`: constant-time compare, expiry/revocation check, a capability re-check on every request, a 600 req/min rate limit and a throttled `last_used_at`, both through `ephemeral_store`;
  - the bridge version check through header `X-Examance-Bridge` (another major version → `409 ERR_BRIDGE_INCOMPATIBLE`);
  - `revoke`, `drop_envelopes`, `purge_expired` (called from `services/retention.py`);
  - at most 20 tokens per account.
- **`services/step_up.py`:** `confirm_factor` re-checks a password or TOTP (or passkey) inside the create request.
- **`dependencies.py`:** `_decode_session` stays cookie-only. `get_current_teacher` / `get_teaching_teacher` additionally accept `Authorization: Bearer exa_…`, but only for routes in the scope table, and set `request.state.agent_token`. Every other route answers `403 ERR_AGENT_SCOPE`. The admin, pending and enroll dependencies never accept agent tokens.
- **`routers/agent_tokens.py`:**
  - `GET/POST /user/agent-tokens` and `DELETE /user/agent-tokens/{id}`, cookie session only. The list also returns every scope's availability (`scopes`: `student_data`, `requires`, `unavailable_reason`), which the dialog renders.
  - `GET /agent/whoami` (effective scopes, storage mode, server version, minimum bridge version).
  - `GET /agent/envelope` (only with a student scope).
- **Admin:** turning `agent_access` off revokes all of the account's tokens and deletes their envelopes (`services/account_features.py`).
- **Account events:** password change and reset, factor removal, an admin's factor reset, `cli.py set-role`/`set-password`/`reset-factors` and refresh-token reuse end all of the account's agent tokens through `auth_session.end_all_access`, audited once as `AGENT_TOKEN_REVOKED`.
- **Scans stay `scans:read` (round 5 fix):** the submission list is open to `results:read` too, so `list_submissions` (which never carries scans, issue #492) refuses `include_annotations` and blanks the annotation fields for a token without `scans:read` (`agent_lacks` in `dependencies.py`, `request.state.agent_scopes`; test `test_results_token_gets_no_scans_or_annotations_from_the_list`).
- **Release block:** the server cannot see `source: 'agent'` inside encrypted scores, so release is blocked client-side; what the server adds is who wrote last:
- **Who wrote last (migration `0101`):** `exercise_scores.agent_token_at`, `grade_entries.agent_token_at` and `scan_submissions.annotation_agent_at` hold when an agent token last wrote the row or layer (`agent_write_time(request)`). The server records *that* a token wrote and *when*, nothing about the sealed content. Null: no agent write recorded. The fields are read-only for clients.
  - **Scores and grades:** every write assigns the time, so a write by a signed-in session sets null. `decryptScore` and `decryptGradeEntry` (`db/dbEncryption.ts`) and the connector's `loadScores`/`loadCourseBook` open a row with a time as an open suggestion (`db/agentWritten.ts`), so every existing gate and queue applies, and the app's next save (autosave, a move) seals exactly that. A new path that opens these rows goes through these functions, never `openRecord` directly.
  - **Earlier confirmations:** opening moves `reviewedAt` and `partsReviewedAt` into the sealed `omrMeta.earlierReview` (`row`, `parts`), which adds up over further agent writes. The app asks for those parts again; the connector never changes their points (`isHeldFromAgent`, `blockedBy`/`blockedPart`/`blockedExercise`, `keepConfirmedParts`; `results_get`: `confirmed: false, locked_for_ai: true`) and writes the field back. On a grade the lock is `agent.editedAt`.
  - **Points the teacher set:** points changed over an open suggestion get the same lock (`heldFromAgent`), while the suggestion stays open: typed (`grading/scoreEdits.ts` `setTotal`, `setPart`), changed by drawing or erasing a mark (`applyStampScores` with `byTeacher`; loading a sheet and merging the agent's marks pass false), or written by the score grid and the paste import (`planRow`). A cleared field locks nothing. A corrected MC box makes the row `source: 'manual'`, which is locked anyway.
  - **Annotation layer:** one layer mixes marks of the teacher and the agent, so the time counts for the whole sheet and stays until the teacher clicks "Looked through" (`AgentLayerNotice`, `annotations_checked` in the submission upsert) or the layer is deleted; no other save ends it, neither in the full review nor in a pass. `renderGradedPdf` refuses until then (`assertLayerChecked`) and the Share page lists the sheets. After a 412 the merged sheet shows the note again, and a mark confirmed on either side is confirmed (`mergeAgentStrokes`).
  - **Moves and trash:** a trash entry keeps the times. A move into the browser keeps them beside the rows; back to the server, grades and scores are sealed as the open suggestions they are; a layer arrives without a time.

### Browser
- **Pure modules (done, commit `ef27c91`):**

  | Module | Exports |
  |---|---|
  | `lib/crypto/recordCodec.ts` | `aadFor`, `BYTES_AAD`, `sealBytes`/`openBytes`, `sealJson`/`openJson`, `sealRecord`/`openRecord`, plus `SCORE_CODEC`, `STUDENT_CODEC`, `SUBMISSION_CODEC`, `EXAM_CODEC`, `EXERCISE_CODEC`, `REVIEW_CODEC`, `AUDIT_CODEC` |
  | `lib/crypto/pseudonymCore.ts` | `examPseudonymKey`, `keyFromRawWith`, `joinKeyWith` |
  | `lib/latex/documentBuilder.ts` | `getPreamble`, `buildExerciseDocument`, `exerciseSources` |
  | `lib/exam/examDocument.ts` | `buildExamLatex`, `examLatexSources`, … |
  | `lib/latex/engine/host.ts` | `createEngineHost`, `parseEngineSums`, `inflateAndVerify` |

  `dbEncryption.ts`, `pseudonymKey.ts`, `exercisePreview.ts`, `examPreview.ts` and `compiler.worker.ts` are browser shells around these modules and stay **not** Node-safe. The bridge must import only the pure modules.
- **Agent suggestions (done except the verify step, second session):**
  - In `lib/db/schema.ts`, `OmrScoreMeta.source` becomes `'omr' | 'manual' | 'agent'`, plus an optional `agentNote`.
  - Rename `isMcReviewed` (`lib/grading/mcVerification.ts:14`) to `isScoreReviewed` at every caller.
  - Confirming keeps `source: 'agent'` and sets `reviewedAt`, so the provenance stays visible. An exercise with parts is confirmed part by part (issue #237): `omrMeta.partsReviewedAt` stamps each key of `agentPartKeys` (letters, plus `_` when there are points outside the parts) through `confirmAgentPart`, and `reviewedAt` follows once all are stamped, so the release gate is unchanged; the part's AI marks are confirmed with it (`confirmAgentStrokes` `part`, unparted marks with `_` or the last part). A part pass confirms only its part (`agentUnitPart`, `isUnconfirmedAgentUnit`, also its AI-first order); a new suggestion or new marks over a partly confirmed row keep the confirmed parts with their points and `partsReviewedAt` (`keepConfirmedParts` in `bridge/tools/scores.ts`, also run by `rowFromMarks`, #460); the app then asks for those parts once more ("Who wrote last", `earlierReview`). A confirmed part is also locked for marks (`blockedPart` in `annotations_set`; marks without a part count as `_`), and `results_get` shows `locked_for_ai` per part.
  - Done: `lib/grading/agentSuggestions.ts` (`isAgentSuggestion`, `isUnconfirmedAgentScore`, `hasUnconfirmedAgentScores`, `assertNoUnconfirmedAgentScores`). Guards in `shareResults`/`republishShare` (sharing and every delivery channel), the ZIP export's results part, the combined graded PDF and the grade CSV; the Share page and the Statistics export button are greyed out with the reason.
  - Done: the grade page loads agent rows into `mcState` (`gradingSheet.ts`), `ScoreRow` shows the "AI" badge with the note, and its Confirm sets `reviewedAt` through the page's autosave.
  - Done: `mergeCheckedRows` (scan ingest), the MC re-run (`mcRerun.ts`), bulk review (`mcBulkReview.ts`) and training donation never touch or use agent rows. Tests: `tests/agentSuggestions.test.ts`, `tests/saveBookletMerge.test.ts` (written, not run).
  - Done (round 5, owner decisions): the Verify step ("Check MC") shows every agent row in its own queue over `collectAgentSuggestions` (`agentSuggestions.ts`), open first; each row links to the grade page at that submission and exercise, where it is confirmed one by one (the queue never confirms). Since issue #368 this is the tab `check/ai` of "Check automatic results" (`components/verify/agent/AgentSuggestionList.svelte`, grouped by exercise), whose rows open the review in `grading/GradingSession` limited to the open suggestions ("Confirm and next" in `AgentReviewBar`). Since issue #236 the review is the exercise pass (`docs/dev/grading_by_exercise.md`): students with an open suggestion come first, "Confirm and next" lives in `grading/ExercisePassBar`. Both queues take one row per exercise (`lastScorePerExercise`, now in `agentSuggestions.ts`), so a stale duplicate neither repeats a key nor hides a teacher correction; the exercises come from one load (`loadExamExerciseSets`), with the resolved MC rows labelling library-resolved questions. Agent rows never enter the MC queues or OMR quality figures (`collectDetectionItems` skips them); one on an MC question shows only in the AI queue with a warning, since the connector refuses MC suggestions. `summarizeMcCheck(items, agentItems)` adds them to `open` (the step badge) and the badge also shows for an exam with scans and AI suggestions but no MC question. `isScoreReviewed` now lives in `agentSuggestions.ts` (pure).
  - Today unreviewed OMR rows already count everywhere (`lib/analytics`, `lib/sharing` and `lib/export` don't filter on review state).
- **Settings "Agents (MCP)" (done, second session):** `components/settings/AgentAccessCard.svelte` and `AgentTokenDialog.svelte`, `lib/api/agentTokens.ts`, `buildAgentEnvelope` in `keyEnvelopeService.ts`, `deriveAgentKek` and the `agent` kind in `keyEnvelope.ts`, the `agents` i18n namespace, `DEFAULT_FEATURES` (was `ALL_FEATURES_ON`; agent switches off) in `lib/api/admin.ts`. The original plan:
  - Add it to `CARDS` in `lib/settings/sections.ts` and to its topic component (`components/settings/topics/`), using `ReviewMailCard.svelte` as the template.
  - `AgentAccessCard.svelte`: bridge download, client config snippets, and the token list with scopes, expiry, last used, bridge version, an outdated badge and revoke.
  - `AgentTokenDialog.svelte`, opened through an exported `open()`:
    - name, lifetime and `OptionTile type="checkbox"` scope tiles;
    - scopes that aren't available are greyed out with the reason;
    - one acknowledgement checkbox for all student scopes, with the ticked student tiles outlined until it is checked;
    - a red legal warning plus a second confirmation for `scores:write`;
    - step-up;
    - the token shown once.
  - The envelope for student scopes is built in the browser:
    1. Generate a 32-byte `keySecret`.
    2. Derive the KEK with HKDF-SHA-256 (high entropy, so no Argon2).
    3. Wrap the DEK bundle with `lib/crypto/keyEnvelope.ts` extended by the `agent` kind.
    4. POST it together with the token request.
    5. ~~Update the fingerprint pin~~: not done on purpose (see the decisions table).
  - Capabilities: add the `FeatureName` entries in `stores/capabilities.ts` and the `admin.features.*` labels; `components/admin/FeatureMatrix.svelte` and `FeatureSwitches.svelte` render them automatically.
  - i18n: a new `agents` namespace in `lib/i18n/de` (source of truth) and `en`, registered in both `index.ts` files. `tests/locale.test.ts` checks that both have the same keys.
- **API client:** `lib/api/client.ts` uses cookies, `X-Expected-Account` and a refresh lock. The bridge does **not** reuse it; it uses `fetch` with the bearer token.

### Bridge (`frontend/bridge/`; content and compile done in round 3, student tools in round 5)
**As built (round 3).** Owner decisions: official `@modelcontextprotocol/sdk` + `zod` (devDependencies, pinned); built, not committed; WASM engine first, then the server; PDFs only as files (`save_pdf`/`pdf_path`; a `pdf_path` must be a new `.pdf` under the working directory or the cache); edits through `new-version`; a user cache dir.
- `scripts/build-bridge.mjs` (`npm run bridge:build`, run by `npm run build`) bundles `bridge/index.ts` with the Rolldown that ships with Vite into the gitignored `static/agent/connector.mjs` (~3 MB, mostly the i18n catalogs, inlined because `codeSplitting: false`, and the SDK; `tools/exercises.ts` awaits `loadLocale('en')` for its English errors), plus the launcher `examance-mcp.mjs`, `manifest.json` and `SHA256SUMS` ([Distribution and updates](#distribution-and-updates)). `__BRIDGE_VERSION__` comes from root `/VERSION`, `__ENGINE_SUMS__` embeds `static/core/latex-engine/SHA256SUMS`. `argon2-browser` is external (never reached). `_headers` serves `/agent/*` as an attachment. `bridge/` is in `tsconfig.json`, so svelte-check covers it.
- **Content is not instructions:** `TRUST_RULE` (`guide.ts`) stands in the server instructions (`instructions.ts`) and in both guides; a new guide or free-text source includes it. What a token may do is decided by its scopes and the server.
- **No e-mail addresses of colleagues:** `answer` (`tools/common.ts`) leaves out every `email`/`*_email` field, and the proposal tools name their fields (`proposalHead`).
- **Files** (`files.ts`): paths are compared after resolving links (`realPath`), a link in the file's own place is refused, folders are created owner-only, and an existing file is refused (`checkNewFile` before a compile starts, the exclusive create when writing) unless the connector names the file itself (`overwrite: true`: the cache's `out/` and the temporary folder). Tools that write files carry `WRITES_NEW_FILES`, never `readOnlyHint: true`.
- Files: `config.ts` (env, token split, cache dir), `api.ts` (bearer + `X-Examance-Bridge`, `ApiError` with advice), `cache.ts` (atomic writes, path containment, version pruning), `engine.ts` (`createEngineHost` with disk caches for engine files, TeX Live and formats), `compile.ts` (sources from `exerciseSources` / `examContextFromApi` + `examLatexSources`, resources and logo from the API, server fallback only when the engine throws), `guide.ts` (`buildExercisePrompt` plus tool rules), `tools/*.ts`.
- Tools (round 4a added variants, groups, versions, item edits, exam copy and resource files):
  - Exercises: `exercises_list` (also by kind), `exercise_get`, `exercises_get` (up to 20), `exercise_group_get` (variants, optional history), `exercise_usage`, `exercise_create`, `exercise_create_variant` (`new-variant`, then a PATCH of the answer key when the new LaTeX's key differs from the base variant's), `exercise_update` (new version), `exercise_group_update` (`PATCH /exercises/groups/{id}`), `exercise_duplicate`, `exercise_delete` (trash).
  - Files: `exercise_resource_add` / `_download` / `_rename` / `_delete`; local paths pass `files.ts` `localFile` (under cwd or the cache, PNG/JPG/PDF).
  - Exams: `exams_list` (filters, points per version), `exam_get` (points, `structureIssues` warnings), `exam_create`, `exam_duplicate`, `exam_update`, `exam_set_exercises`, `exam_add_items`, `exam_remove_items` (all three through `editItems`, the one save path, `buildExamLinkPayload`), `exam_add_version` (`newVersion` + `deriveVersion` as the Exam step), `exam_remove_version` (only in `all-server`: hybrid results are invisible to the bridge).
  - `shared_search`, `shared_copy`, `compile_exercise`, `compile_exam`; resource `examance://guide/exercise-writing`. Points always come from the LaTeX (`parse_exercise_score`), so no tool takes `max_points`.
- **Multiple choice (issue #378).** Before it, `exercise_create` saved every question as free text (no `question_type`), and `exercise_create_variant` patched an MC variant to free text. Now:
  - `exercise_create`/`exercise_update` take `question_type` (`free_text`/`mc`, the editor's two kinds) and `penalty`; the answer key comes from `exercise-library/exerciseDraft.ts` (`mcAnswerKey`, `mcBodyError`, `draftPenalty`, `MC_DEFAULT_PENALTY`), the pure module the editor saves through too, so both read the key from the `\LoesungMulti` block alike. An MC body without 2 options, a correct one or a closed block is refused; a free-text body with options and an MC question whose points differ from its correct options answer with `warnings`.
  - `exercise_update` reads the old row only when the LaTeX, kind or deduction changes, then sends kind, key and deduction as "Save as new version" does; a legacy `sc`/`tf` row keeps its kind. A variant keeps its group's kind and gets the key of its own LaTeX.
  - An MC body must have exactly one `\LoesungMulti` block and no option outside it: the key is read from the block (`mcAnswerKey`), but the scan reader numbers every option of the body (`printedMcOptions`). Its refusals reuse the editor's i18n messages (`translateIn('en', …)`).
  - Exam MC blocks: an item `{mc_group: {id}}` keeps (moves, changes) an existing block of the version, a new block gets the app's default heading and scoring text (`mcGroupStaging.ts`), and `exam_update_mc_block` changes heading, scoring text or questions in place. `exam_add_items` and `exam_update_mc_block` move what the version already has to the new place; `editItems` refuses an exercise or block twice per version and warns, only for blocks the call made or changed, about free-text members and a default scoring text over another deduction.
  - Every edit reads first, so `exercises:write` needs `exercises:read` and `exams:write` needs `exams:read` plus `exercises:read` (`SCOPE_REQUIRES`; before, a write-only token's variant, update and item tools always failed with 403). For tokens made earlier the connector registers those tools only when the read scopes hold.
- Speed: read tools carry `_meta["anthropic/alwaysLoad"]` (`READ_TOOL` in `tools/common.ts`), so Claude Code loads them without a tool-search turn; answers are compact JSON without empty fields; independent requests run in parallel; every call logs `<tool> <ms> ms, <n> request(s)` to stderr (`claude --debug=mcp`). Most latency is the client's model turns, not the API (about 1 s per request from far away).
- `/user/latex-packages` stays closed to tokens; `/agent/whoami` returns the account packages (`latex_packages`) when a LaTeX-read scope holds.
- `/user/capabilities` stays closed too; `/agent/whoami` returns the retention window (`retention_min_days`/`retention_max_days`), kept on `ToolContext.retentionWindow` for the dates of new exams (#466).
- Tried end to end against a SQLite backend with the SDK's own client: every content tool works; the WASM compile could not be tried in that container (no TeX Live tree there), so the first real compile is still untested.

**Student tools (round 5).** Registered only with `--allow-student-data` and a key part, per scope the token was **created** with (`whoami.scopes`); while one is not in effect (hybrid, switch off) the tool answers why (`studentScopeBlocked`, `tools/student.ts`).
- Keys: `keys.ts` `KeyRing` fetches `GET /agent/envelope` on the first student call, `deriveAgentKek(keySecret, salt)` + `unwrapBundle(…, teacherId, keyId)`, then `deriveSessionMaterial(bundle, whoami.email)` (`lib/crypto/sessionMaterial.ts`, extracted from `materializeSession`). Memory only; the session key plus fallback/legacy open records, the data key keys pseudonyms.
- Loaders (`results.ts`) use the pure mappers in `lib/repositories/resultMapping.ts` (moved out of the three repositories) and `openRecord(SCORE_CODEC / STUDENT_CODEC)`; students meet submissions through `lib/utils/submissionJoin.ts` `buildSubmissionMapWith` (pure core of `buildSubmissionMap`). `buildGradeRows` now takes the map, so `analytics/examResults.ts` is pure.
- Tools: `results_list`, `results_get` (per exercise: max, parts with maxima, points, provenance `teacher`/`scan-*`/`ai-suggestion`/`ai-confirmed`, AI note), `statistics_get` (the sealed snapshot), `students_list` (name, fallback code, class position, version, submission id; never e-mail, student number, LMS ids, time extension or pseudonyms), `scan_get` (decrypted PDF never in the persistent cache: by default in an owner-only `examance-scans-*` temp folder deleted on exit and on SIGINT/SIGTERM/SIGHUP, named with the connector's process id, leftovers of a killed run removed at the next start (`files.ts` `privateTempDir`, `sweepStaleTempDirs`); an explicit `pdf_path` must be a new file under cwd and stays the teacher's to delete; page count via pdf-lib, the teacher's marks counted per exercise/part/page), `scores_suggest`.
- `scores_suggest` reads the submission's rows first and writes only over an empty row (null values count as empty, ticked options do not) or an unconfirmed agent row (`blockedBy`); MC questions are refused; an exercise with parts needs every part (`suggestedScore`, maxima from `exerciseParts`/`restMax`, total from `partTotal`). It writes `omrMeta = { source: 'agent', confidence, agentNote }` without `reviewedAt`, sealed with `SCORE_CODEC`, through the idempotent `PUT …/scores`, each row with the IV it was read at (`if_payload_iv_b64`, null for no row, #459): the server writes all rows or none and answers 412 `ERR_SCORES_CHANGED` naming the rows saved meanwhile; `writeAgentRows` reports those as skipped (`changed_meanwhile`) and sends the rest once more, a second refusal skips them all (never a retry over a changed row). Rows without the field are written as before, so the grade page is unchanged. It never touches `submission.total_score` (the app recomputes it when the teacher saves). Tests: `tests/bridgeStudentTools.test.ts` (key round trip against a browser-sealed row, guards, the precondition skip), backend `test_put_with_a_stale_iv_writes_nothing` and neighbours.

**Marks on scans (round 6).**
- Layer: `VectorStroke` gains `id`, `source: 'agent'`, `confirmedAt` (`gradingStore.ts`). `strokeRenderer.drawStrokes` draws unconfirmed AI strokes orange (`#f97316`, pen/line dashed); `renderGradedPdf` drops them, which covers every PDF path (share, ZIP, combined, the Scan page's single download, which also got `assertNoUnconfirmedAgentScores`). Helpers in `agentSuggestions.ts`: `isUnconfirmedAgentStroke`, `confirmAgentStrokes`, `mergeAgentStrokes`.
- Confirm: `ScoreRow` → `gradingStore.confirmAgentSuggestion(exerciseId)` sets `reviewedAt` and `confirmedAt` on the exercise's AI strokes in one update (refused while a scan loads). Fixed on the way: the grade page's save carried `mcState` only for MC questions, so a confirmation of a free-text suggestion was never stored; `carriedMcState` (`gradingSheet.ts`) now carries AI rows too.
- Backend: `PUT /exams/{id}/submissions/{sub_id}/annotations` (`annotations:write` or a cookie session) and the upsert's optional `if_annotation_iv_b64` are one conditional `UPDATE … WHERE annotation_iv = :expected` (`_swap_annotations`), answering **412** `ERR_ANNOTATIONS_CHANGED`, never 409 (the offline queue counts 409 as applied). Tests: `test_annotation_layer_is_compare_and_set`, `test_annotations_write_needs_scans_read_and_scores_write`.
- Grade page: every annotation save sends the IV it started from (`ifAnnotationIv` through `saveSubmissionScores` → `submissionRepository.save`; `AnnotationsChangedError` on 412). On 412 `annotationMerge.ts` `mergeServerLayer` re-reads the layer and score rows; the page shows local marks plus the agent's changes since `baseStrokes` (the layer it loaded or last saved), takes over unconfirmed AI score rows it lacks (so the retry keeps them unconfirmed, never as the teacher's points), restarts the undo history (`ScanCanvasViewer.replaceStrokes`) and saves once more. A queued replay that meets a 412 is reported like any refused write.
- Connector (`tools/annotations.ts`, pure geometry in `bridge/marks.ts`): `scan_layout` (page count, exercise and part areas from the newest usable pin of the submission's version as page fractions via `buildExerciseRegions`; unaligned, so the description says to look at the scan) and `annotations_set` (marks as page fractions → stroke pixels at scale 2 with `enlargedPageFactor`, page sizes from pdf-lib's crop box and rotation; replaces only its own unconfirmed marks on that exercise and part; refuses MC, foreign exercises, unknown parts and rows `blockedBy` refuses; compare-and-set with one retry, which re-reads the score rows and checks the lock again; the rows are read and checked once more right before the row write, which carries the IV read there (#459), and a lock found there or a 412 `ERR_SCORES_CHANGED` leaves the stored marks but not the points; then the unconfirmed agent row from `recalculateAutoScores`, or the row's points kept when there are no stamps). `scan_get` counts marks per author (teacher, AI unconfirmed, AI confirmed).
- Start commands: `lib/agents/connectorSnippets.ts` (token single-quoted, `--allow-student-data` after the file path) rendered by `components/settings/ConnectorSnippets.svelte` in the Settings card (switch "With student data") and in the token dialog's shown-once step with the real token. `studentNote` (`bridge/index.ts`) names the exact fix. Tests: `tests/agentAnnotations.test.ts`.

**Grading fit (round 8).** A real grading run showed marks on handwriting and instructions, no corrections, locks found only on write, no way to see the marks and points set twice. Owner decisions: the preview is a cropped PDF (the single-file connector cannot ship a native rasterizer), answer fields and printed text only for layouts captured after this round (pins stay immutable), a Text tool for teachers too, no handwriting detection (the grading guide instructs the agent instead).
- Text marks: `ToolType` `'text'` with `VectorStroke.text`/`fontPx`; drawn by `strokeRenderer` in a handwriting font (owner: every correction, AI ones included, is verified by the teacher and must read as manual grading): Patrick Hand, Latin subset, bundled as a build asset and loaded through `grading/markFont.ts` before the viewer redraws and before `renderGradedPdf` burns marks in; the connector's preview stands in Helvetica Oblique; no points (not in `STAMP_POINTS`). Teacher: toolbar **Text** (`TextMarkInput.svelte`, a `Popover` at the click, sizes `TEXT_MARK_SIZES`, opened after the pointerdown so the popover's outside-click guard does not close it). Connector: `{tool:'text', page, x, y, text (1–40, no control characters), size (0.01–0.04 of the page height)}`.
- Geometry: `grading/strokeGeometry.ts` holds the text stamps' fonts (`LABEL_STAMPS`, used by the renderer) and `markBox` (glyph extents; text width estimated at 0.62 × font size per character).
- Layout capture: `Loesung.sty` `\OmrField{gap|line|box}{w}{h}{d}` writes `omr://__field__/<type>/<exercise id>` links (a `\special`: no width, no new break point; `\LoesungLeer` only in vertical mode between `\nobreak`s, `\kariert`/`\liniert` after `\leavevmode`); `omrUri.ts` parses them (older parsers skip them); `omrTemplatePrep.ts` stores `answerFields` and `printed` (pdf.js text content per line, `code` for monospaced fonts, `grading/printedText.ts`) per page. `OMR_TEMPLATE_VERSION` stays 2 (a bump would reject every older pin); presence of the arrays marks a detailed capture (`hasDetailedLayout`). The template hash does not include the `.sty` files, so a layout captured before this round gets the details only with its next recapture.
- Connector: `scanAccess.ts` (open scan and layer, pins, compare-and-set write; shared by every scan tool), `layout.ts` (areas, `pageAlignment`: page shape check, offset measured from the scan reader's MC boxes and applied, `uncertain` from its flags; `pageLayout`, `freeZones` (bands cut at obstacle edges, 2 % page edge kept free), `overlapWarnings` with the nearest free spot), `pdfStrokes.ts` (a pdf-lib `StrokeContext`, so `drawStrokes` draws the preview; standard fonts, non-WinAnsi characters as "?").
- Tools: `scan_layout` (pages with size and alignment, areas, fields, printed, free_zones, optional `page`), `annotations_get` (`strokesToMarks`), `annotations_set` (text marks, `warnings` for covered printed text and for earlier agent points that differ from the stamps), `scan_preview` (one page, marks drawn, optional crop, a temp-folder PDF), `results_get`/`results_list` (`confirmed`, `locked_for_ai`; `blockedBy` reasons start with `already_confirmed`/`unreadable`), `scores_suggest` (warns when stamps on the scan give other points), resource `examance://guide/grading` (`guide.ts` `gradingGuide`, named in the instructions when a grading scope was requested).

**Grading rules (round 9).** The owner's grading prompt (drafted with Gemini) went into `gradingGuide()` (`bridge/guide.ts`), reviewed against the app: tool ids beside the glyphs, BE in multiples of 0.25, several stamps for a criterion worth more than 1 BE, no MC example (MC is locked for AI), underlines below and never across writing, "OBE" for unrequested work, sums from `points`/`part_points`, uncertainty as `confidence: "unsure"`, the rubric from the exercise LaTeX (`results_get` with `latex: true`, issue #480), the teacher's style from `annotations_get`. Owner decisions: the LRS/Notenschutz part is dropped (no data, GDPR); text marks always German unless the teacher says otherwise in the chat; comments usually 1–2 words, since students also get the sample solution; text marks wrap onto up to 3 lines of 40 characters (`markLines`, also the teacher's Text tool); a closing remark per submission.
- Closing remark: a text stroke with `remark: true` and no exercise, one line of at most 80 characters, placed by `remarkAnchor` (`grading/closingRemark.ts`) one line below the printed score table (cell, Σ and grade boxes widened by `\tabcolsep` to the printed border; else the bottom right of page 1), drawn right-aligned so its text ends flush with the table's right border; the font shrinks to the table width and to the room left below the table, by at most a quarter of the normal size (`MIN_PX`, owner), and it is never moved up into the table. The grading view maps the table through the scan's alignment (`ScoreBoxLayer.homography`); the connector, which aligns nothing, uses the template's geometry. Teacher: `grading/ClosingRemarkField` in the score card (commit on Enter or blur, undo through the viewer's `setRemark`/`confirmRemark`; editing an AI remark makes it the teacher's). Agent: `remark_set` (replaces only its unconfirmed remark). `renderGradedPdf` refuses while an unconfirmed AI remark exists (`assertNoOpenAgentRemark`), so it never silently drops out of a PDF.
- Owner feedback after the first runs: remarks were exercise-specific sentences, marks sat far from their answers, errors were not underlined. Second round: the same stock remark on every sheet read as cheap, so a remark is now only for grade 1 (one word of praise) or a clear general weakness (what goes well, then a general hint), with no wording repeated across the class (the agent reads its earlier remarks). The guide also asks for marks a few millimetres from the answer, and every error as line + `wrong` + correction; `annotations_set` backs the last two with `placementWarnings` (`bridge/layout.ts`: a mark more than `MAX_ANSWER_GAP_MM` from every answer field of its exercise or part, a `wrong` stamp with no line or pen stroke within 10 mm). Both need the detailed layout (`hasDetailedLayout`). Marks inside box fields still landed on writing that ran longer than the agent expected, so the connector now checks ink itself: `bridge/raster.ts` renders the marked pages with PDFium (`@embedpdf/pdfium`, MIT; the WASM is served gzipped as `/agent/pdfium.wasm.gz` by `bridge:build`, pinned by `__PDFIUM_SHA256__`, cached in the connector's cache dir) at `INK_SCALE` (about 4 px/mm), and the pure `bridge/ink.ts` builds an ink mask (dark or coloured pixels; thin straight runs of 12 mm and more are printed rules and box edges, wider ink areas stay; printed text, score boxes, MC boxes and corner marks from the layout are cleared, aligned first: the layout is shifted within ±4 mm to the position that puts the most ink into the printed rects, since the scan reader measures an offset only on pages with MC boxes, then cleared with 1 mm of room) and tests each new mark with 1 mm of margin (stamps and text by their box, lines and pen along their path with 0.5 mm, since an underline sits just below its words), suggesting the nearest clear spot off obstacles and the other new marks (lines only move down first). A `far_from_answer` warning is dropped when the student wrote within 6 mm of the mark (`writingNear`): "OBE" beside extra work outside the fields belongs there. It runs only with the detailed layout on measured or unmeasured pages; `annotations_set` returns `ink_check` (done, skipped, unavailable, failed) and never fails the write over it. `scan_preview` takes `regions` (up to 12, one PDF page each), so the agent checks a whole submission in one look; the guide's "Ink check" asks for one such look per submission, and a close look of its own only when `ink_check` is not done. Limits: very faint pencil reads as paper, black ink touching printed text is cleared with it. The remark keeps a foot strip (`FOOT`, 1.2 % of the page) clear while it can, since its descenders were cut at the page edge; it never shrinks below `MIN_PX` for that (a much smaller remark was unreadable), and when even that does not fit, the strip gives way rather than the table.
- The agent gave full points for a bare result where the solution required the way ("42" instead of "42*1+42"): the guide now has it list the solution's elements per BE before grading, award only the BE of present elements, and write the ✓/✗ list into `note`.
- The grading guide also fixed the WF/FF meanings in the stamp help (WF = Wiederholungsfehler, FF = Folgefehler).

**Review fixes (issue #480).**
- `compile_exam` is registered only with `exams:read` and `exercises:read`: it reads the exercises' resources and library MC members (`exercises:read` routes).
- The rubric for grading comes from `results_get` with `latex: true` (each exercise's `latex_body`; `GET /exams/{id}` gives a `results:read` token the exam LaTeX), so a grading token needs neither `exams:read` nor `exercises:read`.
- `sheet_use_plan` saves through `saveColumns` (`tools/sheetUses.ts`): re-check first, one column at a time, "Stopped part way" with what was saved.
- `editItems` (`exam_set_exercises`, `exam_remove_items`, …) refuses to remove an exercise that a submission of the version has a score row for, read with `results:read` (`GET /exams/{id}/scores` + submissions); without that scope in effect (hybrid, no switch) it saves and warns that it could not check. The rows stay stored, but drop out of the results while the exercise is not in the version.
- Every API request has a 5-minute timeout (`api.ts`, `ERR_TIMEOUT`); the PDF renderer checks its `malloc` and bitmap results.
- Scan tools read the one submission (`GET …/submissions/{id}`) instead of the exam's list, and `scores_suggest` reads only the mark layer for its stamp check, never the scan again.
- `rubric_delete` carries `destructiveHint`, and so do `exam_resync` and `rubric_resync`.

**The original plan:**
- **Build:** `frontend/scripts/build-bridge.mjs` (esbuild) bundles `bridge/index.ts` with `@modelcontextprotocol/sdk` (new devDependency) and the pure `$lib` modules into `frontend/static/agent/examance-mcp.mjs`, plus `SHA256SUMS`.
  - It stamps the version from root `/VERSION` (as `frontend/vite.config.ts:54` does) and runs inside `npm run build`.
  - The output is generated, never hand-edited.
  - Mark `hash-wasm` external or unreachable: `argon2Core.ts` imports it lazily.
  - Check `static/_headers` and `docs/dev/build_and_csp.md`.
- **Config:** env vars `EXAMANCE_URL` (the frontend origin: engine files and the bridge download), `EXAMANCE_API_URL` (the API origin; the Settings snippets pass both, since the API may live on `api.<host>` or `PUBLIC_API_URL`) and `EXAMANCE_TOKEN`, plus the flag `--allow-student-data`. The download in Settings is greyed out until `static/agent/examance-mcp.mjs` exists (HEAD check). Never log the token; logs go to stderr.
- **Startup:**
  - Strip the key part off the token, then call `GET /agent/whoami` with the header `X-Examance-Bridge`.
  - Register only the tools its scopes allow.
  - On a major-version mismatch, exit with a clear message.
  - When outdated, warn on stderr and in the server `instructions`, and prefix tool results with a short notice.
- **Tools:**
  - **Exercises:** list, get, create, update, delete (delete goes through the trash).
  - **Exams:** list, get, create, update, assign/reorder exercises.
  - **Shared library:** search, copy.
  - **Compile:** an exercise or an exam. It returns errors and log excerpts (`latex/compileError.ts`, `errorHelp.ts`); the PDF path only on request.
  - **`results_*`, `students_*`, `scans_*`:** read.
  - **`scores_suggest`:** writes `omrMeta = { source: 'agent', confidence, agentNote, original }` without `reviewedAt` through `PUT /exams/{id}/submissions/{sid}/scores` (idempotent per `(submission_id, exercise_id)`). It reads the row first (`results:read` is required with `scores:write`) and never overwrites reviewed, manual or OMR-read rows, nor part scores.
  - Check that `lib/i18n` (pulled in by `exam/versions.ts` → `exercise-library/groupExercises.ts` from `examDocument.ts`) bundles for Node; if not, inject `translate` or move the label out.
  - **Resource:** the exercise-writing guide from `latex/llmContext.ts` (`exercisePrompt.ts` shows how it is used).
- **Crypto:**
  1. `GET /agent/envelope`.
  2. HKDF(keySecret) gives the KEK, which unwraps the DEK bundle.
  3. The session key comes from `deriveSessionKey` (nonce from the account e-mail; check what `whoami` must return for it, e.g. the nonce input).
  4. Records are opened with `recordCodec`; `K_exam` comes from `pseudonymCore`.
  5. Keys live in memory only.
- **Compile chain:**
  - **(a) WASM:** `createEngineHost` with:
    - `loadEngineFile`, which fetches `/core/latex-engine/*.gz` from the frontend origin and checks it with `inflateAndVerify` against SHA256SUMS;
    - a `TreeSource` over `/api/v1/texlive/*`;
    - `setAssets` from `/api/v1/latex-assets/*` (both need auth, so they are in the scope table);
    - `canvas: null`, and a disk cache in `~/.cache/examance-mcp/<version>/`;
    - a memory budget of about 900 MB (`engine.ts:25`).
  - **(b) Local `xelatex`:** a temp dir holding the document and assets, with `TEXINPUTS` set. The result is flagged "may differ from the server".
  - **(c) Server:** `POST /compile/latex/jobs`, then poll GET. The request is a `LaTeXRequest` (`backend/app/schemas/latex.py:60`) with the full `.tex` string, inline `resources` or `resource_exercise_ids`, and `logo_exam_id`/`account_logo`.

## Distribution and updates
Owner decisions (2026-11-30): a stable launcher instead of re-downloads, Ed25519-signed bundles, a key always required, a restart notice mid-session.

- **Files** (`static/agent/`, from `bridge:build`):
  - `examance-mcp.mjs`: the launcher (`bridge/launcher.ts`, ~10 KB, `node:` built-ins only). This is the file teachers download and configure.
  - `connector.mjs`: the connector (`bridge/index.ts`), still runnable on its own for development.
  - `manifest.json`: `{ version, file, sha256, min_launcher, key, signature }`. The signature is Ed25519 over `examance-connector\n<version>\n<file>\n<sha256>\n<min_launcher>` (`signedBytes` in `bridge/launcherCore.ts`; the build script repeats the string, so keep the two in step).
- **Launcher, on every start:**
  1. Fetch `/agent/manifest.json` from `EXAMANCE_URL`.
  2. Verify the signature against `__BRIDGE_PUBLIC_KEYS__`, which are baked in at build. Stop if `min_launcher` is above `LAUNCHER_PROTOCOL`.
  3. Run `<cache root>/connector/<version>/connector.mjs` if its SHA-256 matches. Otherwise download it, check the hash, write it atomically next to its manifest, and keep the two newest versions.
  4. `import()` the file, after setting `globalThis.__EXAMANCE_LAUNCHER__`.
- **Fallback:** when the instance cannot be reached, answers no JSON, or delivers a file with a wrong hash, the launcher runs the newest cached copy whose stored manifest still verifies. A bad signature or a launcher that is too old is a hard stop, never a fallback.
- **No anti-rollback:** a server rollback must keep working. The connector's major-version check against `whoami` still stops a mismatched pair.
- **Signing key:**
  - Read from `BRIDGE_SIGNING_KEY` (PEM or base64 PKCS#8 DER), else from the gitignored `frontend/.bridge-signing-key` (`BRIDGE_SIGNING_KEY_FILE`). A build without one fails; there is no unsigned mode.
  - `npm run bridge:keygen` writes a new key and never overwrites one.
  - Production and preview use different keys.
  - Rotation: build with the new key and put the old public key into `BRIDGE_SIGNING_PREVIOUS_PUBLIC_KEYS`, so launchers downloaded later trust both. Launchers downloaded earlier only know the old key, so teachers must download again: a rotation is a planned re-download, announced in the release notes.
- **Launcher protocol:** raise `LAUNCHER_PROTOCOL` (launcher) and `MIN_LAUNCHER` (build script) only when the launcher↔manifest contract changes. Old launchers then ask for a re-download.
- **Mid-session:** `bridge/updates.ts` `UpdateWatch` fetches the manifest at most every 10 minutes, started by a tool call and never awaited. Once the version differs, every answer starts with a restart note (Claude Code: `/mcp` → reconnect). The old startup "outdated" notice now fires only for a stand-alone connector. `X-Examance-Bridge`, the backend and the Settings "outdated" badge are unchanged.
- **Build id:** the first 12 hex characters of the connector's signed SHA-256 (`buildId`). On preview, root `VERSION` stays the same across PR pushes (the bridge reads `VERSION`, not `PREVIEW_VERSION`), so the launcher's cache, the update notice and both checks below compare builds, not only versions.
- **Checking an update:** the `connector_status` tool (`tools/status.ts`, always registered, read tool) reports the running build (the hash of the running file itself), how the launcher got it (`__EXAMANCE_LAUNCHER__.source`), the file it runs, the build the instance offers now, `up_to_date` and what to do. A launcher `--check` flag existed briefly and was dropped (owner: not worth it).
- **Launcher handoff:** launchers are downloaded once and never updated, so the connector must work with every older one. `__EXAMANCE_LAUNCHER__` fields after `protocol` and `version` are optional; never derive anything essential from them. An early launcher passed no build and the connector then reported "update available" forever; the build now always comes from the running file.
- **Preview test recipe:**
  1. Ask `connector_status` and note the build.
  2. Push any commit to a PR and wait for the Pages deploy.
  3. A running agent's answers start with the restart note within 10 minutes, or `connector_status` shows `up_to_date: false` at once.
  4. Reconnect (`/mcp`): `connector_status` shows the new build, `launcher (downloaded now)` and `up_to_date: true`.
- **Trust:** the launcher trusts only the key from the time of download, so a compromised frontend host cannot inject a connector, which matters because the connector holds the token and the student key secret. The private key never enters the repository.

## Handoff
State at the seventh hand-off (2026-11-30).

| Part | State |
|---|---|
| Design (this file) | done |
| Frontend pure-module refactor | done (round 5 added `sessionMaterial.ts`, `resultMapping.ts`, `submissionJoin.ts`) |
| Backend | done; round 5 closed the scan/annotation leak to `results:read` and let it read exams |
| Settings UI and token dialog | done; tried in a browser by the owner |
| Agent suggestions, incl. the Verify queue | done |
| Bridge, content and compile | done; a real compile is still untried |
| Bridge, student tools | done; key round trip and guards checked in Node, never run against a real account |
| Seating and participation tools (#389) | done (`seating:read`/`seating:write`/`participation:read`, see `participation.md` "Agent tools"); pure parts unit-tested, never run against a real account |
| AI marks on scans (round 6) | done; geometry, merge and snippets checked in Node, never run against a real account or in a browser |
| Self-updating launcher (round 7, PR #366 into #365) | done: launcher, signed manifest, update notice and `connector_status`; tried against a local static server (install, cache, tampered file, tampered signature, offline fallback) |
| Grading fit (round 8) | done; free zones, overlap warnings and the preview PDF (rendered and looked at) checked in Node; the LaTeX field links never compiled here |
| Grading rules, multi-line text, closing remark (round 9) | done; wrapping, remark placement and rendering checked in Node (rendered and looked at); never run against a real account or in a browser |
| User guide (de+en) | done: `user/agents.md` (student permissions, setup commands, "student tools missing?", AI marks, self-update and its check), `user/grading.md` (AI suggestions and marks), settings and admin pages, in-app help topic `agents`; breach checklist step 1c |

### Next steps, in order
1. **Owner, before merging round 7:** create production and preview signing keys (`npm run bridge:keygen` twice) and add them as the encrypted Cloudflare Pages variable `BRIDGE_SIGNING_KEY` per environment, or the frontend build fails. Then download the launcher once more on preview and follow the [update test](#distribution-and-updates).
2. **Owner, on preview (round 8):** print a new exam with gap lines, lined and squared fields and a code exercise (or change an exam so its layout is captured again), scan it, then let the agent run `scan_layout` (fields and free zones in the right places, `printed` covering instructions and code), `annotations_set` with a `text` mark and a stamp on purpose on instruction text (a warning with a suggestion), `annotations_get` and `scan_preview` with a `region`; check that the printed sheet looks exactly as before the update (the field links must not move anything). In the app, try the Text tool (sizes, Enter, Escape, undo, eraser, the handwriting font in the viewer and in a graded PDF) on a pen device and with a mouse.
3. **Owner, on preview (round 9):** in grading, write a 3-line text mark (Shift+Enter, the line count), type, change and clear the closing remark (undo, the graded PDF); let the agent run with the grading guide (`remark_set`, short German comments, its style matching yours), then try a graded PDF while its remark is open (refused) and after Confirm.
4. **Owner, on preview:** create a token with all five student scopes and paste the dialog's command (only the path replaced). Let the agent call `scan_layout` and `annotations_set` on a free-text exercise; check the marks are orange on the grade page, listed in Check MC, missing from the graded PDF and blocked from sharing; confirm and check they turn red and release works; grade the same student while the agent marks and check nothing is lost. Then, as before, with `--allow-student-data` call `results_list`, `results_get`, `students_list`, `scan_get` and `scores_suggest` on a test exam; then check the suggestion shows in "Check MC" and the grade page, that sharing and export stay blocked until it is confirmed, and that a results-only token gets no scan. Also try `compile_exercise` with `save_pdf`, then `compile_exam`, and check the cache dir fills and a second compile is fast.
4b. **Owner, on preview (criterion sheets, #387):** create a token with `gradebook:read`, `gradebook:write`, `rubrics:read` and `grades:suggest` (the legal warning must show). Let the agent call `courses_list`, `sheet_use_create` from a library sheet, `sheet_use_plan` (`make_groups` with shuffle, a date, a topic), then `sheet_grades_suggest` for a group slot and a single student. Check: the robot icon on the Grade tab, the AI badge with Confirm under the result, grey italic cells in the gradebook without effect on the averages, printing a filled sheet refused until confirmed, a grade you typed before the agent left untouched (skipped `teacher_grade`), and Undo after Confirm. Also `rubric_resync_preview` then `rubric_resync` on a copied sheet.
4c. **Owner, on preview (criterion sheet edits, #440):** with `rubrics:write` let the agent change single rows and sections of a sheet (`rubric_edit`) while the sheet is open in the editor (the agent's save must be refused with a stale error, not overwrite), and `rubric_duplicate`. With `gradebook:write` on an ungraded use: `sheet_use_changes`, `sheet_use_resync`, `sheet_use_weights`, `sheet_use_settings`, `sheet_use_delete` (restore it from the trash); then grade one student and check that resync, weights and delete are refused while settings still work.
5. **Known gap:** a grade page open on a student while `scores_suggest` (without marks) writes can still overwrite or delete that fresh suggestion on its next save, since the grade page sends no score precondition (only the connector does, #459); marks are protected by the layer's compare-and-set.
6. **Follow-up issues:** OAuth plus a remote MCP endpoint; a hybrid-mode browser relay (only if wanted); a local `xelatex` fallback.
7. **Before pushing,** run `make sonar-check`, `npx svelte-check --threshold error`, `npm run lint`, and `cd docs && npm run docs:build`.

The PR title (user-facing): "AI agents can now read results, names and scans, suggest points and mark scans with ticks, stamps, short written corrections and pen through the connector (local AI only), placing marks beside the answers and never on the students' writing; AI marks stay orange and every suggestion waits in Check MC for your confirmation; a new Text tool writes short corrections on scans, and a closing remark goes below the score table; Settings shows ready-to-paste start commands (#361)".

## Backend rules for agent tokens

- Never compare route templates: FastAPI's `scope["route"].path_format` is relative to the included router; check by route identity through `ROUTE_SCOPES` / `bind_routes`.
- `get_admin_teacher`, the pending/enroll dependencies and `_decode_session` never accept agent tokens; a new table entry must never start with a `FORBIDDEN_PREFIXES` path.
- A route open to several scopes that returns more for one of them checks it with `agent_lacks(request, scope)` (the submission list hides scans and annotations from `results:read`).
