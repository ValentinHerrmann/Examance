---
editLink: false
---

# Grading

Grading happens on the scan itself: you see the handwriting and the answers, mark them with a pen and stamps, and award points per exercise. Total and grade follow live from the grading key. Classes graded on paper are entered in a score grid instead.

## Grading blind {#blind}

During the grading pass you see **"Anonymous student #3 of 26"**, never a name. That is the core of the method: the assessment is made without knowing the person. Names come back only where you need them afterwards, for the grade list and the export.

![Blind grading](../screenshots/pitch/06-grading.jpg)

## The recommended order {#workflow}

The **Digital grading** step holds everything that needs the scans, as three tabs in the recommended order:

1. **Check MC**: confirm the multiple-choice detections, see [Check MC detections](./scanning#mc-verification). The step opens here while MC detections are open.
2. **By exercise**: one exercise for all students, then the next, see [Grading by exercise](#by-exercise).
3. **Whole exams**: every exam once more as a whole, student by student, with every tool; fix what the narrow view missed. The tab shows how many exams are fully graded and the same two start buttons as **By exercise**.

The tabs **Check MC**, **By exercise** and **Whole exams** are the order to work in. The **By exercise** tab lists every exercise with how many exams are graded and how many AI suggestions are open, and two buttons: **Start with next ungraded submission** (while any exam still needs this exercise) and **Start from beginning**. Publishing the results and answering objections follow in the **Review** step, the same as for a class graded on paper.

If there are no scans yet, the button **Go to scans** leads there.

## Grading by exercise {#by-exercise}

Both buttons open a pass through one exercise that goes through **every** exam with this exercise, graded or not. Every view (each exercise and the whole exams) uses one mixed order that stays the same for the exam, also after a reload; graded exams keep their place. **Start from beginning** opens the first exam of that order, **Start with next ungraded submission** the first one that still needs points or has an open AI suggestion. One row above the scan holds everything: **Overview** (back), the exercise, the switch **Part by part**, the arrows (‹ ›) and position of the exam, and the main button (**Confirm and next** for an open AI suggestion, else **Next exam**; each suggestion is still confirmed on its own). For an AI suggestion, the agent's reason sits in full on a thin line below that row.

- **Part by part** (on by default): for an exercise with parts, one part for all exams, then the next part. Switch it off to grade the whole exercise per exam; then pick a part by clicking its row in the score card.
- **Only this exercise:** the scan shows the exercise's part of the pages (with a little room around it). Writing pages and extra sheets are folded into one bar **Extra writing space (n pages)** below it; **Show** opens them, and they start folded again for the next exam. The **Focus** switch in the header row switches to whole pages for this submission. Without printed score boxes, or when a scan misses pages, whole pages are shown and a notice says so.
- **No other points:** from tablet width there is no score card: the points field of the current part sits in the header next to **Confirm and next** (its arrows move between the parts), and a student's objection shows on the line below. On phones the score card shows only this exercise. Either way total, grade, the closing remark, the other score boxes and the multiple-choice marks on the scan are hidden, so other exercises cannot sway the points.
- **AI suggestions with parts:** each part is confirmed on its own, with the **AI · Confirm** badge on its row (also the points field in the header), in every view; the exercise's own row has none. The exercise counts as confirmed, and results can only be released, once all its parts are. Typing other points does not confirm a part.
- **Moving on:** **←** and **→** (outside a text field) go to the previous and next exam, graded or not; **Next ungraded** in the header row jumps past graded exams to the next one that still needs points (it is greyed out when none follows; it does not start over at the beginning), **Enter** confirms an open AI suggestion and moves on, like in the MC check (graded part by part, only the current part; for the whole exercise, all its parts); **Enter** in a score field moves on too. After the last exam, Examance offers the next exercise with open exams, the exams skipped in this one, or the overview.
- Marks on writing pages count for this exercise without asking.

![Grading start page: one pass per exercise](../screenshots/pitch/06b-grading-by-exercise.jpg)

## Objections by exercise {#objections-by-exercise}

For scanned exams, the **Objections** tab of the **Review** step lists every exercise with unanswered objections; **Answer n objections** opens the exams with an unanswered objection to it, oldest first, with the same cropped scan. Answer in the review dialog as usual. Your reply texts are saved at once and kept until every objected exercise of that student has a reply text; only then can you **Send reply**, so each student gets one updated result and one e-mail. To send a partial reply right away, open the exam in **Whole exams**.

![Answering an objection on the booklet](../screenshots/pitch/08f-objection-reply.jpg)

## The grading view {#workspace}

- **Controls on the left:** from tablet width the toolbox, the **Scoring** card and the bottom bar float on the left of the scan, so a right hand writing on the scan covers none of them; the page sits beside them. Left-handed teachers move them to the right under [Settings → Grading and scans → Grading view layout](settings.md#grading-layout). On phones the toolbox is a strip above the scan and the **Scoring** card a sheet below it.
- **Scoring card:** at the top the points so far and the grade, marked *(prelim.)* until every exercise is scored; the preliminary grade is projected from the exercises graded so far. Below them two percentages: of the graded exercises and of the whole exam (one figure once everything is graded), and how many points the next better (▲) or worse (▼) grade is away. Then the exercises ("1", "2 a)"). At the bottom, **Previous exercise** (‹) and **Next exercise** (›) move the stamp target, part by part; so does **Enter** in a score field. After the last exercise Examance asks whether to go on with the next submission (before the first: the previous one); the other submission starts at its first exercise. The arrow in the card's corner folds it up to its header and the current stamp target with its score field (pointing down while folded); the page then gets the room. This browser remembers the choice.
- **All pages of a submission are stacked.** Scroll through them with the mouse wheel or the scrollbar, or with your finger on a touch device.
- **Pen or finger:** a pen, and the mouse, always draw. On a device without a pen, one finger draws and two fingers scroll. As soon as you use a pen once, Examance remembers it on this device: from then on, fingers and a resting palm only scroll and zoom and never draw. While the pen touches the screen, and for half a second after, a resting palm also never selects text, presses a button or scrolls the scan. A short notice says so when the pen is first detected; to draw with a finger again, reset it under [Settings → Grading and scans → Pen input on this device](settings.md#pen-input).
- **Bottom bar:** **Undo** and **Redo**, the page in view (multi-page scans; scroll to move between pages), zoom out and in, and **Fit**, which fits the page to the view. **Ctrl + mouse wheel** or pinching zooms too.
- The arrows **Previous** and **Next student**, left and right of the anonymous student in the header, move through the submissions (also **←** and **→** outside a text field), and **Next ungraded** beside them jumps to the next submission with an exercise still open; an icon next to them shows whether everything is saved. The exercise labels in the **Scoring** panel are not links, so tapping one cannot open the exercise by accident.

The **Scoring** panel lists the exercises with their points. Click a row to make it the **stamp target**: stamps you place then count towards that exercise. The stamp target is the highlighted row with the thick bar on its left.

## Sample solution {#solution}

The **Solution** switch in the header row (beside **Part by part** and **Focus**) shows the sample solution of the current exercise beside the scan: the stamp target in a whole exam, the exercise of the pass when grading by exercise. Solution and scan then sit side by side in two columns, the solution on the same side as the other controls, so your writing hand stays free: 40 % for the solution and 60 % for the scan at first; drag the edge between them to change the split. In a whole exam the **Scoring** card meanwhile becomes a slim row at the top of the solution column (points so far and the current score field); its arrow opens the full list there. Nothing covers the scan. The solution is cut down to its content, long empty answer spaces are shortened; click it to see it larger, and close it with **×** or the switch. This browser remembers whether it is open and how wide.

The solution is compiled from the exercise's LaTeX the first time you open it, which can take a moment; after that it appears at once. Exercises whose code is not available (for example shared without code) have no solution to show.

![Grading one exercise with the sample solution beside the scan](../screenshots/pitch/06c-grading-pass.jpg)

## Pen and stamps {#tools}

Correction marks are drawn on a separate layer above the scan. The original stays untouched and can be shown without annotations at any time.

With a stamp or the text tool, a faint shadow under the mouse or the hovering pen shows where the mark will land (for text, a cursor where the first letter starts). To move a stamp or text you already placed, drag it with a stamp or the text tool; with the text tool, tap a text to change its words or size.

![The faint shadow shows where the "?" stamp will land](../screenshots/pitch/45-stamp-preview.jpg)

The toolbox holds only drawing tools and stamps and never scrolls: when the screen is too short for every button, they first get a little shorter, and only when that is not enough do the stamps fold into drawers (first **Plus**, **Minus** and **More**, then **Points** and **More**, at last one **Stamps** drawer). A drawer shows the stamp you picked from it; tap it to see the others.

| Tool | Does |
|---|---|
| **Pen**, **Line**, **Eraser** | Freehand marks in red, straight lines, erase |
| **Text** | Writes a short correction (e.g. the correct value; up to 3 lines of 40 characters, wrapped at word boundaries, Shift+Enter starts a new line) where you tap, in a handwriting font, so the sheet shows it was graded by hand; choose small, normal or large and press Enter. Counts no points |
| **+1.0**, **+0.5**, **+0.25** | Correct, half or quarter correct: adds the points to the stamp target |
| **−1.0**, **−0.5**, **−0.25** | Deductions |
| **Wrong**, **Missing** | Marks without points |
| **WF**, **FF** | Repeated error, follow-on error |
| **?** | Unclear or questionable; counts no points |
| **Undo**, **Redo** (bottom bar) | Step back and forward through your annotation changes (each stroke, stamp, eraser sweep, scribble or Clear is one step), also with Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac); the computed points follow. The history starts afresh for each student. |
| **Clear** | Removes every drawing and stamp of the submission at once and resets the computed points; a notice offers **Undo** |

**Erase by scribbling:** with the **Pen** tool (pen, mouse or finger), scribble quickly back and forth over pen marks, lines or stamps (at least five passes) to erase them without switching to the **Eraser**; stamps take their points with them. Only marks along the scribble's path go, a long mark it only crosses stays, and the scribble itself is never kept. The marks glow amber for half a second before they vanish, so a slip is easy to see, and a notice tells how many went and offers **Undo**. Switch it off under [Settings → Grading and scans → Pen input on this device](settings.md#pen-input).

You can also type an exercise's points directly. **Reset to ungraded** clears a row again.

## Points, total and grade {#scores}

Points are awarded **per exercise**. The total and the grade are recalculated continuously from the exam's [grading key](./results#grading-key). Next to the grade, Examance shows how many points are missing for the next better grade, and the buffer before the next worse one.

A submission counts as **partly graded** until every exercise has points. Partly graded submissions already appear in the statistics with a provisional value, see [partially graded submissions](./results#partial).

## Grading part by part {#parts}

For an exercise with [parts](./exercises#parts), the scoring panel shows one row per part (**Part a)**, **Part b)**, …) below the exercise. Click a part's row to make it the stamp target (the exercise's row picks its first part), so stamps count towards that part, or type its points.

![Part rows in the scoring panel and filled score boxes on the scan](../screenshots/guide/grading-parts.jpg)

- The exercise's own field cannot be typed into; it reads **Follows from the parts once all of them are graded**: the exercise counts as graded only when every part has points.
- Points outside the parts (for example a scoring unit in the introduction) are collected in the row **Outside the parts**, "Rest" in the stepper. If it gets more points than the exercise has outside its parts, the row warns you: probably a stamp landed without a part.

## The right exercise for every mark {#exercise-check}

Examance knows from the printed score boxes where each exercise and each part begins on the page, so it can tell which exercise a mark belongs to:

- **Focus:** the scan is dimmed outside the selected exercise or part. With a part selected, only that part stays clear (not the introduction of its exercise). The header above the first exercise (name, date, title) and the points table at the end are always dimmed; writing pages and extra paper never are. When you pick an exercise in the **Scoring** card or with the arrows, and when the next submission opens, the scan jumps to the selected exercise. The **Focus** switch in the header row switches the dimming off for the current submission; it is on again with the next one.
- **Question before the wrong exercise:** if you start a stamp or a pen stroke in the area of another exercise or part, Examance asks whether to continue with that one (**Switch to …**) or to stay with the selected one (**Stay on …**). After **Stay on …** it does not ask again for 30 seconds, so you can finish feedback that crosses into the next exercise; a banner over the scan shows the time left as a shrinking bar, and **Resume now** (or closing it) asks again at once. Marks up to 5 mm across a border never ask; the undimmed area reaches that far. A mark in the introduction of the selected part's own exercise asks **Which part does this belong to?** instead, offering its other parts; **Stay on …** pauses the questions there too. A stamp is placed once you have answered, on the exercise you chose; a pen stroke you simply draw again. **Esc** drops the mark.
- **Areas without an exercise** (extra paper, writing pages, the cover above the first exercise): Examance asks which exercise the points belong to, with the selected one preselected, and remembers the choice for that page of this submission.
- An exercise with parts and no points of its own can never be selected itself: its row selects its first part.

Without an up-to-date answer-sheet template (the same one the [score boxes](#score-boxes) need) Examance does not know the areas: then nothing is dimmed and nothing is asked.

## Score boxes fill in by themselves {#score-boxes}

The exam prints a score box next to each exercise and each part, and a table at the end with every exercise, the total (Σ) and the grade. While you grade, Examance writes the points into these boxes on the scan, and into the graded PDF you export or hand back. An exercise's box is filled once it is graded; the total and the grade follow when the submission is complete. You never fill in the table by hand. If the exam was changed after its answer-sheet template was created, the boxes stay empty, because the printed sheet no longer matches.

## Closing remark {#closing-remark}

Below the exercises, the score card has a **Closing remark** field, e.g. "Great work!". Examance writes it in one line below the score table on the cover page, ending flush with the table's right edge, in the same handwriting font, and it goes into the graded PDF. Change the text to change it; clear the field to remove it. Undo works for it like for any mark. Without a printed score table it goes to the bottom right of page 1.

## Multiple choice while grading {#multiple-choice}

For single and multiple choice questions the detected ticks are applied automatically, including the exercise's penalty for wrong ticks. The score card shows their points read-only with a **Check MC** link: the ticks are checked and corrected only in **Check automatic results → MC detection**, which lists unsure detections first, see [Check MC detections](./scanning#mc-verification). The exercise stepper skips multiple choice questions, and a student opens on the first other exercise. If the scan has no usable reading of a question (for example because its options changed after printing), its score field stays editable here.

## Suggestions and marks of an AI agent {#ai-suggestions}

When an [AI agent](./agents#suggestions) suggested points, the exercise's row carries an **AI** badge with its reason. Its marks on the scan are **orange** (pen and line dashed). Check the suggestion and the marks on the sheet, change what does not fit and click **Confirm**: the suggestion then counts like your own grading, and every AI mark of the exercise turns red. Until then they stay out of every graded PDF, and results cannot be shared, sent or exported. A closing remark the agent wrote is orange too, with **AI · Confirm** above the field: confirm it or change its text (it then counts as yours). Until then no graded PDF of that student can be created. A note above the sheet says when an agent wrote marks: look through the whole sheet and click **Looked through**. If the agent marks while you grade the same submission, Examance merges both, see [AI marks on the scan](./agents#marks).

![An AI agent's marks and point suggestion, waiting for confirmation](../screenshots/pitch/06d-ai-review.jpg)

## Classes graded on paper {#paper}

Not every exam needs scans. On the **Paper grading** step you enter points directly:

- **Exercise-first entry**: all students for one exercise, then the next exercise.
- **Student-first entry**: all exercises of one student, then the next student.
- **Students**: the exam's students come from the [Students page](./students#student-data); add missing ones there.
- **Import from Excel (Ctrl+V)**: select the cells in Excel or Google Sheets, copy them and paste them here. Examance shows a preview, where you can change which columns hold the name and the student ID, and then fills the grid. Pasted rows that match no student on the Students page are skipped, with a hint; so are names that several students share, unless the student ID decides. When two rows name the same student, only the last one is imported; the preview marks the earlier ones as replaced. MC scores the MC check sets from the ticked answers are not imported: the preview crosses them out and says so. In the grid these scores are read-only; change them in the MC check.

Every score saves as soon as you leave its field or press Enter; next to it an icon shows the state (spinner: saving, tick: saved, warning sign: failed; tap or hover it for the details). **Previous** and **Next student** save before they switch.

These results take part in statistics, analytics and export like scanned ones.

![Pasting points from a spreadsheet](../screenshots/pitch/08b-paper-entry.jpg)

## Saving {#saving}

Points and marks save themselves, encrypted, a few seconds after your last change. The icon next to **Next student** in the header shows whether it is saving or saved; if saving fails, the reason appears there. Switching to another student or leaving the page saves first. Only if that save fails does Examance ask whether to discard the changes.

If you graded the same exam on another device or in another tab while it was open here, Examance asks at the next save which version counts: **Keep my changes** keeps the exercises you changed here and takes all other points from there (the marks on the scan stay as they are here); **Take the saved version** drops your changes here and shows what is saved.

If the connection drops, changes that could not be sent are queued in the browser and sent automatically later.
