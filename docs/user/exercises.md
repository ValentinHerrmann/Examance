---
editLink: false
---

# Exercise library

Exercises live in your library, not inside an exam. You write each one once, tag it, and reuse it in as many exams as you like. Because every exam remembers which version of an exercise it used, you can keep improving an exercise without touching the analysis of past exams.

![Exercise library](../screenshots/pitch/02-library.jpg)

## Find and organise exercises {#library}

Every exercise is tagged with **grade**, **subject** and **topic**. The filters at the top narrow the library down:

- On narrower screens (an iPad, for example) the filter column is folded into a rail with one icon per filter; a dot on an icon marks a filter that is set. Tapping an icon opens the column only briefly: once you have chosen a filter (picked an option, confirmed the search with Enter), it folds again after a second, never while you type. Escape or a tap elsewhere folds it without a change. The button at the bottom of the rail opens or folds the column for good.
- The numbers next to the topics count only what matches the other filters; topics without matches are hidden.
- **Sort by** orders the list by name, last change, points, grade or subject. Your browser remembers the choice.
- Expand an entry to see, per variant, which exams use the exercise. Click an exam for a short overview, from where you can open it in a new tab.
- **Preview** shows the last compiled PDF. If there is none yet, Examance asks whether to compile it now.

Exercise names are clickable almost everywhere in the app (on the **Exercises** step, while grading, in analytics) and open the exercise straight in the editor.

### Favorites and archive {#favorites}

The library is split into **Favorites** (groups marked with the **star**; they stay under **All** too), **All** and **Archive** (groups you archived with **Archive** at the bottom of an expanded group). The archive starts folded and your browser remembers which sections are open. Archiving hides nothing from exams and deletes nothing; **Take out of the archive** brings a group back. A duplicated or copied group starts without star and outside the archive.

### Several groups at once {#bulk}

Every exercise group in your own library has a checkbox; the box in the toolbar above the list selects every group the filters show (a filter change drops hidden groups from the selection). For the selected groups you can:

- **Edit** topic, grade and subject of all of them; names stay per group. As for exams, a field shows the shared value or "Various values", only changed fields are applied, and the dialog lists every change per group before you apply it. The change applies to every variant and version of a group.
- **Favorite** / **Archive** mark or unmark all of them.
- **Export** them as one ZIP.
- **Share** or **Stop sharing** them (greyed out with the reason if sharing is not enabled for your account). Groups you copied from others are never shared as your own.
- **Delete** them with all variants and versions as one trash entry. Groups that an exam uses are listed and kept; remove them from those exams first.

## Getting started without LaTeX {#without-latex}

Examance typesets exercises with LaTeX, but you don't have to learn LaTeX to work with it:

