---
editLink: false
---

# Settings

**Settings** (the **Data** label in the navigation bar leads there) shows one topic at a time. On wide screens you pick the topic on the left; the cards of the open topic are listed below it. On a phone and on narrower screens you pick it in the **Topic** field. Each topic has its own address: **Back** returns to the previous topic, and a reload keeps it open. If an entry could not be saved, its topic says **not saved**, even after you have opened another one.

| Topic | Cards |
|---|---|
| **Features** | [Features](#features) |
| **Grading and scans** | [Fine-tune MC detection (OMR)](#mc-detection), [Grading view layout](#grading-layout), [Pen input on this device](#pen-input), [Objections](#review-mail), [Help improve MC detection](#donation) |
| **LaTeX and printing** | [LaTeX compilation](#latex), [LaTeX packages](#packages), [Exam logo](#logo), [Examtimer](./students#special-needs). Layout templates are not here: they are in the **Layout** step of each exam. |
| **Storage and sharing** | [Storage location](#storage), [Sharing new exercises](#share-default), [Sharing new exams](#share-exam-default) |
| **Courses** | [Reminder about former students](./courses#privacy), [Rooms](#rooms) |
| **Display** | [Language and colour scheme](#language) |
| **Sign-in and security** | [Sign-in and security](./security#security-page), [AI agents (MCP)](#agents) |
| **Data and privacy** | [Your account data](#account-data), [Deleting data](#deletion), [Delete account](#delete-account) |

A topic appears only if your account has at least one card in it. Administrator accounts see only **Display** (with pen input), **Sign-in and security** and **Data and privacy**. Some settings belong to your account and apply in every browser; others are stored only in the browser you are using. Each section below says which.

![Storage location in the settings](../screenshots/guide/settings-storage.jpg)

## Features {#features}

Examance can do a lot, and not everyone needs everything. In the topic **Features** you switch off what you do not use; its menus, exam steps, home-page tasks and settings disappear. Your data stays and is back as soon as you switch the feature on again. This belongs to your account and applies in every browser.

| Feature | When off |
|---|---|
| **Courses** | no Courses menu or course block on the home page; exams take their students only from lists you enter or import |
| **Gradebook** | no Grades tab in courses |
| **Participation** | no Participation tab, and oral grades do not collect from notes |
| **Seating plans** | no Seating plan tab and no rooms |
| **Criterion sheets** | no criterion-sheet library and no Criterion sheets tab in courses (the library works without courses) |
| **Planning presentations and projects** | a presentation's plan only holds the groups: no dates, topics, projector view or schedule PDF |
| **Team sign-up by students** | no sign-up link: you form the groups yourself |
| **Grading** | exams end with printing and export: no grading, results or sending steps |
| **Analytics** | no Analytics menu (an exam's own results stay) |
| **Scans** | no scan upload; you type in the points of papers graded on paper, and new exams are set up for paper grading |
| **Automatic MC detection** | uploaded scans are not checked for ticked boxes and there is no MC check; you type MC points like any other exercise |
| **On-screen grading** | you grade with pen on paper, scan afterwards if you like, and type the points in |
| **Send results to students** | no sending step for exams and criterion sheets (sending exam results also needs Scans) |
| **Objections** | results go out without the objection option (needs on-screen grading too, where you answer) |
| **Exam timer** | no Timer buttons |

Some features need others: switching one on also switches on what it needs (MC detection needs Scans, which need Grading), and switching one off also switches off what needs it. A feature that needs two others says so under its name. A feature your administrator turned off shows greyed out.

After an update that brings these switches, and whenever a later update adds a feature, Examance asks you once which features you want to use. **Remind me in 2 days** puts the question off.

## Fine-tuning MC detection {#mc-detection}

*Stored in this browser.* Choose the detection method (v4 or v2, see [Detection method](./scanning#detection-methods)) and adjust the thresholds, for example when a scanner produces very light or very dark scans. The defaults suit most scanners.

![Fine-tuning MC detection](../screenshots/guide/settings-mc-detection.jpg)

- Changes apply only to **future** detection runs (new scans or **Re-run MC detection**). Detected and verified results do not change.
- Every run records the values it used, so the verification view can compare them.
- Every change is saved by itself; the card header shows an icon (spinner: saving, tick: saved, warning sign: failed; tap or hover it for the details). A value outside its allowed range is marked red and saved only once it is valid; until then the card header says **Not saved, please check your entries**.
- **Reset to defaults** restores the built-in values.

## Grading view layout {#grading-layout}

*Belongs to your account.* Chooses which side of the grading view holds the **Scoring** panel, the stamps and the zoom: **Right-handed: controls on the left** (the default) or **Left-handed: controls on the right**. It applies on wide screens (landscape tablets and larger) on every device you sign in on; on phones and portrait tablets the controls stay above and below the scan.

## Pen input {#pen-input}

*Stored in this browser.* Once you use a pen in the grading view, fingers there only scroll and zoom and no longer draw, so a resting palm leaves no marks. The card shows whether a pen has been detected on this device. **Reset pen detection** lets fingers draw again until the next time you use a pen. Administrator accounts find this card in the topic **Display**.

*Belongs to your account.* **Erase by scribbling** (on by default): a quick back-and-forth scribble with the **Pen** tool (by pen, mouse or finger) erases the marks and stamps underneath, on every device you sign in on ([how it works](grading.md#tools)). **Undo** in the grading view brings back anything it erased.

## Objections {#review-mail}

*Belongs to your account.* **E-mail me about new objections**: you get an e-mail with the exam title and a link whenever a student sends an [objection](./students#grading-review). It never contains names or texts.

## Help improve MC detection (optional) {#donation}

*Stored in this browser, off by default.* When you switch it on, the browser sends a small crop for every box of a tick-box question you **verified or corrected**: 80 × 48 pixels, grayscale, only the box and its correction field, no question text. Along with it go your decision (ticked or not), the original detection and a few measurements, to the server of your installation.

Never sent: names, pseudonyms, exam, submission or question identifiers, timestamps. Each box carries only a random id, so a later correction replaces the earlier label. You must be signed in to donate (that only guards against abuse; your account is not stored with the crops).

The goal is a shared, better detector, so new installations get good detection from the start. Switching the option off stops everything immediately, including crops already prepared.

## LaTeX compilation {#latex}

*Stored in this browser.* Decides where exams and exercises are typeset, independently of the storage location:

- **In the browser** (recommended, the default): fastest, with a live preview while you type; the LaTeX source does not leave your device to compile. It uses the same TeX Live as the server, so a document looks the same either way. The engine and the files the exam template needs (about 30 MB) download once in the background after sign-in (or when you switch to this option); until then the first run takes longer. A package your documents use for the first time is fetched from your Examance server when needed, then kept in the browser. If the engine cannot run on your device (not enough memory, or it fails to load), Examance compiles on the server instead, where your account allows it, and asks whether this browser should compile on the server from now on. A LaTeX error in your document is shown as usual; it would fail on the server too.
- **Server**: slower and without a live preview; the LaTeX source is sent to the server. Available only if your account allows it and your server offers it.

Browsers that compiled on the server were switched to the browser once, with a short note after sign-in; **Keep compiling on the server** in that note, or this setting, switches back.

On devices with little memory, such as iPads, compiling in the browser can crash the tab. If your account allows the server, these devices are switched to **Server** once, without a note, and the browser option shows a hint; you can still choose it.

## LaTeX packages {#packages}

*Belongs to your account.* Lists the packages the template loads, and lets you add packages, TikZ libraries and options for all your exams. See [LaTeX packages](./exercises#packages) for how account, exam and exercise packages combine. Every change is saved by itself as soon as the list is valid; the heading shows an icon (spinner: saving, tick: saved, warning sign: failed; tap or hover it for the details). While the list is not valid, it says **Not saved, please check your entries**.

The switch **Always load all subject packages** (saved at once) makes every document load the packages for chemistry, circuits, UML, structograms, source code and SVG, even when it does not use them. Leave it off for faster compiling; the template list marks these packages as **loaded when used**.

![LaTeX packages for the whole account](../screenshots/guide/settings-latex-packages.jpg)

## Exam logo {#logo}

*Belongs to your account.* A logo is printed at the top left of the first page of every exam. Under **Exam logo** you can upload your own (PNG, JPEG or PDF, at most 2 MB), choose **No logo**, or reset to the default logo. Without a logo the spot stays empty; the page layout and the position of the answer boxes do not change.

A single exam can override the logo in the **Cover** section of the exam's Layout step, see [Logo](./exams#logo-packages).

## Storage location {#storage}

*Belongs to your account.* Decides where the **results** (student data, submissions with scans, scores) are stored. Exercises and exams always live on the server.

| Mode | Results are stored | Good for |
|---|---|---|
| **All on the server** | on the server, encrypted in your browser first; available in every browser of your account | working on several devices |
| **Hybrid** | only in the browser where you recorded them, encrypted in its local database | keeping results on one device |

You choose on your first sign-in; there is no default. Which modes your account may use is decided by your administrator ("not enabled" marks a mode you may not use).

In both modes the server cannot read your results: they are encrypted with a data key that is unlocked only in your browser. See [Encryption](./security#encryption).

### Switching modes {#switching}

You can switch at any time. The switch **moves the results directly**, exam by exam, and checks that every record arrived before your account's mode changes; then the page reloads. No export and re-import is needed, but the dialog offers a `.examance` backup beforehand.

- **Changes not yet sent** must be sent first (**Send now**), otherwise the switch is refused.
- **Other open tabs** are blocked while it runs and reload afterwards.
- **The old copy**: Examance asks whether to keep or delete it. Switching to Hybrid marks the server copy for deletion: it is erased after a 7-day grace period and cannot be brought back from the app ([details](#restore)); switching to "All on the server" clears the local copy for every exam that arrived completely. An exam that could not be moved keeps its local copy.

If an administrator turns off "student data on the server" for your account, the app asks you to move your results into the browser the next time it opens. Nothing is lost.

### Notices about local data {#notices}

- A browser in "All on the server" mode that still holds local results (for example from earlier hybrid use) offers to **upload** them.
- **Changes are waiting in this browser**: if you changed the storage location to hybrid on another device, or your administrator switched off storing results on the server, the server no longer takes results this browser still wanted to send. They stay stored here; you can discard them, or send them after switching to "All on the server". Switch first on the device that holds the results. If your administrator turned a feature off, the notice names it. Changes to seats or teams wait too when a student was permanently deleted on another device after you made them; when you send them, only students who still exist in your account stay in them. Whatever the server refuses when you send it stays here with the reason until you discard it. If something was saved elsewhere before this browser could send its change, the notice stays until you choose a version with **Decide now**; all later changes of this browser wait until then, even if you chose "Decide later".
- In hybrid mode, a browser without results says so: the results live only in the browser where they were recorded.
- A browser's local storage belongs to exactly **one account on one server**. Data of another account is not opened; the notice explains how to sign in with the matching account or reset the storage.
- Data from the former purely local mode (without an account) can no longer be opened. You can delete it and carry on; it is not migrated.

### Getting deleted data back {#restore}

Whatever you delete in the app (exams, exercises, files, logos, students, scans, points and grading) stays in the [Trash](./trash) for 7 days, where you can restore it. The **server copy left behind by a switch to Hybrid** is different: it is kept for the same 7 days as a safety net, but it is not in the trash and cannot be restored from the app. Your results are in this browser after the switch, so nothing is lost. What you had deleted shortly before moves to this browser's trash for its remaining days, and the server's copy of it is erased. Entries that cannot be moved (for example for lack of storage space) stay on the server until their 7 days are over, and Examance says how many.

## Sharing new exercises {#share-default}

*Stored with your account; shown only if your account may share.* After you save an own exercise that is not shared yet, Examance asks once whether to share it (see [Sharing exercises and exams](./sharing#ask-after-save)). Here you choose:

- **Ask every time** (default): the question appears once per exercise.
- **Always share**: new exercises are shared without asking. Choosing it needs the confirmation that your exercises contain no personal data of pupils and that you may pass them on.
- **Never share**: you are not asked; you can still share from the library.

Own exercises you add to a [shared exam](./sharing#share-exam) follow the same choice; with **Ask every time** you are asked each time you add one.

## Sharing new exams {#share-exam-default}

*Stored with your account; shown only if your account may share.* After you create a new exam, Examance asks once whether to share it (see [Share an exam](./sharing#share-exam)). Here you choose:

- **Ask every time** (default): the question appears once per new exam.
- **Always share**: new exams are shared without asking, with the same confirmation as above.
- **Never share**: you are not asked; you can still share from the exam list.

## Rooms {#rooms}

*Stored unencrypted with your account; holds no pupil data.* The table layouts of your classrooms for the [seating plans](participation.md#seating). Each room shows how many tables it has and which courses use it. **New room** adds one; **Edit** opens its tables, where you can also delete it. Changing a room's tables changes them in every course that uses it, with the same warnings as in the seating plan editor.

## Language and colour scheme {#language}

*Stored in this browser.* The interface is available in German and English; the colour scheme can be light, dark or **Match system**. Both can also be switched from the navigation bar. Neither affects the printed exam, which is always in German.

## Session lock {#session}

The session **locks itself** after a period of inactivity; afterwards the content is reachable only with your password (or passkey) again. As long as your sign-in is still valid (at most 7 days after you last signed in with both factors), the sign-in page greets you with **Welcome back** and needs only your password or passkey; on a phone that has opened Examance with a passkey before, the passkey prompt appears by itself. **Lock Session** in the menu signs you out completely: use it when you leave a shared computer, and no decrypted data stays in memory afterwards. It also deletes the suggestions in input fields (class, topic, subject and so on).

## AI agents (MCP) {#agents}

Connect an AI agent such as Claude Code to your account: download the connector, create access tokens with their own permissions and revoke them. Details: [AI agents (MCP)](./agents).

## Deleting data {#deletion}

- **Single students** (card **Student identities: access and erasure**): erase a student record, for example for a GDPR access or erasure request. A subject access export is available before you erase; it also contains the time extension, ids, ticked answers, result links and delivery status. Erasing also ends the student's result links and drops changes to their data that still wait to be sent. If the server cannot be reached, either everything stays in place and you repeat it, or Examance tells you that the deletion runs once the connection is back. Changes another device made before the deletion are compared with it when they arrive; changes to seats or teams wait on that device until you decide. The exam's statistics stay intact.
- **Session data hygiene**: clears everything cached in this browser and signs you out.

These deletions are final and do not go through the [Trash](./trash).

### Your account data {#account-data}

**Download my account data** saves a JSON file with your account details, your exams with the exercises each one contains (without student data), your own exercises with their full LaTeX, the layout problems you reported, names and dates of your sign-in factors, sessions and AI access (never keys) and the log of your actions. Use it to look through this data or to take it along. Student data is not part of it: only you can read it, after unlocking, and the server cannot. Export it per student under [Deleting data](#deletion).

### Delete your account {#delete-account}

**Delete account** sends you an e-mail with a confirmation link; nothing is deleted before you open it and confirm. Then everything stored with the account on the server goes (exams, results, sign-in factors), and the browser you confirm in is cleared. Other browsers keep their local copy, which can no longer be read without the account.

With **Keep my exercises on the server**, your exercises stay on the server without your name, so they can be shared later. Administrators can delete other accounts with the same option.

## Updates and maintenance {#maintenance}

Before an update or a maintenance window, Examance reminds you twice (usually 5 minutes and 1 minute before) to save your work. **I've saved my work** tells the administrators you are ready. From the second reminder, new sign-ins are paused briefly. If the maintenance is cancelled, Examance says so explicitly.

Keep the tab open during the interruption: what you saved is there as usual afterwards, and changes that did not get through in the meantime are sent automatically.

After an update, a **What's new** notice summarises the changes.
