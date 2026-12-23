---
editLink: false
---

# Criterion sheets {#criterion-sheets}

A criterion sheet grades a presentation, a project or any other kind of work criterion by criterion, like the paper sheets many schools use. You keep your sheets under **Criterion sheets** in the menu and use one whenever you create a grade with **Criterion sheet** in the [gradebook](gradebook.md).

## Create a sheet {#create}

**New criterion sheet** opens the editor. It saves itself while you type. If the sheet was saved elsewhere in the meantime (in another tab, on another device or by the agent), the editor asks which version stays: **Keep my changes** saves yours over it, **Take the saved version** shows the saved one and drops yours, **Decide later** keeps your changes unsaved for now; your next change asks again.

- **Points per criterion**: every criterion has levels such as 0–3 points, each with an optional description. A **factor** multiplies the level; a negative factor deducts (for example −5 for lateness). The total goes through the column's grading key to the grade; the maximum counts only positive factors.
  - **Full marks** of a criterion are its highest level with a description, so a criterion described only up to 2 points is worth at most 2. In the row menu (⋮) you can set them yourself; higher levels are then **bonus**: they can be given and count, but do not raise the maximum.
- **Grade per criterion**: every criterion gets a grade, with a **weight** (greater than 0); the overall grade is the weighted average, entered as a whole grade (an exact half goes to the better grade: 2.5 is a 2, 10.5 points are 11).
- **Sections** group criteria under headings. **Comment rows** hold free text per student and, if you switch it on, a score that counts like a criterion.
- Every text of a sheet takes simple formatting: `**bold**`, `*italic*`, line breaks, blank lines between paragraphs and lists starting with `- ` or `1. `, headings starting with `# ` or `## `.
- **Mark group and individual criteria on the printed sheet** (on by default) adds a small tag such as "individual" to criteria not graded the default way ([groups](#teams)).
- A sheet can give **several grades** (for example a grade for the written part and one for the talk). Each grade becomes its own column in the gradebook, and you fill them all in on one screen.

**Printed sheets** put each grade on its own page, as one table with the sections as bands; the text gets smaller until a grade fits one page where possible. The points column shows what each criterion is worth ("/ 3"), filled sheets the points given ("2 / 3") and the total against the maximum, so students see how their grade came about.

Changing a sheet later never changes grades you already gave: a presentation keeps the sheet as it was, until you take the changes over on its **Sheet** tab.

![Criterion sheet editor: sections, criteria with levels and factors](../screenshots/pitch/34-rubric-editor.jpg)

## Plan a presentation or project {#plan}

In a course's **Grades and assessments** tab, choose **New grade** and, under **Criterion sheet**, **Presentation**, **Project work** or another kind of work. The next step shows your sheets with their marking mode and number of criteria: pick one, or choose **Create a new sheet** (it opens in the editor and is chosen when you close it). For one plain grade per student, choose **Direct input** instead. **On to the plan** opens the presentation's own page. A click on its column title or on one of its cells in the grade table opens the same page, and the home page lists today's and this week's talks.

All presentations and projects of a course are also listed on its **Criterion sheets** tab, with how many students are fully graded; **New with criterion sheet** there starts one the same way. This tab works without the gradebook (see [Features](./settings#features)); if the course has no grading scale yet, choose it there first. In the library, **Use in course…** on a sheet starts a presentation with that sheet in the course you pick.

The page has six tabs: **Sheet**, **Plan**, **Grade**, **Results**, **[Send](#send)** and **Settings**. **Print / export** at the top holds everything you can print: the sheet of the group or student you are grading, all filled-in sheets, a blank sheet, the plan as a PDF, and the [Artemis team file](#artemis).

The **Plan** tab sets everything up before the first talk. Each group is a card with its number in the order, its name, date, topic and members; the cards are grouped by day and sorted by date on their own, groups without a date first; grading, results and printed sheets go by date with undated ones last. Within a day, the order you set stays. Beside them (below them on a small screen) are the students: as the course's seating plan, or as a list (switch with **Seating plan** / **List**). Students already in a group are greyed out and show their group number.

- **Make groups** splits the class into groups of 3 (or any size), by list order or at random. **+ Group** adds an empty one; new groups have no date yet and appear at the top.
- Drag a student from the seating plan or the list onto a group card; this works with mouse, finger and pen. On a tablet a name moves with your finger at once; to scroll, swipe beside the names. Drag a name from one card to another to move it, and a card by its handle onto another card to put it there; dropped on a card of another day, it takes that day's date. Instead of dragging you can tap a name and then **Here** on the target card (**Cancel** or tapping the name again drops the pick); with the keyboard, Space picks a name up, the arrow keys move it and Space drops it.
- Drag a student onto **New group** to give them a group of their own (named after them). Tapped without a picked name, **New group** adds an empty group.
- × on a name, or dragging it back to the students, takes it out of the group. Anyone in no group presents alone and is graded alone; for individual presentations with dates and topics, give every student a group of their own (**Make groups** of 1).
- **Projector view** shows the plan large on the whole screen, for sorting students into groups together in class: you drag names at your laptop or the interactive board while the class watches. It shows only names, seats, groups, dates and topics, never grades, marks or notes, and everything in it can be edited as in the tab. **Esc** or the button at the top right closes it, so there you cancel a drag by dropping outside a group.

![Plan tab: groups with date and topic, grouped by day](../screenshots/pitch/35-presentation-plan.jpg)

## Grading with a sheet {#grading}

The **Grade** tab lists the plan by day, with each group's members below it and every entry's progress (fully graded, partly, not yet) and result. It opens on today's first talk that is not fully graded. Choose someone on the left (or with ↑/↓), tap a level or a grade for each criterion and write the comments; **Next** follows the plan. On a phone the list is a dropdown with arrows. The heading shows the topic, the day and the position in the plan. The result is shown below each grade. **Set the grade yourself** (points sheets: **Set the points yourself**) replaces the computed result; clear the field to use the computed one again.

An AI agent you allowed to [suggest criteria](./agents#criterion-suggestions) fills in sheets as suggestions: a robot icon marks who has one open, and the result shows an **AI** badge with the agent's reason. Such a grade counts only once you click **AI · Confirm**.

**Results** shows every student under their group with each grade of the sheet; a pen marks a result set by hand, a person icon a member who differs from their group. A name opens grading there. **Settings** holds the column's category, weight, term and grading key, and deletes the whole presentation. **Send** hands the sheets to the students ([below](#send)).

The **Sheet** tab shows the sheet as printed. **Edit in the sheet editor** opens it in the library; while nothing is graded the presentation takes the changes at once, and **Choose another sheet** swaps it.

When the sheet in your library changes after the first grade (here or from another course), the Sheet tab shows a notice with the number of changes. **Review changes** lists every change with its own checkbox (new, changed, moved or removed criteria, weights, levels, grades), so you can take over only some of them; what you leave out is offered again next time. If a change would make given grading stop counting (a criterion with values is removed, a level no longer exists, the grading type changes, a whole grade goes), Examance lists every student and criterion concerned in red and asks you to confirm. Values of removed or invalid criteria stay stored and are shown as "earlier" while grading, but no longer count; a removed grade column goes to the trash. Computed results are recalculated, results set by hand stay.

**Weights for this course** lets you change the weights (or, on a points sheet, the factors) of the criteria for this presentation only, without changing the sheet in the library. Rows changed this way are marked; **As on the sheet** puts the library's value back. When you later take over library changes, weights you set here stay unless you tick them.

![Grade tab: the group's content criteria, the talk per student](../screenshots/pitch/36-rubric-grading.jpg)

![Results tab: every student under their group](../screenshots/pitch/37-presentation-results.jpg)

## Send to students {#send}

The **Send** tab gives each student their filled sheet, the same way you [send graded exams](./students#share-results): 1 the students, 2 the channel (slips to hand out, e-mail, Artemis or Mebis files), 3 protection (link alone, personal key or code; the key works only for students who have a sticker key from an exam), the code in the message and the validity, 4 preview and send. Students whose sheet is fully graded are preselected; you can add partly graded ones, marked with a half-filled circle. Each student gets one PDF with every grade of the presentation. Sheets have no objections, sample solution, grading key or class statistics. While an AI agent's suggestion is not confirmed, nothing can be sent. Sending again keeps a student's link; **Revoke** ends it. Deleting the presentation or the student revokes their links.

## Groups {#teams}

Groups are made in the **Plan** tab; they apply to every grade of the sheet. A student is in at most one group. Choose a group in the list and every mark you give applies to all its members. Each criterion, or a whole section, has a group mode:

- **Together, changeable per student** (the default): the group's value goes to every member, and you may change it for a single student; the row then says it differs, and **Use the group's value** puts it back.
- **Together**: one value for the whole group. You can also change it at a member; the change applies to the whole group.
- **Individual**: every student is graded alone. These rows are not shown for the group; choose a student for them.

**Changing groups after grading.** If a change in the plan would delete grades, Examance asks first and lists exactly what is deleted. A student who leaves a graded group loses all their grades for this presentation or project; the rest of the group keeps theirs. A student who joins a graded group takes over the group's values; individual criteria stay empty. Removing a graded group, **Make groups** and an Artemis import delete the grading of the groups they replace. Deleted grades go to the [trash](trash.md).

### Artemis team files {#artemis}

**Import from Artemis** in the Plan tab imports the groups from an Artemis team export (a JSON list with `teamName`, `username`, `firstName`, `lastName`). Each entry is matched to a course student by their Artemis username, else by name; a preview shows the groups, entries that fit no student or several, and students left without a group. **Apply** replaces all groups. **Export for Artemis** under **Print / export** writes the same format. Usernames come from an imported team file or from loading the class list from Artemis; students without one get an empty `username`, and Examance asks before exporting.

### Students form their own teams {#team-signup}

**Teams by link** in the Plan tab opens one link for the whole class. Set the smallest and largest team, whether students give a topic, an optional question of your own (for example "Link to your repository") and until when the link stays open (at most 90 days). Show the QR code in class or share the link.

One student per team opens the link, picks every member, themselves included, from the classmates who are not in a group yet, and confirms. Each name can be signed up only once: the student cannot change it afterwards. To change a team, move students in the plan; a student you take out of a group is free on the link again.

The teams appear as new groups in the plan as soon as you open the presentation or project, with their topic and answer on the group card. A team whose members you have all placed meanwhile is left out.

- Anyone with the link sees the names of the students without a group. Share it only with the class. Students type at least 3 letters of a name to find classmates.
- With **Sign-up only with a one-time code**, print codes (**Print codes**) and hand one to each team; every code works once. Then the link shows no names until a valid code is entered.
- Students who already have a grade for this presentation or project are not on the link; place them yourself.
- New teams join the plan without your approval when you open the sheet; a notice names each one with its members.
- **Close link** ends the sign-up; teams already signed up stay in the plan. Deleting the sheet from the course closes the link too; it does not come back when you restore the sheet. The delete question names signed-up teams that are not in the plan yet; they are deleted with it. Your administrator can turn this feature off for your account; an open link then takes no more teams, teams already signed up still join the plan, and you can close it.

## Sharing {#sharing}

If your administrator allows sharing, **Share** makes a sheet visible to colleagues under **Shared by others**. They copy it with **Add to my sheets** and use their copy. When you change your sheet, their copy shows that a new version exists; **Take the new version** first lists what changes in their copy, and confirming takes exactly that version. If the original changes again while the list is open, Examance shows the new list instead of taking an unseen version. If they changed their copy in the meantime, the list warns that their changes would be replaced. A copy is a fork you may share again; the shared view lists it under the original once it has changes of its own (see [Copies and forks](./sharing#forks)).

Deleted sheets go to the [trash](trash.md).
