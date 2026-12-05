# Pitch screenshots

Real captures of the current UI (German, dark theme to match the decks, 1600×1000 at 2×), each clipped to the element it shows, taken from the local demo instance in [`../../demo-instance/`](../../demo-instance/README.md) with **demo data only**: invented accounts at `gymnasium-example.de`, courses across two school years, synthetic scans with pseudonymous QR codes. Grading, MC detection and statistics are the app's own results on that data. Regenerate with `docs/demo-instance/setup.sh` (or `capture.mjs` + `assets.py` for single files).

| File | Shows |
|---|---|
| `01-dashboard.jpg` | Exam overview |
| `02-library.jpg` | Exercise library, one exercise with variants Gruppe A/B |
| `03-exercise-editor.jpg`, `03b-mc-editor.jpg` | LaTeX editor with live preview; structured multiple-choice editor |
| `04-exam-builder.jpg`, `04b-exam-setup.jpg` | New-exam dialog (course first); exercise list of an exam |
| `04c-exam-layout.jpg`, `04d-exam-print.jpg`, `04e-exam-overview.jpg` | Layout step with templates; Print step; overview of an exam |
| `05-scan-import.jpg` | Scan import after reading 26 booklets |
| `06-grading.jpg` | Blind grading with stamps |
| `06b-grading-by-exercise.jpg`, `06c-grading-pass.jpg`, `06d-ai-review.jpg` | Grading start page; one exercise pass with the sample solution; an AI agent's marks and point suggestion waiting for confirmation |
| `07-mc-review.jpg` | MC detection review of one answer |
| `08-results.jpg`, `08b-paper-entry.jpg` | Grade overview; points of a paper-graded class pasted from Excel |
| `08c-share-results.jpg`, `08d-student-result.jpg`, `08g-student-objection.jpg` | Sharing graded exams; the student's result page; a student's objection |
| `08e-objections.jpg`, `08f-objection-reply.jpg` | Objections list; answering one on the booklet |
| `09-analytics.jpg`, `09b-variant-comparison.jpg` | Cross-exam analytics; Gruppe A vs. B comparison |
| `12-signin-second-factor.jpg`, `13-storage-choice.jpg` | Mandatory second factor and storage choice at first sign-in |
| `14-admin-accounts.jpg`, `15-admin-approvals.jpg`, `16-admin-domains.jpg` | Admin user management |
| `17-scanned-sheet.jpg`, `18-scanned-sheet-mc.jpg` | Synthetic scanned exam page (MC group with correction line, parts a/b); the showcase booklet's MC block (D withdrawn and chosen again) |
| `19-shared-library.jpg`, `20-share-confirm.jpg`, `21-proposal-review.jpg` | Exercise sharing: shared tab, mandatory confirmation, reviewing a colleague's proposal |
| `22-courses.jpg`, `23-course-roster.jpg`, `24-course-rollover.jpg` | Courses with archive; one course with students and exams; carrying a course into the next school year |
| `25-exam-students.jpg`, `26-examtimer.jpg` | Students of an exam (time extensions, large print); Examtimer export |
| `27-trash.jpg` | Trash with a deleted exam whose statistics are kept |
| `28-settings-agents.jpg`, `29-agent-access.jpg` | AI agents in the settings; creating an access token |
| `tour/t-*.jpg` | UI tour poster crops from a narrower 1280 px window (`capture.mjs tour-*`); `t-mc-review` is the showcase booklet (A crossed, D cancelled and re-crossed and flagged unsure: 0.5 of 2 points); `t-variant-diff` compares Gruppe A and B; `t-score-boxes` joins the booklet with its filled score boxes and the part rows of `06-grading` |
| `examance-logo.png` | App logo (from `frontend/static/favicon.png`) |

Never use real pupil data or a production account.
