# Deep review brief (shared by all slice reviewers)

Repo: /home/user/Examance — Examance, privacy-first zero-knowledge-encrypted anonymous exam grading (SvelteKit/Svelte 5 runes frontend, FastAPI/SQLAlchemy backend). GDPR-regulated student data.

## Rules
- READ-ONLY on the repo: never edit repo files, never run tests, dev servers, npm, make, git writes.
- Never walk: frontend/build, frontend/node_modules, frontend/static/core/latex-engine, frontend/.svelte-kit, docs/node_modules, backend/blindgrade.db, latex-sample-project. Lockfiles grep-only.
- First read: /home/user/Examance/CLAUDE.md plus frontend/CLAUDE.md or backend/CLAUDE.md (whichever applies), and the reuse map (docs/dev/reuse_map_frontend.md or reuse_map_backend.md). Read the docs/dev/*.md deep-dive(s) relevant to your slice when you need the intended design.
- **This is a DEEP review. Read EVERY non-test source file in your slice completely**, top to bottom (files > ~500 lines: read in chunks with offset/limit until the end). Do not sample, do not stop at grep hits. Tests (*.test.ts, tests/) are out of scope except to check whether a suspected bug is covered.
- For reuse checks, grep the WHOLE repo (git grep) for the verbs/nouns of each helper/component you meet, to find duplicates outside your slice.
- Verify every finding by reading the code on both sides (caller + callee). Mark confidence: CONFIRMED (traced) or PLAUSIBLE (needs runtime check). No speculation without saying so.

## What to look for (all of it, per file)
1. **Correctness bugs**: logic errors, off-by-one, wrong units/rounding, race conditions (async state updates after unmount/navigation, concurrent saves, stale closures), missing await, unhandled rejections, error paths that leave inconsistent state, data loss (overwrites, lost updates, deletes without confirm, migration/mover gaps), edge cases (empty lists, zero max points, missing optional fields, very large inputs), Svelte 5 rune pitfalls ($effect loops, $derived with side effects, state captured non-reactively, missing cleanup of listeners/timers/object URLs/workers).
2. **Security**: authz/IDOR, injection (XSS via {@html}/innerHTML/SVG, SQL, LaTeX, path traversal), token handling, key material lifetime, CSRF, open redirects, missing input limits/validation, DoS (unbounded loops/memory on user input), trust of client-sent data.
3. **Privacy**: personal data (student names, IDs, scores, scans, comments) sent to the server or third parties unencrypted where docs say it should not be; hybrid-mode results leaving the browser outside services/resultsMover.ts; PII in logs/console/errors; retention/deletion gaps; re-identification risks.
4. **Project-rule violations** (from CLAUDE.md): legacy Svelte syntax, hard-coded mode/feature lists instead of stores/capabilities.ts, module UI not gated by $moduleOn, raw LaTeX preference instead of effectiveLatexCompilation(), results bypassing repositories, hard-coded UI strings instead of i18n, files > ~600 lines, multi-line comments where one line should do, orphaned exports/i18n keys/endpoints.
5. **Reuse/duplication**: second implementations of an existing helper/component/service (name the keeper), near-duplicate code within the slice, logic that belongs in a shared module.
6. **Quality**: dead code, `any`, swallowed errors, overly complex functions (suggest concrete split), inconsistent naming, misleading comments, performance problems (N+1, O(n²) on big lists, repeated heavy work in reactive code, blocking I/O in async).

## Already known — do NOT re-report (only add if you find a NEW instance with real impact)
owner_may_share subquery duplication; HTTPException code-header wrappers / api_error; tokens.aware re-implementations; sha256 helper scatter; _by_lookup duplication; alembic 0008 no-op downgrade; err-instanceof-Error message extraction (~90 sites); Math.round(x*100)/100 + decimal-comma printers; exam total/max/grade computation duplication (GradingSession/ScoreGrid/scoreBoxes/examResults); variantPoints duplication; pdfBytesToUrl bypasses; defaultRetentionUntil bypasses; progress bar duplication; clipboard copy duplication; toLocaleDateString in gradebook; console.log in omrTemplatePrep.ts; general `any` counts; list of files > 600 lines.

## Output
1. Write the FULL report to the file path given in your task (Markdown). Structure:
   - `## Coverage`: every file you read fully (path + line count). If you could not finish a file, say so.
   - `## Findings`: numbered, ranked by severity (critical/high/medium/low/nit). Each: **severity · category · confidence** — `path:line` — defect in one sentence — concrete failure scenario — suggested fix (name keeper for reuse issues).
   - `## Clean`: what you checked and found clean.
2. Your final reply to the orchestrator: ≤ 300 words — the count of files read / lines covered, and the top findings (severity, path:line, one line each). The file holds the details.
