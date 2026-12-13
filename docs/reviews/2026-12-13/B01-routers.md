# B01 — backend/app/routers/ (deep review)

## Coverage

Read completely, top to bottom (50 files, 9,346 lines):

| File | Lines | | File | Lines |
|---|---|---|---|---|
| routers/__init__.py | 0 | | exercise_scores.py | 171 |
| exercises/__init__.py | 12 | | auth/recovery.py | 175 |
| admin/__init__.py | 15 | | mfa.py | 182 |
| privacy.py | 28 | | exercises/resources.py | 192 |
| auth/__init__.py | 29 | | gradebook.py | 193 |
| layout_templates.py | 33 | | exercise_contributions.py | 196 |
| client_reports.py | 37 | | criterion_sheets.py | 215 |
| latex_assets.py | 42 | | logos.py | 222 |
| latex_packages.py | 53 | | layout_reports.py | 225 |
| texlive_tree.py | 57 | | result_shares.py | 260 |
| admin/features.py | 62 | | agent_tokens.py | 262 |
| rooms.py | 68 | | user.py | 265 |
| maintenance.py | 75 | | courses.py | 277 |
| trash.py | 81 | | integrations.py | 279 |
| keys.py | 104 | | webauthn.py | 326 |
| training.py | 111 | | exam_contributions.py | 337 |
| admin/domains.py | 112 | | exercises/sharing.py | 350 |
| admin/maintenance.py | 114 | | admin/users.py | 374 |
| participation.py | 114 | | exercises/library.py | 411 |
| sheet_shares.py | 117 | | exam_sharing.py | 415 |
| team_signups.py | 117 | | submissions.py | 531 |
| omr_template_pins.py | 125 | | exams.py | 583 |
| grading_reviews.py | 132 | | auth/session.py | 662 |
| auth/registration.py | 136 | | | |
| compile.py | 137 | | | |
| exam_statistics.py | 165 | | | |
| students.py | 167 | | | |

Also read for context (callee side of every ownership/gate claim): `app/dependencies.py` (325, full), `services/capabilities.py` (full), `services/app_modules.py` (head), `services/agent_scopes.py` (ROUTE_SCOPES + binding), `middleware/rate_limit.py`, `middleware/body_limit.py` (matchers), and the relevant functions of `services/{team_signups,result_shares,result_deliveries,compile_jobs,exercise_resource_store,logo,exercise_sharing,exam_sharing,exercise_contributions,webauthn,artemis,latex_assets,texlive_tree,latex_resources,courses,trash,sealed_rows,login_throttle}.py`, `docs/dev/app_modules.md` (enforcement table), `docs/dev/trash.md` (permanent deletes).

## Endpoint table (condensed)

Auth legend: **T** = `get_teaching_teacher` (router-level and/or `TeachingTeacher`; `CurrentTeacher` under a T router resolves to the same cached teacher), **A** = `AdminTeacher`, **P** = `PendingTeacher` (scope checked in handler), **Pub** = public, **Tok** = share/link lookup secret, **Ag** = agent-only (`AgentSession`), **S** = plain `CurrentTeacher` (any role, full session). Ownership: **E** = `get_exam_for_teacher` (exam id), **Sub** = submission via exam, **X** = `get_exercise_for_teacher`, **R** = `get_readable_exercise`, **C** = `sealed_rows.own_course`, **Q** = query filtered by `teacher_id`.

