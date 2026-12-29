---
editLink: false
---

# Scanning and assignment

After the exam, the whole stack of written sheets becomes one PDF. Examance splits it into one submission per student along the QR codes, encrypts every page in your browser and detects the ticked boxes of multiple choice questions.

## Scan the stack {#scan}

- Scan the **whole stack into one PDF** on the school copier. Several PDFs work too; you can upload them together or one after the other.
- Scan **double-sided**.
- With [page codes](./exams#multi-sheet) the order does not matter: Examance sorts the pages by their page code, and the codes tell it which page belongs to whom. Page codes are reliable from 200 ppi; 300 ppi is better.
- Older exams without page codes carry the code only on the cover page. There, each student's pages must stay together, in order, with the cover first.
- **Booklets** can be scanned two ways: cut along the fold (anywhere inside the grey band next to the fold, see [booklet cut zone](./exams#multi-sheet-print)) and scan the A4 leaves, or scan the unfolded A3 sheets. Examance splits each A3 sheet into its pages and keeps the original A3 scan with the student's scan (it travels with graded PDFs).
- No scanned page is ever dropped. Pages scanned twice or without a readable page code come after the exam pages, and so does a page whose code names a higher page number than page codes are printed for (over 40); a note then links to **Arrange pages**. With page codes, pages of a student who already has a scan join that scan: a missing page replaces its placeholder and is read, a page the scan never had is added and read, and a page it already holds is added at the end without reading its multiple-choice answers, so answers you checked stay as they are. Answers you verified or set by hand are never overwritten. A note names repeated pages: if a second student's sticker was not read, split the scan there and re-run the MC detection for the new part (a scan already graded by hand cannot be split; scan that student's paper again with a readable sticker). Without page codes a new scan starts a new submission; pages of another exam, or with an ID no student has, become an unmatched submission. A page that cannot be read at all also becomes its own unmatched submission, and a red note after the upload names it and any file that could not be opened; if the session locks or the QR reader stops working during an upload, the upload stops before saving, so upload the files again.
- A missing page gets a placeholder page "Seite n fehlt / Page n missing" and a warning after the upload. Scanning that page later replaces the placeholder automatically.
- **Tilted pages** are stored as scanned. Examance reads the tilt from the four corner markers (extra sheets too) and, after the upload, names every scan with a page tilted by 1° or more. **Check and straighten** shows each such page as scanned beside a straightened preview; only the pages you leave ticked are turned (the scanned content itself stays unchanged). If the copier offers "auto-deskew" or "auto-straighten", you can turn it off: a page with something glued on can fool it.
- **A reprinted part glued onto a sheet** (say, a student needed a fresh copy of one task): cut off its corner markers and QR codes if you can, or glue it onto an [extra sheet](./exams#extra-paper). Examance picks the four markers that form the page, so a few extra markers no longer throw it off, but fewer is safer.

![Synthetic scanned exam page](../screenshots/pitch/17-scanned-sheet.jpg)

![Check and straighten: the page as scanned beside the straightened preview](../screenshots/pitch/43-scan-tilt.jpg)

## Import the scans {#import}

On the exam's **Scans** step, **Select Scan Files (PDF only)** in the page header reads the files; you can also drop PDFs anywhere on the page. Examance

1. reads the QR code sticker on the cover page and assigns the pages to that student,
2. groups the pages into one submission ("booklet") per student,
3. **encrypts every page in the browser** before it is stored.

In hybrid mode the scans never leave your device; in "All on the server" mode they reach the server only as ciphertext. (The one optional exception are anonymised crops of single tick boxes, if you switched on [Improve MC detection](./settings#donation).)

Details of your device (CPU cores, memory, WASM) are behind the ⓘ **Performance of this device**. They appear as a line only when the device limits processing.

The list below shows every imported submission. Each row has **Preview**, **Grade** and the download icon (PDF export); the ⋯ menu holds **Arrange pages**, **Straighten pages** (the same check as after the upload: tilted pages with a straightened preview, only ticked ones are turned; not available once you graded the scan by hand, and the multiple-choice answers are read again), **Restore as scanned** (undoes a straighten: every straightened page of the scan is stored as it was scanned again, the multiple-choice answers are read again; not available once you graded the scan by hand), **Split** (a booklet that was merged by mistake; MC answers read from the moved pages go along, and a scan you already graded by hand cannot be split), **Merge / assign** (see [When assignment fails](#assignment)), **Delete Grading** and **Delete**. While an upload is being saved, these actions wait until it is done, so the upload cannot overwrite them; leaving the page during an upload asks first, because it stops the upload. If you grade a scan in another tab while one of these actions runs, the action stops instead of overwriting your grading. On a phone the list shows **Preview** and **Grade** as icons and hides the student ID and date columns.

A scan with tilted pages shows a **crop-rotate icon** with the number of tilted pages next to its code; click it to check and straighten that scan. **Straighten all tilted pages** above the list opens the same check for every scan at once: it also measures scans uploaded before this marker existed, lists scans you already graded by hand as skipped, and shows every tilted page with its preview. Applying turns the ticked pages; every scan you checked counts as reviewed and loses its marker, even where you left a page unticked.

**Arrange pages** fixes a page whose page code was not read: it sits after the exam pages while a "page missing" placeholder holds its place. The dialog shows the exam's pages in order (a missing one as an empty tile) and the unassigned pages below. Tap a scanned page, then the place it belongs to: a placeholder there disappears, a page already there swaps places (or moves to the unassigned pages). **Apply** saves the new order and reads the multiple-choice answers again; answers you verified or set by hand stay as they are. No page is ever dropped. Like **Split**, it is not available once you graded the scan by hand. After an upload, the note about missing pages links straight to this dialog. If the page code of a back page was not read, the page is placed behind its front page right away and a note asks you to check it.

After each upload, **Scan report (CSV)** below the notes downloads one line per scanned page: what was read on it, which student's scan it went to and at which position. It contains names and stays in your browser; it is the quickest way to see why a page landed where it did.

![Scan import](../screenshots/pitch/05-scan-import.jpg)

## Pseudonyms, not names {#pseudonyms}

The QR sticker points at a **pseudonym**, not at a name. The link between person and submission is stored separately, encrypted, and is used only after grading (for the grade list and the export). That is what makes [blind grading](./grading#blind) possible.

## When assignment fails {#assignment}

The pages of one student always end up in one scan, whatever their order in the upload: a page whose code names only the student ID finds its student through the sticker on another page of the same upload, even when the class list is empty (for example after a ZIP import).

Pages that still match no student are listed under **Unmatched submissions** above the list (an ID that no student or sticker carries is shown as `ID-<number>`). The QR code is either a sticker in the **QR Code** box or printed into it, see [QR stickers](./students#qr-stickers) and [printed copies](./students#printed-copies). **Assign to student** opens **Merge / assign**, which is also in every row's ⋯ menu:

- Pick the scan these pages belong to: they fill its "page missing" placeholders, every other page comes after its pages, and MC answers read from them go along. The other scan's pages and grading stay where they are. A scan you already graded by hand cannot be moved into another one; merge the other scan into it instead.
- Or pick a student who has no scan yet: the submission simply moves to that student.

For an `ID-<number>` scan the student with that ID is suggested. The scan that was merged in goes to the trash.

Typical causes are a forgotten sticker, a crumpled or folded corner, a code covered by handwriting, or a page printed with scaling.

![Merge / assign: a page without sticker joins the student's scan](../screenshots/pitch/42-scan-merge.jpg)

## Check MC detections {#mc-verification}

Ticked boxes are detected automatically during the import, including withdrawn crosses (a completely filled box) and boxes chosen again (a cross just left of a filled box); the exam option [How to correct a cross](./exams#mc-hint) prints these rules on every multiple choice task. The step **Digital grading**, tab **Check MC**, lists every detection in three queues (an [AI agent's points](./agents#suggestions) are checked in the tab **By exercise** next to it):

- **a) Failed detections**: the page could not be aligned; tick the marked options by hand in the item view.
- **b) Unsure / ambiguous detections**: please look at each of them.
- **c) All other detections**: confident ones. Looking at them is up to you (a random sample button helps).

At the top of the page, three bars show how many failed, unsure and sure detections you have checked; a bar turns green once its queue has nothing left open. Opening the page marks nothing. In **MC check progress** you choose how you check the sure detections: **Look at every one**, **Spot checks** (5–30 %; **Spot-check** opens a random unreviewed one) or **Do not check, trust the detection**. The step's badge turns into a check once nothing unsure is open and as many sure ones are looked at as your choice asks for. **Mark all sure as reviewed** confirms every sure detection not yet reviewed at once, without changing points; **Undo** takes back exactly that bulk mark, ones reviewed one by one stay reviewed.

Open an item to see the crop of the question on the scan, the answer options as printed and the detected marks. Confirm the reading, or toggle boxes to correct it. Every confirmed or corrected question counts as **verified**. MC points are changed only here: the grading view shows them read-only with a **Check MC** link to this item.

- Confirming keeps the stored score, including one you entered by hand; only toggling a box recomputes it. If the stored score differs from the answer key, the card offers **Apply answer-key score**.
- The view scores with the exercise's **current** answer key. If the number of boxes on the scan no longer matches the exercise (because it was changed after printing), the view says so and does not score the question; type the points in the grading view instead (its score field stays editable in that case).
- Tap the scan crop to enlarge it and zoom or pan. On a phone the crop scrolls sideways, and a bar at the bottom keeps the answer boxes (A, B, C …), **Confirm as correct** and Previous/Next within reach.
- **Spot-check** opens a random confident detection that nobody verified yet, so you can check unremarkable questions too.

![MC verification](../screenshots/pitch/07-mc-review.jpg)

Next to the detection settings, **Answer-sheet layout** shows which layout the answers were read with: the one [remembered at printing](./exams#pinned-layout) (with its date) or the current one. Each answer also shows it at the top of the review view.

### Unsure marks {#unsure}

Besides how full a box is, detection also looks at the **shape** of a mark:

- an evenly filled box counts as **withdrawn** (the usual way to cancel a cross);
- a mark reaching far beyond the box, or a very faint one, is flagged as **unsure**. The reason is shown next to the option.

Until it is verified, an unsure box counts provisionally as whatever its measurements are closer to, ticked or not ticked; the view says "Provisionally counted as ticked / not ticked". Unsure boxes keep their yellow frame until the question is verified.

![Multiple choice on a scanned sheet: correction line, a withdrawn and a re-chosen cross](../screenshots/pitch/18-scanned-sheet-mc.jpg)

## Re-run detection {#rerun}

**Re-run MC detection** evaluates all scans again with the current settings:

- **unverified** questions take the new result;
- **verified** questions keep your answer and score; only their detection is recomputed for comparison;
- manually entered scores are not touched.

A dialog first shows what will change and whether the settings differ from the last run. **Reset reviews** does the opposite: every question goes back to its original detection, and all confirmations and corrections are lost.

## Detection method and settings {#detection-methods}

Under **Settings → Grading and scans → Fine-tune MC detection (OMR)** you choose the method:

- **v4** (default) analyses the stroke shape;
- **v2** (older) measures the fill level; its shape analysis can be switched off.

The other method always runs alongside. The **Detection settings** panel of the verification view (expand it with **Show all settings**, collapse it again with **Show changed settings only**) shows how many of your verified boxes each method would have read correctly, and compares the settings of the latest run with the ones a re-run would use. How to fine-tune the thresholds: [Fine-tuning MC detection](./settings#mc-detection).
