---
editLink: false
---

# Classroom participation {#participation}

Oral participation is made of many small observations over weeks. On a [course](courses.md)'s **Participation** tab you note each one with a tap, on your phone from the class list or from the seating plan. Examance keeps a complete log per student and suggests a grade from it, which you take over into the [gradebook](gradebook.md) or overrule.

## Create a period {#periods}

A **period** collects the notes whose lesson date falls inside it. It is an oral grade in the gradebook with a start and an end, by default the current term. Create it with **New grade → Oral participation** (or **New period** on the Participation page). Several periods per term are possible, for example one per quarter. An existing oral grade without a period is switched over with **Collect from participation entries** in its settings.

The period's settings also hold an optional **minimum number of entries**. Deleting a period keeps all notes: they belong to the course and the student, not to the period.

## Log notes {#notes}

Tap a student, in the class list or on their seat in the seating plan. A small sheet opens with your symbols: **one tap** on a symbol saves the note at once and closes the sheet. A notice at the bottom shows it for a moment with **Undo**.

- **Comment**: type the comment first, then choose a symbol or grade (or none) and **Save**.
- **List or seating plan**: switch between the class list and the [seating plan](#seating) at the top. The seating plan fills the whole screen (on phones also without the browser bar), with only the lesson date, the plan choice and the save status above it, and the room is sized so every seat fits. The arrows at the top left, Escape or your phone's back button return to the list.
- **Lesson date**: the date above the list is today by default. Change it for observations you enter later; it is highlighted while it is not today (the sheet says so too) and jumps back to today the next time you open the page.
- **What is logged**: every row and seat shows the person's notes as small chips (the newest few on a seat), with a speech bubble when a note has a comment.
- **Entry count**: every row shows how many notes the person has in the period. Every note counts, including ones that mean nothing for the grade (a plain comment, say). Below the minimum the count is highlighted.

![Participation on a phone: class list with notes, count and suggested grade](../screenshots/pitch/38-participation-phone.jpg)

![One tap on a symbol saves the note](../screenshots/pitch/39-participation-note.jpg)

## Edit and delete notes {#log}

Open a person's log (clock icon) to see all their notes: date, mark, comment and when the note was recorded.

- **Edit**: change mark, comment and lesson date. The recording time stays, and every earlier version stays in the log with its edit time (under "Earlier versions").
- **Delete**: a note you delete **within 100 minutes of recording it**, and never edited, is erased completely, without a trace. That covers a slip right after a tap. Any later deletion stays in the log **struck through** and no longer counts. The confirmation says which of the two applies.
- **Trash**: notes do not go to the [trash](trash.md); they are either erased completely or stay struck through.
- **CSV export**: download one person's log or the whole course's as a CSV file, with every version and deleted note. It is the evidence of how a grade came about.

If a note is changed on another device at the same time, Examance reads it again and applies your edit on top, so no version is lost.

## Seating plan {#seating}

In the seating plan editor (chair icon beside the view switch, and at the top of the full-screen seating plan) you rebuild the classroom.

- **Grid**: every cell you tap is a table with one seat. Cells that touch form one **table** with several seats. Choose the grid size (up to 20 × 20) and the **front** side where the board is.
- **Seating**: tap a person in the list, then the seat. Tap a seated person to move them: tapping a taken seat swaps the two. One person per seat; seats may stay empty. A person may have **two seats** (a computer room, say); the editor warns but allows it, and the plan shows them at both.
- **Several plans**: up to ten plans per course (for example classroom and computer room); name them and pick the active one.
- **Today only**: "Change for today only" swaps seats for this day. Tomorrow the normal plan applies again.
- Equal given names are told apart on the seat by the surname's initial ("Anna M.").

Changes are saved automatically. The plan is stored encrypted like all student data, and deleting a student also removes their seat.

![Seating plan with the notes on each seat](../screenshots/pitch/41-seating-plan.jpg)

## Own symbols and calculation {#symbols}

The **sliders icon** on the Participation page opens **Symbols and suggested grade**: which grade each symbol counts as (for example `+` = 1, `o` = 3, `-` = 5) and how the suggestion is calculated. The same settings are part of the course's grading structure in the gradebook.

- **Symbols** have free names (`++`, `+`, `o`, `-`, `--` or your own). Each counts as a **grade** on the course scale or as **nothing** ("only a note"), and in points calculation it also has **points**.
- **Calculation by mean**: the suggestion is the mean of the grades of all notes that have a value. A grade picked directly counts too. This is the default.
- **Calculation by points**: the symbols' points are added, and the sum gives the grade through your **thresholds** ("from 12 points: 2"). Directly picked grades do not count in this calculation.
- **Also log grades directly**: off by default, so the sheet offers only your symbols. Switch it on to pick grades as notes too (without symbols the sheet always offers grades).

## Set the participation grade {#grade}

With a period chosen, every row of the list ends in a dropdown with the person's **participation grade**. The suggestion beside the count is **only a suggestion**: nothing counts in any average until you set the grade.

- Pick **Suggestion …** at the top of the dropdown to take it over, or pick any other grade. The grade is stored as an ordinary grade of the period, also in the [gradebook](gradebook.md), with **Undo**.
- The participation grade is always a **whole grade** (with a tendency such as 2- where your course uses them), never a decimal: a suggestion of 2.33 is taken over as 2- (or 2).
- **Take over all** (above the list) does so for the whole class in one step (with **Undo**). It skips people with **too few entries** and keeps grades you set yourself.
- If the suggestion changes later (you add notes), **changed** appears beside the grade. Take it over again or leave the grade as it is.
- Pick another grade, or change the course's grade scale, and it is your own grade: the "changed" mark disappears.

![Participation grades: suggestion, count and the grade you set](../screenshots/pitch/40-participation-list.jpg)

## Privacy {#privacy}

Notes, comments and seats are encrypted and stored where your results live (on the server or only in this browser, depending on the [storage mode](settings.md#switching)). They move along when you switch modes, are part of every [backup](backup.md), and belong to a person's data export and erasure under **History**: the export holds every version, the erasure removes notes and seats.
