---
editLink: false
---

# Creating an exam

An exam is a selection of exercises from your library plus header data, a grading key and a few layout options. Examance typesets it as a print-ready PDF whose cover page has an empty **QR Code** box: each student sticks a QR name sticker into it (see [QR stickers](./students#qr-stickers)), so the scans can later be assigned automatically and anonymously.

## Create a new exam {#new-exam}

**New exam** (in the exam list or on the home page) asks only for the header data, creates the exam and opens it on the **Exercises** step with the exercise library. The exercises, their order, MC groups and the preview are done there; how the printed exam looks is set in the next step, [Layout](#layout).

### Header data {#header}

**Subject**, **class**, **exam type**, **date** and **number** appear on the cover sheet. They are exam content and are therefore always printed in German, whatever language the interface is in.

These fields, the teacher name, the printed class, the titles of exercises and MC groups and the writing space's heading and note are printed exactly as you type them: `_`, `&`, `#`, `%` or `$` appear as they are. To use LaTeX in them (a formula with `$x^2$`, bold text with `\textbf{…}`), switch on **Use LaTeX in titles and header** under **Text format** on the exam's **Layout** step. It covers this exam's header, writing space and every exercise and group title printed in it; a single exercise can also switch it on for its own title in the [editor](./exercises#editor). With the switch on, special characters must be escaped (`\&` prints &); a `%` on the last line still prints as a percent sign, and unbalanced braces or a trailing `\` print the text literally. The **info text** is always LaTeX. In Examance itself (title, lists, file names) the text shows as you typed it.

The **title** is made from these details (for example "Kurzarbeit 1 · Informatik 10a · 05.11.2026") and follows them while you edit. It is shown in Examance only, not printed. Click the pen next to it to set your own title: it is then marked **custom title** and no longer changes with the details; ↺ makes it generated again.

The **printed class** (`\Klasse` on the cover sheet) is made from grade and class (10 and a give "10a") and shows as a small line under the **Class** field ("Printed: 10a"). Click it to print something else instead, for example "Q11 Inf"; it is then marked as your own entry, and ↺ goes back to grade and class.

**Save** and **Discard changes** appear only once you have changed something.

The optional **topic** (for example "Recursion") organises your exams in the overview, where you can filter and search by it. It is never printed. The overview can also be sorted by date, title, grade or subject. How the filter column folds into a rail of icons on narrower screens is described under [Exercise library](exercises.md#library).

To change the header data later, edit them directly in the **Details** card on the **Overview** and choose **Save** (**Discard changes** goes back; leaving the page with unsaved changes asks first). The card holds only the exam's details: title, test type, grade/class, date, working time in minutes, number, subject, teacher, topic and the retention date. The retention date lies between today and the latest date this server allows (10 years ahead unless the operator changed it); the field names the limit when a date is outside. Layout settings are in the [Layout step](#layout), the grading key under [Results](./results#grading-key).

## The exam's steps {#steps}

Each exam has a sidebar (on a phone: the menu) with numbered steps. Every step has a badge showing where you stand (hover it for what it counts): the number of exercises, students or scans, the printed **Print** jobs, what is still open in **Digital grading** (MC checks, AI suggestions, ungraded exams), shared results (in red, the number of result e-mails that did not arrive). The number before a step's name is only its place in the flow; the ⓘ beside the exam details explains this. Steps 5A–6A (scans, digital grading) and B (paper grading) are alternatives: use B for a class graded on paper, without scans; you never need both. If you switch off **Grade in Examance** in the Layout step, steps 5A–6A stay in the list but are greyed out with the reason, and **Next** from **Print** goes to B. On the exams list, every step of an exam is shown in its card and opens that step. At the top right of every step page, next to the exam name and the step title, a **Next: …** button leads to the following step; explanations sit behind the ⓘ icons.

| Step | What you do there |
|---|---|
| **Overview** | Details and key figures of the exam, see [below](#overview) |
| 1 **Exercises** | Exercises and preview, see [Assemble the exercises](#assemble) and [Typeset](#typeset) |
| 2 **Layout** | Everything that changes how the exam looks, with a live preview of a sample exam, see [Layout options](#layout) |
| 3 **Students** | The class list, see [Student data](./students#student-data) |
| 4 **Print** | Create the PDFs and the QR codes, see [Print](#print) |
| 5A **Scans** | Import the scanned sheets, see [Scanning and assignment](./scanning) |
| 6A **Digital grading** | Tabs **Check MC** (multiple choice readings, see [Check MC detections](./scanning#mc-verification)), **By exercise** (grade one exercise for all students, see [Grading by exercise](./grading#by-exercise)) and **Whole exams** (see [Grading](./grading)) |
| B **Paper grading** | Instead of 5A–6A: enter points for papers graded on paper, without scanning, see [Classes graded on paper](./grading#paper) |
| 7 **Results** | Grade distribution, key figures and borderline cases, see [Results and analysis](./results) |
| 8 **Review** | Tabs **Send to students** and **Objections** (for scanned exams also objections by exercise), see [Share results](./results#share), [Objections](./students#grading-review) and [Objections by exercise](./grading#objections-by-exercise) |
| 9 **Export** | Overview sheet, graded exams and more for your records, see [The Export page](./results#archive) |

On every step page only one button is filled: the task of the step while it is open (for example **Create print files** or **Select Scan Files (PDF only)**), then **Next: …**. While data is loading or an upload runs, none is filled.

## Overview {#overview}

**Overview** (the first entry of the sidebar, unnumbered) shows a few key figures (points, average, grading key), the exam's details and, at the bottom, the **Workflow**: every step in order with its badge, each one a link; the step you most likely need next is highlighted. **Continue: …** (followed by the step's name) opens that step. The **Details** card edits the header data in place. The **⋯** menu (**More actions**) holds **Back up / transfer**, **Timer**, **Duplicate**, **Delete Submissions** and **Delete** (the exam). **Back up / transfer** packs the exam as a readable ZIP or a password-protected backup that Examance can import again, for moving or sharing it (see [Export](#export)); to keep the results for your records, use the **Export** step instead.

![Overview of an exam](../screenshots/pitch/04e-exam-overview.jpg)

## Assemble the exercises {#assemble}

On the **Exercises** step, the **Exercises** tab lists the exam's exercises. **Add exercises** picks exercises from the library, with the variant you want for each. **New exercise** writes a new one right there; it is saved to your library and selected immediately.

- The arrows reorder the exercises.
- The total score is recalculated as you go.
- A long exercise simply continues on the next page; its heading always stays with its first lines.

![Picking exercises for an exam](../screenshots/pitch/04-exam-builder.jpg)

### Page breaks between exercises {#page-breaks}

To start an exercise on a new page, use **Insert page break** between two exercises. The break belongs to the exercise below it and moves with it when you reorder. Page breaks *inside* an exercise are set in the exercise itself, see [Page breaks](./exercises#page-breaks).

![Exercise list of an exam with an MC group, page breaks and extra solution space](../screenshots/guide/exam-exercises.jpg)

If you change page breaks after you created the answer-sheet template for MC detection, create the template again.

### MC groups {#mc-groups}

Several tick-box exercises can be printed together as an **MC group**. Create and edit groups on the **Exercises** tab (**MC Groups**). An exam can hold any number of groups of any size; each question belongs to at most one group.

In the exercise dialog, tick the questions on the **MC Groups** tab and give the group a title. **Apply Exercises and MC Group** adds the group together with the other exercises. To build several groups in one go, click **Add MC group to exam** after each one.

The group's **scoring text**, printed on the solution, is LaTeX too (`$\geq$` prints ≥; a `%` starts a comment, except on the last line, where it prints as a percent sign). Unbalanced braces or a trailing `\` print the text literally; the editor warns about it.

Groups are layout only: grading and statistics stay strictly per question.

## Groups and retakes {#versions}

One exam can be printed in several **versions**: groups **A** to **D** so that neighbours cannot copy, and up to nine **retakes** (**N**, **N2** … **N9**) for students who missed the exam. All versions belong to the same exam: exam details, layout, grading key, students, results and statistics are shared. Each version has its own exercises, MC groups and page breaks; a retake can also have its own date.

- **Add a group:** in the **Exercises** step, click **Add version** beside the version tabs and choose **Add group**. The new group starts as a copy of the version you are looking at; where your library has another variant of an exercise with equal points, it is used instead.
- **Add a retake:** You find it as **Add version** → **Add retake** on the **Exercises** step and as **Create retake** on the **Students** and **Print** steps; all three open the same dialog. The retake starts as a copy of the first version. Pick who writes the retake (preselected: students without a paper). Everyone else without a planned version is set to the first version, so already scanned papers never need a manual change. After that, **Export** lists every version, so a retake can be downloaded on its own.
- **Structure check:** groups should have the same structure and the same points per exercise. If a version differs from version A (number of exercises, points of an exercise, or the shape of an MC block), a warning lists the differences. Printing is never blocked.
- **Printed title:** with two or more versions the title line gets the letter, e.g. "1. Schulaufgabe in Informatik – B". An exam with a single version prints exactly as before.
- **Page codes** are switched on automatically and cannot be turned off while there are several versions: they tell the scan which version a page belongs to. Version A keeps the codes it had before. You can scan the papers of all versions in one upload; every page is sorted into its version by itself.
- **Students:** on the **Students** page you can plan which version each student writes. Personalised copies need a version for every student; plain sheets and stickers don't. What is scanned decides in the end: if a student wrote another version than planned, the scan shows a note and the scanned version counts. **Assign versions** hands out versions to many students at once: alternating in class-list order (A B A B …, as they sit), in blocks, or randomly, either to students without a version or to everyone. Students who already handed in a paper keep their version. **Create retake** picks the students without a paper, creates the next retake and assigns them.
- **Print:** the **Print** step lists the versions with their students and whether each is compiled. Nothing is compiled until you press a button: the arrows icon in a version's row compiles exactly that version and shows it, **Compile all** compiles every version that is not up to date, and the eye icon shows a version's compiled sheet (only that version). **Compile all and create print files** compiles every version and shows the print files of all versions: the personalised copies in the chosen order, or every version's task sheet one after the other. The list sits above the print plan, so the preview keeps its full height. The print jobs offer the task sheet and the solution per version, labelled with how many copies to print. Personalised copies come either as one file in class-list order (each student in their own version, so the stack runs A B A B …) or as one file per version.
- **Results:** every paper is graded against the exercises of its own version, with the same grading key. The **Results** step filters by version, shows a version column (also in the CSV) and compares the versions' average results per exercise, so you can see whether one group had it harder.
- **Delete a version:** only a version without results can be deleted.

## Layout options {#layout}

The **Layout** step (step 2, between **Exercises** and **Students**) holds every option that changes how the printed exam looks. Beside the options a preview shows a **sample exam** (not your own content) with your options applied: one page large and every page of a copy as a small numbered thumbnail, grouped by sheet. From wide screens on, the preview fills the screen beside the options and never scrolls; the page shrinks to fit. The pages are the cover, exercise pages, the last page, your extra pages and the **filler pages** that top every copy up to whole sheets (empty writing pages). Point at an option to highlight its element on the page shown; click or tab into an option and the preview moves to the page it changes; click a thumbnail to show that page large. The sample shows your own info text, a header with 30 minutes of working time plus 5 minutes of reading time and a sample student, Max Mustermann, with a 20 % time extension. Numbered badges on the page match the panel beside it, which explains each element and says **where the name is**: on the sticker (small, above the QR code), on the cut-off corner of a personalised copy, or on the handwritten name line, and whether it is still on the paper you grade. When your exam has been previewed in the **Exercises** step, a line below says how many pages and sheets your own exam has. Order of the options: preset, grading and scan aids, print form, cover, every page, writing space. Each row shows small tiles with the label on the left; the line below a row explains the chosen option, or the one you point at. Every change is saved by itself; the card header shows an icon (spinner: saving, tick: saved, warning sign: failed; tap or hover it for the details). Changes only show in the PDF after you compile again.

**Templates** at the top set every option on this page except the logo; all of them stay editable afterwards. The page shows which template matches your settings, or "custom settings" if none does (info text and the space for further answers never decide the match).

- **Examance, personalised booklet**: every scan aid, one folded A3 booklet per student with its printed QR code, no name line.
- **Examance, anonymous**: every scan aid, identical double-sided A4 copies and a QR sticker on every sheet.
- **Anonymous on paper**: graded by hand; a QR sticker on the cover and the name on the cut-off corner, double-sided A4.
- **Classic on paper**: graded by hand; no scan aids and no QR code, double-sided A4, students write their name.

All four start with squared writing paper, no extra pages and the multiple choice correction hint. The templates belong to your account and you can change them: the **⋮** button beside a template offers

- **Save current settings here**: the template takes every option of this page except the logo, including the info text and the space for further answers. Your other exams do not change.
- **Rename…**: your own name and short description.
- **Reset to default** (only for a changed template): name and settings of the default come back.

When a template brings its own info text or space for further answers and your exam already has a different one, Examance asks whether to replace it or keep yours. The default templates never change these texts.

Below them the options are grouped:

- **Grading and scan aids**: corner markers, cut corner, [page codes](#multi-sheet) and the booklet's fold strip, each on or off, see [below](#digital-grading).
- **Print form**: [stickers or personalised copies](#multi-sheet-print), double-sided A4 or booklet, and the stickers per student (stickers only, and only with a QR box on the cover).
- **Cover**: the [name choice](#name-line), info text and the [logo](#logo-packages).
- **Every page**: the [multiple choice correction hint](#mc-hint) and the [font size](#font-size).
- **Writing space**: paper, [extra notes and extra pages](#extra-paper).

![Layout step with templates and the preview](../screenshots/pitch/04c-exam-layout.jpg)

### Font size {#font-size}

**Font size** sets the base size of the whole exam and its solution: **10 pt** (default), **11 pt** or **12 pt**, for example for students with extra accommodations. Headings and smaller text grow with it. Exercises are written and previewed at 10 pt, so a larger size can break their layout: lines wrap differently, and tables, figures and answer fields can grow wider or move to the next page. Check the preview of the whole exam before you print.

![Font size in the layout step](../screenshots/pitch/44-exam-font-size.jpg)

### Grading outside Examance {#digital-grading}

Each scan aid is a switch of its own under **Grading and scan aids**; a switched-off aid leaves its room empty, everything else stays exactly where it is:

- **Corner markers**: the four black squares the scanner aligns each page by. They are what grading in Examance needs: switch them off if you only create the exam with Examance and grade it on paper. Scanning, MC check and digital grading are then greyed out (never hidden), and **Next** from **Print** leads to paper grading.
- **Cut corner**: the grey corner with its dashed cut line and scissors on every page. Personalised copies always keep it, because the name and key are printed there.
- **Page codes**: a small QR code on every page. Without corner markers they are still printed (on personalised copies they name the student) but only read when scanning in Examance.
- **Fold strip**: the grey strip along a booklet's fold, where you cut it open for scanning (booklets only).

Only the corner markers are technically required for grading in Examance; without them the Layout step shows a warning. The other aids make cutting and scanning easier. **Turn on all scan aids** switches every one of them on at once.

 **Personalised copies still work**: each copy gets its printed QR code, and the student's name and personal key sit on the corner you cut off before handing out, so you grade anonymously on paper (preset **Grade anonymously on paper, personalised**). Paper grading and the statistics stay available.

### Name choice {#name-line}

What the cover offers for the student's name depends on the grading choice:

- With corner markers on (grading in Examance) or with personalised copies: **QR code only** or **QR code and name line**. The QR code box stays where it is either way, so scanning and assignment work as before; with a name line only the initials field inside the box is dropped.
- With grading off and stickers: **Name line only**, **QR box only** (anonymous; you match the results to students later by the QR code, for example outside Examance), or **QR box and name line** (for example to send results with DiRueLei). Without a name line, page 1 keeps the QR sticker box with its initials field.

Existing exams that are graded on paper keep their name line.

### Cut-off corner {#cut-corner}

Every exam keeps each page's **outer top corner** free: top right on odd pages, top left on even ones. The header is mirrored on even pages. On the plain exam PDF the corner is empty and lightly tinted grey. When you print the QR codes [directly onto the exam copies](./students#printed-copies), page 1's corner carries name and personal key, and a dashed line with two small scissors shows where to cut it off before handing out; every other page shows the same line, so the whole stack is marked. For double-sided and booklet prints you can also cut the whole stack at once with a guillotine. All exams share this layout, so scanning always finds the corner markers in the same places, however the sheets were printed.

The text, and on page 1 the QR box and the information next to it, run out to the corner markers. Page 1's header shows the logo, then the title with course, date, working time and teacher in one line under it; the other pages show the title and "Seite X". The score table fills the strip between the bottom markers.

The sketch shows the usable space on odd and even pages: text area, header, score table, the cut-off tab with its tolerance, and the corner markers. The [PDF](../screenshots/guide/cut-corner-layout-en.pdf) is drawn at true scale on A4, so measurements on a 100 % print are real millimetres.

![Usable space with the cut-off corner: odd page (left) and even page (right)](../screenshots/guide/cut-corner-layout-en.png)

### How to correct a cross {#mc-hint}

**Show how to correct a cross at every multiple-choice task** (**Every page** section of the Layout step) prints one short line at the start of every multiple choice task, in the exam and in the solution:

- **cross** a box to choose an option;
- **fill** the box completely to withdraw a cross;
- **cross just left of** a filled box to choose it again.

![The correction line printed under the MC group heading](../screenshots/guide/exam-mc-hint.jpg)

MC detection reads exactly these marks, see [Check MC detections](./scanning#mc-verification). Turning the option on or off rebuilds the answer-sheet template, so typeset and print the exam again afterwards.

### Logo {#logo-packages}

Every exam prints a logo at the top left of the first page. In the **Cover** section of the Layout step you choose the logo from your settings, no logo, or a logo for this exam only (see [Logo on the exam](./settings#logo)). In the exam overview, every expanded exam shows which logo it prints.

LaTeX packages are no longer set per exam: they come from your account (**Settings → LaTeX and printing → LaTeX packages**, see [Settings](./settings)) and from the exercises themselves (the packages panel of the exercise editor, see [LaTeX packages](./exercises#packages)).

## Several sheets {#multi-sheet}

An exam that runs over several sheets of paper is easier to handle when every page knows who and what it is. The **Every page** section of the Layout step has an option for this, and the printed copies always fill whole sheets:

- **Page code on every page.** A small QR code (14 mm) at the top of every page, on the side of the cut-off corner, just inside the corner marker, tells the scanner which page it is. On [personalised copies](./students#printed-copies) it also carries the student's ID (the short sticker ID or the Mebis or Artemis ID, never the name). So the order of the scanned sheets no longer matters, missing pages are reported and loose sheets find their student. The code is reliable from 200 ppi scans; 300 ppi is better. It is on by default for new exams. Older exams keep their layout until you switch it on; that changes the page layout, so copies printed before no longer match.
- **Whole sheets.** Every printed copy is filled up to whole sheets (an even page count when printed double-sided, a multiple of 4 as a booklet), so each copy starts on a new sheet. The added pages are [extra pages](#extra-paper) for writing. Which multiple applies follows the print form you choose in the Layout step, so the preview on the **Exercises** step leaves these pages out; the Print step shows them. They are scanned, archived and exported like every other page.

How you print these sheets (double-sided or booklet, stickers per sheet) is chosen under **Print form** in the Layout step, see [below](#multi-sheet-print); how the printer is fed is asked in the Print step.

### Printing several sheets {#multi-sheet-print}

The **Print form** section of the Layout step holds these choices; the **Print** step shows them in one summary line with a link **Change in the Layout step**:

- **Personalised copies** or **Plain copies + stickers** (personalised copies also without grading in Examance).
- **How do you print?** **Double-sided (A4, two pages per sheet)** or **Booklet (folded A3, four pages per sheet)**.
- For booklets, the **Print** step asks **Who arranges the pages?** **Examance (A3 sheets, any printer)**: print on A3, double-sided, flip on the short edge, at actual size (100 %, with "fit to page", "scale to fit" and auto-centring turned off), fold along the printed centre line and staple. If your printer prints the sheets off-centre anyway, use **Shift (mm)** below it: print the **Test sheet** once, fold it edge to edge, read where the crease crosses the ruler (right of the centre is positive) and enter that value. It is saved with the exam, and Examance shifts every A3 sheet by it. Or **My printer's booklet function**: personalised copies then download as a ZIP with one PDF per student, which you print one by one.
- **Stickers per student** or sticker spots (only for plain copies + stickers). Double-sided: one for the whole exam (on the cover page) or one per sheet. Booklet: one for the whole exam, one per A3 sheet, or one per A4 leaf after cutting. Stickers on later sheets go onto a faint, unlabelled grey 35 × 35 mm spot at the top of the page, on the side away from the cut corner, over the page header. Personalised copies need no extra stickers: every page code names the student.

**Create print files** typesets what the plan prints (the solution only when **with solution** is ticked; unchanged parts are reused) and makes the sticker sheet or the personalised copies. Each job card then has **Download PDF** and the **printed** tick.

Before it makes personalised copies, the step warns about students without an ID (only their cover carries their code; their other pages are matched by order) and blocks the copies when two students share an ID. Fix both on the [Students page](./students#student-data).

**Booklet cut zone.** Every booklet page has a dashed cut line with six scissors over its height 6 mm from the fold, and a light grey strip between the line and the fold. Sheets Examance arranges also carry a thin solid line exactly on the fold, with heavier ticks at the top and bottom: cut and fold on it rather than measuring from the paper edge, which a printer may have shifted. Nobody writes there, and you can cut the booklet open along the fold anywhere inside this 12 mm band, so a slightly crooked cut does no harm. The text starts 8 mm from the fold. The cut-off corner is cut as before.

How to scan these sheets: [Scan the stack](./scanning#scan).

## Extra paper {#extra-paper}

Some students need more room than the task sheet offers. The **Writing space** section of the Layout step has the options for this:

- **Paper for writing**: **Squared** (5 mm, default for new exams), **Dotted** (5 mm dot grid), **Lined** (8 mm) or **Empty**. It applies to every writing space: the rest of the last page, the extra pages and the extra sheets. The pattern is light grey, so writing over it stays readable.
- **Squared answer fields as dots**: a switch below the paper choice. It prints every squared answer field (the Graph paper quick insert and `\kariert`) as a 5 mm dot grid on the student sheet; the solution sheet is unchanged. The **Dot grid** quick insert always prints dots, whatever this switch says.
- **Heading** and **note** of the writing space (prefilled with "Platz für weitere Lösungen" and a short note, printed in German). They head the rest-of-page area and every extra page; the note stands on the heading's line.
- <a id="extra-space"></a>**Fill the rest of the last page**: the student sheet ends with a writing area between a **minimum** and a **maximum height** in cm. It fills the rest of the last page. When not even the minimum fits, it takes a whole new page instead. The solution sheet does not include it.
- **Extra pages (at least)** (0 to 20): whole pages for writing after the points table, for teachers who prefer a compact task sheet and free paper for the answers. This is a minimum: the printed copy gets more until it fills whole sheets (see [Several sheets](#multi-sheet)). They belong to every copy like any other page: page codes, sticker spots, personalised copies and scanning all treat them as exam pages.
**Extra sheets for stock.** The **Print** step always has an **Extra sheet (stock)** card. **Create print files** also makes one double-sided sheet in the exam's paper; print as many as you like and keep them for any exam. The sheet has no exam title. Its code at the top only says "extra sheet", and the student's QR sticker on the front says whose it is.

**Loose paper works too.** A student can also write on any sheet of paper, as long as it carries their QR sticker. In exams with page codes it is stored after that student's exam pages, and the scan reports it as an appended page.

**Stickers for extra paper.** The sticker sheet has no spare stickers for this. When a student takes extra paper, click **Sticker for extra paper …** on the **Extra sheet (stock)** card, choose the student (or several) and download a sticker sheet with only their stickers; **Already used** skips labels you used before, so one label sheet lasts a long time. This also works with personalised copies, which otherwise need no stickers. A reprint always gives the same code, so the extra sheet joins that student's pages.

**Scanning extra paper.** Scan extra sheets with the exam or later on their own. They always go after the student's exam pages, and pages scanned later are added to that student's existing scan, keeping its grading. The back of an extra sheet has no sticker spot, so it follows its front: scan both sides together.

## Typeset {#typeset}

**Live Preview PDF** typesets the exam and the solution sheet. On wide screens the preview sits next to the exercises and the layout; on smaller screens it is a second tab, **Preview**, beside **Exercises**. The run produces a print-ready PDF. Its cover page has an empty **QR Code** box for the student's QR sticker, see [QR stickers](./students#qr-stickers). Examance never compiles on its own: after you change the exam, the last preview stays visible, marked as outdated, until you press **Live Preview PDF** again. The status line says how long the compile took and whether the server or the browser compiled. Compiled PDFs stay encrypted in this browser until you sign out: after a reload the last preview is back at once, and a change that does not move the page layout is usually ready faster than the first compile. Subject packages (chemistry, circuits, UML, structograms, source code) are loaded only when an exercise uses them.

Once you have compiled the preview in this visit, a click on an exercise's text opens that exercise in the editor with the cursor on the clicked word; a click on text the template generates shows a short hint instead.

Depending on your settings and your account, the exam is typeset

- **in your browser** (recommended, the default): fastest; the LaTeX source does not leave your device to compile, and only the very first run downloads the LaTeX environment once;
- **on the server**: slower; the LaTeX source is sent to the server.

See [LaTeX compilation](./settings#latex). If something looks wrong, [report a layout problem](./exercises#layout-reports); if compiling fails, see [When compiling fails](./exercises#compile-errors).

![Compiled exam and solution](../screenshots/pitch/04b-exam-setup.jpg)

### Preview from the overview {#preview}

In the exam overview, **Preview** in an expanded entry opens the last compiled PDF. If there is none, Examance asks, compiles the exam and shows it right in the window. The preview is kept until you sign out, also across a page reload.

## Print {#print}

The **Print** step has the **print plan** on the left and the PDFs on the right (on smaller screens below it). The preview shows only what the plan prints, and only once it is up to date: for personalised copies without the solution, just the personalised copies. When Examance arranges a booklet, it shows the A3 sheets exactly as they will be printed. One button, **Create print files**, typesets what the plan prints, refreshes the scan template for MC detection and makes the sticker or copies PDF. **Ready to print?** stands right above it.

The print form (**Plain copies and a QR sticker sheet**, or **Personalised copies with the QR code printed on**: one copy per student with QR code, name and personal key, see [QR stickers](./students#qr-stickers) and [printed copies](./students#printed-copies); double-sided or booklet; stickers per sheet) is chosen in the [Layout step](#multi-sheet-print); the plan shows it in one line with the link **Change in the Layout step**. In the plan itself you choose how a booklet is printed (arranged by Examance or by your printer's booklet function), the booklet offset and test sheet, whether the **solution** is printed too, and the extra-sheet stack. **Ready to print?** checks automatically whether the exam has exercises, the student list is filled, the PDFs match the current state and, with MC questions, the scan template is up to date.

Below it are exactly the print jobs of your plan (exam copies and sticker sheet, or the personalised copies; plus the solution). Every job works the same way: its header has **Download PDF**, its options sit below (for stickers: how many per student, labels already used and **What to print?**, see [QR stickers](./students#qr-stickers)), and a **printed** tick closes it. **Single students …** in the header of the sticker and copies jobs prints stickers or personalised copies for chosen students only, for example a lost sticker or a spoiled copy; it downloads straight away and leaves the job's own file and tick as they are. A sticker sheet or set of personalised copies you create appears as a further pane next to task sheet and solution. Examance keeps created PDFs only while the page is open. When you come back later, **Download PDF** quickly creates the file again; stickers then use the form's default settings, so check **What to print?** there first. Only you set the ticks, and only once the job's PDF exists for the current state: for the task sheet and solution the current preview, for stickers and personalised copies a PDF made here. A tick goes away only when what it was set for changes: content or layout for the exam and solution, the student list for the stickers, both for personalised copies. The step's badge in the sidebar shows the state: when all files are created but nothing is ticked yet, a yellow check (**Files created, not ticked as printed yet**); with some ticks, a yellow "1/3"; with all of them, a green one. If you change the exam, the step is open again.

Print the sheets **exactly as typeset**: no "fit to page", no scaling, no cropping. The QR sticker and the corner marks must stay readable, otherwise the scan cannot be assigned automatically and ticked boxes cannot be detected.

![Print step: print files and the printed tick](../screenshots/pitch/04d-exam-print.jpg)

### Remembered layouts {#pinned-layout}

As soon as you download the task sheet or the personalised copies, or tick them as **printed**, Examance remembers the answer sheet's layout: where its boxes, score fields and corner markers are. If you then change an exercise or the layout, or an update arrives, the sheets already printed are still read correctly: on import Examance first tries the most recently remembered layout and, if it does not fit, takes the remembered layout whose boxes lie on the scan. The list **Remembered answer-sheet layouts** under the print jobs shows each layout with its date; you can remove the layout of a version that was never handed out. If you changed the exam after printing, the **Exercises** step points it out. Remembered layouts are stored encrypted on the server, so they also apply in another browser.

After the exam, continue with [Scanning and assignment](./scanning).

## Favorites, school years and archive {#organise}

The exam list is split into sections you can fold away; your browser remembers which ones are open.

- **Favorites**: exams you marked with the **star** on their card. They also stay in their school year.
- **Date unclear**: exams whose date is not a full date (for example *24.09.* without a year, or no date at all). They carry a **Date unclear** badge, and the date field in the exam details asks for a full date such as *24.09.2026*. Once you enter one, the exam moves to its school year.
- **School year** (for example *School year 2026/27*, August to July): every exam is filed under the day it is written, the date in its details. The current school year is open, earlier ones start folded.
- **Archive**: exams you archived with **Archive** in the **⋯** menu of the card. It starts folded; **Take out of the archive** brings an exam back.

Favorites and the archive are only for your overview: archiving deletes nothing and keeps results, retention and statistics as they are. A duplicated exam starts without star and outside the archive. Filters and search apply to every section.

## Several exams at once {#bulk}

Every card in the exam list has a checkbox. Tick the exams you want, or tick the box in the toolbar above the list to select every exam the filters show. Changing a filter drops exams that are no longer shown from the selection, so an action never reaches an exam you cannot see. The toolbar buttons are greyed out until something is selected, with the reason below them.

- **Edit** sets details on all selected exams at once: test type, number, subject, grade, class, printed class, topic, date, teacher and info text. A field shows the value the exams share, or "Various values" when they differ; only fields you change are applied, and **Clear everywhere** empties a field on all of them. Changed fields are highlighted, and before you apply, the dialog lists for every exam what changes from the old to the new value. A generated title follows the new details; a title you typed yourself stays.
- **Favorite** / **Archive** mark or unmark all selected exams at once.
- **Export** downloads the selected exams as one readable ZIP with a folder per exam, or as one password-protected backup. Only the backup can be imported again as several exams.
- **Delete** moves the selected exams to the trash as one entry (see [Trash](./trash)). The dialog lists the exams that contain submissions, and one **keep in my statistics** choice applies to all of them.

## Duplicate an exam {#duplicate}

**Duplicate** (in the exam list and in the **⋯** menu of the exam's **Overview**) creates a new exam with the same header, exercises, MC groups, grading key and settings, for example for a parallel class or the next school year. Students, scans and results are never copied; the copy starts without them.

## Export {#export}

**Back up / transfer** on an exam (the menu of its card in the exam list, or the exam's **Overview**) downloads it either as a readable ZIP or as a password-protected backup, see [Exporting results](./results#export) and [Backup and transfer](./backup#exam-backup).

![Exporting an exam](../screenshots/guide/exam-export.jpg)
