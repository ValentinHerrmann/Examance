---
editLink: false
---

# Classroom participation {#participation}

Oral participation is made of many small observations over weeks. On a [course](courses.md)'s **Participation** tab you note each one with a tap, on your phone from the class list or from the seating plan. Examance keeps a complete log per student and suggests a grade from it, which you take over into the [gradebook](gradebook.md) or overrule.

## Create a period {#periods}

A **period** collects the notes whose lesson date falls inside it. It is an oral grade in the gradebook with a start and an end, by default the current term. Create it with **New grade → Oral participation** (or **New period** on the Participation page). Several periods per term are possible, for example one per quarter. An existing oral grade without a period is switched over with **Collect from notes** in its settings.

The period's settings also hold an optional **minimum number of entries**. Deleting a period keeps all notes: they belong to the course and the student, not to the period.

## Stamp notes {#stamp}

Pick a **stamp** at the top: one of your own symbols, a grade or **Comment**. Then one tap on a student saves the note. A notice at the bottom shows it for a moment with **Undo**.

- **List or seating plan**: switch between the class list and the [seating plan](#seating) at the top. On the plan you tap the seat.
- **Comment**: press and hold a row or a seat (right-click on a computer) to write a note with a comment. The list also has a comment button on every row.
- **Lesson date**: the date beside the stamp is today by default. Change it for observations you enter later; it is highlighted while it is not today and jumps back to today the next time you open the page.
- **Entry count**: every row shows how many notes the person has in the period. Every note counts, including ones that mean nothing for the grade (a plain comment, say). Below the minimum the count is highlighted.

## Edit and delete notes {#log}

Open a person's log to see all their notes: date, stamp, comment and when the note was recorded.

- **Edit**: change stamp, comment and lesson date. The recording time stays, and every earlier version stays in the log with its edit time (under "Earlier versions").
- **Delete**: a note you delete **within 100 minutes of recording it**, and never edited, is erased completely, without a trace. That covers a slip right after stamping. Any later deletion stays in the log **struck through** and no longer counts. The confirmation says which of the two applies. You can restore a struck-through note.
- **Trash**: notes do not go to the [trash](trash.md); they are either erased completely or stay struck through.
- **CSV export**: download one person's log or the whole course's as a CSV file, with every version and deleted note. It is the evidence of how a grade came about.

If a note is changed on another device at the same time, Examance reads it again and applies your edit on top, so no version is lost.

## Seating plan {#seating}

In the seating plan editor (button on the plan) you rebuild the classroom.

- **Grid**: every cell you tap is a table with one seat. Cells that touch form one **table** with several seats. Choose the grid size (up to 20 × 20) and the **front** side where the board is.
- **Seating**: tap a person in the list, then the seat. One person per seat; seats may stay empty. A person may have **two seats** (a computer room, say); the editor warns but allows it, and the plan shows them at both.
- **Several plans**: up to ten plans per course (for example classroom and computer room); name them and pick the active one.
- **Today only**: "Change for today only" swaps seats for this day. Tomorrow the normal plan applies again.
- Equal given names are told apart on the seat by the surname's initial ("Anna M.").

Changes are saved automatically. The plan is stored encrypted like all student data, and deleting a student also removes their seat.

## Own symbols and calculation {#symbols}

**Grading structure** (page header on Participation, or in the gradebook) holds your symbols.

- **Symbols** have free names (`++`, `+`, `o`, `-`, `--` or your own). Each counts as a **grade** on the course scale or as **nothing** ("only a note"), and in points calculation it also has **points**.
- **Calculation by mean**: the suggestion is the mean of the grades of all notes that have a value. A grade stamped directly counts too.
- **Calculation by points**: the symbols' points are added, and the sum gives the grade through your **thresholds** ("from 12 points: 2"). Directly stamped grades do not count in this calculation.

## Take over the suggested grade {#grade}

The suggestion shows in the person's row (Participation page and gradebook). It is **only a suggestion**: nothing counts in any average until you take it over.

- **Take over suggested grade** stores it as an ordinary grade for that person. **Take over all** does so for the whole class in one step (with **Undo**) but skips people with **too few entries**.
- If the suggestion changes later (you add notes), **changed** appears on the grade. Take it over again or leave the grade as it is.
- Type a grade yourself, or change the course's grade scale, and it is your own grade: the "changed" mark disappears.

## Privacy {#privacy}

Notes, comments and seats are encrypted and stored where your results live (on the server or only in this browser, depending on the [storage mode](settings.md#switching)). They move along when you switch modes, are part of every [backup](backup.md), and belong to a person's data export and erasure under **History**: the export holds every version, the erasure removes notes and seats.
