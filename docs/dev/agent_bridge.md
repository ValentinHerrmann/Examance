# Plan: MCP for agents (issue #361)

## Context
Teachers want AI agents (Claude Code, local LLM clients) to work with their Examance account: write exercises and exams, compile LaTeX, and, only with a local/self-hosted LLM, read results and suggest scores. Data is zero-knowledge encrypted: the server can read exams/exercises/LaTeX (plaintext) but never student PII, scores, scans or statistics. Today, auth is cookie-only with multi-factor sign-in; there are no API tokens and no non-browser client.

**Decisions (from the owner):**
- **Bridge:** local only. A stdio MCP server ("bridge") runs on the teacher's machine. It calls the existing REST API with an agent token and decrypts student data locally. There is no MCP endpoint on the server.
- **Distribution:** the instance serves a single bundled `.mjs` for download. Outdated bridges are reported in Settings and by the bridge itself.
- **Auth:** personal agent tokens now; OAuth (for a future remote endpoint) goes into a follow-up issue.
- **Admin switches, both default off:** `allow_agent_access` and `allow_agent_student_data`. They also exist on allowed domains.
- **Token scopes:** fine-grained, all off by default.
  - Non-personal: `exercises:read`, `exercises:write`, `exams:read`, `exams:write`, `library:shared` (needs `exercise_sharing`), `compile:server` (needs `server_latex`).
  - Student data, each needing `allow_agent_student_data` and `all-server` mode: `results:read` (scores, totals, grades, statistics), `students:read` (names), `scans:read` (scans + annotations), `scores:write`.
  - Student scopes need a "local/self-hosted LLM only" acknowledgement. `scores:write` carries a loud legal warning (EU AI Act high-risk for learning-outcome evaluation; GDPR Art. 22).
- **Hybrid mode:** student scopes are greyed out with the reason. Bridge tools answer "results are stored only in your browser".
- **Key transport:** the token string is `exa_<id>.<serverSecret>[.<keySecret>]`. The server sees only `exa_<id>.<serverSecret>`. `keySecret` unwraps a new `agent` key envelope that the browser creates.
- **Compile order:** WASM engine in Node, then local `xelatex`, then the server (needs `compile:server`).
- **Agent scores** are suggestions, handled like semi-automatic MC readings:
  - They count, and show as open items in the verify step.
  - Result links, e-mail/Artemis delivery and grade export are blocked while any agent suggestion is unconfirmed.
- **Token lifetime:** 1, 7, 30 or 90 days (default 30). Creating a token needs re-entry of a factor. Revoking is immediate.
- **UI:** a new Settings section "Agents (MCP)" in the Account group.

**Security callout:** this PR touches auth, crypto (new envelope kind) and retention. Read `docs/data_flow_and_security.md` and `docs/breach_response_checklist.md` first and update both.

## Step 0: design doc first (refactor spans many files)
`docs/dev/agent_bridge.md` covers:
- the threat model, the token format, the scope table and default-deny rules;
- the envelope lifecycle and the outdated-bridge protocol;
- the hybrid limitation, the compile chain, and the agent-suggestion model.

Link it from the root `CLAUDE.md` deep-dive list and from `docs/.vitepress/config.mts`.

## Backend (`backend/app`)
1. **Model + migration `0079_agent_tokens`:**
   - **`agent_tokens` table** with columns:
     - `id` (uuid, the public `<id>`), `teacher_id`, `name`
     - `secret_hash` (SHA-256 via `services/tokens.hash_token`; high entropy, so no Argon2)
     - `scopes` (JSON list), `has_key_envelope`
     - `created_at`, `expires_at`, `revoked_at`
     - `last_used_at`, `last_bridge_version`
   - **Columns** `allow_agent_access` and `allow_agent_student_data` (bool, `server_default=false`) on `teachers` and `allowed_email_domains`, following `0054_result_delivery.py`.
   - **`key_envelope_kind` enum** gains `agent`. `credential_id` = the token id, so the existing `uq_key_envelope_factor` holds.
   - **`audit_log` actions:** `AGENT_TOKEN_CREATED` and `AGENT_TOKEN_REVOKED`. A migration is needed only if the action is constrained.
