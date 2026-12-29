---
editLink: false
---

# Courses and students {#courses}

Under **Courses** (in the navigation bar) you manage your classes and courses with their students, across every exam and school year. You import a class list once, enter time extensions and large print once, and then take the students over into every exam of the course.

## Create a course and add students {#create}

- **New course** creates a course: name (for example *10a Maths*), subject, school year, grade and notes.
- **Import a class list** works with a Mebis list, a pasted list or an Artemis course, see [below](#import).
- **Add student** (at the top of the card with the student list) adds a single student by hand.
- **Edit** changes name, student number, Mebis ID, Artemis ID, e-mail address, [time extension and large print (A3)](students.md#special-needs), for one row or several ticked ones at once. Time extension and large print then apply to every exam you take the students into.
- **Order** and the arrows in a row set the numbers in the course list; exams take them over and print them on the stickers.
- Every student gets a fixed QR code content when created. Their stickers therefore carry the same code and the same [personal key](students.md#personal-keys) in every exam, even after you change the name.

The course page shows the students first. The course's exams and other school years stand to the right of them on very wide screens, below them otherwise. In the header, **More actions** holds among others **Next school year** and **Archive**.

### Import a class list {#import}

In an empty course the import is already open on the page. In a course with students, **Import list** at the top of the card opens the import in a dialog. An archived course has no import.

1. Choose **File**, **Paste** or **Artemis course**. Check a pasted list with **Check list**.
2. Examance shows first what is added and what changes. Students already in the course are recognised by their ID, otherwise by name. If a name fits several students (or the list holds a name twice), Examance does not guess: pick who each such row means, or add it as a new student. The preview also names students who are in the course but not on the list (they stay in the course), and students who are on the list but recorded as having left (this stays).
3. **Apply** saves. The page then says how many are new and how many were updated.

If saving stops halfway, Examance says how many are saved already. **Apply** saves the rest and creates nobody twice. If you close the dialog or leave the page with pasted text or an open preview, Examance asks first.

![Course list with the current school year and the archive](../screenshots/pitch/22-courses.jpg)

## Link exams to a course {#exams}

1. When you create an exam (**New exam**) or later in its details (Overview), choose one of your courses in the first row, **Course**. The same row holds what the course fills in: **Subject** and **Grade** (where the course has them), **Class** and the printed class (the course name). They show as text with a pen: a click changes them. A value that differs from the course is highlighted, and the arrow beside it brings back the course's value.
2. On the exam's **Students** page, the course sits in a strip at the top; without one, pick or create it there, since a whole class always comes from a course (single students can be added without one). **Take students over from the course** adds every student still in the course, with time extension, large print and number. While the exam's list is still empty, the take-over opens by itself when you visit the page. The class list itself is imported on the course page.
3. When something changes in the course later (new students, a new e-mail address, a changed time extension), **Sync with course** brings the exam up to date.

Before every sync Examance shows who is added, what changes for whom and who left the course. Only **Apply** writes anything. Students you had entered by hand or from Mebis before linking are recognised by their QR code or name and linked instead of added twice.

**For this exam only.** The exam's list is a copy: what you change in an exam does not change the course, and a course never changes an exam on its own.
- If you change something for a course student on the exam's Students page (say a time extension for this exam only, or the order), the row is marked *this exam only*. The sync leaves those values alone and lists them under "Changed for this exam only"; a tick there takes the course values again. In the table, a small ↺ beside each changed value takes the course value of just that field back at once.
- You can add or remove single students in the exam. When someone from the course is missing at a sync, Examance offers to add them: ticked if they joined the course on or after the day the exam was created, otherwise unticked, since you probably removed them on purpose. Students who left the course are listed too; they leave the exam only if you tick them (scanned ones always stay).

![A course with its students and exams](../screenshots/pitch/23-course-roster.jpg)

## Students who leave {#leaving}

When a student leaves the course during the school year (change of school, dropping out), tick them and choose **Record leaving**, with the date and a short note.

- They stay in the course list, greyed out, and in every past exam with their results.
- They are not taken into new exams. When syncing an existing exam you can remove them while their work is not scanned; scanned work always stays.
- **Take back in** undoes a leaving date.
- **Remove from course** takes a student out of this course only; **Delete** deletes them with every course membership. Both go to the [trash](trash.md). Their rows in existing exams stay either way.

## A new school year {#years}

**Next school year** (in the **More actions** menu of the course page) creates a new course: Examance suggests the name and school year (the last number in the name goes up: *10a* → *11a*, *Maths 2025/26* → *Maths 2026/27*), you choose the students who move on (those who left are not ticked). The current course stays as it is; tick **Archive the current course** if you no longer need it. Time extensions, large print and the order move along. If the connection drops halfway, the dialog stays open: **Continue** finishes the same new course and adds only the students still missing. If you closed the dialog or reloaded the page before it finished, open **Next school year** again: it offers **Continue this course** for the new course that is already there, so you do not end up with a second one.

A course over two school years (the upper secondary template in the [gradebook](gradebook.md#scheme)) has no **Next school year**: it already holds both years and ends with them. It shows both school years (for example *2025/26–2026/27*); its school year field is the first one.

Every student stays the same person across years and courses. **History** (the clock icon in a row) lists their courses with school year and leaving date and the exams they were taken into. Their grades in each course are in the course's [gradebook](gradebook.md).

The Courses page groups courses by school year like the exam list (the current and later years open; a course over two school years is listed under the current one while it runs), plus "No school year" and the archive at the bottom. Archived courses can be viewed but not edited until you restore them from the archive.

![Carrying a course over into the next school year](../screenshots/pitch/24-course-rollover.jpg)

## Privacy {#privacy}

- Only the **course name** is stored unencrypted on the server, like the class of an exam. Subject, school year, grade, notes and all student data (names, IDs, addresses, time extensions, large print, leaving dates) are encrypted.
- They are stored where your results live: on the server in “everything on the server” mode, only in this browser in hybrid mode. When you [switch the storage mode](settings.md#switching), they move along.
- A [backup](backup.md) of a whole workspace contains courses and students; a backup of a single exam only its link.
- **Former students.** When students have not been in a running course for longer than the time you set (24 months by default, **Settings → Courses → Reminder about former students**), the Courses page suggests deleting them. Nothing is deleted on its own.
- **Access and erasure (GDPR).** In **History**, **Export data** exports everything the course management holds about a student. **GDPR erasure** deletes a student from every course at once, without the trash, and ends their criterion sheet links. If changes to courses or grades still wait to be sent, Examance asks you to send or discard them first. If course or grade records cannot be decrypted, it says how many. Export and erase exam results in the exam itself.