- **The template does the layout.** The header, QR field, score boxes, exercise titles and the solution sheet come from the exam template. You write only the text of the exercise and its solution.
- **Snippets by click.** [Insert LaTeX snippets](#snippets) adds solution fields, points, formulas, tables and subject drawings (such as a tree diagram, a circuit or a structural formula) with placeholders you just fill in.
- **Type on the page.** With LaTeX in the browser (the default), you click into the preview and type there; the page follows within about half a second. See [The editor](#editor).
- **Multiple choice without code.** Write choice exercises in a form: options, correct answers, deduction. See [Multiple choice](#multiple-choice).
- **Start from ready-made exercises.** Take over exercises from your department ([Sharing](./sharing)), duplicate one from the [example data](./index#example-data), or let [your AI agent](./agents) or an [AI chat](#ai-prompts) write a draft.
- **Errors are explained.** If an exercise doesn't compile, Examance names the line and the likely cause, see [When compiling fails](#compile-errors).

If you know LaTeX, write as usual: the exercise and its solution live in one source, every `\BE` is a point ([Score](#score)), and the library can be [exported as readable LaTeX](#export) at any time.

![Snippets by click in the exercise editor](../screenshots/story/latex-editor.jpg)

## The editor {#editor}

Each exercise is a LaTeX fragment with a live PDF preview next to the source. Name, topic, grade and subject sit in the header of the editor. The name is printed as the exercise title exactly as you type it; tick **Use LaTeX in the title** to use LaTeX commands in it (then escape special characters like `_ & # %`). An exam can switch this on for all its titles ([Exams](./exams)).

- **Ctrl + F** opens search, **Ctrl + H** search and replace (**⌘** on a Mac).
- **Live Preview PDF** compiles the exercise and shows the task sheet and the solution. The first result unfolds the preview; once you fold it, recompiles while you type leave it folded until you open it or press **Live Preview PDF** again. With the local engine, a compile after an edit typesets only the part after your change again, so the preview usually updates in about a second. After the first compile, the local engine also recompiles by itself as you type, so the page follows your typing; an error keeps the last good PDF on screen.
- **Edit in the preview**: with LaTeX in the browser, the preview works like a second editor. Your cursor shows as a blinking line in the pages. A click puts it there (beside a line, at its start or end), a double click selects a word, a triple click the line, and dragging selects. To move the pages instead, hold Space while dragging, or drag with the middle mouse button; the wheel and trackpad scroll as usual. After a click on the page the cursor in the code lights up briefly, so you find it there at once; after a click in the code the cursor on the page pulses. What you type goes into the LaTeX at that place, and the page follows within about half a second. Clicks land on the clicked character even right after typing, while the page still shows the previous state; in formulas and drawings the cursor goes to the clicked word. While the solution pane is closed, only the task sheet is compiled; opening it brings the solution up to date. Text the template generates (header, score boxes, exercise titles, the multiple choice frame) shows a short hint instead, since it is not part of your exercise. On a tablet a short tap places the cursor and opens the keyboard, a long press selects the word; swiping and pinching still scroll and zoom. When the server compiles, a click moves the cursor in the code instead, and you type there.
- **Drawn pages or exact PDF**: with LaTeX in the browser, the preview header offers **Drawn pages** (fast: the pages are drawn straight from the typesetting, so they appear as you type) and **Exact PDF**. The choice is remembered for your account, drawn pages are the default, and the same switch is in **Settings → LaTeX and printing** under LaTeX compilation (greyed out while the server compiles). A page that cannot be drawn shows the matching page of the exact PDF. Download and print always use the exact PDF.
- **Saving**: an existing exercise saves itself two seconds after your last change; next to the **×** in the top right corner an icon shows the state (spinner: saving, tick: saved, warning sign: failed; tap or hover it for the details). Images and files are saved along with the exercise. The **×** saves whatever is still pending before closing. If a change cannot be saved (no name, say, or a multiple choice question without a correct answer), Examance asks before closing whether to discard it. A new exercise and a new version are still created with the **Save** button.

![Exercise editor with live preview](../screenshots/pitch/03-exercise-editor.jpg)

### Snippets and subject palettes {#snippets}

**Insert LaTeX snippets** above the source offers ready-made building blocks:

- **Generic**: solutions, scoring units, formatting, page breaks.
- **Subject tabs** for mathematics, computer science, physics, chemistry, biology and languages & humanities: for example tree diagrams, class diagrams, circuits, structural formulas or Punnett squares.

One click inserts the snippet at the cursor; you overwrite values and labels in its placeholders. This is one snippet each from mathematics, computer science, physics, chemistry, biology and languages & humanities, as typeset:

![One snippet per subject: the button and the typeset drawing](../screenshots/guide/snippets.jpg)

The exam template already loads the packages these snippets need (such as `chemfig`, `mhchem` and `circuitikz`), so you never have to add them yourself.

## Score {#score}

An exercise's score is counted from the **scoring units** in its source:

| Command | Counts |
|---|---|
| `\BE` | 1 point |
| `\hBE` | ½ point |
| `\qBE` | ¼ point |
| a correct option of a multiple choice question | 1 point |

![The Score and structure dialog](../screenshots/guide/exercise-score.jpg)

Put a scoring unit where the solution earns the point: the solution sheet shows them as ticks, so whoever grades sees exactly where the points are.

The **Score and structure** button above the source shows the current score. It opens a dialog that explains how the score is made up and lets you **fix** it to a set value instead. Clear the field to go back to counting.

### Part exercises {#parts}

**Add part** splits an exercise into a), b), c). Each part gets its own subtitle and score box on the sheet. The parts add up to the exercise's score; a single part's score can be fixed as well (an empty field counts that part's scoring units). When grading, you can award the points per exercise or [part by part](./grading#parts).

### Requirement levels and competencies {#requirement-levels}

You can set a requirement level (AFB) and competencies for the whole exercise or for each part:

- **AFB I**: reproduction
- **AFB II**: reorganisation and transfer
- **AFB III**: reflection and problem solving

They are stored in the source (as `\AFB{…}` and `\Kompetenz{…}`), appear only on the solution sheet, and travel with the exercise into variants, copies and archives.

### Page breaks {#page-breaks}

Examance keeps related content together automatically:

- an exercise's title, introduction and pictures stay on one page with part a);
- a part is never split as long as it fits on one page;
- a picture stays with the text after it.

Pages break between parts. Where that doesn't suit you, `\Seitenumbruch` (in the **Generic** palette) forces a new page at that spot. Page breaks *between exercises* are set on the exam's **Exercises** step, see [Creating an exam](./exams#page-breaks).

## Variants and versions {#variants}

- **Variants** are equivalent phrasings of the same exercise, for example for groups A and B. They share grading and statistics, so you can compare them later ([variant fairness](./results#variant-fairness)), but they make copying from the neighbour harder.
- **Versions** keep the revision history. Saving a reworked exercise creates a new version; exams that used the old version keep it, so their analysis stays valid.
- **Duplicate** creates a separate, unshared copy of the whole group: the current version of every variant, with its files. Use it to start a similar exercise without touching the original.

## Multiple choice {#multiple-choice}

An exercise can be **free text**, **single choice** or **multiple choice**. Tick-box exercises store their options, the correct answers and an optional **penalty** per wrongly ticked option (0 means no negative marking). The penalty applies only to multiple choice: each wrong tick costs it, but every question scores at least 0 points, never less, however many wrong ticks it has. A multiple choice question earns **1 point per correctly ticked option**; a fixed score for the question (**Score and structure**) does not rescale that, it only caps the total. A wrong single choice scores 0.

- Up to 26 options per question. Options are LaTeX like the question: `$x^2$` prints a formula, and `\&` or `\_` prints the character (a plain `%` is printed as a percent sign).
- **Answer option columns** sets how many columns (1–10) the options are printed in.
- **LaTeX code** opens the generated LaTeX for editing when the structured editor isn't enough. The options and the answer key are always read from that LaTeX.

Ticked boxes are detected automatically when you import the scans, see [MC verification](./scanning#mc-verification).

Several tick-box exercises can be combined into an **MC group** on the exam's **Exercises** step. That is purely a layout choice for the printout, see [MC groups](./exams#mc-groups).

![Multiple choice editor](../screenshots/pitch/03b-mc-editor.jpg)

## Images and files {#files}

Attach the files your source references, for example figures for `\includegraphics`. PNG, JPEG and PDF work; **SVG is not supported**, convert it to PDF first.

A missing graphic does not abort the run: the PDF is still produced, and the missing file is reported. Check the preview before printing.

## LaTeX packages {#packages}

Packages come from three places, and Examance loads every package only once:

1. **The template** already loads a broad set, including TikZ libraries such as `arrows.meta`, `automata` and `positioning`. **Settings → LaTeX and printing → LaTeX packages** lists them. Packages for special subjects (chemistry, circuits, UML class diagrams, structograms, source code, SVG images) are loaded only when an exercise uses their commands, which keeps compiling fast; switch **Always load all subject packages** on in the settings if you need them everywhere.
2. **Your account**: in the same settings section you add packages and TikZ libraries for every exam, and pass options to template packages (for example `dvipsnames` for `xcolor`).
3. **One exercise**: **Packages of this exercise** in the editor stores a `\usepackage` line at the top of the source, so the package travels with the exercise. You may also write such lines by hand.

Packages are not set per exam: an exam uses the packages of your account and of its exercises.

Options are merged, so no option clashes occur. If two exercises set the same option differently, **Result** shows the conflict and which value applies.

Not supported:

- `inputenc` and `fontenc` (they only work with pdfLaTeX; Examance uses XeLaTeX),
- `paralist` (clashes with `enumitem`; `enumerate` is replaced by `enumitem` as well),
- options for `geometry`, `hyperref` and `eso-pic`, which the page layout and the answer-sheet recognition rely on.

You can upload your own packages as a `.sty` file attached to the exercise.

## When compiling fails {#compile-errors}

If the PDF cannot be produced, the error message names the **exercise** and its **line** in the exercise editor wherever possible. Below it:

- the **likely cause**, where Examance recognises it (an unknown command, a missing `$`, unbalanced braces, …);
- **Full LaTeX log**, to read, copy or download the whole log;
- **Create prompt for AI chat** (see below).

![A compile error with its likely cause](../screenshots/guide/exercise-compile-error.jpg)

## Help from an AI chat {#ai-prompts}

Examance never sends anything to an AI service itself. It prepares a prompt that you copy into an AI chat of your choice:

- **After a compile error**, **Create prompt for AI chat** explains to the chat how Examance builds the document, which template commands exist and what the compiler reported. The code of the affected exercise is included only if you tick the box for it. Student data is never included.
- **While writing**, **Create AI prompt** in the header of the code editor opens a dialog. Describe what the AI should do (a variant with other numbers, an extra part, a new exercise on a topic, …). The prompt contains the template commands, the available packages, the names of the attached files and, while the box is ticked, the current exercise code. Paste the LaTeX from the answer back into the editor.

![Preparing a prompt for an AI chat](../screenshots/guide/exercise-ai-prompt.jpg)

## Report a layout problem {#layout-reports}

If a PDF looks wrong or fails to compile although the code seems right, use **LaTeX error** (with the bug icon) in the header of each PDF preview (in the exercise editor, on the exam's **Exercises** and **Print** steps and in the preview dialogs):

1. Briefly describe what is wrong and what it should look like.
2. With your consent, the LaTeX code, the PDFs and the files are sent **unencrypted** to the administrators of your installation.
3. A separate, optional tick (off by default) allows publishing the report as a public GitHub issue. It holds your description as you type it, the kind and position of the error, the compile engine, the app version and the date of the report, and the LaTeX code with all exercises including their titles, solutions and the names of included files. In exams, the exam header (name, class, date, subject, exam type, number, info text) and the heading and note of the writing space are placeholders. Your name and e-mail address are not added.

Once the problem is resolved, you get an e-mail, possibly with a note.

## Export and import (ZIP) {#export}

- **Export (ZIP)** on an exercise group downloads its current exercises as readable LaTeX: one folder per exercise with `exercise.tex` and its files, a document with all exercises of the group and a `manifest.json` with the metadata. Optionally add the bundled LaTeX files (`.sty`) and the compiled PDFs (task sheet and solution; compiling many exercises can take a few minutes).
- **Export library** downloads all your own exercise groups with their files and the bundled LaTeX files as one ZIP, without PDFs. You can upload the folder to Overleaf or compile it locally with XeLaTeX (see the included `README.txt`).

Both ZIPs can be read back with **Import** (workspace menu, exam list or exercise library), also into another Examance installation. Exercises, variants and files are created; unchanged exercises that already exist are skipped, and the variants of a group stay together.

To back up exams and results as well, use a [workspace backup](./backup) instead.

## Sharing with colleagues {#sharing}

If your installation allows it, you can share exercises with all accounts of the installation, copy what others share, and propose improvements back. See [Sharing exercises](./sharing).
