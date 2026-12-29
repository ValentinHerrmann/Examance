---
editLink: false
---

# Gradebook {#gradebook}

Every [course](courses.md) has a **Grades and assessments** tab beside its class list. There you collect everything you grade besides written exams (oral participation, presentations, projects, short oral tests, practical work) together with the grades of the course's exams, and see weighted averages per term. Written tests such as a Stegreifaufgabe are exams: create them under **Exams** and link the course, and their grades appear here on their own.

![Gradebook of a course: exams, oral quizzes and presentations by category, with averages](../screenshots/story/gradebook.jpg)

## Choose a grading structure {#scheme}

The first time you open **Grades and assessments**, choose how the course is graded. Templates:

- **Bavaria lower secondary**: grades 1–6 with tendencies (2+, 2-), major to minor assessments 2 : 1, plus an average for the whole year.
- **Bavaria upper secondary**: 0–15 points, exams to minor assessments 1 : 1, four terms (1st to 4th) over two school years in one course, each with its own report grade and no year average.
- **Written : oral**: grades 1–6, two categories weighted 50 : 50.
- **Simple average**: every grade counts the same.

**Grading structure** changes it at any time:

- **Grade scale**: grades 1–6 or points 0–15, with or without tendencies. Tendencies (2+ … 6+, 1- … 5-; there is no 1+ and no 6-) only show: 2+ and 2- count as 2 in every average. If you change the scale once grades are entered, Examance asks and then converts them by the official table (for example 2+ = 12 points, 10 points = 2-); exam grades are recalculated anyway.
- **Categories** with their weights (2 : 1, 50 : 50, 3 : 2 …). Each graded work counts in one category; the category marked **Exams** receives the course's exams. Every weight must be greater than 0. Removing a category that already holds grades asks first and says how many move to the default category (exams to the one marked **Exams**, everything else to the first other category).
- **Terms**: each starts on a day that you type as DD.MM. (for example 15.02. for the second term) and runs until the next starts. Graded work is placed by its date. Removing a term that already holds grades asks first; they then fall into the remaining terms by their date.
- **Course runs over two school years**: for a course such as the upper secondary years, where all terms count together. Each term then also says whether it is in the 1st or 2nd school year; the course's school year is the first one, and dates in the second year land in its terms. Such a course has no year average. To make a course one year again, put every term back into the 1st school year.
- **Symbols** such as ++, +, o, -, --: what each counts in the grade scale. A symbol without a value is only a note and never counts. Anything but a number in the field is marked, and **Save** waits until it is corrected. Each symbol needs a name of its own. Renaming one renames it in every grade and participation note that uses it; a symbol still in use cannot be removed. When the scale changes, the values of your own symbols and the points steps of participation are converted with it. Symbol values are free; the grades of the participation steps and the at-risk threshold must lie on the scale (grades 1–6 or 0–15 points).

Choosing another template later takes its scale and categories but keeps your terms (unless the template runs over another number of school years, as the upper secondary one does), your own symbols and the participation settings. If the template would replace your own categories or your own terms, Examance asks first.

**Save** is greyed out while something is wrong; the reason stands beside it, for example a weight that is not above 0 or a start that is not a date. If you close the window with unsaved changes, Examance asks **Discard changes?**.

![Grading structure: scale, weighted categories, terms and symbols](../screenshots/pitch/33-grade-scheme.jpg)

## Graded work {#items}

A course card (on the home page and under Courses) lists the grades of the current term that are not finished yet, newest first, each with how many students are graded (for example "18/25 graded"): an oral quiz, a presentation with a criterion sheet, or an oral participation period. Tap one to continue it: the class list, the presentation's Grade tab or the participation period opens. Up to three are shown; **Show all** opens the course's grade table. When nothing is open, the card's button reads **Enter grade**, otherwise **New grade**.

**New grade** (top right in the course, or on a course card) asks how you want to grade: **Direct input** (one grade per student in the class list), **Criterion sheet** (the grade comes from criteria, for any kind of work), **Participation log** (oral participation collected over the term) or **Import from list**. The kinds of work are listed under each, for example Oral quiz · Practical work · Presentation; tap one to start right away, or tap the method and choose the kind next. For **Other…** under Direct input you give the grade a name. Everything else is filled in: today's date and its term, the category the structure sets for that type, the course's scale and weight 1. The title is the type; the date shows beside it. The class list then opens for the first grades. The item is saved with its first grade.

**Oral participation** is different: it collects many small notes over a period instead of one grade, and suggests the grade from them. See [Classroom participation](participation.md).

