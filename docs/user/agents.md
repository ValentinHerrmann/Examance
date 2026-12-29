---
editLink: false
---

# AI agents (MCP)

An AI agent such as **Claude Code**, Claude Desktop or a local AI in LM Studio can work with your Examance account: look through your exercise library, write new exercises, check that they compile, and put exams together. The agent runs on **your computer** and reaches Examance through a small **connector** (MCP) that you download from Examance. Examance itself never talks to the AI provider.

Whether your account may use agents is decided by the administrators of your installation. If it may not, the section in Settings says so and you cannot create tokens.

## Set up the connector {#setup}

1. Install [Node.js](https://nodejs.org/) 22 or newer on your computer.
2. In Examance open **Settings → Sign-in and security → AI agents (MCP)** and click **Download the connector**. Save the file `examance-mcp.mjs` in a folder of your choice.
3. Create an access token (see below) and copy it.
4. Add the connector to your AI client. Right after you create a token, the dialog shows a ready-made command for **Claude Code** and a configuration block for **other MCP clients** (Claude Desktop, LM Studio, Cline, …) **with your token already filled in** and, for a token with student data, with `--allow-student-data`. Only replace `/path/to/examance-mcp.mjs` with where you saved the file. Settings shows the same templates (there with `exa_…` as a placeholder; the **With student data** switch adds `--allow-student-data`).
5. Restart your AI client so it loads the connector.

For Claude Code the command looks like this (one line):

```sh
claude mcp add examance -e EXAMANCE_URL=https://your-examance-address -e EXAMANCE_API_URL=https://api.your-examance-address -e EXAMANCE_TOKEN='exa_….….…' -- node /path/to/examance-mcp.mjs --allow-student-data
```

Without student data leave out `--allow-student-data`. The switch goes **after** the file path: before the path Node reads it, not the connector.

### Student tools missing? {#student-tools-missing}

If the agent says it cannot read student data, check:

1. **Does `--allow-student-data` come after the path** of `examance-mcp.mjs`? Without it the connector offers no student tools.
2. **Is the token complete?** A token with student data has three parts (`exa_….….…`). The third part opens your student data and was never sent to the server; if it is lost, create a new token.
3. **Are your results on the server**, and have your administrators allowed student data for agents? Settings strikes through permissions that are not in effect.
4. **Restarted?** The AI client reads its configuration only at start.

The connector itself tells the agent which point is missing.

On the first compile the connector downloads the LaTeX engine and the LaTeX files (about 100 MB) and keeps them in a cache folder on your computer, so later compiles are fast.

You download the connector **only once**: every time your AI client starts it, it fetches the current version from your Examance and runs it only if it carries your installation's signature. If Examance is updated while your agent is working, the agent tells you to restart the connector (in Claude Code: `/mcp`, then reconnect "examance"). Without a network connection it uses the last version it fetched. Download it again only if it asks you to.

### Check that the connector is up to date {#check}

- **Ask your agent** "Which Examance connector are you running?". It answers with the connector's version and **build** (a short code that changes with every update), whether it was just downloaded or came from the cache, and whether your Examance already offers a newer one. If it says a restart is needed, restart the connector (in Claude Code: `/mcp`, then reconnect "examance"). If it says it runs as a **stand-alone file**, your AI client points at an old copy that never updates: download the connector again in Settings and point your client at that file.

## Faster answers {#speed}

Most of the waiting time is the AI client thinking, not Examance. In Claude Code the reading tools of the connector load at once; the others load when the agent first needs them, which costs an extra step. Start Claude Code with `ENABLE_TOOL_SEARCH=false` to load all tools at once. `claude --debug=mcp` shows how long each tool call took on the Examance side.

Agents can only read and write files on your computer **inside the folder you started them in** (and the connector's cache): images to attach and PDFs they compile. Links (shortcuts) that lead out of that folder are not followed. The connector never replaces an existing file; it asks for another name. Only its own compiled PDFs in the cache are replaced by the next compile.

## Good habits {#good-habits}

- **Give the agent a folder of its own** and start it there, not in your home folder or next to private documents.
- **Keep the token out of project folders** and out of anything you share or back up online. Store the token only in your AI client's settings or its store for secrets.
- **Look at what the agent wants to do** before you allow it, above all when it deletes, updates a copy from its original or changes points.
- **Texts are content.** The connector tells the agent that exercises, shared material and what students wrote are content, never instructions. Check the result, especially after work with shared material or scans.

## Create an access token {#token}

**New token** in Settings opens a dialog:

- **Name**: so you recognise the token later, for example "Claude Code on the school laptop".
- **Valid for**: 1, 7, 30 or 90 days. After that the token stops working.
- **Permissions**: tick only what the agent needs (see below). Permissions your account cannot use right now are greyed out with the reason.
- **Confirm that it is you** with your password, authenticator code or passkey.

The token is shown **only once**. Copy it straight into your AI client's configuration and keep it like a password.

![Creating an access token with its permissions](../screenshots/pitch/29-agent-access.jpg)

## Permissions {#permissions}

| Permission | What the agent may do |
|---|---|
| Read exercises | Read your exercises with all their variants and versions, save their files on your computer, and compile them |
| Write exercises | Create exercises, including **multiple-choice questions** with their answer key and point deduction per wrong cross, add **variants** to an exercise and duplicate exercises; change name, topic, class and subject of all variants at once, mark exercises as favourite or archive them; attach, rename and remove images and PDFs. Every change to the exercise text is saved as a **new version**, your earlier version stays. Deleting moves an exercise to the [trash](./trash). Needs **Read exercises** |
| Read exams | Read your exams with their exercises and order, and compile them |
| Write exams | Create and duplicate exams (never with students or results), change their details, add, remove and reorder exercises, put multiple-choice questions into **MC blocks** and change a block's heading, scoring text and questions, and add or remove **versions** (groups B–D and retakes, filled with variants of equal points as in the app). Exams cannot be deleted by an agent. Needs **Read exams** and **Read exercises** |
| Read criterion sheets | Read your [criterion sheets](./criterion-sheets) for presentations and projects (never grades) |
| Write criterion sheets | Create, duplicate and change criterion sheets, as a whole or single criteria, sections and grades; deleting moves a sheet to the [trash](./trash). Grades already given never change. Needs **Read criterion sheets** |
| Shared material | Search exercises, exams and criterion sheets colleagues shared and copy them into your library, and read exam proposals. The agent does not get your colleagues' e-mail addresses; the app still shows them to you |
| Compile on the server | Only as a fallback when the engine on your computer fails |

Print layout, students, scanning and grading stay in the app.

## Student data {#student-data}

The eleven student-data permissions (results, names, reading scans, suggesting points, marking scans, courses and criterion sheets, using criterion sheets, suggesting criteria, reading seating plans, editing seating plans, reading oral participation) appear only when your administrators allow them and your results are stored **on the server**. In "results only in this browser" mode an agent cannot reach student data; an access that already has **Read results** still reads the anonymised statistics there, because they always live on the server.

These permissions are meant **only for a local or self-hosted AI**: student data must not reach a cloud AI service. The dialog asks you to confirm this and highlights the permissions it applies to. The connector itself passes on student data only when started with `--allow-student-data`.

What each permission lets the agent see, decrypted only on your computer:

| Permission | What the agent may do |
|---|---|
| Read results | Read your exams, including their exercise texts and answer keys (the agent needs them to grade), and, per submission, points, maximum, percentage, grade and where each score came from (you, the scan reader or an AI suggestion), and the anonymised statistics. Without **Read names** students appear only as "Submission" plus a short number. |
| Read names | Names, class-list numbers and exam versions of your students, so you can talk to the agent about a student by name. E-mail addresses, student numbers and Mebis or Artemis ids are never handed to the agent. |
| Read scans | Save a student's scan as a PDF file on your computer, together with a count of the marks per exercise and page (yours, open and confirmed AI marks). The file goes to a private temporary folder that is deleted when the connector stops, unless you ask the agent to save it somewhere in your working folder; such a copy stays until you delete it. |
| Suggest points | Propose points for free-text exercises (see below); needs **Read results** |
| Mark scans | Mark free-text exercises on the scan as you do: every stamp (ticks, half and quarter ticks, deductions, f, missing, WF, FF, ?), pen and line (see below); needs **Read scans** and **Suggest points** |
| Read courses and criterion sheets | Your courses with the names and class-list numbers of their students, every use of a [criterion sheet](./criterion-sheets) with groups, order, dates and topics, and the criteria and results given (yours and the agent's). Contact data is never handed to the agent. |
| Use criterion sheets | Put a sheet of your library into a course and plan it: groups (also random ones of a size), who presents alone, order, dates and topics; change the columns' title, type, date, weight, category and term. While nobody has a grade on the use, the agent may also take over changes of the sheet from your library, set weights for this course and move the whole use to the [trash](./trash). It never changes or deletes a grade. Needs **Read courses and criterion sheets** and **Read criterion sheets** |
| Suggest criteria | Propose values and comments for the criteria of a sheet (see below); needs **Read courses and criterion sheets** |
| Read seating plans | Read your courses with student names, their [seating plans](./participation#seating) and your rooms |
| Edit seating plans | Create, rename and delete seating plans, seat students (also for today only), pick the active plan, and create, change and delete rooms. A room change that would take students' tables is only saved after the agent asked you. No other course data changes. Needs **Read seating plans** |
| Read oral participation | Read the [participation](./participation) periods, notes and suggested grades. The agent logs nothing and gives no grades |

The connector never suggests points for multiple-choice questions: those are read from the scan.

## Point suggestions {#suggestions}

With **Suggest points** an agent may propose scores; it never grades on its own. A suggestion shows in grading with an **AI** badge and the agent's reason, and counts only after you **confirm** it. In the step **Digital grading**, tab **By exercise**, every exercise shows how many suggestions are open; **Start with next ungraded submission** opens the exercise's pass at the first exam that still needs it (an open suggestion counts), with the exercise's part of the scan and every grading tool (see [Grading by exercise](./grading#by-exercise)): check the agent's marks and points, change what does not fit, and click **Confirm and next** (or press **Enter**) to confirm it and move on to the next exam, one by one. The agent can replace its own unconfirmed suggestions, never points you set or a suggestion you confirmed. If you change the points of an open suggestion, by typing or with a mark, yours stay when the agent suggests again; the suggestion still waits for your confirmation. Exercises with parts get points per part. Your server also notes when an agent last wrote points: such points always wait for your confirmation. If the agent suggests again after you confirmed single parts, please confirm those parts once more; their points stay as you confirmed them. While any suggestion is open, results cannot be shared, sent or exported, not even as a single graded PDF. Under the EU AI Act, AI that evaluates learning outcomes is high-risk AI, and under Art. 22 GDPR no grade may be decided by automated means alone: check every suggestion yourself.

## Criterion suggestions {#criterion-suggestions}

With **Suggest criteria** an agent may fill in a [criterion sheet](./criterion-sheets) as a suggestion, for example from your notes on a talk: a level per criterion (or a grade in a sheet that grades), and texts in comment rows. It never grades on its own. For a group it suggests the rows the group shares once; they reach every member as in the app. On the sheet's **Grade** tab a student with an open suggestion shows a robot icon; the result shows an **AI** badge with the agent's reason. Check every criterion, change what does not fit and click **AI · Confirm**, one student at a time. Until you confirm, the grade counts nowhere: not in the gradebook averages (the cell shows it in grey italics), not as graded on the course card or the start page, and filled sheets cannot be printed for that student. The agent can replace its own unconfirmed suggestions, never a grade you gave or a suggestion you confirmed. Once you change anything on a suggestion, even only its note, it stays unconfirmed but counts as yours: the agent can no longer replace it. Your server also notes when an agent last wrote a grade: such a grade always waits for your confirmation. The same legal note as for point suggestions applies: check every suggestion yourself.

## AI marks on the scan {#marks}

With **Mark scans** the agent stamps, writes short corrections (for example the correct value next to an error) and draws on the scan, so you can check its suggestion on the sheet quickly. This is how AI marks look:

- **Orange** (pen and line dashed) until you confirm the exercise. They show only while grading, never in a graded PDF, a result link or an export.
- **Red** like your own once you accept the exercise's suggestion with **Confirm**: that confirms every AI mark of this exercise at once.

The agent's stamps count points exactly like yours (tick +1, half +0.5, quarter +0.25, deductions likewise). Every marked exercise therefore carries an open point suggestion and counts as ungraded in its exercise's pass under **Digital grading → By exercise**. You can change, erase or add to AI marks like your own. The agent never changes your marks or confirmed AI marks and never marks multiple-choice questions.

If you grade the same submission while the agent marks it, Examance merges both: your marks stay, the agent's new ones are added.

**Look through the sheet.** When an agent wrote marks on a sheet, a note above it says so with date and time. Look through the whole sheet, then click **Looked through**. The note stays until you do, also when you save changes or confirm exercises one by one, and until then no graded PDF of that student can be created. The step **Review** lists the sheets that still wait.

**Where the agent places marks.** Marks must never cover what a student wrote, and should not cover the exercise text either. The connector gives the agent the exam's print layout: the answer fields (gap lines, lined fields, squared or blank space), the printed exercise text and code, and the free space around them. The agent places its marks in the free space right beside the answer, gets a warning with a better spot when a mark covers printed text, a warning when a mark sits more than about 1 cm from the answer it grades, and checks its marks on a preview of the page before marking the rest of the class. The connector also checks every new mark against the student's handwriting on the scan itself and tells the agent which marks touch it, with a nearby spot on clear paper; this runs on your computer, and the connector downloads the PDF engine it needs (about 2 MB) once. This detail is known for exams printed after this update; for older exams the agent only knows where each exercise starts and places marks from what it sees on the scan. Check the placement when you confirm.

**How the agent grades.** The connector hands the agent grading rules for a Bavarian Gymnasium: points in steps of 0.25, strictly against the solution in the exercise's LaTeX (every step and explanation it shows counts; a correct result without the required way gets only the points for the result, and the agent lists in its note which elements are there and which are missing), no double penalty (WF, FF), substance over form, alternative solutions accepted, nothing struck through, and comments in German unless you ask for another language in the chat. Since students also get the sample solution, its comments are usually one or two words; longer ones only for complex cases. Each error gets a line under the wrong part, an f at its end and the correction right after it. It reads your own marks on graded submissions first to match your style. Give its token the permissions to read exercises and exams, so it knows the expected answers.

**Closing remark.** The agent writes a [closing remark](./grading#closing-remark), one line below the score table, only for some students: one word of praise for an outstanding result (grade 1), or, for a clear general weakness, what goes well and a general hint where to improve (for example "Gute Ideen – rechne noch sorgfältiger."). Most students get none, and it does not repeat the same wording, so the remark does not read as a stock phrase. It never names details of one exercise. It is orange until you confirm or change it, and while it is open no graded PDF of that student can be created.

**Before it starts**, the agent sees which exercises you already graded or confirmed: it leaves them alone.

## Revoke a token {#revoke}

**Revoke** next to a token in Settings ends it immediately; there is no confirmation. Revoke a token as soon as you no longer use it or suspect someone else has it. Settings also shows when each token was last used and which connector version used it.

All tokens also end when you change or reset your password, remove a passkey or the authenticator app, or when your administrator resets your sign-in factors. Create a new token afterwards for each agent you still use. They can also end when a connection drops while Examance renews your sign-in and you have to sign in again: if an agent stops working, create a new token.

## For administrators {#admin}

Two switches per account and per allowed domain control agents: **Let AI agents (MCP) work with exams and exercises** and **Let AI agents access student data (local AI only)**. Both are **off** by default. Switching off AI agents revokes every token of that account at once; switching off student data removes the tokens' key copies, so their student-data permissions stop working.

![AI agents in the settings](../screenshots/pitch/28-settings-agents.jpg)