| Router | Endpoints | Auth | Ownership of every id | Gates | Rate limit |
|---|---|---|---|---|---|
| auth/session | login, factor/{password,totp,backup-code}, refresh, logout, change-password | Pub / P | account from token only; refresh claim CAS | maintenance in `advance_sign_in`/`_require_pending` | 10/min;50/h (factors, login), 30/min refresh, 5/h change-password; logout none |
| auth/recovery | forgot-password, reset/start, reset-password | Pub / P(reset_pending) | token-bound | require_not_frozen | 5/h, 10/h, 5/h |
| auth/registration | register, register/complete, account-deletion/{preview,confirm} | Pub (token) | token-bound | require_not_frozen on confirm | 20/h each |
| mfa | status, totp/enroll, totp/confirm, backup-codes/regenerate, DELETE totp | P (scope sets) | self | require_not_frozen | 10/h, 20/h, 10/h; status/DELETE none |
| webauthn | register/options+verify, login/options+verify, credentials list/delete | P / Pub | credential filtered by teacher_id | require_not_frozen | 20/h, 30/min, 10/min;50/h |
| keys | GET/PUT envelopes | P (read/write scope sets) | Q | require_not_frozen on PUT | none |
| user | capabilities, storage-mode, prefs, modules, purge, me/export, me/deletion-request | S / T | self | storage mode CAS + allowed modes | 5/h deletion only |
| agent_tokens | /user/agent-tokens CRUD; /agent/whoami, /agent/envelope | S (+require_agent_access, step-up) / Ag | Q | agent_access | 20/h create |
| admin/* | users, approve/reject, features, delete, reset-password, reset-factors, audit, allowed-domains, maintenance, layout-reports | A | n/a (admin scope) | — | none |
| exams | list, summaries, create, duplicate, get, exercises, PATCH, DELETE, pseudonyms, rekey | T | E; exercises via `find_own_exercise`; course via `find_own_course`; version/MC group ids resolved within exam | rekey: server_results | 60/h duplicate |
| exam_sharing | shared list/detail/logo/copy, sync-status, sharing, bulk, default, resync*, source | T | E / `shared_exam` (shared_with_clause) | exercise_sharing (sharing on, browse, copy, resync) | 60/h copy, resync |
| exam_contributions | proposable, merge-preview, submit, list, summary, detail, logo, resources, accept, reject, withdraw | T | E / `contrib.load_for` (owner or contributor) | exercise_sharing on submit/accept/previews | 60/h submit |
| exercises (library/sharing/resources) | CRUD, versions, variants, usage, groups, sharing, copy, duplicate, resync, contributions, resources | T | X / R / `get_own_group` / shared_with_clause | exercise_sharing | 60/h copy/dup/resync, 30/h contributions |
| exercise_contributions | list, summary, detail, resource, accept, reject, withdraw | T | `load_for` / `decide_without_merge` role check | exercise_sharing on accept | none |
| students | POST, DELETE, GET | T | E (+ hmac scoped to exam) | POST: server_results | none |
| submissions | list, POST, get, scan, score, annotations, grading, DELETE | T | E + Sub; body.id checked against exam; version_id checked | writes: server_results; scan upload: module `scans` | none |
| exercise_scores | GET, exam GET, PUT, DELETE | T | E + Sub; exercise ids ⊂ exam links | PUT: server_results | none |
| grading_reviews | exam GET, GET, PUT | T | E + Sub | PUT: server_results | none |
| exam_statistics | list, GET, PUT, PATCH, DELETE | T | E / Q | none (by design) | none |
| omr_template_pins | list, PUT, DELETE | T | E | none | none |
| result_shares | exam shares CRUD, content, review open/reply, reviews, deliveries; public open/review/withdraw | T / Tok | E; share via `_own(exam_id)`; owner-scoped queries | module result_sharing (+objections when review_until) on create | public 120/min, 30/min |
| sheet_shares | per course/scope shares + deliveries; roster student revoke | T | C; revoke_roster_student scoped by teacher's courses | module result_sharing on create | 30/min check |
| team_signups | link PUT/GET/DELETE, claims, codes, submission DELETE; public open/submit | T+student_signup / Tok | C; `_own_link(owner)` | student_signup (whole router), module team_signup on PUT; public: owner's switch | public 120/min, 30/min |
| courses | courses CRUD, roster students, enrolments | T | Q / C / own_student; upsert_sealed rejects foreign ids | details/roster writes: server_results; roster: module courses | none |
| gradebook | items, entries | T | Q / C / own_student / `_own_item` | server_results + module any(gradebook, criterion_sheets, participation) | none |
| participation | notes list/PUT/DELETE | T | Q / C / own_student | server_results + module participation | none |
| criterion_sheets | list, shared, CRUD, sharing, copy, resync | T | `own_sheet` / `shared_sheet` | exercise_sharing on share/browse/copy/resync | none |
| logos | account + exam logo info/file/PUT/DELETE | T | E / self | — | none |
| compile | jobs POST/GET | T + require_server_latex | resources via readable_clause; logo via own or shared exam; job keyed by teacher | server_latex | 10/min, 300/min; 3 per teacher, 20 total |
| integrations | artemis students/messages/files, mail/results | T + require_result_delivery | owner via `result_deliveries.require_own` | result_delivery; Artemis host allowlist | 60/h, 600/h, 20/h |
| training | status (Pub), omr-samples (T) | Pub / T | n/a (unlinked) | module omr, server flag | quota (Redis + DB backstop) |
| layout_reports | POST (T), admin inbox (A) | T / A | n/a | daily quota | quota |
| latex_assets, texlive_tree | index + files | S | manifest-only paths | — | 60–3000/min |
| layout_templates, latex_packages, rooms, trash | account settings / trash | T | self / Q (`group_items` by teacher) | trash restore: server_results for result rows | none |
| maintenance | GET (Pub), ready (S) | Pub / S | — | — | 600/min |
| privacy, client_reports | public facts / anonymous log line | Pub | — | — | 60/min, 20/min |

No IDOR found: every path/body/query id that addresses another row is either resolved through an owner-scoped dependency/query or verified with `own_*`/`require_own`/`_own` (traced on both sides). Details of the edge cases are in the findings below.

## Findings

1. **medium** — Security/privacy finding, tracked in a private security advisory (A15).

2. **medium** — Security/privacy finding, tracked in a private security advisory (A16).

3. **medium** — Security/privacy finding, tracked in a private security advisory (A06).

4. **medium** — Security/privacy finding, tracked in a private security advisory (A07).

5. **low-medium** — Security/privacy finding, tracked in a private security advisory (A15).

6. **low-medium** — Security/privacy finding, tracked in a private security advisory (A15).

7. **low** — Security/privacy finding, tracked in a private security advisory (A05).

8. **low** — Security/privacy finding, tracked in a private security advisory (A10).

9. **low · correctness · CONFIRMED** — `routers/exercise_scores.py:122-133` — A client-supplied `item.id` that already belongs to another score row (any teacher) and a concurrent first insert of the same `(submission_id, exercise_id)` both raise an unhandled `IntegrityError` → 500, which the offline queue retries. `grading_reviews._insert` (lines 53-80) already handles both (ignores a taken id, savepoint + re-read). Fix: reuse the same pattern (ignore taken ids, `begin_nested` + upsert on conflict). Same race exists in `students.py:72-80` (concurrent first POST of one pseudonym → 500).

10. **low · DoS/quota correctness · CONFIRMED** — `routers/training.py:62-81` and `routers/layout_reports.py:49-59` — The daily quota is reserved before the payload is decoded; a `decode_b64` failure (422) after the reservation is never released, so malformed batches burn the teacher's quota. Training releases only on the DB-backstop path. Fix: decode first, then reserve (or `release()` in a `try/except`).

11. **low** — Security/privacy finding, tracked in a private security advisory (A15).

12. **low · validation · CONFIRMED** — `routers/admin/users.py:355` — `limit: Query(le=100)` has no `ge=1`; `?limit=-1` reaches Postgres as `LIMIT -1` → 500 ("LIMIT must not be negative"). Fix: `Query(ge=1, le=100)` like the other admin lists.

13. **low · performance · CONFIRMED** — `routers/exercises/resources.py:61-72, 91-101` — Listing resources (metadata only) and every upload select whole `ExerciseResource` rows, and `content` is not deferred, so each call pulls every file of the exercise (up to `MAX_EXERCISE_RESOURCE_BYTES`) from the DB just to read names/sizes. Fix: select the metadata columns (or `defer(ExerciseResource.content)`) and sum `byte_size` in SQL.

14. **low · performance/memory · CONFIRMED** — `routers/submissions.py:186` — `include_scans=true` loads every scan of the exam sequentially into one JSON response (base64, +33 %). Off by default and documented, but nothing caps it; an exam with hundreds of scans can exhaust worker memory. Fix: cap the count with `include_scans` or drop the option (the client already has `/scan`).

15. **low · consistency (ERR_ codes) · CONFIRMED** — Errors without a `code` header or with a code that does not match the condition:
    - same condition, different codes: expired single-use step is `ERR_STEP_EXPIRED` in `auth/session.py:363` but `ERR_FACTOR_REQUIRED` in `webauthn.py:225` and `auth/recovery.py:153` (frontend `secondFactor.ts:59` only translates `ERR_STEP_EXPIRED`, so a passkey second factor shows a generic error);
    - `mfa.py:98` answers 409 with `ERR_BAD_REQUEST`; keys/mfa/webauthn answer 403 with `ERR_UNAUTHORIZED`;
    - no code at all: `dependencies.get_admin_teacher` (403), `get_exercise_for_teacher`/`get_readable_exercise`/`get_submission_for_teacher` (404), `exams.py:81,109,345,226`, `exercise_scores.py:98`, `submissions.py:330,271,451`, `students.py:113`, `omr_template_pins.py:46,56,123`, `exam_statistics.py:46,55`, `logos.py:70`, `exercises/resources.py:51,130,163`, `exercises/library.py:201`, `exercises/sharing.py:138,238`, `exercise_contributions.py:122`, `exam_contributions.py:254,267`, `layout_reports.py:110,193`, `admin/users.py:80`, `admin/domains.py:34`, `latex_assets.py:32`, `texlive_tree.py:52`, `auth/session.py:588` (refresh 401).
    Fix: give each a stable `ERR_*` (e.g. `ERR_EXERCISE_NOT_FOUND`, `ERR_SUBMISSION_NOT_FOUND`, `ERR_ADMIN_ROLE_REQUIRED`) via the existing error helper; unify the expired-step code.

16. **low · reuse (duplication) · CONFIRMED** —
    - `routers/sheet_shares.py:27-35` `get_sheet_owner` and `routers/team_signups.py:36-44` `get_signup_owner` are identical. Keeper: one exported dependency (e.g. `SheetOwner` in `sheet_shares.py` or `services/share_owner.py`), import it in team_signups.
    - `routers/omr_template_pins.py:23-60` and `routers/exam_statistics.py:21-59` duplicate `_decode_payload` (same MIN/MAX, 422/413 mapping, only the code differs). Keeper: one helper in `schemas/binary.py` or `services/sealed_rows.py` taking `max_bytes` and the error code.
    - `routers/sheet_shares.py:52-108` and `routers/result_shares.py:58-140,230-260` repeat list/revoke/revoke-student/deliveries list/check/close bodies with only the `ShareOwner` differing. Keeper: a small set of owner-generic handlers in `services/result_shares.py`/`result_deliveries.py` (the routers keep only the dependency).
    - `routers/webauthn.py:94-98,157-161`: duplicated `import json` inside the functions and identical challenge extraction; move the import to the top and extract `_options_response(handle, options_json)`.
    - `routers/agent_tokens.py:17` imports `account_latex_packages` from another router and `routers/admin/maintenance.py:10` imports `status_of` from `routers/maintenance.py`: shared logic living in routers; move both to `services/latex_packages.py` / `services/maintenance.py`.

17. **low** — Security/privacy finding, tracked in a private security advisory (A10).

18. **nit** — Security/privacy finding, tracked in a private security advisory (A15).

19. **nit · quality** —
    - `routers/compile.py:117-120`: inputs (all resource files) are loaded before `compile_jobs.start` checks the per-teacher/total caps, so a refused job still reads up to N resources from the DB; check capacity first.
    - `routers/team_signups.py:77-80`: `add_codes` has no cap on total codes per link (only per call, `MAX_HANDLES`).
    - `routers/mfa.py:130-148`: backup-code regeneration is not audited (enrolment and removal are).
    - `routers/rooms.py:23` types a helper parameter with the `DB` dependency alias; use `AsyncSession`.
    - `routers/exercises/library.py:239-242`: PATCH can set `latex_body` on a `code_withheld` row although create/new-version force `None` there.
    - `routers/grading_reviews.py:36-37`, `routers/exercise_scores.py:38-39`, `routers/result_shares.py:38-39`, `routers/submissions.py:97-98`: stray triple blank lines.
    - `routers/exercises/resources.py:1-3`: two-line module docstring (rule: one line).

## Clean

- **Ownership/IDOR**: every endpoint traced. Exams/submissions/scores/reviews/statistics/pins/logos go through `get_exam_for_teacher` (+ `get_submission_for_teacher`/`_live_submission`); exercise writes through `get_exercise_for_teacher`/`find_own_exercise`; exam links only to own exercises (`_resolve_linkable_exercise`); MC groups and versions resolved inside the exam; score exercise ids restricted to the exam's links; course/student/item/enrolment ids through `own_course`/`own_student`/`_own_item`/`upsert_sealed` (foreign ids 404); shares via `_own(exam_id)` and owner-scoped `ShareOwner.where`; `revoke_roster_student` scoped to the teacher's courses; deliveries via `require_own`; contributions via `load_for`/`decide_without_merge` role checks; trash via `group_items(teacher)`; compile resources via `readable_clause`, logo via own exam or `shared_with_clause`, job polling keyed by teacher; agent token revoke scoped by teacher.
- **Admin separation (#58)**: every teaching router depends on `get_teaching_teacher`; `/admin/*` uses `AdminTeacher` (cookie only, agents refused); admin endpoints return no teaching data (layout reports are the documented exception). `reset-factors` refuses other admins.
- **Admin switches**: `server_latex` enforced at the only compile site; `exercise_sharing` on every share/browse/copy/resync/propose/accept path (exercises, exams, criterion sheets, contributions), unsharing/pausing never gated; `result_delivery` on the whole integrations router; `student_signup` on teacher router and public lookup; `agent_access` on token creation, withdrawn with the switch; `server_results` on every result write.
- **App modules**: server enforcement matches the table in `docs/dev/app_modules.md` (courses, gradebook/criterion_sheets/participation any-of, participation, team_signup, scans on scan upload, omr on donations, result_sharing and objections on share creation).
- **Auth flow**: pending tokens single-use and consumed after the scope check; rejected factor reissues the step and commits throttle/audit before raising; passkey bound to the pending subject; refresh rotation is a CAS with family revocation committed before 401; unapproved accounts get no token; login/forgot/register answer uniformly; enrolment/envelope writes require `full`/`enroll`; factor removal goes through `may_remove_factor` and key-capable checks; passkey deletion removes its wrap.
- **Public endpoints**: all rate-limited (logout needs a valid refresh JWT before touching the DB); share/signup lookups compare SHA-256 with `compare_digest` and answer uniform 404; client reports strip non-printables and carry no identifiers; privacy/training status expose only config.
- **Response models**: no password hashes, secrets, TOTP secrets or other accounts' key envelopes are returned; agent wraps excluded from `/keys/envelopes`; shared exercise/exam responses use allowlists without `teacher_id`/`exam_id`; foreign `GET /exercises/{id}` nulls `teacher_id`/provenance; other teachers' e-mails appear only where documented (sharer e-mail, contribution counterpart, admin views).
- **Input limits**: body size per route via `middleware/body_limit.py` (256 KB default); ciphertext/IV lengths checked; Artemis host allowlist with redirects off; resource/logo uploads go through `check_upload`; layout templates, rooms, latex packages bounded in schemas.
- **Paths**: `latex_assets`/`texlive_tree` resolve only manifest-listed names (no traversal); resource downloads through hardened `resource_response`.
- **Maintenance**: teaching writes 503 via `get_teaching_teacher`; credential writes via `require_not_frozen`; agent-token revoke deliberately outside the teaching gate.
