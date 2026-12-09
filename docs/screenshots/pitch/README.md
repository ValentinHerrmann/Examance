# Pitch screenshots

Real captures of the current UI (German, dark theme to match the decks, 1600×1000 at 2×), each clipped to the element it shows, taken from the local demo instance in [`../../demo-instance/`](../../demo-instance/README.md) with **demo data only**: invented accounts at `gymnasium-example.de`, courses across two school years, synthetic scans with pseudonymous QR codes. Grading, MC detection and statistics are the app's own results on that data. Regenerate with `docs/demo-instance/setup.sh` (or `capture.mjs` / `capture-year.mjs` + `assets.py` for single files).

| File | Shows |
|---|---|
| `01-dashboard.jpg` | Exam list (`/exams`) |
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
| `32-grade-import.jpg`, `33-grade-scheme.jpg` | A pasted grade list with its preview; the course's grading scheme |
| `34-rubric-editor.jpg`, `35-presentation-plan.jpg`, `36-rubric-grading.jpg`, `37-presentation-results.jpg` | Criterion sheet "Referat"; Q11's presentations planned in groups with dates and topics; grading on the day (content for the group, talk per person); results |
| `38-participation-phone.jpg`, `39-participation-note.jpg`, `40-participation-list.jpg`, `41-seating-plan.jpg` | Participation on a phone; logging a note with one tap; suggested grades with three taken over; seating plan with group tables |
| `42-scan-merge.jpg`, `43-scan-tilt.jpg` | A scan without sticker joined to the student's scan; a tilted page beside its straightened preview |
| `44-exam-font-size.jpg`, `45-stamp-preview.jpg` | Exam printed in 12 pt; the "?" stamp previewed under the pointer before it lands |
| `mc-editor.jpg` | The structured MC editor from a narrower 1280 px window (`capture.mjs mc-editor`), for the info deck |
| `../story/*.jpg` | Story crops for the UI deck and posters (`capture-story.mjs` plus three `capture.mjs` element shots: proposal, objection reply, exam students; then `assets.py story`): whole 1280 × 800 windows at 2x cut to the slide slot so app text prints near its real size; the start page and the 10b gradebook (term filled as a development graph) live only here |
| `../story/snippet-*.png` | Subject building blocks in action (`capture-story.mjs snippets` at 4×, exact-PDF view, unsaved new exercise; `assets.py story` cuts the drawing and copies the chip): math, cs, phys, chem, bio, lang; used in both decks, the A3 posters and the promo posters |
| `../promo/*.jpg` | Whole 1280 × 800 windows (2x, max 2000 px wide) and the Pixel 7 note screen for the device frames of the promotional posters (`assets.py promo`, from the `capture-story.mjs` shots) |
| `examance-logo.png` | App logo (from `frontend/static/favicon.png`) |

Never use real pupil data or a production account.
