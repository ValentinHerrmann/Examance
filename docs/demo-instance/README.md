# Demo instance

Scripts that rebuild a local Examance instance with **demo data only** and capture the screenshots used in the pitch decks and posters (`docs/pitches/`, `docs/posters/`, `docs/screenshots/pitch/`). The cloud sandboxes are ephemeral, so the instance is kept as code: every run produces the same accounts, exercises, exams, scans and grades (fixed seeds), and the screenshots can be refreshed whenever the UI changes.

## What it creates

| Account | Role | Purpose |
|---|---|---|
| `m.berger@gymnasium-example.de` | teacher, server mode | Main demo teacher: 11 exercises (one with variants *Gruppe A*/*Gruppe B*), 4 courses, 4 exams plus last year's deleted one, all results, an AI-agent token |
| `s.yilmaz@gymnasium-example.de` | teacher | Colleague who shares 3 exercises and receives a change proposal |
| `n.weber@gymnasium-example.de` | teacher, never signed in | First sign-in screens (second factor, storage choice) |
| `admin@gymnasium-example.de` | admin | User management |
| 4 more teachers, 2 pending registrations | | Populate the admin views with different feature switches (server results, server LaTeX, sharing, result delivery, AI agents) |

Passwords and roles are in `data/accounts.json` (demo values, local use only). TOTP secrets are enrolled on first sign-in and kept in `.state/totp.json`; `lib.mjs` computes the codes.

Courses (`seed-courses.mjs`, `data/students.json`): *10b* (26 students, rolled over from last year's *9b*, which is then archived), *10a* (27, two of them wrote the exam late), *9c* (24) and *Q11* (14), imported from generated Mebis CSV files and, for Q11, a pasted list. Three 10b students and one 10a student have a time extension, one 10b student large print, and one 9c student left the course after the exam ("Schulwechsel").

Exams (`data/exams.json`), each linked to its course and printed through the Print step: *10b* (Gruppe A) and *10a* (Gruppe B, weaker on that exercise) use the template "Examance, anonym" with one sticker per exam, are scanned and graded on screen, "Binärzahlen umrechnen" part by part (a, b), with the MC correction line printed; *9c* ("Anonym auf Papier") was graded on paper and pasted from a spreadsheet; *Q11* ("Examance, personalisiertes Heft", printed in 12 pt) is still being prepared. Last year's *9b* exam was graded on paper and deleted with its statistics kept, so it shows in the trash and in Analytics. Target percentages follow a normal distribution (`data/classes.json`), so every grade from 1 to 5 occurs and the variant comparison shows a real gap.

After grading, *10b* is shared with the students (slips, link only, objections allowed, sample solution included); two students object through their result links and the teacher answers one with half a point more (`seed-share.mjs`). On six *10a* booklets exercise 4 is cleared and marked by the AI connector instead (`seed-agent.mjs`: orange stamps, a point suggestion with its reason, one closing remark), waiting for the teacher to confirm.

Grades over the school year (`seed-grades.mjs`): every course gets a Bavarian grading scheme and its exams counted in; *10b* gets a pasted grade list and fifteen grades tapped one by one, *10a* a Mebis grading worksheet (`.state/mebis-bewertung-10a.csv`). Two criterion sheets sit in the library; *Q11* plans its presentations in groups of three with dates and topics, two groups graded, the third half-way. *9c* collects participation notes over eight lessons, sits at group tables in a seating plan and has three suggested grades taken over. The two late *10a* writers bring the problem scans: Lea Hoffmann's cover tilted by 3°, her second page (with a reprinted task glued on) in a later upload without sticker, Jonas Engel's booklet without sticker; both stay unmatched for the merge and assign screenshots. `seed-year.mjs` then dates *10b*'s term (Abfrage 29.9., Kurzarbeit 14.10., Praktische Arbeit 4.11., Schulaufgabe 18.11., Abfrage 2.12.) so the grade table reads as a development graph. Every name, ID and e-mail address is invented.

## Run

1. Start the dev stack: PostgreSQL with user/database `blindgrade` (`CREATEDB` right), Redis, `backend/.env` from `.env.example` (development accepts any loopback port; Vite proxies `/api` to the backend), `uvicorn app.main:app --port 8000` in `backend/`, and `npx vite dev --port 4173` in `frontend/`. The exams are compiled in the browser, whose engine reads TeX Live through the backend: run the backend with TeX Live in `/opt/texlive` (the backend image, or `backend/latex-texlive/install.sh`).
2. Python with `pymupdf pillow qrcode numpy` for the scan generator and the slip reader (`DEMO_PYTHON=/path/to/python`). `npm run bridge:build` once in `frontend/`, so `frontend/static/agent/examance-mcp.mjs` exists for `seed-agent.mjs`; the connector talks to the backend directly (`DEMO_BACKEND`, default `http://localhost:8000`).
3. `./setup.sh` (about an hour, mostly scan import and grading). `CHROMIUM_PATH` points Playwright at a browser if its own is not installed.

4. Optional, for the in-app example data (issue #120): `node export-example.mjs` writes `frontend/static/example-data/` (plain archive payload `example.json` plus `scans/*.pdf`) from m.berger's library, a few booklets of *10b* (including the annotated showcase) and the paper class *9c*. Only *10b* and *9c* need results, so `seed-results.mjs` may skip *10a* for this. Check it with `npm run latex:examples` in `frontend/` (needs TeX Live), then commit the output; the dashboard's "Add example data" imports it like a `.bgproj` archive.

`./setup.sh --keep` reuses the current database; each seeding step records its progress in `.state/progress.json` and skips what is done. `node capture.mjs grading results` retakes single screenshots; `python assets.py` (with the pymupdf environment) re-crops them.

`capture.mjs exam-new` only fills the new-exam dialog and never saves it. Run `capture.mjs` with one name per group: a failing step aborts the rest. Without TeX Live on the host, set `bg_latex_compilation` to `local` in the Playwright profiles so exams compile in the browser.

Each booklet's sticker carries `BG:<name>_<ID>:A:<code>`, so the scan import matches it to the course student by ID. The grading seed finds a booklet by that student's name in the scan list (`openBooklet()` in `lib.mjs` also takes the plan's fallback code): the grade page shows only the exam-keyed pseudonym. The annotated showcase is booklet F7A9BG. `mkscans.py` places the handwriting under each prompt as found in the compiled exam and reads the MC boxes from every page, so the exercise order of the exam does not matter. `seed-results.mjs` places the showcase stamps relative to the scanned page, at the prompt lines it reads from the compiled exam, so they follow layout changes; the agent's marks in `seed-agent.mjs` are page fractions too.

The demo exercises put `\BE` inside their solutions (checkmark per scored part). The student sheet counts those only with the `\LSG` fix from PR #84; without it the score boxes read "/ 0".

## Files

| File | Does |
|---|---|
| `reset.sh`, `accounts.py` | Recreate the database, migrate, create accounts and set admin-side flags |
| `seed-library.mjs` | Exercises, variant, sharing, copy and change proposal (through the UI) |
| `seed-courses.mjs`, `data/students.json` | Courses, Mebis import and pasted list, time extensions, large print, rollover |
| `seed-exams.mjs` | Exams linked to courses: layout template, students taken over, print files from the Print step (blank PDFs of 10a/10b) |
| `mkscans.py`, `data/answers.json`, `data/classes.json` | Synthetic scans and the grading plan per class; for 10a also the late writers' problem scans (`scan-10a-late-*.pdf`) |
| `mkpaper.py <out.tsv> <class>` | Spreadsheet for a paper-graded class (9c, and last year's 9b) |
| `seed-results.mjs` | Scan import, grading, showcase annotations, Excel paste |
| `seed-extras.mjs` | Last year's 9b exam deleted with kept statistics, 9b archived, the 9c leaver |
| `seed-share.mjs` | Result sharing with slips (`.state/result-links.json`), student objections, one reply |
| `seed-agent.mjs [probe]` | Agent token in Settings (`.state/agent-token`) and the scripted AI marking over the real connector |
| `seed-grades.mjs [scheme\|sheets\|grades\|participation\|scans\|font]` | Gradebooks, criterion sheets and presentations, participation and seating, late problem scans, exam font size |
| `seed-year.mjs` | 10b's first term rewritten through the app's repositories: dated columns, each student's grades following their Kurzarbeit with a personal trend; 9c's plan linked to the room "Informatikraum 204" |
| `seed-content.mjs` | A content-only agent token ("KI-Assistent für Aufgaben", no student data) writes the exercise "SQL-Abfragen mit JOIN" with variant B and the criterion sheet "Website-Projekt (Klasse 10)" over the real connector; the decks pair them with a short chat |
| `capture.mjs`, `capture-year.mjs`, `assets.py` | Dark-theme screenshots (`capture-year.mjs`: start page, gradebook, criterion sheets, participation on a Pixel 7, scan repair, font size, stamp preview) and crops (`node capture.mjs mc-editor` for the info deck's MC editor; `node capture.mjs guide-…` and `python assets.py guide` for the user-guide set in `docs/screenshots/guide/`) |
| `relatex.mjs "<name>[|<variant>]" …` | Pushes changed exercise LaTeX from `data/library.json` into an already seeded instance |
| `export-example.mjs` | Writes the in-app example data (`frontend/static/example-data/`) from the seeded instance |
| `showcase.mjs <raw> <hash>` | Swaps the MC showcase booklet (`showcase` in `data/classes.json`; `mkscans.py` prints both prefixes) into an already seeded instance |

Never point these scripts at a real server: `reset.sh` drops the local database.