**More settings…** in the same window opens the full form instead, and the pen in an item's column header opens it later. The column title itself opens the details: a criterion sheet's presentation page, an exam's overview, or the participation log of oral grades. Plain grades have no page of their own; the title only explains that you change them right in the table. It sets the title, type (oral participation, presentation, project work, oral quiz, practical work or a type of your own), category, date, term and weight within its category (1 normal, 2 double, 0 not at all). It is marked as:

- the course's scale (grades or points),
- the other scale (points in a grades course or the other way round),
- **raw points** with a maximum and a grading key (for example 17 of 20 points),
- **symbols** from the grading structure.

For the averages everything is converted to the course's scale: points and grades by the official table (15 points = 0.7, 14 = 1, 11 = 2 … 0 = 6), raw points through the grading key, symbols through their values. A raw-points column shows the grade in the table with the points small beneath it.

**Leave out of the averages** keeps an item in the table without counting it.

**Groups.** Presentations and projects can have groups. In the class list a group gets one grade that every member takes over; change single members afterwards, and their own grade stays. Members who have left the course are skipped. Clearing the group's grade removes it from every member still holding the group's grade. With a [criterion sheet](criterion-sheets.md#teams) you grade groups on the sheet itself.

**Exams** linked to the course appear on their own, with the grade from each exam's grading key. The first time the grades page shows a newly linked exam, it asks which category the exam counts in; the exam category is suggested only for a Schulaufgabe, other exams start in the other category. **Later** asks again on the next visit. The pen in the exam's column header sets its category, weight and term; its title opens the exam. Grades of exams not yet fully graded show in italics and do not count yet. Students must be linked to the course (taken over or synced on the exam's Students page) for their grade to appear. If a student has several graded papers in one exam (say after a re-sit), none counts and the cell shows **?** until you click **Pick paper** above the table and choose the paper that counts.

## Entering grades {#entry}

**In the table.** Tap a cell: a small window opens right there with the student's name, the grade buttons, a note and **All students…** for the class list of that item.

- **Grades**: one row 1 to 6. Once a grade is chosen, **+** and **−** beside it add a tendency (there is no 1+ and no 6−). Tendencies only show; they count as the whole grade. Single grades are always whole: a grade with decimals, typed, imported or from an exam key, a grading key, a criterion sheet or another scale, counts as the nearest whole grade, an exact half as the better one (2.7 is a 3, 2.5 a 2; 10.5 points are 11). Averages keep their decimals, and an exam's statistics keep the exact grades of its key (1.3 stays 1.3).
- **Points 0–15**: six groups like the grades (15–13, 12–10, 9–7, 6–4, 3–1, 0). Tapping a group shows its exact points.
- **Raw points**: a number field up to the maximum. **Symbols**: one button each.
- **With a mouse and keyboard** a field is ready for typing: enter `2-`, `2+`, `11` or a symbol and press Enter. The grade is saved and the window moves on to the next student in the same column. The arrow keys move up and down, Esc closes.

**The class list** is made for the phone or tablet in class:

- **List**: the whole class with a row of grade buttons each; one tap saves.
- **One student at a time**: a large card per student with big grade buttons and an optional note. After each grade it moves on by itself (switch off with **Move on after a grade**); after a bare digit it waits a moment, so you can still tap **+** or **−**, which moves on at once.
- The gear at the top opens the settings of the shown item.

Every grade is saved at once. A notice at the bottom shows what was saved, with **Undo** for a few seconds. Tapping the chosen grade again changes nothing; **✕** removes the grade (it goes to the [trash](trash.md)).

## Import grades {#import}

Grades you already have elsewhere, for example in a spreadsheet, a notes app or Mebis, come in with **Import grades** in the page header, the tile **Import from list…** in **New grade**, or the import button at the top of an item's class list.

**Paste or choose a file.** Three kinds of lists are read:

- **Free text**, one student per line: an optional class-list number, the name, then one or more grades.

  ```text
  1 Anna Berg 2-
  2 Berg, Tom 3+ 2
  Clara Dorn 11
  ```

- **A table or CSV file** with a header row: a column `Name` (or `Last name` and `First name`), optionally `No.` for the class-list number, then one column per grade. A column `Note` or `Comment` right after a grade column becomes the note of that grade.

  ```text
  Name;Oral;Note;Presentation
  Anna Berg;2;good questions;1-
  Tom Berg;3+;;2
  ```

  A table without a header works too (name and grades, separated by tabs or `;`).

- **A Mebis grading worksheet** (CSV download of an assignment): the grade is taken from the column "Bewertung", the feedback becomes the note.

**Preview.** Nothing is saved before you confirm:

- **Every grade column becomes its own graded work.** Choose its type (nothing is preselected); the column header is the title, which you can change. A list without a header is named after the type ("Oral participation", "Oral participation 2"). The date is today; change it later in the item's settings. Started from an item's class list, the first column fills that item and further columns become new ones.
- **Students** are found by name (in any order: "Anna Berg" and "Berg, Anna" are the same); if a row has a class-list number, the number must fit that student too, otherwise the row stays unmatched. The preview lists every matched pair. Rows that match nobody or several students get a student list to choose from, or are skipped.
- **Columns you don't want** can be switched off with **Don't import this column**.
- **Grades are read on the course's scale**, as if typed: `2-`, `2+`, `11` or a symbol. Cells that don't fit the scale are listed and not imported.
- **Existing grades** stay unless you switch on **Overwrite existing grades**; the preview lists each change ("3 → 2").

After the import a notice at the bottom offers **Undo** for the whole import. The list is read only in your browser.

![Importing a pasted list: names matched to the class, type chosen, preview before import](../screenshots/pitch/32-grade-import.jpg)

## Averages and report grades {#averages}

The table always shows the whole course, usually one school year (two for a course over two school years): every grade by date, with a dashed line where a new term starts. After the grades come, for each term, the weighted average of each category (only when there are two or more categories), the term average and the report grade, and, when the structure has it, the average of the whole year with the year's report grade. With a year average, the last term's report grade is the year's: it sits under the school year, and the earlier terms keep their own (mid-year report). Averages have two decimals and are never rounded. The class average is the first row. Students who left the course are greyed out.

The **Report** column takes the grade you decide yourself for the term; it does not change the averages. Until you enter one, it shows a suggestion from the term (or year) average in muted coloured text: on grades, up to x.50 suggests x and from x.56 x+1; between x.51 and x.55 it suggests x+1 with a small arrows icon, because x is still possible. On points it rounds plainly. A report grade you entered has a coloured background.

## Reading the table {#reading}

- **Colours**: every average is tinted in its grade colour (green good, red poor); the grades themselves sit on a small badge in front of the development fill. Provisional exam grades stay uncoloured.
- **Hatched cells**: a grade is missing although at least half of the class already has one.
- **Year average** (or, without one, the latest term's average): the arrow compares the latest three grades with the earlier ones (up = improving); the small number beneath is the distance to the class average, green when better. A red outline and a warning sign at the name mark students at risk. Set the threshold in the grading structure (empty: 4.5 or worse, or below 5 points).
- **Development**: each grade cell is filled in its grade colour, the higher the better, and the fill slopes smoothly into the neighbouring grade, so the row reads as a graph; between two equal grades it stays flat. Empty cells between two grades are bridged in grey without steps. The **Development** column shows the same as a small chart (the dashed line is the class average); with a year average it appears when you open the school year.
- **Class average row**: the first row. The six small bars show how many grades fall on each grade step; its chart shows the class average over time with the range from the best to the worst mark.
- **Columns**: a grade column shows only the type icon and the date; hover it for the title, or click its info icon for the details, the link to its sheet, exam or participation, and **Edit**. Each term's averages are folded into a narrow column coloured like the term average: click the term name to open or close them, and click **Avg** below it to sort. The school year shows only its average (with trend arrow) until you open it; then the distance to the class, the year's report grade and the development appear. The grade columns share the width equally; the table scrolls sideways only when they get too narrow. Courses without a year average open the latest term. Your choice is remembered per course in this browser.
- **Scrolling**: the table scrolls inside its own box that fills the screen; the explanation is at its bottom.
- **Sorting**: click a column header to sort best first, again for worst first, a third time for the class list order. Students who left always stay at the bottom.
- **A student's school year**: click a name for the whole year in one chart, the term and category averages beside the class's, and which quarter of the class the student is in.
- **On a phone** every student is a small card: the name, average and trend at the top (they stay in view while you scroll through the card), then the grades as a strip of tiles by date filled like the table cells (a dashed line where a term starts), and one line with the other terms' averages. A report grade shows in brackets behind its average only where you set it differently from the suggestion; tap an average (the one at the top too) to set the report grade. Tap a tile's icon and date for the same details as in the table. The class card comes first. Tap a tile to change the grade; the list above the cards picks the order.

## Privacy {#privacy}

Grades, notes, titles and groups are encrypted and stored where your results live: on the server in “everything on the server” mode, only in this browser in hybrid mode. They move along when you [switch the storage mode](settings.md#switching), are part of a workspace [backup](backup.md), go to the [trash](trash.md) when deleted, and are part of a student's data export and erasure in **History**.