2. **`services/capabilities.py`:** add `agent_access` and `agent_student_data` to `ACCOUNT_FEATURES`. Admins are always false. Add the gates `require_agent_access` and `agent_scope_allowed(teacher, scope)`, which also checks `exercise_sharing`, `server_latex` and the storage mode for student scopes. This stays the single decision point.
3. **`services/agent_tokens.py`:**
   - parse the token, look it up by id, compare hashes in constant time;
   - check expiry and revocation;
   - re-check the capabilities on every request, so a switch turned off blocks the token at once;
   - update `last_used_at` (throttled through `ephemeral_store`) and the bridge version;
   - apply a per-token rate limit through `ephemeral_store`.
4. **Auth path (`dependencies.py`):**
   - `_decode_session` stays cookie-only.
   - `get_current_teacher` / `get_teaching_teacher` additionally accept `Authorization: Bearer exa_…` only when the matched route and method appear in a central **scope table** (`services/agent_scopes.py`: `(method, route path) -> scope`). Every other route rejects agent tokens with `403 ERR_AGENT_SCOPE`, so access is default-deny.
   - The token goes on `request.state.agent_token` for audit.
   - Auth, keys, user settings, agent-token management, trash purge, account deletion and all `/admin/*` routes are never in the table.
5. **Router `routers/agent_tokens.py`**, registered in `main.py` under `/api/v1`:
   - `GET/POST /user/agent-tokens` and `DELETE /user/agent-tokens/{id}`.
   - These use the cookie session only, with `TeachingTeacher` + `require_agent_access`.
   - POST requires a fresh factor confirmation: reuse the existing re-auth used for sensitive actions (find it in `routers/auth/`; if none exists, add a short-lived `step_up` claim via the factor endpoints).
   - POST optionally takes the client-built `agent` envelope (ciphertext + AAD fields) and stores it in the same transaction. Revoking deletes the envelope.
   - `GET /agent/envelope` (agent token only, requires any student scope) returns that token's envelope.
   - `GET /agent/whoami` returns scopes, mode, `/VERSION` and the minimum bridge version.
6. **Outdated bridge:**
   - The bridge sends `X-Examance-Bridge: <semver>`; the server stores it per token.
   - Another major version gets `409 ERR_BRIDGE_INCOMPATIBLE`.
   - The token list returns `bridge_outdated`.
7. **Agent suggestions and release blocking:** scores are ciphertext, so the server cannot see `source: 'agent'`. Release is blocked client-side in the share/delivery/export flows. Server-side enforcement is impossible by design, which the design doc states.
8. **Admin:**
   - `routers/admin/features.py` and the `schemas/admin.py` `AccountFeatures*` schemas pick up the two new keys.
   - Turning `agent_access` off also revokes the account's tokens and deletes their agent envelopes.
9. **Regenerate** `docs/openapi.json` and the frontend API types.

## Frontend, browser (`frontend/src`)
1. **Pure modules (the reuse refactor that keeps behaviour):**
   - `lib/crypto/aesGcm.ts`: remove the `sessionStore` import and inject the fallback key from `dbEncryption.ts`.
   - `lib/crypto/recordCodec.ts` (new): the field lists, AAD builders and encrypt/decrypt for SCORE, STUDENT, SUBMISSION/annotation and statistics, moved out of `lib/db/dbEncryption.ts`, which then uses it. There is one codec, never a copy.
   - Document builders: split the pure string parts of `latex/exercisePreview.ts` (`buildExerciseDocument`) and `exam/examPreview.ts` (`buildExamLatex`, `prepareExamSources`) into modules with no store, i18n or repository imports. Packages, resources and the logo become injected inputs. The browser callers keep their behaviour.
   - Engine host: split `latex/compiler.worker.ts` into a host-neutral core (load wasm, a `TreeSource`, format handling, run) and the browser worker shell. `engine/engine.ts`, `format.ts`, `pdfStep.ts` and `tree.ts` are already almost pure.
