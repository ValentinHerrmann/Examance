# Agent access through a local MCP bridge (issue #361)

Status: **in progress, handed off mid-implementation** (draft PR ValentinHerrmann/Examance#362, branch `claude/pensive-cori-oixlag`). The owner signed off the plan below on 2026-11-29. Read the [handoff](#handoff) section first if you continue this work.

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
  - Multi-factor login through an `auth_pending` cookie (`routers/auth/session.py`).
  - `_decode_session` in `backend/app/dependencies.py` reads the cookie, never an Authorization header.
  - There were no API tokens.
  - `middleware/origin_guard.py` lets requests without an `Origin` through, so a CLI is not blocked.
- **Passkey PRF** can't run in Node, so a headless client needs its own envelope.

## Decisions (owner, 2026-11-29)
| Topic | Decision |
|---|---|
| Where MCP runs | **Local bridge only**: a stdio MCP server on the teacher's machine. It calls the existing REST API with an agent token and decrypts locally. There is no MCP endpoint on the server. A remote endpoint plus OAuth 2.1 is a follow-up issue. |
| Distribution | The instance serves a single bundled `examance-mcp.mjs` for download (`node examance-mcp.mjs`). Outdated bridges are reported in Settings and by the bridge itself. |
| Auth | Personal agent tokens now; OAuth later (follow-up issue). |
| Admin switches | `allow_agent_access` and `allow_agent_student_data`, both **default off**, on `teachers` and `allowed_email_domains`. |
| Scopes | Fine-grained per token, all off by default (table below). |
| Student data | All four student scopes can be toggled per token. Each needs the student admin switch, `all-server` mode, and an acknowledgement that it may be used only with a local/self-hosted LLM. `scores:write` shows a **loud legal warning**: the EU AI Act lists AI that evaluates learning outcomes as high-risk (Annex III), and GDPR Art. 22 applies. |
| Hybrid mode | Student scopes are greyed out with the reason. Bridge tools answer "results are stored only in your browser". There is no browser relay. |
| Key transport | The token string is `exa_<id>.<serverSecret>[.<keySecret>]`. The server only ever receives `exa_<id>.<serverSecret>`. `keySecret` unwraps an `agent` key envelope that the browser created. |
| Compile | WASM engine in Node first, then a local `xelatex`, then the server (needs `compile:server` and `server_latex`). |
| Agent scores | Handled like semi-automatic MC readings: they count and show as open items in the verify step. **On top of that**, result links, e-mail/Artemis delivery and grade export are blocked until every agent suggestion is confirmed. |
| Lifetime | 1, 7, 30 or 90 days, default 30. |
| Creating a token | Requires re-entering a factor (step-up). Revoking needs no confirmation and takes effect at once. |
| UI | A new Settings section, "Agents (MCP)", in the Account group. |

### Scopes
| Scope | Needs | Allows |
|---|---|---|
| `exercises:read` | `agent_access` | list/get exercises and resources; read `/texlive/*` and `/latex-assets/*` |
| `exercises:write` | | create/update exercises and resources; delete goes through the trash |
| `exams:read` | | list/get exams; also gives LaTeX tree/assets read |
| `exams:write` | | create/update exams, assign and reorder exercises |
| `library:shared` | `exercise_sharing` | search the shared library and copy exercises |
| `compile:server` | `server_latex` | server compile jobs (fallback only) |
| `results:read` | `agent_student_data` + `all-server` | scores, totals, grades, statistics |
| `students:read` | same | decrypt student identities (without it, only pseudonyms) |
| `scans:read` | same | scans and annotations |
| `scores:write` | same + legal warning | write score **suggestions** |

The bridge also has a local flag, `--allow-student-data`, that defaults to off. Without it, student tools are not registered even when the token has the scopes.

## Architecture

### Backend
- **Model:** `agent_tokens` table (`models/agent_token.py`, migration `0080_agent_tokens.py`) with columns:
  - `id` (uuid, the public `<id>`), `teacher_id` (cascade), `name`
  - `secret_hash` (SHA-256 via `services/tokens.hash_token`; the secret is high-entropy, so no Argon2)
  - `scopes` (JSON), `has_key_envelope`
  - `created_at`, `expires_at`, `revoked_at`
  - `last_used_at`, `last_bridge_version`
- **New envelope kind:** `key_envelope_kind` gains `agent`, with `credential_id` = the token id, so `uq_key_envelope_factor` still holds.
- **Audit actions:** `AGENT_TOKEN_CREATED` and `AGENT_TOKEN_REVOKED`.
- **Capabilities:**
  - `services/capabilities.py` gets the features `agent_access` and `agent_student_data`; admins are always false.
  - `agent_scope_allowed(teacher, scope) -> reason | None` is the single decision point.
- **`services/agent_scopes.py`:** scope constants and a **default-deny table** mapping `(method, route path template)` to the set of scopes that grant it, plus `FORBIDDEN_PREFIXES` (`/auth`, `/keys`, `/user`, `/admin`, trash purge, account deletion, result shares/deliveries, agent-token management).
- **`services/agent_tokens.py`:**
  - `mint`, `parse` (regex `^exa_[0-9a-f]{32}\.[A-Za-z0-9_-]{43}$`, so a token with a key part is rejected and the key secret never reaches the server);
  - `authenticate`: constant-time compare, expiry/revocation check, a capability re-check on every request, a 600 req/min rate limit and a throttled `last_used_at`, both through `ephemeral_store`;
  - the bridge version check through header `X-Examance-Bridge` (another major version → `409 ERR_BRIDGE_INCOMPATIBLE`);
  - `revoke`, `drop_envelopes`, `purge_expired` (called from `services/retention.py`);
  - at most 20 tokens per account.
- **`services/step_up.py`:** `confirm_factor` re-checks a password or TOTP (or passkey) inside the create request.
- **`dependencies.py`:** `_decode_session` stays cookie-only. `get_current_teacher` / `get_teaching_teacher` additionally accept `Authorization: Bearer exa_…`, but only for routes in the scope table, and set `request.state.agent_token`. Every other route answers `403 ERR_AGENT_SCOPE`. The admin, pending and enroll dependencies never accept agent tokens.
- **`routers/agent_tokens.py`:**
  - `GET/POST /user/agent-tokens` and `DELETE /user/agent-tokens/{id}`, cookie session only.
  - `GET /agent/whoami` (effective scopes, storage mode, server version, minimum bridge version).
  - `GET /agent/envelope` (only with a student scope).
- **Admin:** turning `agent_access` off revokes all of the account's tokens and deletes their envelopes (`routers/admin/features.py`).
- **Release block:** the server cannot see `source: 'agent'` inside encrypted scores, so release is blocked client-side. Server-side enforcement is impossible by design.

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
- **Agent suggestions (not started):**
  - In `lib/db/schema.ts`, `OmrScoreMeta.source` becomes `'omr' | 'manual' | 'agent'`, plus an optional `agentNote`.
  - Rename `isMcReviewed` (`lib/grading/mcVerification.ts:14`) to `isScoreReviewed` at every caller.
  - Confirming keeps `source: 'agent'` and sets `reviewedAt`, so the provenance stays visible.
  - Reuse `confirmDetection` (`grading/mcScore.ts`) and `confirmDetections`/`restoreDetections` (`grading/mcBulkReview.ts`), and extend the verify components (`components/verify/McItemVerificationCard`/`View`, `McSureCheck`) to handle free-text rows too.
  - `summarizeMcCheck` (`routes/exam/[id]/+layout.svelte:87`) counts the suggestions, and the grading view highlights them (`components/grading/McAnswerReview.svelte`).
  - `scan/ingest.ts:614` must never overwrite agent rows.
  - One helper, `hasUnconfirmedAgentScores`, disables result-link creation, delivery and grade export, each greyed out with the reason.
  - Today unreviewed OMR rows already count everywhere (`lib/analytics`, `lib/sharing` and `lib/export` don't filter on review state).
- **Settings "Agents (MCP)" (not started):**
  - Add it to `lib/settings/sections.ts` and to `navItems` in `routes/settings/+page.svelte` (around line 150), using `ReviewMailCard.svelte` as the template.
  - `AgentAccessCard.svelte`: bridge download, client config snippets, and the token list with scopes, expiry, last used, bridge version, an outdated badge and revoke.
  - `AgentTokenDialog.svelte`, opened through an exported `open()`:
    - name, lifetime and `OptionTile type="checkbox"` scope tiles;
    - scopes that aren't available are greyed out with the reason;
    - acknowledgement checkboxes for the student scopes;
    - a red legal warning plus a second confirmation for `scores:write`;
    - step-up;
    - the token shown once.
  - The envelope for student scopes is built in the browser:
    1. Generate a 32-byte `keySecret`.
    2. Derive the KEK with HKDF-SHA-256 (high entropy, so no Argon2).
    3. Wrap the DEK bundle with `lib/crypto/keyEnvelope.ts` extended by the `agent` kind.
    4. POST it together with the token request.
    5. Update the fingerprint pin through `lib/services/keyEnvelopeService.ts`.
  - Capabilities: add the `FeatureName` entries in `stores/capabilities.ts` and the `admin.features.*` labels; `components/admin/FeatureMatrix.svelte` and `FeatureSwitches.svelte` render them automatically.
  - i18n: a new `agents` namespace in `lib/i18n/de` (source of truth) and `en`, registered in both `index.ts` files. `tests/locale.test.ts` checks that both have the same keys.
- **API client:** `lib/api/client.ts` uses cookies, `X-Expected-Account` and a refresh lock. The bridge does **not** reuse it; it uses `fetch` with the bearer token.

### Bridge (`frontend/bridge/`, not started)
- **Build:** `frontend/scripts/build-bridge.mjs` (esbuild) bundles `bridge/index.ts` with `@modelcontextprotocol/sdk` (new devDependency) and the pure `$lib` modules into `frontend/static/agent/examance-mcp.mjs`, plus `SHA256SUMS`.
  - It stamps the version from root `/VERSION` (as `frontend/vite.config.ts:54` does) and runs inside `npm run build`.
  - The output is generated, never hand-edited.
  - Mark `argon2-browser` external or unreachable: `keyDerivation.ts` imports it lazily.
  - Check `static/_headers` and `docs/dev/build_and_csp.md`.
- **Config:** env vars `EXAMANCE_URL` and `EXAMANCE_TOKEN`, plus the flag `--allow-student-data`. Never log the token; logs go to stderr.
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
  - **`scores_suggest`:** writes `omrMeta = { source: 'agent', confidence, agentNote, original }` without `reviewedAt` through `PUT /exams/{id}/submissions/{sid}/scores` (idempotent per `(submission_id, exercise_id)`). It never overwrites reviewed or manual rows.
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

## Handoff
State at the hand-off (2026-11-29). The session ran out of quota; nothing below has been run against a live stack.

| Part | State |
|---|---|
| Design (this file) | done |
| Frontend pure-module refactor | **done**, commit `ef27c91`. svelte-check showed 0 errors and lint was clean; 75 related tests passed. |
| Backend | **partial**, committed as WIP. The files exist and `ruff check app` passes. The worker stopped while doing the admin features, registration and approval defaults. Not done: mypy, a review of `dependencies.py` and `routers/keys.py` (it must decide whether `agent` envelopes are kept out of the unlock list the browser uses; check that the fingerprint pin still includes them), the tests, and regenerating `docs/openapi.json`. |
| Agent suggestions | not started |
| Settings UI | not started |
| Bridge | not started |
| Docs (user guide de+en, security docs) | not started |

### Next steps, in order
1. **Finish and review the backend:**
   - Read the whole diff (`git show` of the WIP commit). It is security-critical: check that bearer tokens can reach only routes in the scope table, and that the admin, auth, keys and user routes are unreachable.
   - Finish the admin feature defaults (`routers/admin/users.py` approve/invite, `routers/admin/domains.py`, `services/registration.py`).
   - Run `cd backend && ruff check app && mypy app`.
   - Write tests in `backend/tests/`:
     - token parse, expiry and revoke;
     - a test that walks `app.routes` and asserts every scope-table entry is a real route and that none starts with a forbidden prefix;
     - an admin switch turned off blocks a live token;
     - a student scope is refused in hybrid mode;
     - a bridge major mismatch gets 409;
     - a token with the key part is rejected.
   - Regenerate `docs/openapi.json` with its generator. Never hand-edit it.
2. **Agent suggestions** in grading (see Browser above).
3. **Settings section and token dialog**, including the browser-built envelope and the pin update.
4. **The bridge.**
5. **Docs:**
   - user guides `docs/user/agents.md` and `docs/de/user/agents.md` (same `{#anchors}`), added to the sidebar in `docs/.vitepress/config.mts`;
   - update `user/settings.md` and `user/admin.md` in both languages;
   - `docs/data_flow_and_security.md`: the token path, the `agent` envelope, and the trust boundary (a machine holding `keySecret` can decrypt everything the scopes route to it; the scopes are enforced by the server, not by the key);
   - `docs/breach_response_checklist.md`: leaked token → revoke; mass revoke through the admin switch;
   - `docs/hosting.md`: the bridge is served by the frontend;
   - `backend/CLAUDE.md`: "agent tokens only via the scope table".
6. **Follow-up issues:** OAuth plus a remote MCP endpoint; a hybrid-mode browser relay (only if wanted).
7. **Before pushing,** run `make sonar-check`, `npx svelte-check --threshold error`, `npm run lint`, and `cd docs && npm run docs:build`.

The PR title (user-facing): "Let AI agents such as Claude Code work with your exercises and exams through a downloadable connector (MCP), with per-token permissions; access to student data only when an admin allows it and only with a local AI (#361)".
