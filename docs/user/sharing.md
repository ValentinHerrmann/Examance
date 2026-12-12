---
editLink: false
---

# Sharing exercises and exams

Colleagues on the same Examance installation can share exercises and whole exams with each other, copy them and propose improvements to exercises back to the original. Whether your account may share is decided by the administrators of your installation; if it may not, the sharing buttons are not shown.

Sharing concerns **exercises, exams and [criterion sheets](./criterion-sheets#sharing)**. Students, scans, scores and results are never shared.

## Share an exercise {#share}

**Share…** on an exercise group makes the group, with all its current variants and files, visible to **every account of this installation**, together with your e-mail address. Others can view and copy it, but never change it.

You can also share:

- right after saving: when you save an exercise of your own that is not shared yet, Examance asks **once** whether to share it (see below);
- or all at once from the **Sharing** menu of the library, which also stops sharing everything.

### The question after saving {#ask-after-save}

After you save a new exercise, or an own exercise that was never shared and never asked about, a short question opens: it explains that the exercise becomes visible to all accounts, that others can copy it and keep their copies, and that your e-mail address is shown next to it.

- **Yes, share** needs the same tick as the sharing dialog (no personal data of pupils, you may pass it on).
- **No, keep it private** keeps it to yourself; you are not asked again for this exercise.
- Closing the question without an answer asks again the next time you save it.
- **Remember my decision** skips the question from then on. You can change the remembered choice in [Settings](./settings#share-default).

**Pause sharing** hides everything you share for a while without forgetting your choices.

Before you confirm, check two things: the exercise contains **no personal data of pupils**, and you are **allowed to pass it on** (for example, no copyrighted textbook material).

![Confirming a share](../screenshots/pitch/20-share-confirm.jpg)

## Copy a shared exercise {#copy}

The **Shared by others** view of the library lists what colleagues share. It is read-only and needs a connection to the server. **Copy to my library** puts an exercise into your own library:

- you get your **own copy** to edit freely and use in exams;
- changes or deletion by the person who shared it never affect your exams;
- if the original is no longer shared, your copy stays.

Your copy is a **fork**: it stands on its own, you may share it again, and it keeps receiving updates from the version you copied it from (see [Copies and forks](#forks)).

![Exercises shared by others](../screenshots/pitch/19-shared-library.jpg)

## Take over updates {#updates}

When the original changes, your copy shows **Update available**. **Update…** shows the differences between your version and the original:

- choose which variants to take over;
- edit the result right in the dialog;
- the result is saved as a **new version** of your copy. Your previous version, and every exam that uses it, stay unchanged.

**Unlink from source** keeps your copy as it is but stops the update notices for good. Your copy then counts as an original of its own.

## Share an exam {#share-exam}

**Share…** on an exam's card in the exam list or in the exam's header makes the whole exam visible to every account of this installation, together with your e-mail address: all versions, multiple-choice groups, order, page breaks, layout, header and logo. Several exams can be shared or unshared at once from the selection bar of the exam list; the **Sharing** menu above the list shares or stops sharing all your exams and pauses sharing.

- The exam is shared **as it is stored**, including the teacher name, class, course name and date in its header. Check them before you confirm.
- Your own exercises in the exam are **shared in the library too**; the confirmation lists them. Exercises you add to a shared exam later are asked about each time (following your [default](./settings#share-default)).
- Exams with exercises whose LaTeX code was not imported (results-only archives) cannot be shared; Examance names those exercises.
- **Stop sharing** hides the exam again. Its exercises stay shared in the library; stop those in the library if you want.
- Archived exams stay shared. Moving an exam to the trash stops the share; restoring it shares it again.

When you create a new exam, Examance asks once whether to share it. **Remember my decision** skips the question from then on; you can change it in [Settings](./settings#share-exam-default).

## Copy a shared exam {#copy-exam}

The **Shared by others** tab of the exam list shows the exams colleagues share. **Preview** compiles the exam without saving anything. **Copy to my exams** creates a new exam of your own with everything listed above:

- its exercises become your own copies in your library; copies you already have and did not change are reused;
- course, students and results are not copied; you choose the course afterwards;
- changes by the person who shared it never change your exam.

## Take over exam updates {#exam-updates}

When the shared exam changes, your copy shows **Update available**. **Update…** shows what changed, part by part, next to a compiled preview of your exam as it will look with your choices (**Refresh preview** after changing ticks):

- **title, header and layout** as a table, one tick per changed field. Class, course, teacher name and date start unticked, because they usually differ from course to course;
- **order and structure** (order of the exercises, groups, multiple-choice blocks, page breaks) side by side, taken or left as a whole; moved, new, removed and changed exercises are highlighted, and each exercise shows its variant, version and points;
- each exercise as new, changed, unchanged or removed. Changed and new exercises show their LaTeX, the task sheet and the solution as tabs.

Choose what to take over:

- changed exercises arrive as a **new version** of your copy; new ones are copied into your library. As for exercises, you can edit the merged text of each one before you take it over;
- exercises removed from the original stay in your exam unless you tick **Remove here too**; exercises you added yourself always stay;
- exercises you already graded in this exam always **keep** their current version, so no score is lost;
- versions that already have scans are never removed;
- if you changed the exam yourself since the last update, Examance asks before replacing your changes.

Updating is possible at any time, also after printing. If you already printed or scanned the exam, check the new layout before you print again.

## Copies and forks {#forks}

Every copy of a shared exercise, exam or criterion sheet is a **fork**: your own item that you may change, use and share again. It receives updates from the version you copied it from, and only when you choose **Update…**; nothing you or others do changes someone else's items.

So that the **Shared by others** views do not fill up with identical copies, they group each original with its forks:

- the original comes first;
- below it, **forks with own changes** fold out, each with the person it was copied from;
- copies without own changes are only counted;
- if the original is no longer shared, the group stays together under **Original no longer shared**.

## Propose a change to the original {#proposals}

If you improved your copy or added a variant, **Propose to original…** suggests it to the person who shares the exercise:

- changed variants are proposed as a **new version**, added ones as a **new variant**;
- your e-mail address is shown to them;
- you can withdraw an open proposal at any time.

Exercises with an open proposal carry a tag in the library that leads straight to the proposal; from there, **Open in library** opens the exercise.

## Review proposals {#reviewing-proposals}

Proposals for exercises you share appear under **Proposals**, and you get a short e-mail notice (without the content). For each proposal:

1. compare it with your current version;
2. edit it if needed;
3. **accept** or **reject** it.

Accepting always adds a new version or variant; existing versions and exams stay unchanged. A PDF preview is available only after accepting.

![Reviewing a proposal](../screenshots/pitch/21-proposal-review.jpg)

Accepted changes reach the proposer's copy through **Update…**. If you accepted the proposal unchanged, their copy is automatically back in sync with the original; only an edited acceptance shows **Update available** to them.

### How long proposals are kept {#proposal-retention}

| What | Deleted |
|---|---|
| Content of a decided proposal | right after the decision |
| The entry of a decided proposal | after 30 days |
| An open proposal nobody decided on | after 180 days |

## Propose changes to a shared exam {#exam-proposals}

If you improved your copy of a shared exam, **Propose to original…** on its card or in its header sends your changes to the person you copied it from. You choose what to send, with a compiled preview of the original as it would look:

- each changed field of the **title, header and layout**, in a table (class, course, teacher name and date start unticked);
- the **order and structure** (order of the exercises, groups, multiple-choice blocks, page breaks);
- each exercise you **changed**, shown next to the original;
- each exercise you **added**, and each one you **removed**.

Your e-mail address is shown to them. A new proposal from the same exam replaces your open one; you can withdraw it under **Proposals** at any time.

Proposals for exams you share appear in the **Proposals** tab of the exam list, with a short e-mail notice. The dialog shows the parts as above, with the compiled exam as it will look after accepting your current selection; each changed or added exercise has tabs for its LaTeX, task sheet and solution (**Show current version** compiles yours for comparison). The exam compiles first, the exercises after it. For each proposal you tick the parts you want, edit the merged text of each exercise if needed and then choose:

- **Apply to the original**: your exam takes over the chosen parts. Exercises you already graded keep their current version, and versions with scans are never removed;
- **Save as new exam**: a new exam of your own is created from your exam and the chosen parts; your exam stays as it is.

Changed exercises always become a new version in your library, added ones a new exercise. Parts you do not tick stay as they are in your exam: an exercise whose removal you leave unticked stays, an added exercise you leave unticked is not added, and without the order part added exercises are placed next to the exercise they followed in the proposal. If your exam changed since the colleague last updated their copy, Examance warns you; you can still accept. Exam proposals are kept like [exercise proposals](#proposal-retention).
