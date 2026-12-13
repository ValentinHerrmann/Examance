---
editLink: false
---

# Collected grades {#collected-grades}

A **collected grade** combines many small results, such as a short quiz in most lessons, homework checks or Artemis exercises, into one grade in the [gradebook](gradebook.md). Each result is a **part** with points; the percentage over all parts becomes a grade through the grading key. Rules decide how a part counts for a student who was absent on the quiz day or in the lesson before.

Create one in the gradebook with **New grade → Collected grade**. It opens on its own page with the tabs **Scores** and **Settings**; the gradebook shows the result like any other grade and opens the page when you tap its column.

## Parts and points {#parts}

- **Add part** asks for a title, the date, the maximum points and, if needed, the date of the lesson before (see [rules](#rules)).
- Type the points into the table; **Enter** moves to the next student. Decimal commas work. Tap a part's header to edit or delete it.
- An empty field without an absence counts as **0**. For a student added to the course later, parts before the day they joined do not count.
- **To check:** entries that do not fit together are marked red and counted above the table: absent on the quiz day but with points, or there on the quiz day but with no or 0 points. That way a forgotten absence or a missing score stands out.
- The last column shows the percentage and the grade. Tap it to type a grade by hand; clear the field to compute it again. A hand-set grade is marked with a pen.
- On a phone each student is a card with their parts.

Every change can be undone from the notice at the bottom.

## Rules for absences {#rules}

The menu (⋮) in a cell marks a student **absent on the quiz day** or **absent in the lesson before**. Absences are kept as dates, so one mark applies to every part on that day.

Under **Settings** you choose for each of the two cases how the part counts:

| Rule | Maximum points | Points achieved |
|---|---|---|
| Count normally | count | count (missing = 0) |
| Do not count | do not count | do not count |
| Do not count, points as bonus | do not count | count |
| Count half, points as bonus | half | count |
| Count only if better | count | count, but only if the part is above the student's own percentage over the other parts |
| Own rule | 100 %, 50 % or 0 % | yes or no, optionally "only if it helps" |

By default a part missed on the quiz day does not count, and one after a missed lesson counts normally.

**Lesson times**: tick your lesson days and enter the periods (for example `5-6`). The lesson before a part is the latest lesson day before its date; change it per part when a lesson was cancelled or a holiday came between. The periods matter for [imported absences](#absences): a partial day counts only if it touches your lessons.

The grading key, weight and category are in the same tab; changing them recomputes every result.

## Import scores {#import}

**Import scores…** reads:

- **File**: a score export from Artemis (CSV) or Mebis. Each score column becomes a part; Artemis' `Max` row gives the maximum, its sums and averages are skipped, and students are matched by Artemis login first, then by name.
- **Paste**: a list with a name and one column of points per part.
- **Artemis**: connect to your Artemis course, tick its quizzes and load their results directly. Artemis gives each result in percent; it becomes points with the part's maximum, to one decimal like Artemis' own export. Reading from Artemis needs no permission from your administrator.

For every column choose a new part or an existing one. New parts need a **date**: enter it by hand, it is never guessed from the file (Artemis quizzes bring their own). The preview shows which rows were matched, lets you assign the others, and lists differing scores, which are only overwritten if you switch that on.

## Import absences {#absences}

**Import absences…** reads your school's absence report (CSV with name, first name, from and to dates). Examance keeps **only** the days a part was written and the lessons before it, for students of this course, as bare dates. Reasons, kinds of absence, other days and other students are never stored, and the file itself is not kept. The preview shows only counts.

A partial-day absence ("excused periods 3 to 4") counts only if those periods overlap your lesson periods on that weekday. Add parts first, then import; after adding more parts, import the report again.