2. **Agent suggestions** (`lib/db/schema.ts` `OmrScoreMeta`, `grading/mcVerification.ts`, `mcScore.ts`, `mcBulkReview.ts`):
   - Widen `source` to `'omr' | 'manual' | 'agent'` and add an optional `agentNote` (the model's rationale).
   - `isMcReviewed` becomes `isScoreReviewed`; rename it at every caller and delete the old name.
   - Verify queues (`/exam/[id]/verify`) list agent suggestions for free-text exercises too, through the existing card/bulk components extended with a prop, not new ones.
   - `summarizeMcCheck` counts them.
   - Grading view: highlight and badge them.
   - Release block: one helper, `hasUnconfirmedAgentScores(examId)`, used by result-link creation, delivery and grade export, which are disabled with the reason.
3. **`stores/capabilities.ts`:** add `FeatureName` entries and the `admin.features.*` labels. `FeatureMatrix`/`FeatureSwitches` render them automatically.
4. **Settings section "Agents (MCP)":**
   - Add it to `lib/settings/sections.ts` and to `navItems` in `routes/settings/+page.svelte`. It is greyed out with the reason when `agent_access` is off.
   - Components in `lib/components/settings/`:
     - `AgentAccessCard.svelte`: bridge download, a copy-ready client config snippet (Claude Code / Claude Desktop / generic stdio), and the token list with scopes, expiry, last used, bridge version, an outdated badge and revoke.
     - `AgentTokenDialog.svelte`, opened via an exported `open()`:
       - name, lifetime and `OptionTile type="checkbox"` scope tiles;
       - unavailable scopes are greyed out with the reason;
       - student scopes need an acknowledgement checkbox;
       - `scores:write` shows a red legal warning and needs a second confirmation;
       - factor re-entry;
       - shows the token once, with copy.
   - The student-scope envelope is built in the browser: generate a 32-byte `keySecret`, derive the KEK with HKDF-SHA-256 (high entropy, no Argon2), and wrap the DEK with `lib/crypto/keyEnvelope.ts` (extended with the `agent` kind). Then update the fingerprint pin as an own change, through `keyEnvelopeService`.
5. **i18n:** a new `agents` namespace in `de` (source) and `en`, registered in both index files, plus `admin.features.*` and the release-block reasons.
6. **In-app help** links to the new user-guide sections.

## Bridge (`frontend/bridge/`, bundled into `static/agent/examance-mcp.mjs`)
1. **Build:**
   - `frontend/scripts/build-bridge.mjs` (esbuild) bundles `bridge/index.ts` with `@modelcontextprotocol/sdk` (new devDependency) and the pure `$lib` modules above. It stamps the version from `/VERSION` and runs inside `npm run build`.
   - It writes a `SHA256SUMS` next to the bundle. The output is generated, never hand-edited.
   - Check the CSP `_headers` and the Pages build.
2. **Config:**
   - Environment variables: `EXAMANCE_URL` and `EXAMANCE_TOKEN`.
   - The flag `--allow-student-data` defaults to off. Student tools stay unregistered without it, which adds a local opt-in on top of the token scopes.
   - The secret is never logged; logs go to stderr only.
3. **Startup:**
   - Call `GET /agent/whoami` and register only the tools its scopes allow.
   - On another major version, exit with a clear message.
   - When outdated, warn on stderr and in the MCP server `instructions`, and prefix tool results with a notice linking to the Settings download.
4. **Tools (each gated by scope):**

   | Area | Tools |
   |---|---|
   | Exercises | `list`, `get`, `create`, `update`, `delete` (delete goes through the trash) |
   | Exams | `list`, `get`, `create`, `update`, assign/reorder exercises |
   | Shared library | `search`, `copy` |
   | Compile | exercise or exam; returns errors and log excerpts (via `latex/compileError.ts`, `errorHelp.ts`), PDF path on request |
   | `results_*` | scores, totals, grades, statistics |
   | `students_*` | names, pseudonym map |
   | `scans_*` | page images, annotations |
   | `scores_suggest` | writes through the score PUT with `omrMeta.source = 'agent'` and `agentNote`; never overwrites a reviewed or manual row (same rule as `scan/ingest.ts:614`) |

   MCP resources expose the exercise-writing guide from `latex/llmContext.ts`, which is reused, not duplicated.
5. **Crypto in the bridge:**
   - Fetch the envelope, then `HKDF(keySecret)` gives the KEK, which unwraps the DEK.
   - The session key and `K_exam` come from the existing `keyDerivation.ts` / `pseudonymKey.ts`.
   - Records are decrypted through `recordCodec.ts`. Keys live in process memory only.
   - In hybrid mode the student tools return the "browser only" reason.
6. **Compile chain:**
   - **(a) WASM, the default.** A Node host for the engine core:
     - fetches the engine `.gz` from `/core/latex-engine/` and verifies its `SHA256SUMS`;
     - `TreeSource` reads `/texlive/*` and `/latex-assets/*` with the token (add both routes to the scope table under any compile scope);
     - caches to `~/.cache/examance-mcp/<version>/`.
   - **(b) Local `xelatex`** if (a) fails: write the document plus assets to a temp dir and set `TEXINPUTS`. Results are flagged "may differ from the server".
   - **(c) The server** via `/compile/latex/jobs` if both fail and `compile:server` is granted.

## Docs
- **User guide:**
  - New pages `docs/user/agents.md` and `docs/de/user/agents.md`, with the same anchors. They cover setup with Claude Code, local LLM clients, scopes, warnings, the hybrid limitation, updating the bridge, and revoking.
  - Update `user/settings.md` and `user/admin.md` (both languages).
  - Add the pages to the sidebar in `config.mts`.
- **`docs/data_flow_and_security.md`:** agent tokens, the `agent` envelope, the trust boundary (a local machine holding the DEK can decrypt everything), and the default-deny scope table.
- **`docs/breach_response_checklist.md`:** leaked token → revoke; admin switch off → mass revoke.
- **`docs/hosting.md`:** the bridge is served by the frontend.
- **Agent notes:** `backend/CLAUDE.md` gets the rule "agent tokens only via the scope table; never add auth/keys/admin routes". `frontend/CLAUDE.md` gets the rules "recordCodec is the only codec" and "builders stay pure".
- **Follow-up issues:** OAuth plus a remote MCP endpoint for hosted clients; the hybrid-mode browser relay (only if wanted).

## Critical files
- `backend/app/dependencies.py`, `services/capabilities.py`, new `services/agent_tokens.py`, `services/agent_scopes.py`, `routers/agent_tokens.py`, `models/key_envelope.py`, `models/teacher.py`, `routers/admin/features.py`, `alembic/versions/0079_*`
- `frontend/src/lib/crypto/{aesGcm,keyEnvelope}.ts`, new `recordCodec.ts`, `lib/db/dbEncryption.ts`, `lib/db/schema.ts`, `lib/grading/{mcVerification,mcScore,mcBulkReview}.ts`, `lib/latex/{exercisePreview,compiler.worker}.ts`, `lib/exam/examPreview.ts`, `stores/capabilities.ts`, `routes/settings/+page.svelte`, new `frontend/bridge/`

## Verification (basic only; a human does the extensive testing)
- **Backend:** `make lint` and new focused tests:
  - token parse/expiry/revoke;
  - default deny, including a test that walks `app.routes` and fails if a `/auth`, `/admin`, `/keys` or `/user` route appears in the scope table;
  - an admin switch turned off blocks a live token;
  - student scope refused in hybrid mode;
  - a different major bridge version gets 409.
- **Frontend:** `npx svelte-check --threshold error`, `npm run lint`, the locale key-parity test, and a regression test showing `recordCodec` round-trips match the old `dbEncryption` output byte for byte.
- **Bridge:** build it, then run `node static/agent/examance-mcp.mjs` against the dev stack (`make dev-up`) with a token. Connect Claude Code (`claude mcp add`), list tools, create an exercise and compile it via WASM. Then rename the engine path to force the xelatex fallback and the server fallback.
- **OpenAPI and CI:** regenerate `docs/openapi.json`, run `make sonar-check` before pushing, and run `cd docs && npm run docs:build` (catches dead links).
- **PR title (user-facing):** "Let AI agents such as Claude Code work with your exercises and exams through a downloadable connector (MCP), with per-token permissions; access to student data only when an admin allows it and only with a local AI (#361)".
