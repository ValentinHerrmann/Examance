#!/usr/bin/env bash
# Rebuild the Examance demo instance from scratch and capture the pitch screenshots.
# Prerequisites: local PostgreSQL (user/db "blindgrade"), Redis, backend venv (make install),
# frontend deps (make install-frontend), backend on :8000 with TeX Live in /opt/texlive (the browser engine reads it through the API), Vite on :4173.
# See README.md. Destroys all data in the local "blindgrade" database.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${DEMO_PYTHON:-python3}"   # needs pymupdf, pillow, qrcode, numpy
cd "$HERE"

[[ "${1:-}" == "--keep" ]] || ./reset.sh
mkdir -p .state/fonts
for f in caveat/Caveat%5Bwght%5D.ttf kalam/Kalam-Regular.ttf patrickhand/PatrickHand-Regular.ttf indieflower/IndieFlower-Regular.ttf; do
  out=".state/fonts/$(basename "$f" | sed 's/%5B.*/.ttf/')"
  [[ -f "$out" ]] || curl --proto '=https' --tlsv1.2 -fsSL -o "$out" "https://raw.githubusercontent.com/google/fonts/main/ofl/$f"
done

node seed-library.mjs          # colleague shares 3 exercises; demo teacher builds 11 + a variant, copies one, proposes a change
node seed-courses.mjs          # courses 10b (rolled over from 9b), 10a, 9c, Q11 from Mebis files and a pasted list; time extensions, large print
node seed-exams.mjs            # 4 exams linked to the courses: layout templates, students taken over, print files from the Print step
for k in 10b 10a; do "$PY" -I mkscans.py ".state/exam-$k.pdf" "$k" ".state/scan-$k.pdf" ".state/plan-$k.json"; done
"$PY" -I mkpaper.py .state/paper-9c.tsv 9c
"$PY" -I mkpaper.py .state/paper-9b.tsv 9b
node seed-results.mjs          # scan import, grading of 51 booklets, paper class via Excel paste
node seed-extras.mjs           # last year's 9b exam deleted with kept statistics (trash, Analytics), 9b archived, a 9c leaver
DEMO_PYTHON="$PY" node seed-share.mjs   # 10b shared with slips, two student objections, one answered
node seed-agent.mjs            # agent token; the scripted AI connector marks exercise 4 on six 10a booklets
node seed-grades.mjs           # gradebooks, criterion sheet and Q11 presentations, 9c participation and seating, 10a late scans, Q11 in 12 pt
node seed-year.mjs             # 10b's first term dated and consistent per student (grade table as a development graph), 9c's room
node seed-content.mjs          # a content-only AI token writes an SQL exercise with variant B and a criterion sheet over the connector
node capture.mjs               # dark-theme captures into .state/shots
node capture-year.mjs          # the same for gradebook, criterion sheets, participation (phone), scan repair, font size
"$PY" -I assets.py             # crop into docs/screenshots/pitch
