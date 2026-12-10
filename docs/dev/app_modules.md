# App modules (issue #219)

Teachers switch off parts of the app they do not use; admins can hide the same parts per account or always-allowed domain. The goal is a simpler interface, not access control: only where a module loads the server or stores personal data does the server refuse new data, and only for an admin block.

## Catalogue

`backend/app/services/app_modules.py` `MODULE_PARENTS` is the one list (display order, parent before children):

| Module | Needs | Hides in the app | Server refuses when an admin blocked it |
|---|---|---|---|
| `courses` | | Courses menu and home block, course panel on the exam Students step, roster reminder | roster student and enrolment upserts |
| `gradebook` | courses | Grades tab, Rubrics menu, sheet-use home tasks | grade item and grade entry upserts |
| `participation` | courses | Participation tab, rooms card | participation note upserts |
| `grading` | | exam steps Manual, Results, Review (and the children's steps) | nothing |
| `scan_grading` | grading | exam steps Scan and Grade, `ungraded` home task, grading layout card, OMR pin list; new exams get `NEW_EXAM_PAPER` | a submission upload that carries a scan |
| `omr` | scan_grading | MC check tab and its links, MC detection on upload, OMR and donation cards | OMR training donations (and `training_donation` reads false) |
| `analytics` | grading | Analytics menu | nothing |
| `result_sharing` | | exam Review step (also needs `grading`), sheet-use Send tab | creating exam and sheet result shares |
| `objections` | result_sharing | Objections tab, objection window in the send options, review mail card, `objections` home task | a share with `review_until` |
| `exam_timer` | | Timer buttons and settings card | nothing |

A new module: add it to `MODULE_PARENTS`, to `ModuleName` in `frontend/src/lib/stores/capabilities.ts`, to `modules.names`/`modules.descriptions` in both catalogs, gate its UI, and list it here and in the teacher guide (`docs/user/settings.md#features`, `docs/de/user/settings.md`). Existing teachers are asked about it on their next sign-in because their answer for it is missing.

## State

- `teachers.module_choices` (JSON name → bool): the teacher's answers. A missing name was never asked and reads as on. `PUT /user/modules` merges through `normalise_choices`: on turns parents on, off turns every descendant off (so a question is never due for a child under a switched-off parent).
- `teachers.blocked_modules`, `allowed_email_domains.blocked_modules` (JSON list): the admin's blocks, edited with the other per-account switches (`AccountFeatures.blocked_modules`, `PATCH /admin/users/{id}/features`, domains, invite, approve). A domain's list is copied at registration. A block covers every descendant (`blocked_modules()`).
- `teachers.modules_snoozed_until`: "Remind me in 2 days" (`POST /user/modules/snooze`). Saving clears it.
- `GET /user/capabilities` sends `modules` (name, parent, blocked, choice, enabled) and `modules_question` (`question_due`: an unblocked module under an enabled parent was never answered, and no snooze runs).

## Frontend

- Read state only through `lib/modules/modules.ts`: `$moduleOn(name)` in markup, `moduleEnabled(name)` in `.ts`. Before the first answer everything reads as on.
- Pages: `modulesForPath()` lists what a route needs; the root layout renders `ModuleOffNotice` instead of the page when one is off. Exam steps: `EXAM_STEP_MODULES` feeds `visibleExamSteps`, `stepNumber`, `examNavItems`, `nextStep` and `continueStep` (pass `$moduleOn`); without branch A, Manual is an ordinary numbered step.
- Main menu: `components/layout/mainNav.ts` (navbar and drawer). Home tasks: `shownTasks()`.
- UI: `components/modules/ModuleToggles` (the tree), `ModulesCard` (Settings › Features, `#features`), `ModuleQuestionModal` (root layout, once a workspace is open and no storage move runs; closing counts as snooze), admin `components/admin/ModuleBlocks`.
- The teacher's own choice is never sent to or enforced by an endpoint; enforcement is `ensure_module`/`require_module` in `services/capabilities.py`, for admin blocks only. Reads and deletes stay ungated so existing data can be seen, exported and erased.

## Handoff (implementation phase)

Done: catalogue, migration `0090_app_modules`, `/user/modules` and `/user/modules/snooze`, admin blocks (accounts, domains, invite, approve, registration), server enforcement for admin blocks, the sign-in question, Settings › Features, the "switched off" page notice, gating in menus, exam steps, home, settings, course tabs, grade and review tabs, scan-time MC detection, send options and the new-exam default. Tests: `backend/tests/test_app_modules.py`, `frontend/tests/appModules.test.ts` (written, not run here).

Next: owner tests by hand, then code review.

Open findings and decisions taken without the owner:

- `result_sharing` is a root module, not a child of `grading`: filled criterion sheets are sent without exam grading. The exam's Review step needs both.
- The home task for former students (deletion reminder) hides with `courses`; with courses off nobody is reminded to delete old roster rows.
- The Layout step still offers the digital-grading checkbox and the scan presets when `scan_grading` is off.
- With `omr` off, an MC score that an earlier MC detection read stays locked in the score card; its link leads to the "switched off" notice.
- Not gated on the server: `PUT /grading-reviews` (answering existing objections) and the public objection submit (the window is decided when the share is created).
