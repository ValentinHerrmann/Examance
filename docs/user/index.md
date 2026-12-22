---
editLink: false
---

# Getting started

Examance covers an exam end to end: collect exercises, typeset the exam, import the scanned sheets, grade them anonymously and analyse the results. Everything sensitive (student names, scans, annotations, scores) is encrypted in your browser before it is stored. The key is unlocked in your browser and is never sent to the server, which stores this data only as ciphertext. How your password is handled: [Encryption](./security#encryption).

This user guide explains every screen in detail. Inside the app, the **?** buttons (or **F1**) open a short help for the current page, with links to the matching section here.

![Exam list](../screenshots/pitch/01-dashboard.jpg)

## 1. Get an account {#account}

Every user signs in with an account on an Examance server. There are three ways to get one:

- **Invitation**: an administrator of your installation invites your e-mail address; you follow the link and choose a password.
- **Request an account** on the sign-in page: enter your e-mail address, follow the confirmation link and choose a password; only then is the account created. If your school's domain is on the installation's allowed list, the account is active right away. Otherwise an administrator approves it first: until then, signing in only reports "awaiting approval", and you get an e-mail once it is approved.
- **Set up by the operator** when the server is installed.

The request page deliberately does not reveal whether an address already has an account. If the e-mail does not arrive, look in your spam folder.

Your administrator also decides what your account may use (results on the server, LaTeX on the server, sharing exercises). Options you may not use show as "not enabled".

## 2. Set up a second factor {#second-factor}

On your first sign-in you set up a second sign-in factor: a **passkey** (offered first) or an **authenticator app**. Set up both, and a password, where you can: then losing one is merely inconvenient. Details: [Sign-in and security](./security#factors).

![Second factor at sign-in](../screenshots/pitch/12-signin-second-factor.jpg)

### Keep the recovery code {#recovery-code}

Examance shows a **recovery code** exactly once. Keep it outside the browser, on paper or in a password manager: without your password or this code, your encrypted data cannot be recovered, not even by an administrator. See [Forgot your password](./security#reset-password).

## 3. Choose where results are stored {#storage}

On your first sign-in you choose a storage location for your account. There is no default; the choice applies in every browser you use.

| Mode | Exercises and exams | Results (students, scans, scores) |
|---|---|---|
| **All on the server** | on the server | on the server, encrypted; available in every browser of your account |
| **Hybrid** | on the server | only in the browser where you recorded them, encrypted in its local database |

In hybrid mode, back up your results regularly with a [`.examance` archive](./backup), because they exist only in that one browser. You can switch modes later in [Settings](./settings#switching); Examance moves the results exam by exam and checks that everything arrived before switching. Whether "All on the server" is offered depends on your installation.

![Storage choice](../screenshots/pitch/13-storage-choice.jpg)

## 4. Try it with example data {#example-data}

In the still empty exam overview, **Add example data** creates example exercises, two example exams and graded sheets of invented students, some of them scanned. They are not shared, are stored and encrypted like your own data, and can be deleted like any other exam and exercise.

Never worked with LaTeX? [Getting started without LaTeX](./exercises#without-latex) shows how to write exercises anyway.

## Finding your way {#navigation}

- The **home page** shows what is open (ungraded scans, unanswered objections, exams past their retention date, former students to delete), your courses with their unfinished grades to continue and **Enter grade**, and the newest exams with a button for their next step.
- The **navigation bar** leads to the home page, the exams, the exercise library, the courses, analytics, settings and the help panel. Language and colour scheme can be switched there too.
- Each exam has its own numbered steps in a sidebar (on a phone: the menu), each with a status badge: **Exercises**, **Layout**, **Students**, **Print**, **Scans**, **Digital grading** or **Paper grading**, **Results**, **Review**, **Export**; the **Overview** above them shows the exam's details. Every step has a **Next: …** button at the top right. See [The exam's steps](./exams#steps).
- **Many names are clickable.** Exercises open straight in the editor everywhere (on the **Exercises** step, while grading, in analytics); exams in the library open as an overview with **Open in new tab**. Names marked with **↗**, such as students, open in a new tab, so unsaved work in the current tab stays where it is.
- The **workspace menu** holds import, backup and export of your whole workspace.

## Help and documentation {#help-and-docs}

- **?** next to a heading, or **F1**, opens the help for that screen. It gives a quick direction; **More in the documentation** leads to the matching section of this guide.
- **Open the full manual** at the bottom of the help panel shows all help topics on one page. It is also linked from the sign-in page.
- **Documentation** in the footer opens this guide.
- In this guide, a click on a screenshot enlarges it; a second click or **Esc** closes it.
- [Info material](./material): slide decks and posters with a screenshot tour and an explanation of privacy and security, in German.

![The help dialog with links into this guide](../screenshots/guide/help-dialog.jpg)

## Next steps {#next-steps}

- [From exercise to analysis](./workflow): the usual workflow, step by step.
- [Exercise library](./exercises) and [Creating an exam](./exams) to prepare your first exam.
- [Undo a delete (Trash)](./trash): deleted something by mistake? It stays in the trash for 7 days.
- [Data flow and security](../data_flow_and_security): how the encryption works, for the technically curious.
