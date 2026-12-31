# Examance (repo: BlindGrade)

> Start every response with "Vale". Tripwire: if it stops, this file stopped being read.

Examance = product name. "BlindGrade" = old name, still the repo name and some internal identifiers (DB user). Legacy, not bugs — don't "fix".

Privacy-first, zero-knowledge-encrypted anonymous exam grading. LaTeX exams, QR-decoded pseudonymous submissions, canvas-annotation grading, analytics. Client-side encryption at rest: Argon2id + HKDF-SHA-256 + AES-256-GCM (`docs/data_flow_and_security.md`).

Storage modes (`lib/stores/storagePolicy.ts`, `docs/dev/storage_modes.md`, #47): every session is a server-account session (`all-local` and the passphrase login are gone). Exams/exercises always live on the server; the mode only decides where grading results live: `all-server` or `hybrid` (results only in this browser, IndexedDB). Each exam's anonymised, sealed statistics record always lives on the server and outlives the results (#238). **The mode belongs to the account** (`teachers.storage_mode`, nullable, no default; first sign-in must choose in the non-dismissible settings modal) and comes with the account's capabilities (`GET /user/capabilities`, `backend/app/services/capabilities.py`): render mode/feature options from `stores/capabilities.ts`, never from hard-coded lists. Four per-account admin switches are enforced (#53, #65, #209): `server_results` (whether `all-server` is allowed), `server_latex`, `exercise_sharing` and `result_delivery` (e-mail and Artemis delivery); compile sites pick their engine through `effectiveLatexCompilation()`, never the raw preference. App modules (#219) a teacher switches off or an admin hides: gate their UI with `$moduleOn(name)` (`lib/modules/modules.ts`), never a hard-coded check; catalogue in `services/app_modules.py`. Accounts come from an admin invitation, the CLI/bootstrap, or self-registration: verify e-mail, set password, then admin approval unless the domain is always-allowed (`backend/app/services/registration.py`, `docs/account_creation_and_management.md`). Switching is a **fluent move** of the results (`services/resultsMover.ts`: idempotent per-exam upserts, verify, compare-and-set the mode, then keep/delete the old copy). `commitStorageMode(mode, token)` is armed only by `lib/db/workspace.ts`; after every unlock call `openWorkspace()` (owner binding + mode load; `needs-choice`/blocked states keep routes unmounted).

**Admins manage users and the server only** (#58): every teaching endpoint depends on `get_teaching_teacher` (`403 ERR_TEACHER_ROLE_REQUIRED`), `openWorkspace()` returns `admin` without touching the workspace, the root layout keeps admins on `isAdminPath()` routes, and `cli.py set-role` changes a role.

## Where things live

- `backend/` — FastAPI + SQLAlchemy + Alembic: `backend/CLAUDE.md`. `frontend/` — SvelteKit on **Svelte 5 (runes only)**: `frontend/CLAUDE.md`.
- Reuse maps (grep before writing anything shared): `docs/dev/reuse_map_frontend.md`, `docs/dev/reuse_map_backend.md`.
- `docs/dev/` deep-dives, read on demand: `omr` (MC detection), `latex` (exercise structure, resources, compile errors, engines), `latex_packages` (package levels, conflicts), `latex_performance` (compile speed, formats), `mc_model` (MC/exam data model), `ui_shell` (shell, navbar, lists, small features), `exercise_sharing`, `exam_sharing` (exam sharing, fork networks, #251), `session_key_wrap` (session keys per tab, server auth/data-key rules, Argon2, fast reopen: resume, idle lock vs sign-out, 7-day cap), `trash`, `statistics_snapshots` (personal vs anonymised data), `multi_sheet_exams` (page codes, duplex/booklet, extra paper; never drop a scanned page), `time_extensions`, `courses` (#374), `gradebook` (#375), `criterion_sheets` (#387), `collected_grades` (#443, Sammelnoten: parts, absence rules, Artemis/absence imports), `team_signup` (#434, students form teams through a class link), `participation` (#389), `result_sharing` (stickers, result links, delivery), `grading_review` (objections, republish), `grading_by_exercise` (exercise passes, crop), `agent_bridge` (#361, in progress: read its handoff), `helper_consolidation` (one keeper per small job), `i18n_terminology` (terms and wording for de/en texts), `training_donation`, `ci_and_audit`, `build_and_csp`, `demo` (#608, demo without a backend: a new endpoint needs an answer there), `storage_partitions` (scan storage, backups), `maintenance_mode`, `offline_queue` (sealed waiting writes), `app_modules` (#219: feature toggles, admin blocks). Operators: `docs/hosting.md`, `docs/deployment.md`, `docs/backup_and_restore.md`, `docs/domain_move.md`. Pitches/posters (`docs/pitches/`, `docs/posters/`) use screenshots from `docs/demo-instance/`.
- `docs/` is also the VitePress site (#174): add new pages to the sidebar in `docs/.vitepress/config.mts`. `docs/user/` is the teacher guide (no repo paths or build steps) with a German copy in `docs/de/user/` (German is default; same file names and `{#anchors}`, which the in-app help links). CI fails on dead internal links; build with `cd docs && npm run docs:build`. Hosting of the site: `docs/deployment.md`.
- LaTeX: the server compiles with a pinned TeX Live 2026 XeLaTeX (`backend/latex-texlive/`, each run in its own box, `services/tex_box.py`, format per template preamble in `services/texrunner.py`, #341). The browser engine (#346) is our own WASM XeTeX in `frontend/static/core/latex-engine/` (built by `frontend/scripts/latex-engine/build-engine.sh`) running in `lib/latex/compiler.worker.ts`; it reads the server's TeX Live via `GET /api/v1/texlive/*` and the single asset copy `backend/latex-assets/` via `GET /api/v1/latex-assets/*`, so both engines see identical files.

## Commands

| Command | What it does |
|---|---|
| `make dev-up` / `make dev-down` | docker compose: db + redis + backend |
| `make install` / `make install-frontend` | `uv pip install -e ".[dev]"` / `npm install` |
| `make migrate` / `make migrate-auto MSG="..."` | apply Alembic migrations / autogenerate one |
| `make lint` / `make lint-frontend` | `ruff check app && mypy app` / `npm run lint && npm run check` |
| `make test-backend` / `make test-frontend` / `make test` | pytest / vitest / both |
| `npm run test:e2e` | Playwright suite (not in `make`; CI runs only the layout and a11y specs) |
| `make sonar-check` | SonarCloud stand-in on lines changed against `origin/main`; run before every push (`docs/dev/ci_and_audit.md`) |
| `npm run build:demo` | the demo without a backend, as static files (`docs/dev/demo.md`) |
| `npm run bridge:build` | bundles the agent connector (#361) into gitignored `frontend/static/agent/`; needs `npm run bridge:keygen` once; `npm run build` runs it (`docs/dev/agent_bridge.md`) |

Prefer `make` over hand-rolled `cd backend && ...`. Deps: `uv` backend, `npm` frontend; no pip, poetry, yarn.

## Token discipline

- Never walk: `frontend/build/`, `frontend/node_modules/`, `frontend/static/core/latex-engine/` (gzipped WASM), `frontend/.svelte-kit/`, `docs/node_modules/`, `docs/.vitepress/{cache,dist}/`, `backend/blindgrade.db`, `latex-sample-project/`. Scope with `git ls-files` or explicit globs; never recurse from the root.
- Lockfiles (`frontend/package-lock.json`, `backend/uv.lock`) are grep-only.
- Files over ~600 lines (e.g. `routes/exam/[id]/+page.svelte`, `ScanCanvasViewer.svelte`): grep to the symbol, then Read with `offset`/`limit`.
- Narrow commands while iterating: `pytest tests/test_auth.py -q`, `npx vitest run <file>`, `npx svelte-check --threshold error` (plain `npm run check` buries real errors under CSS warnings).
- Chat replies use the caveman skill (`.claude/skills/caveman/`); persisted prose (code, comments, commits, docs, PRs, memory) and questions to the owner stay normal English.
- **Prefer cheaper models** for mechanical or well-defined work and hand it off aggressively (wide searches go to subagents that report conclusions, not file dumps); escalate only when reasoning complexity demands it.

## Workflow

- **Phases:** Plan → Implement → owner tests by hand → (fix findings) → code review → fix findings. Go straight on to the next phase; don't stop to ask for a compaction.
- **Phase end:** write a short handoff to the plan file (done, next, open findings with their decisions).
- **Grilling:** in plan mode, before ExitPlanMode, question every open choice (wording, placement, scope, edge cases) with AskUserQuestion; same before fixing findings from manual testing or code review. During implementation ask only when blocked on a decision that is the owner's and has no safe default; otherwise pick, note it in the handoff and go on.
- **Plan mode is strict:** never edit files there, don't even ask; just make the plan.
- **Branch names:** `<issue>-<2-3 kebab words>` (e.g. `374-course-rollover-fix`); without an issue just the words. A branch assigned by the harness (cloud sessions) wins.
- **NEVER USE WRITING GIT COMMANDS when running on a computer** (commit, push, branch, …). Only allowed in cloud mode.
- **Only basic verification, don't run unit tests**; a human tests. No non-terminating npm commands (dev servers, watch mode) unless asked.

## Deployment (rules only; full picture in `docs/deployment.md`)

- Two independent stacks, production and preview, on the same version. Root `/VERSION` (bare semver) is the single source of truth; `frontend/package.json` and `backend/pyproject.toml` versions are **not** part of the chain, don't "sync" them. A differing major version means frontend and backend are incompatible.
- Release workflow triggers on `published`, **not** `created` (`created` also fires on draft-save).
- **One shared preview stack.** The newest non-draft PR push wins for both frontend and backend, so testing PR A after PR B was pushed means testing B. Check the footer version (it carries the PR number) before debugging.
- Frontend is Cloudflare Pages (builds only `release` and `preview`); backend is Docker behind Caddy on one SSH host. Migrations run **forward only** on deploy; only the shared preview rewinds another PR's migrations, so every `downgrade()` must work.
- CSP: never hard-code a `sha256-` literal in `frontend/static/_headers` (a template filled at build), and never widen `script-src` to silence a CSP error (`docs/dev/build_and_csp.md`).

## How we build

- **Reuse, extend, merge: never implement from scratch what already exists.** Before writing a helper, component, dialog, endpoint or service:
  1. **Search**: the reuse maps (`docs/dev/reuse_map_frontend.md`, `docs/dev/reuse_map_backend.md`), `git grep` for the job's verbs and nouns, the nearest `lib/<feature>/` and `services/`.
  2. **Reuse** it as is when it does the job.
  3. **Extend** it with a prop, option or parameter when it nearly does; never copy it and edit the copy.
  4. **Merge** when two pieces are very similar (same job, small differences): fold them into one with an option, move every caller and delete the other, in the same PR or, outside the scope, as a filed issue.
  5. **Write new code** only when nothing comparable exists, and add it to the reuse map.
  A second implementation of the same job is a bug, not a pattern.
- **One flow per user task.** Replacing a flow deletes the old one in the same PR; old URLs only redirect.
- **Delete as you go.** Exports, i18n keys, endpoints and files that a change orphans leave in the same PR.
- **Small files.** No route or component grows past ~600 lines: move a whole flow into a component opened through an exported `open()` when you touch it.
- **Fixes before cleanups, refactors keep behaviour.** Security and data-loss fixes come first; a refactor leaves the OpenAPI document unchanged unless the endpoint is the point.
- **Every bug fix adds a regression test** at the lowest level that reproduces it.
- **Every change passes what CI checks**: ruff, mypy, `svelte-check`, eslint, the OpenAPI drift check, SonarCloud without new issues (`make sonar-check` before every push). Answer CodeQL with a fix or a dismissal reason, never an unread autofix. Generated files (`docs/openapi.json`, `static/example-data/`) are regenerated, never hand-edited.
- **One PR, one purpose.** Cleanup outside the scope becomes an issue; a refactor across many files gets a short plan in `docs/dev/` first.

## UI/UX skills

Taste, a11y, bans, voice, and icon library for this project live in `.ux-profile.md`.
Run `setup-ui-ux-skills` again only to change those defaults.
Before UI or microcopy work, read `.ux-profile.md`, then the matching domain skill (page-patterns, viewports, forms, surfaces, loaders, empty-states, copy, motion).
Before creating a new page, read `page-patterns` and name the pattern. Do not write page markup until the pattern is named.
Layouts must pass `viewports` at 375px and 1280px.
Before finishing UI, run `ux-audit`.

## Standing instructions

- **Security/privacy first**: client-side encryption at rest, GDPR-regulated data. Call out any change touching auth, crypto or retention, and read `docs/data_flow_and_security.md` and `docs/breach_response_checklist.md` first.
- **No secrets in commits**: never commit `backend/.env` or real secret values.
- **Results follow the account's mode**: route students/submissions/scores through their repositories (`resultsAreLocal()` = hybrid); never write results to the other side directly outside `resultsMover.ts`.
- **PR titles are user-facing**: they become the release notes teachers see after an update (#94). Write what changes for users in plain language ("Export exams and exercise libraries as ZIP including graded PDFs, statistical summary, LaTeX code, etc.", not "Add ZIP export service"); no jargon or file names; a trailing "(#123)" is fine; long is fine if it says what the user gets.
- **Comments and docstrings: one line each** (multi-line only for lists, tables, code). Say why, not what; keep invariants and "never" rules. Longer explanations go to `docs/dev/`.
- Keep in-app help and documentation up to date. If future sessions need to know something, add it to the closest `CLAUDE.md` or `docs/dev/` file without cluttering: `CLAUDE.md` holds only rules needed on most tasks, feature detail goes to `docs/dev/`.
