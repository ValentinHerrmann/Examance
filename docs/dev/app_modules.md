# App modules (issue #219)

Teachers switch off parts of the app they do not use; admins can hide the same parts per account or always-allowed domain. The goal is a simpler interface, not access control: only where a module loads the server or stores personal data does the server refuse new data, and only for an admin block.

## Catalogue

`backend/app/services/app_modules.py` `MODULE_NEEDS` is the one list (display order, needs before the modules that need them). A module may need several modules; the first need is its parent in the tree, a second one shows as "Also needs" under it.

| Module | Needs | Hides in the app | Server refuses when an admin blocked it |
|---|---|---|---|
| `courses` | | Courses menu and home block, course picker and panel on the exam Details and Students steps, roster reminder | roster student and enrolment upserts |
| `gradebook` | courses | Grades tab, plain open sets on course cards, plain-item home tasks | grade item and entry upserts, unless `criterion_sheets` or `participation` is allowed (the server cannot tell the items apart, they are sealed) |
| `participation` | courses | Participation tab, "collect from notes" on an oral item, the participation method in New grade | participation note upserts |
| `collected_grades` | gradebook | the collected method in New grade and the collected grade page (issue #443, [collected grades](collected_grades.md)) | nothing |
| `seating_plans` | courses | Seating plan tab, the seating view on the Participation tab and in a sheet use's plan, Settings › Rooms | nothing |
| `criterion_sheets` | | Rubrics menu (the library works without courses), Criterion sheets tab, the sheet method in New grade | nothing |
| `sheet_planning` | criterion_sheets, courses | dates and topics in a sheet use's plan, projector, schedule PDF, today/this-week home tasks | nothing |
| `team_signup` | sheet_planning | the student team sign-up link of a sheet use | creating or changing a sign-up link; an existing link stops taking teams, the teacher's app still takes waiting teams over and can close it |
| `grading` | | exam steps Manual and Results | nothing |
| `analytics` | grading | Analytics menu | nothing |
| `scans` | grading | exam step Scan, `ungraded` home task, OMR pin list, scan presets and the digital-grading switch on Layout, graded PDFs in exports; new exams get `NEW_EXAM_PAPER` | a submission upload that carries a scan |
| `omr` | scans | MC check tab and its links, MC detection on upload, OMR and donation cards | OMR training donations (and `training_donation` reads false) |
| `onscreen_grading` | scans | grade tabs By exercise and Whole exams, grading layout and pen settings; without it scans are graded with pen and the points typed on Manual (the Scan/Grade vs Manual fork goes away) | nothing |
| `result_sharing` | | exam Review step (also needs `scans`), sheet-use Send tab | creating exam and sheet result shares |
| `objections` | result_sharing, onscreen_grading | Objections tab, objection window in the send options, review mail card, `objections` home task | a new `review_until` on a share; a link already sent keeps its deadline |
| `exam_timer` | | Timer buttons and settings card | nothing |

Combinations that are not modules stay UI checks: a course's sheet uses need `courses` and `criterion_sheets`; the exam Review step needs `result_sharing` and `scans`; the grade step shows while `omr` or `onscreen_grading` is on.

A new module: add it to `MODULE_NEEDS`, to `ModuleName` in `frontend/src/lib/stores/capabilities.ts`, to `modules.names`/`modules.descriptions` in both catalogs, gate its UI, and list it here and in the teacher guide (`docs/user/settings.md#features`, `docs/de/user/settings.md`). Existing teachers are asked about it on their next sign-in because their answer for it is missing.

## State

- `teachers.module_choices` (JSON name → bool): the teacher's answers. A missing name was never asked and reads as on. `PUT /user/modules` merges through `normalise_choices`: on turns everything the module needs on (transitively), off turns everything that needs it off, and off wins in a contradictory request (so a question is never due for a module whose needs are off).
- `teachers.blocked_modules`, `allowed_email_domains.blocked_modules` (JSON list): the admin's blocks, edited with the other per-account switches (`AccountFeatures.blocked_modules`, `PATCH /admin/users/{id}/features`, domains, invite, approve). A domain's list is copied at registration. A block covers every module that needs the blocked one (`blocked_modules()`).
- `teachers.modules_snoozed_until`: "Remind me in 2 days" (`POST /user/modules/snooze`). Saving clears it.
- `GET /user/capabilities` sends `modules` (name, parent, needs, blocked, choice, enabled) and `modules_question` (`question_due`: an unblocked module whose needs are all enabled was never answered, and no snooze runs).

## Frontend

- Read state only through `lib/modules/modules.ts`: `$moduleOn(name)` in markup, `moduleEnabled(name)` in `.ts`. Before the first answer everything reads as on.
- Pages: `modulesForPath()` lists what a route needs; the root layout renders `ModuleOffNotice` instead of the page when one is off. Exam steps: `EXAM_STEP_MODULES` feeds `visibleExamSteps`, `stepNumber`, `examNavItems`, `nextStep` and `continueStep` (pass `$moduleOn`); without branch A, Manual is an ordinary numbered step.
- Main menu: `components/layout/mainNav.ts` (navbar and drawer). Home tasks: `shownTasks()`. Course tabs: `COURSE_TAB_MODULES`/`courseTabsShown()` (also picks where a course card opens, `courseStartHref`). Grade tabs: `GRADE_TAB_MODULES`.
- `moduleNeeds()` lists what a module needs (transitively), for `applyModuleSwitch` and the admin list's inherited blocks.
- UI: `components/modules/ModuleToggles` (the tree), `ModulesCard` (Settings › Features, `#features`), `ModuleQuestionModal` (root layout, once a workspace is open and no storage move runs; closing counts as snooze), admin `components/admin/ModuleBlocks`.
- The teacher's own choice is never sent to or enforced by an endpoint; enforcement is `ensure_module`/`require_module(*names)` (any of them allowed) in `services/capabilities.py`, for admin blocks only. Reads and deletes stay ungated so existing data can be seen, exported and erased.

## Handoff (implementation phase)

Done: catalogue, migration `0091_app_modules`, `/user/modules` and `/user/modules/snooze`, admin blocks (accounts, domains, invite, approve, registration), server enforcement for admin blocks, the sign-in question, Settings › Features, the "switched off" page notice, gating in menus, exam steps, home, settings, course tabs, grade and review tabs, scan-time MC detection, send options and the new-exam default. Finer split after the owner's review: modules with several needs; `scan_grading` became `scans` + `onscreen_grading` (pen grading, scanned afterwards); criterion sheets, sheet planning, team sign-up and seating plans are modules of their own; new course tabs Criterion sheets (`/courses/[id]/sheets`, sheet uses moved there from `grades/sheets`, which redirects) and Seating plan (`/courses/[id]/seating`); "Use in course…" in the rubric library. Tests: `backend/tests/test_app_modules.py`, `frontend/tests/appModules.test.ts`.

Next: owner tests by hand, then code review.

Open findings and decisions taken without the owner:

- `result_sharing` is a root module, not a child of `grading`: filled criterion sheets are sent without exam grading. The exam's Review step needs `scans` too (graded PDFs are built from scans).
- The home task for former students (deletion reminder) hides with `courses`; with courses off nobody is reminded to delete old roster rows.
- With `omr` off, an MC score that an earlier MC detection read stays locked in the score card; its link leads to the "switched off" notice.
- Independent of the module: `PUT /grading-reviews` (answering existing objections) and the public objection submit (the window is decided when the share is created; students keep the time they were promised). A link sent again after the block keeps its deadline (`keep_review` in `services/result_shares.py`) and its exercise list (`storeStudentShare`), which the student's form needs. So the Objections tab, the pages behind it (`/review/objections`, grading with `objections=1`) and the home task need no module while objections are open.
- With `criterion_sheets` or `participation` off, their columns stay in the gradebook (they count in the averages); opening one shows the "switched off" notice.
- Without the gradebook, the grading scale is chosen on the Criterion sheets tab or the Participation tab (same `SchemeDialog`).
- Old mails' bounce forwards (`/courses/{id}/grades?sheet=`) redirect to the Criterion sheets tab, which opens the use's Send tab; new forwards point there directly.
