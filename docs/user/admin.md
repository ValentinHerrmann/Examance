---
editLink: false
---

# For administrators

Administrators of an Examance installation manage **accounts and the server**, nothing else. This page covers the user management in the app; installing and running the server is described in [Setup and updates](../hosting) and [Accounts and administration](../account_creation_and_management).

## Roles {#roles}

- **Teachers** work with exams, exercises and results, and see only their own.
- **Administrators** manage accounts and the server only. They cannot create or open exams or exercises; the app shows them just user management, settings and help. Someone who administers and also teaches uses **two accounts**.

Administrators get no access to anyone's exam content either, because it is encrypted in the teacher's browser. The one exception are [layout reports](#layout-reports), which a teacher sends on purpose.

## Invite someone {#invite}

**User Management → Invite**: enter an e-mail address and **Send invitation**. The account is approved right away and the address counts as confirmed; the person chooses a password through the link in the e-mail.

## Approve registrations {#approvals}

People can also **request an account** on the sign-in page. After they confirm their e-mail address and choose a password, the registration waits under **Approvals** (unless their domain is always allowed, see below). **Approve** activates the account and notifies the person by e-mail; **Reject** deletes the registration and sends a short notice.

![Pending approvals](../screenshots/pitch/15-admin-approvals.jpg)

## Always-allowed domains {#domains}

Registrations from domains listed under **Domains** are approved automatically once the address is confirmed, with the features chosen there. Changes apply to future registrations only.

Only list domains whose mailboxes your institution hands out itself (for example the school's own domain), **never public e-mail providers**.

![Allowed domains](../screenshots/pitch/16-admin-domains.jpg)

## Features per account {#features}

Under **Accounts** you decide for every account what it may use:

| Feature | When off |
|---|---|
| **Student data and results on the server** | results stay in the teacher's browser (hybrid mode only) |
| **Compile LaTeX on the server** | the browser compiles; the switch has no effect and is greyed out when the LaTeX service is not set up on this installation |
| **Share and copy exercises** | no sharing, no copying of shared exercises |
| **Send graded exams by e-mail and Artemis** | only slips; with it on, e-mail addresses and Artemis tokens pass through the server, see [Send by e-mail](./students#email); e-mail also needs a mail server configured on this installation (teachers see it greyed out otherwise) |
| **Students form their own teams through a link** | the Plan tab offers no team link and open links stop working; names of pupils without a team are readable by anyone holding a link, see [Students form their own teams](./criterion-sheets#team-signup) |
| **Let AI agents (MCP) work with exams and exercises** | the account cannot create agent tokens; switching it off revokes all of them at once, see [AI agents](./agents#admin) |
| **Let AI agents access student data (local AI only)** | agent tokens get no access to results, names or scans; only effective with results on the server, and meant only for a local AI |

Both AI-agent switches are off for new accounts and domains until you turn them on. Exams and exercises always live on the server. Options an account may not use show as "not enabled" for the teacher. Features can be changed at any time; turning off "student data on the server" makes the app move that teacher's results into their browser the next time it opens. Nothing is lost.

**Visible features** hides parts of the app from an account, the same ones teachers can switch off themselves under [Settings › Features](./settings#features); for a domain they apply to future registrations. Hiding is for a simpler interface; where a feature loads the server or stores personal data, the server also refuses new data for it: course lists, grades, participation notes, scans, MC training donations, results sent to students and objection windows. Existing data stays readable and deletable.

## Reset sign-in factors {#reset-factors}

If a teacher lost their phone or security key and has no backup code and no other factor left, reset their sign-in factors with the key icon under **Accounts**. The authenticator app, backup codes and all passkeys are removed, and the account is signed out on every device at once. You choose what happened:

| | **Device lost** | **Suspected misuse** |
|---|---|---|
| When | The device is gone or broken, nothing else | Someone else may know the password or be signed in |
| Password | stays valid | is blocked at once; the person gets a link for a new one by e-mail |
| Afterwards | The person signs in and sets up a new second factor | The person chooses a new, different password, enters the recovery code once and sets up a new second factor |

If the person opened their data only with a passkey so far, they need their recovery code after "Device lost" too. A password that is already blocked stays blocked; the person then gets a new link.

For suspected misuse, mind two things: if the **mailbox** could be affected too, have its password changed first. And ask whether the **recovery code** is at hand; without it, the existing student data and grading stay unreadable. If the e-mail did not arrive, send it once more with **Send link again**.

The factors of an **admin account**, including your own, can only be reset on the server, see [Accounts and administration](../account_creation_and_management).

## Delete accounts {#delete-accounts}

Under **Accounts** you can also delete accounts (with the option to keep the exercises without a name).

![Account management](../screenshots/pitch/14-admin-accounts.jpg)

## Layout reports {#layout-reports}

When a teacher reports a LaTeX layout problem, administrators receive an e-mail without content, and the **Layout reports** tab shows the description, the attached LaTeX code, the PDFs and who reported it.

- If the teacher agreed to publication, the text under **For GitHub** can be pasted into a new GitHub issue. It holds the teacher's description, the kind and position of the error and the LaTeX code of the exercises; the exam header consists of placeholders, and anything that cannot be published is marked "left out". Read it for names and other personal details before publishing. **Do not attach the PDFs or files**: the PDFs show the full exam header. Otherwise the report must not be published.
- **Mark as resolved** notifies the teacher by e-mail, optionally with a note.

## Maintenance mode {#maintenance}

**User Management → Maintenance** announces a maintenance window with a lead time (0 minutes works too) and an expected duration:

- Signed-in teachers are reminded **5 minutes and 1 minute** before (with a lead time of 1 minute or less: at once and 10 seconds before).
- From the second reminder, sign-in is paused for everyone except administrators.
- From the start, no exam data can be changed until you end the maintenance.
- Optionally, the database is backed up when the maintenance starts; begin your work only once the backup is done.

![Announcing maintenance](../screenshots/guide/admin-maintenance.jpg)

The counters show how many teachers are online, how many saw the announcement and how many confirmed they saved their work. When nobody is signed in any more, **Start now** cuts the countdown short.

Updates on deployment announce themselves the same way (5 minutes ahead) and always back up the database first. Operator details: [Maintenance mode](../dev/maintenance_mode).
