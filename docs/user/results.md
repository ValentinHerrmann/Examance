---
editLink: false
---

# Results and analysis

Each exam ends with three steps in the sidebar: **Results** shows the grade distribution, key figures and borderline cases, **Review** hands the graded exams to the students (tab **Send to students**, see [Share results](#share)) and collects their objections (tab **Objections**), and **Export** exports the overview sheet, graded exams and more for your records, see [Export](#archive). **Analytics** in the navigation bar combines several exams. Both read the same encrypted results; nothing is computed on the server.

![Exam results](../screenshots/pitch/08-results.jpg)

## Grading key {#grading-key}

The grading key decides which percentage earns which grade (1 to 6). You edit it on the **Results** step, beside the distribution (below it on narrow screens); changes show in the charts immediately and are stored with **Save**, which appears once you change something. Choose a preset or set your own thresholds:

| Preset | Grade 4 from |
|---|---|
| **Standard** | 50 % |
| **Upper secondary** | 40 % |
| **Even split** | evenly spaced thresholds |
| **Custom** | your own minimum percentage per grade |

While grading, the current grade and the points to the next grade are shown live. The statistics use the same key.

## Exam statistics {#distribution}

Three charts show how the class did. All of them read from the **best result on the left** to the worst on the right, and colour their bars by grade (1 dark green to 6 dark red).

1. **Grade distribution**: always the full scale 1 to 6, even where a grade does not occur. A grade nobody reached is information too. Borderline cases are set off in a darker shade: **"+"** at the top of a bar (just below the better grade), **"−"** at its foot (just above the worse grade).
2. **Percentage distribution**: every percentage range in equal steps of at most 5 %. The step follows the grading key, so every grade boundary falls on a bar boundary and no bar mixes two grades (for example 2.5 % steps for the standard key with boundaries such as 62.5 %). Ranges name the upper bound first (100–85 %), matching the axis.
3. **Combined chart**: the percentage bars in front of the grade bars, each grade bar captioned with grade, label, count and share. A strip above it marks the **average (●)** and the **median (◇)** and shows average ± standard deviation as a bracket; a faint curve behind the bars shows the normal distribution with these values for comparison.

Fixed labels (grades, grade names, ranges) are grey; values that change while you are still grading (counts, shares) are white. Where bars are too narrow to label, a label stays at every grade boundary and the tooltip shows the rest.

### Key figures {#figures}

The row above the charts shows the class **average grade**, the **pass rate** (grade 4 or better; on a 0–15 point key 5 points or more; empty for other keys), the **average score** and the **mean**, **median** and **standard deviation** of the percentages. A click on the name of a figure explains it. Average grade, average points, average percentage and median are tinted in the colour of the grade they correspond to.

### Borderline cases {#borderline}

The **Borderline** tile counts the close calls, and a table below the combined chart lists every submission close to a grade boundary:

- **+** means at most **0.75 points** short of the next better grade;
- **−** means at most **0.5 points** above the lower boundary of its own grade (exactly on the boundary counts as −).

![Borderline cases and the grade distribution](../screenshots/guide/results-borderline.jpg)

Each row gives the points achieved, the boundary in points and the distance to it. Clicking a row opens the submission in grading, still anonymous, under the same number. Useful for a second look before you hand back the exams.

### Partially graded submissions {#partial}

Submissions where not every exercise is graded yet are included with a **provisional percentage**, computed over the exercises graded so far. Those portions are drawn in a lighter tone, so a half-corrected class does not read as a finished result. In the borderline table, the points of the exercises graded so far count.

### Download charts {#charts-download}

The download menu (arrow icon) of each chart saves it as **SVG**, **PDF** or **PNG** with a transparent background and dark text, ready for a light page or a slide. SVG and PDF are vector graphics; PNG is rendered at 8K (7680 × 4320), on iPads and other devices with little memory at 4K (3840 × 2160).

## Export results {#export}

The **CSV export** of the grades, for example for the school's grade management, contains pseudonym, fallback code, name, score, maximum points, percentage and grade.

**Back up / transfer** on an exam (the menu of its card in the exam list, or the exam's **Overview**) with the format **Readable ZIP** bundles one exam into a single ZIP. Pick the parts you need:

| Part | Contains |
|---|---|
| **Graded scans (PDF)** | each submission with the corrections drawn in and the [score boxes filled in](./grading#score-boxes); partly graded ones too (file name with `_teilweise`, ungraded with `_unkorrigiert`); the student's name is printed in red at the top of every page |
| **All graded papers in one PDF (for printing)** | one file, sorted by name |
| **Summary (PDF)** | metadata, grading key in points and percent, average, the combined chart and the student list with points and grades, partly graded ones highlighted |
| **Grades (CSV)** | Excel-compatible grade list |
| **Compiled exam and solution (PDF)** | the task and solution sheets (compiling may take a while) |
| **LaTeX source** | a separate ZIP with exam and solution, their files and logo, ready for Overleaf (compiler XeLaTeX); only with this part can the ZIP be imported again later (without results) |

::: warning Real names, unencrypted
CSV and ZIP contain **real names** and are **not encrypted**. Store them only in safe places and delete them after use. Every ZIP export is logged.
:::

The ZIP has no Mebis option: feedback files for Mebis come only from [Share results](#share).

For an encrypted copy that can be imported again, choose **Re-importable, password-protected backup** instead, see [Backup and transfer](./backup#exam-backup).

### File names {#file-names}

Every downloaded file of an exam starts with the exam date, so a folder sorts by date, followed by subject, class, exam type and number, for example `2026-11-05_Informatik_10a_Kurzarbeit_1_Loesung.pdf`. Files of single students carry the name after it (`…_Kurzarbeit_1_Mustermann_Max.pdf`). Without a complete date the name starts with `0000-00-00`; when subject, class, exam type and number are empty, the exam title follows. The file kinds are German words in every language (`Angabe`, `Loesung`, `Noten`, `QR`, …); umlauts are spelled out (`ü` becomes `ue`) and spaces become `_`.

## Share results {#share}

The **Send to students** tab of the **Review** step gives each student their graded exam. It is a page with four numbered steps: 1 the students, 2 the channel (slips to hand out, e-mail, Artemis or Mebis files) with its setup and the language of the message, 3 protection and options (link protection, key or code in the message, sample solution, grading key, class statistics, validity), 4 preview and send; the send button stays visible at the bottom. Below, the active links are listed and can be revoked, with **Revoke all** for all of them. Details: [Share graded exams with students](./students#share-results).

## The Export page {#archive}

The **Export** step collects what you may want to keep for your records.

**Archive as ZIP** is the main task of the page. Tick what goes in: results first (**Graded scans (PDF)**, **All graded papers in one PDF (for printing)**, **Summary (PDF)**, **Grades (CSV)**), sources last (**Compiled exam and solution (PDF)**, **LaTeX source**). Everything available is ticked at the start. **Add a backup** adds a separate, password-protected file that Examance can import again (see [Backup and transfer](./backup#exam-backup)). Then start with **Download ZIP**. When the export is finished, the page names the file. The ZIP contains personal data of your students and is not encrypted, so store it as carefully as the exam itself.

**Single PDFs** stand beside it on wide screens and below it otherwise:

- **Results overview sheet** (exam details, grading key, statistics and every student's result).
- **All graded papers (print PDF)**: every graded scan with its annotations in one file sorted by name. Under **Print options** you choose whether each paper begins on a new sheet or the papers follow back to back. If there are objections, you also choose there how they are printed. This part exists only when the Scans feature is on.

Neither file exists until you choose **Create PDF**. The page then shows a preview, **Download PDF** and **Create again**. If you change a print option, the old print PDF is outdated: the page says **Settings changed, create it again.** and no longer offers it.

## Analytics across exams {#analytics}

**Analytics** combines several exams. The page shows first what needs your attention: the key figures, notices, the [exercises](#topics), the [variants](#variant-fairness), the histogram and, at the bottom, the statistics of deleted exams. As long as no submission is graded, it says **Nothing to analyse yet** with **Go to exams**; statistics of deleted exams stay visible. If the page cannot be loaded, choose **Retry**.

The **overall score histogram** sorts all fully graded submissions into 5 % ranges by the share of their exam's maximum points. Like an exam's statistics it shows grade bands, mean, median, standard deviation and a normal curve. Because the exams may use different grading keys, colours and bands follow one reference key (linear, pass mark 40 %).

![Analytics across exams](../screenshots/pitch/09-analytics.jpg)

### Personal statistics {#personal-statistics}

Examance keeps **personal statistics** for every graded exam: the points per exercise and the totals, without names, scans, annotations or any link to a student, shuffled and encrypted so that only you can read them. They are updated automatically while you grade, in both storage modes, and stay on the server even when the results themselves live only in one browser.

They outlast the results: when an exam's retention period ends and its results are deleted, the exam still counts in the analytics and its statistics page shows the charts with the note "personal statistics". The same happens in a browser that does not hold the results of a hybrid account.

- **Deleting all results of an exam** deletes its personal statistics too.
- **Deleting an exam** asks whether to keep them ("Keep in my personal statistics", ticked by default). Kept statistics of deleted exams are listed at the bottom of **Analytics**, where you can delete them.
- **Delete my personal statistics** on an exam's statistics page removes them once no results are left.
- The password-protected backup carries them along.

### Exercises with weak results {#topics}

The table **Quality of exercises and questions** starts with the weakest exercises. Each row names the topic tag, the exams, the average score and the quality status. The exams are links (a deleted exam is plain text), and the exercise name opens the exercise. The figure **Flagged Exercises (< 60%)** leads to this table when it is above 0; when no exercise is below, the table says so. If there are ungraded exercises, **Show All Exercises (Inc. Ungraded)** shows them. Each table has its own switch.

From the results of an exam, **Flagged exercises** leads straight here when the Analytics feature is on.

### Variant fairness {#variant-fairness}

For exercises with [variants](./exercises#variants), analytics compares whether one phrasing was systematically harder than the other. That is the basis for reworking an unfair variant.

![Comparing variants A and B](../screenshots/pitch/09b-variant-comparison.jpg)
