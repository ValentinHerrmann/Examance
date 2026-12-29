import type { Translations } from '../types';

export const help: Translations['help'] = {
    ui: {
        title: 'Help',
        navLabel: 'Manual',
        manualTitle: 'Manual',
        contents: 'Topics',
        searchPlaceholder: 'Search help …',
        noResults: 'No topic matches “{query}”.',
        openManual: 'Open the full manual',
        backToOverview: 'Back to overview',
        openHelpFor: 'Help on: {topic}',
        openHelp: 'Open help',
        statusBarHint: 'Open help (F1)',
        moreInfo: 'Read more',
        showTip: 'Show explanation',
        onboardingLink: 'Open the manual',
        onboardingCta: 'New here? How Examance works',
        onboardingHint: 'A short overview of storage, exercises, scanning and grading.',
        unlockLink: 'User guide',
        docsLink: 'More in the documentation',
        docsTopic: 'Documentation on this topic',
    },
    tips: {
        storageServer: 'Exams, exercises and results live on the server, but encrypted: the key stays in the browser, so the server cannot read the contents. Only the LaTeX source of exercises and exams and the total score are unencrypted.',
        storageHybrid: 'Exercises and exams live on the server (useful for a shared department catalogue). Student data, scans and scores stay in this browser only, encrypted, and are not visible on other devices.',
        latexLocal: 'The exam is typeset in the browser (WebAssembly XeLaTeX). The LaTeX source never leaves the device. The engine loads in the background after sign-in or when you switch to this option (one-time download); until then the first run takes longer.',
        latexServer: 'The server typesets the exam. Slower and without a live preview, but it also works on devices where compiling in the browser does not; the LaTeX source is transmitted.',
        variantKey: 'Variants are different phrasings of the same exercise (group A/B/C). They share grading and statistics while making copying harder.',
        mcPenalty: 'Points deducted for a wrongly ticked option. 0 means no negative marking. An exercise total never drops below zero.',
        exerciseScore: String.raw`Counts \BE (1 point), \hBE (0.5) and \qBE (0.25) in the source, and every correct option in MC questions. A fixed score replaces the counted one; clear the field to count again.`,
        requirementLevel: 'Requirement level I: reproduce, II: apply and transfer, III: reflect and solve problems. Shown only on the solution sheet.',
        partExercises: 'Parts a), b), c) get their own subtitle and score box. An empty score counts the part’s scoring units.',
        blindGrading: 'During grading only the pseudonym is shown, never the name. Result and person are re-linked only after the grading pass.',
        pseudonymQr: 'The cover page of every exam carries the student’s QR code, as a sticker or printed directly. Scanning splits the stack along those codes and assigns the pages automatically.',
        gradingKey: 'The grading key decides which score earns which grade: linear, upper-secondary weighted, or with your own cutoffs.',
    },
    topics: {
        gettingStarted: {
            title: 'Getting started',
            summary: 'The whole path, from the first exercise to the finished analysis.',
            organise: {
                h: 'Favorites, school years and archive',
                p1: 'The exam list is split into sections you can fold away: favorites (star on the card), “Date unclear” for exams without a full date, one section per school year (August to July, by the day the exam is written) and the archive (⋯ menu of the card). Archiving deletes nothing.',
            },
            s1: {
                h: 'What Examance does',
                p1: 'Examance covers an exam end to end: collect exercises, typeset the exam, import the scanned sheets, grade them anonymously, and analyse the results.',
                p2: 'All sensitive data is encrypted in the browser before it is stored. The key is unlocked in the browser and never leaves the device. The server receives your password when you sign in and stores only a hash of it.',
                p3: 'To try things out, "Add example data" in the still empty exam overview creates example exercises, two example exams and graded sheets of invented students. For a quick overview, see the posters under "Posters: features and privacy" on the sign-in page.',
            },
            s2: {
                h: 'The usual workflow',
                l1: 'Create exercises in the library, or reuse existing ones.',
                l2: 'Assemble an exam, set the grading key and typeset it as a PDF.',
                l3: 'Have the printed sheets, each with its QR sticker, written, then scan the stack into a single PDF.',
                l4: 'Import the scan; Examance splits and assigns the sheets by their QR codes.',
                l5: 'Grade anonymously, then analyse or export the results.',
            },
            home: {
                h: 'The home page',
                p1: 'The home page shows what is open (ungraded scans, unanswered objections, exams past retention, former students), your courses with this term’s unfinished grades to continue and “Enter grade” and the newest exams with their next step. All exams are under “Exams”.',
            },
            s3: {
                h: 'Help and documentation',
                p1: 'This help gives a quick direction; the ? buttons and F1 open it for the current page. “More in the documentation” leads to the matching section of the user guide, with all details and screenshots.',
                p2: 'Many names are clickable: exercises open straight in the editor, names marked with ↗ open in a new tab, so unsaved work in the current tab stays where it is.',
            },
            s4: {
                h: 'Back up your workspace and share results',
                p1: '“Back up or share workspace” in the workspace menu creates a password-protected .examance archive with all exams, exercises and results; “Export” on an exam backs up just that exam. The password needs at least 12 characters. In hybrid mode this is your main backup. “Without exercise texts (to share results)” passes results on without handing over your exercises.',
            },
            s5: {
                h: 'Several exams at once',
                p1: 'Tick exams in the list (or all shown ones in the toolbar above it) to change details such as topic, subject or date for all of them, add LaTeX packages, export or delete them together. Before applying, the dialog shows every change per exam.',
            },
        },
        agents: {
            title: 'AI agents (MCP)',
            summary: 'Let an AI agent such as Claude Code work with exercises and exams through a connector.',
            s1: { h: 'Set up the connector', p1: 'Download the connector in Settings, create a token and add both to your AI client with the command the dialog shows with your token; for student data --allow-student-data goes after the file path. The connector updates itself every time it starts. The agent runs on your computer; Examance never talks to the AI provider. Start it in a folder of its own and keep the token outside it; the connector never replaces an existing file.' },
            s2: { h: 'Permissions', p1: 'Every token has its own permissions and expires after 1 to 90 days. Changes to exercises are saved as a new version, deleted ones go to the trash, and an agent cannot delete exams.' },
            s3: { h: 'Student data', p1: 'Only when your administrators allow it, only with results on the server and only with a local AI. Point suggestions count only once you confirm them, for an exercise with parts each part on its own; in the step "Digital grading", tab "By exercise", you check and confirm them. The agent\'s marks and short corrections on the scan are orange and turn red when you confirm the exercise; a note above the sheet asks you to look through it ("Looked through"), which PDFs wait for; it places them beside the answers, never on what the student wrote. The agent writes a closing remark only for very good work (one word of praise) or a clear general weakness (what goes well and a general hint); it blocks the student\'s PDFs until you confirm or change it.' },
            s4: { h: 'Revoke', p1: 'Revoking ends a token at once. Do it as soon as you no longer need it.' },
        },
        storageModes: {
            title: 'Storage and encryption',
            summary: 'Where your data lives: entirely on the server, or with results only in the browser.',
            s1: {
                h: 'The two storage locations',
                l1: 'All on the server: exams, exercises and results live on the server and are available in every browser of your account, encrypted client-side.',
                l2: 'Hybrid: exercises and exams live on the server; student data, scans and scores only in the browser where they were recorded. Back them up with a .examance archive.',
                l3: 'The storage location belongs to your account and applies in all browsers. You choose it on your first sign-in; there is no default.',
            },
            s2: {
                h: 'What is encrypted',
                p1: 'Student data, names, scans, annotations and scores are encrypted in the browser; the server only sees ciphertext. Technical fields, the LaTeX source of exercises and exams and the total score stay unencrypted. Without your password and recovery code nobody can recover the data.',
            },
            s3: {
                h: 'Changing storage location',
                p1: 'You change the storage location in Settings (the “Data” label in the navigation bar). Examance moves the results exam by exam, checks that everything arrived, and then asks whether to keep or delete the old copy. Changes not yet sent must be sent first (“Send now”).',
            },
            s4: {
                h: 'Notices about local data',
                p1: 'A browser’s storage always belongs to exactly one account on one server. If it holds data of another account, from earlier hybrid use or from the former purely local mode, a notice explains what to do.',
            },
            s5: {
                h: 'Getting deleted data back',
                p1: 'Whatever you delete spends 7 days in the trash (account menu), where you can restore it. The server copy left behind by a switch to “Hybrid” is removed after 7 days and cannot be brought back from the app. What is still in the trash there moves to this browser’s trash when you delete that copy.',
            },
        },
        exercises: {
            title: 'Exercise library',
            summary: 'Create, tag and maintain exercises, with variants and versions, and share them with others.',
            favorites: {
                h: 'Favorites and archive',
                p1: 'Mark exercise groups as favorites with the star, or archive them at the bottom of the expanded group. Favorites are listed first and again under “All”; the archive starts folded.',
            },
            s1: {
                h: 'Collect instead of copy',
                p1: 'Exercises live in your library, tagged by grade, subject and topic. The filters at the top narrow it down, “Sort by” orders it. An expanded entry shows which exams use the exercise; “Preview” shows the last compiled PDF.',
            },
            noLatex: {
                h: 'Without LaTeX knowledge',
                p1: 'You don\'t have to learn LaTeX: the template sets the header, QR field, score boxes and solution sheet, and you write only the exercise and its solution. “Insert LaTeX snippets” adds answer fields, formulas, tables and subject drawings with placeholders; with LaTeX in the browser you type right on the page. Multiple-choice exercises are written in a form, and when typesetting fails, Examance names the line and the cause.',
                p2: 'Ready-made exercises are a good start: from your department, from the example data, or drafted by your AI agent.',
            },
            bulk: {
                h: 'Several groups at once',
                p1: 'Tick exercise groups to change topic, grade and subject for all of them, export, share or delete them. Groups an exam uses are kept when deleting.',
            },
            s2: {
                h: 'The editor',
                p1: 'Each exercise is a LaTeX fragment with a live preview: with LaTeX in the browser, after the first compile it recompiles by itself as you type. “Insert LaTeX snippets” above the source offers snippets for solutions, scoring and formatting, plus subject-specific ones such as tree diagrams, circuits or structural formulas. Ctrl + F searches, Ctrl + H replaces. An existing exercise saves itself; “Close” saves whatever is still pending.',
                p2: 'With LaTeX in the browser the preview is a second editor: your cursor blinks in the pages, a click places it (it then lights up briefly in the code), double and triple clicks select a word and a line, dragging selects (hold Space or the middle mouse button to move the pages), and what you type goes into the LaTeX and shows on the page within about a second. Template text (header, score boxes, exercise titles) only shows a hint. In the exam preview, a click opens the exercise in the editor at that place.',
            },
            s3: {
                h: 'Scores, part exercises and requirement levels',
                p1: String.raw`The score is counted from the source: \BE is one point, \hBE half a point, \qBE a quarter, and every correct MC option one. “Score and structure” above the source shows how it is made up and can fix it to a set value.`,
                p2: '“Add part” splits an exercise into a), b), c), graded per exercise or per part. Requirement level and competencies appear only on the solution sheet.',
            },
            s4: {
                h: 'Variants and versions',
                p1: 'Variants are equivalent phrasings of the same exercise, e.g. for groups A and B; they are analysed together. Versions record the revisions without changing the analysis of past exams. “Duplicate” creates a separate copy of the group.',
            },
            s5: {
                h: 'Multiple choice',
                p1: 'Tick-box exercises store their options, the correct answers and an optional penalty. The ticks are detected automatically when scans are imported. Several tick-box exercises can be combined into an MC group on the exam page; that only affects the layout.',
            },
            s6: {
                h: 'Images, files and packages',
                p1: 'Attach the files your source includes (no SVG, convert it to PDF first). Add your own packages for all exams under Settings → “LaTeX and printing” → “LaTeX packages”, or for one exercise under “Packages of this exercise” in the editor.',
            },
            s7: {
                h: 'When compiling fails',
                p1: 'The error message names the exercise and line and, where recognised, the likely cause. “Create prompt for AI chat” and “Create AI prompt” in the editor prepare a prompt for an AI chat of your choice; Examance itself sends nothing. If a PDF looks wrong, use “Report LaTeX layout problem” below the preview.',
            },
            s8: {
                h: 'Sharing and copying exercises',
                p1: '“Share…” makes an exercise group visible to every account of this installation, together with your email address. After you save an own exercise that is not shared yet, Examance asks once whether to share it. Under “Shared by others” you copy exercises into your library as your own copy; “Update available” signals changes to the original.',
            },
            s9: {
                h: 'Proposing changes to the original',
                p1: '“Propose to original…” suggests your improvement to the person who shares the exercise. They review it under “Proposals”, can edit it, and accept or reject it; accepting always adds a new version or variant. A rejected or withdrawn proposal stays in the trash for 7 days.',
            },
            s10: {
                h: 'Exporting (ZIP)',
                p1: '“Export (ZIP)” on an exercise group and “Export library” download the exercises as readable LaTeX with their files, e.g. for Overleaf. “Import” reads both ZIPs back, also into another Examance installation.',
            },
        },
        examCreation: {
            title: 'Creating an exam',
            summary: 'Header data, exercise selection, grading key and the PDF run.',
            s1: {
                h: 'Header data',
                p1: 'Subject, class, exam type, date and number appear on the cover sheet and are always printed in German. The optional topic only organises the overview and is never printed.',
            },
            s2: {
                h: 'Assembling exercises',
                p1: '“New exam” asks for the header data and opens the exam. There you pick exercises from the library or write your own with “New exercise”; the arrows reorder them. “Insert page break” starts an exercise on a new page.',
                p2: '“Duplicate” creates a new exam with the same exercises and settings, e.g. for a parallel class. Students and results are never copied.',
            },
            s3: {
                h: 'Grading key',
                p1: 'The grading key decides which percentage earns which grade: a preset or your own cutoffs for grades 1 to 6.',
            },
            s4: {
                h: 'Layout options',
                p1: '“Print a name line next to the QR code box” adds a name line to the title page. “Space for extra solutions at the end” fills the last page with a grid area. “Show how to correct a cross at every multiple-choice task” prints a short line on withdrawing and re-choosing a cross under every multiple choice task. Logo and LaTeX packages of a single exam are set under “Edit Exam”. The templates at the top of the Layout step set every option but the logo; use ⋮ on a template to save your current settings into it, rename it or reset it.',
            },
            s5: {
                h: 'Typeset and print',
                p1: 'The run produces a print-ready PDF with a box for the QR code on the cover page. Print the sheets exactly as typeset, without scaling: the QR code has to stay readable, otherwise the scan cannot be assigned automatically later.',
            },
            s6: {
                h: 'Extra time, large print and the timer',
                p1: 'Enter the working time and, if needed, a reading time in minutes in the exam details. On the Students page each student can get extra time (in minutes or percent) and large print (A3). The extra time is printed next to the name on stickers and copies, large-print copies come as a separate A3 file. "Timer" sends the working time, reading time and the extensions to Examtimer in the exam room.',
            },
            s7: {
                h: 'Groups and retakes',
                p1: 'With "+" beside the tabs of the Exercises step you add group B (up to D) against copying, or a retake (N, N2 …). Each version has its own exercises, MC blocks and page breaks; exam details, layout, grading key, students and results stay shared. The title gets "– B", the page codes name the version, and the scan sorts every page into the right version by itself.',
            },
            share: {
                h: 'Sharing and copying exams',
                p1: '“Share…” makes a whole exam, with all its groups, layout and header, visible to every account of this installation, together with your email address; your exercises in it are shared in the library too. Under “Shared by others” in the exam list you copy an exam as your own; “Update available” signals changes to the original. Students and results are never shared.',
            },
        },
        scanning: {
            title: 'Scanning and assignment',
            summary: 'From the paper stack to an assigned, encrypted sheet.',
            s1: {
                h: 'Importing the stack',
                p1: 'Scan the whole stack into a single PDF on the school copier and upload it here. Examance splits it into submissions along the QR codes and encrypts every page in the browser right away.',
            },
            s2: {
                h: 'Pseudonyms, not names',
                p1: 'The QR code points at a pseudonym, not a name. The link between person and submission is stored separately and restored only after grading.',
            },
            s3: {
                h: 'When assignment fails',
                p1: 'Pages with an unreadable or missing QR code are listed separately. Assign them with the sticker text or a code of your own.',
            },
            s4: {
                h: 'Checking MC detection',
                p1: 'Ticked boxes are detected automatically on import. In the step “Digital grading”, tab “Check MC”, you confirm or correct the uncertain detections first; every confirmed or corrected question counts as verified. MC points are changed only there; grading skips MC questions. “Spot-check” opens a random confident detection.',
            },
            s5: {
                h: 'Re-running detection',
                p1: '“Re-run MC detection” evaluates all scans again with the current settings. Verified questions and manually entered scores stay unchanged. The detection method is chosen under Settings → “Grading and scans” → “Fine-tune MC detection (OMR)”.',
            },
            s6: {
                h: 'QR codes',
                p1: 'Without QR codes, Examance cannot assign pages by itself. “Print QR codes” on the exam page prints a label sheet from a list of names, optionally with a personal key each student keeps. Or it prints the codes directly onto the exam copies: the top-right corner of page 1 then carries name and key, which you snip off before handing out.',
            },
        },
        grading: {
            title: 'Grading',
            summary: 'Annotate the scan anonymously, award points, auto-score multiple choice.',
            s1: {
                h: 'Grading blind',
                p1: 'During the grading pass you see the handwriting and the answer, but not the name. That is the core of the method: the assessment is made without knowing the person.',
            },
            s2: {
                h: 'Annotating',
                p1: 'Marks and stamps sit on a layer above the scan; the original stays untouched. Text writes a short correction (up to 3 lines) where you tap; the closing remark below the scoring panel goes in one line below the score table, ending flush with its right edge. Click an exercise in the scoring panel to make it the stamp target. Scroll through the pages; Ctrl + mouse wheel or pinching zooms.',
                p2: 'Points are awarded per exercise. Total score and grade follow continuously from the grading key.',
            },
            s6: {
                h: 'Parts and score boxes',
                p1: 'Exercises with parts can be graded part by part; the exercise counts as graded once all of its parts are. The printed score boxes and the table at the end fill in automatically on the scan and in the graded PDF.',
            },
            s8: {
                h: 'Grading by exercise',
                p1: 'The grading start page shows the recommended order: check MC, grade exercise by exercise, review whole exams, publish, answer objections. When grading by exercise you see only the exercise\'s part of the scan plus writing pages, without other points or the grade.',
            },
            s7: {
                h: 'The right exercise',
                p1: 'The scan is dimmed outside the selected exercise (the Focus switch in the header row turns it off for this submission). A stamp or stroke in another exercise\'s area asks whether to switch to it; on extra paper Examance asks which exercise the points belong to.',
            },
            s9: {
                h: 'Sample solution',
                p1: 'The Solution switch in the header row shows the sample solution of the current exercise in a column beside the scan (40/60 at first, drag the edge between them to change it), cut down to its content; in a whole exam the score card meanwhile becomes a slim row atop the solution; click the solution to enlarge it. This browser remembers whether it is open and how wide.',
            },
            s3: {
                h: 'Tick-box exercises',
                p1: 'For single and multiple choice, the detected ticks and the penalty are applied automatically. You can review and correct the result before saving.',
            },
            s4: {
                h: 'Classes graded on paper',
                p1: 'In the step “Paper grading” you enter points without scans directly in a grid, or paste them from Excel (Ctrl + V).',
            },
            s5: {
                h: 'Work in progress',
                p1: 'Points and annotations save themselves, also before you switch to another student. Examance asks whether to discard changes only when saving fails.',
            },
        },
        stats: {
            title: 'Exam analysis',
            summary: 'Grade distribution, borderline cases and export for one exam.',
            s1: {
                h: 'Grade distribution',
                p1: 'Three charts show the grade and percentage distribution, always from the best result on the left to the worst on the right and coloured by grade. The tiles above give average, pass rate, median and standard deviation; a click on its name explains the figure. SVG, PDF and PNG download a chart.',
            },
            s2: {
                h: 'Borderline cases',
                p1: 'The “Borderline” tile counts close calls: “+” just below the better grade, “−” just above the worse one. The table below lists them; clicking one opens the submission anonymously in grading.',
            },
            s3: {
                h: 'Partially graded submissions',
                p1: 'Submissions where not every exercise has been graded yet are included with their provisional percentage and drawn in a lighter tone.',
            },
            s4: {
                h: 'Export',
                p1: 'The CSV export gives the grades for the school’s grade management. “Export” with “Readable ZIP” bundles graded submissions as PDF, LaTeX source, a summary and the grades. Both contain real names and are unencrypted.',
            },
            s5: {
                h: 'Share with students',
                p1: '“Share with students” on the exam page gives each student a personal link to their graded exam, printed on slips to hand out. The sample solution can be added. Students only view both in the browser, without a download; encryption happens in the browser, the server cannot read anything, and the links expire.',
            },
            s6: {
                h: 'Objections to the grading',
                p1: 'With “Allow objections until …” when sharing, students can object to each (sub)exercise through their link (500 characters at most). You answer on the grading page under the exercise; “Send reply” updates the result under the same link and can notify the student by e-mail. The “Objections” tab of the Review step lists every open and answered objection with the whole conversation, without names until you reveal them.',
            },
        },
        analytics: {
            title: 'Cross-exam analytics',
            summary: 'Exercises with weak results and variant fairness across exams.',
            s1: {
                h: 'Across exams',
                p1: 'Analytics combines several exams and shows how results develop over time, across grades and across subjects. The histogram sorts all fully graded submissions by their percentage; colours and bands follow one shared reference key.',
            },
            s2: {
                h: 'Exercises with weak results',
                p1: 'The table “Quality of exercises and questions” starts with the weakest exercises. The exams in it are links, and the name opens the exercise. The figure “Flagged Exercises (< 60%)” leads there.',
            },
            s3: {
                h: 'Variant fairness',
                p1: 'For exercises with variants it compares whether one phrasing was systematically harder than the other. That is the basis for reworking an unfair variant.',
            },
            s4: {
                h: 'Personal statistics',
                p1: 'For every graded exam Examance keeps anonymous, encrypted statistics without names or scans that only you can see. They stay when the results are deleted after the retention period and, if you choose, after the exam is deleted.',
            },
        },
        gradebook: {
            title: 'Gradebook',
            summary: 'Oral grades, presentations and projects per course, with weights and averages.',
            s1: {
                h: 'Choose a grading structure',
                p1: 'In a course, under “Grades and assessments”, first choose a structure: Bavaria lower secondary (major to minor assessments), Bavaria upper secondary (0–15 points), written to oral or a simple average. Adjust categories, weights, terms and symbols freely afterwards. Tendencies (2+, 2-) only show and count as the whole grade; a new scale converts entered grades by the official table.',
            },
            s2: {
                h: 'New grade',
                p1: 'The course card lists up to three unfinished grades of the term (with “18/25 graded”); tap one to continue it. “New grade” (in the course, or on the course card) asks how you grade: direct input, criterion sheet (for any kind of work), participation log or import from list; tap one of the kinds of work listed under each to start right away. Date, term, category and weight come from the structure, and the class list opens. “More settings” leads to raw points with a grading key, groups or another category; the pen in the column header changes it later; the title opens the details: a criterion sheet’s presentation page, an exam’s overview, or the participation log. Plain grades have no page of their own: change them right in the table. Raw points show as a grade in the table, with the points small beneath. The course’s exams (written tests too) appear on their own with their grades. “Import from list…” takes grades from a pasted list, a CSV file or a Mebis grading worksheet: every grade column becomes a graded work, you see everything in a preview first, and one Undo takes back the whole import.',
            },
            s3: {
                h: 'Entering grades',
                p1: 'Tap a cell of the table: grades are 1 to 6 with an optional + or −, points go through the groups 15–13 down to 0. With a mouse and keyboard, type “2-” and Enter to move on to the next student. Every grade is saved at once and can be undone from the notice at the bottom; ✕ removes it. The class list (as a list or one student at a time) is made for the phone in class; groups get one grade that you can change for single members.',
            },
            s4: {
                h: 'Averages',
                p1: 'The table shows per term (and, if you like, for the whole year) the weighted averages of each category and overall, to two decimals. Enter the report grade yourself in the last column.',
            },
        },
        rubrics: {
            title: 'Criterion sheets',
            summary: 'Criteria for presentations and projects: points with a factor or a grade per criterion, for groups too.',
            s1: {
                h: 'Create a sheet',
                p1: 'Under “Criterion sheets” you create a sheet. With “Points per criterion” every criterion gets levels such as 0–3 points with a description per level and a factor; a negative factor is a deduction (for example −5 for being late). With “Grade per criterion” every criterion gets a grade with a weight. Comment rows take free text and, if you like, a score that counts like a criterion. One sheet can give several grades, each from its own sections.',
            },
            s2: {
                h: 'Grade with the sheet',
                p1: 'In a course gradebook, choose presentation or project in “New grade”, then a sheet; the presentation gets its own page. In the “Plan” tab you set groups, order, days and topics beforehand; on the day, “Grade” opens at the first open talk. On the left is the plan with the progress (done, partly, open), on the right the sheet: tap levels or grades and write comments; “Next” follows the plan. The overall grade is calculated for you (points through the grading key, grades as a weighted average); you can overwrite it. “Results” shows all grades, “Settings” the weight and grading key. “Send” gives each student their filled sheet as a link or PDF, as with graded exams (without objections). Later changes to the sheet only reach the presentation when you take them over in its “Sheet” tab.',
            },
            s3: {
                h: 'Groups',
                p1: 'Groups are made in the “Plan” tab: “Make groups”, drag names between groups, or take them from an Artemis team file; anyone in no group presents alone. They apply to every grade of the sheet. Choose a group on the left and every mark applies to all its members. Per criterion or section the sheet decides: together, changeable per student (the default), together (a change at one member applies to the whole group) or individual (only per student).',
            },
            s4: {
                h: 'Print and share',
                p1: 'Print a blank sheet; on the page of a presentation, “Print / export” holds the sheet of the chosen group, all filled-in sheets, the plan as a PDF and the Artemis team file. If sharing is enabled for your account, you can share sheets and take sheets others shared; a copy shows when there is a new version.',
            },
        },
        collected: {
            title: 'Collected grades',
            summary: 'Combine many small results such as short quizzes into one grade, with rules for absences and import from Artemis or Mebis.',
            parts: {
                h: 'Parts and points',
                p1: 'In the gradebook, choose "Collected grade" under "New grade"; it gets its own page. Under "Scores" you add parts (title, date, maximum) and enter the points; Enter moves to the next student. An empty field without an absence counts as 0. Entries to check are marked red and counted above the table: absent on the quiz day but with points, or present but with no or 0 points. On the right are the percentage and the grade through the grading key; tap it to set the grade by hand, clear it to compute again.',
            },
            rules: {
                h: 'Rules for absences',
                p1: 'The menu in a cell marks "Absent on the quiz day" or "Absent in the lesson before". Under "Settings" you choose for both cases how the part counts: normally, not at all, not with points as a bonus, half with a bonus, only if better, or a rule of your own. The lesson before follows from your lesson times; you can change it per part.',
            },
            import: {
                h: 'Import scores',
                p1: '"Import scores…" reads a score export from Artemis or Mebis, a pasted list or the quizzes of an Artemis course directly. Each column becomes a new part or fills an existing one; for new parts you enter the date. The preview shows the matching and differences before anything is saved.',
            },
            absences: {
                h: 'Import absences',
                p1: '"Import absences…" reads your school\'s absence report. Only days a part was written and the lessons before are kept, without reasons and without other students; a partial day counts only if it touches your lessons.',
            },
        },
        participation: {
            title: 'Participation',
            summary: 'Record oral participation in class with a tap, from the list or the seating plan, with a complete log and a suggested grade.',
            notes: {
                h: 'Logging participation',
                p1: 'In a course, under “Participation”, tap a student in the list or the seating plan, then one of your symbols (grades too if “Also log grades directly” is on): the note is saved at once with the lesson date and can be undone from the notice at the bottom. For a comment, type it first, then save. Every student shows their notes as small chips; a speech bubble stands for a comment. Another date holds only until the next load and is highlighted.',
            },
            seating: {
                h: 'Seating plan',
                p1: 'Under “Seating plans”, create up to ten plans: tap cells of the grid to place tables (touching cells form one table), then seat the students: tap the student first, then the seat. “For today only” changes the seats for one day; the next day the usual plan holds again.',
            },
            log: {
                h: 'Log',
                p1: 'The clock icon opens a student’s log with every note, earlier periods included: lesson date, when it was typed and every earlier version. Deleted notes stay visible struck through; only a note typed at most 100 minutes ago and never changed is erased for good when deleted. The log can be exported as CSV.',
            },
            grade: {
                h: 'Period and suggested grade',
                p1: '“New period” creates an oral grade that collects every note of the current term. The list shows each student’s number of entries, a suggested grade and, on the right, the participation grade: choose the suggestion or another grade there; only then does it count. It is always a whole grade, never a decimal. “Take over all” sets every suggestion at once and keeps grades set by hand. The sliders icon sets which grade a symbol counts as (e.g. + = 1, o = 3, − = 5); the suggestion is their mean. Set a minimum number of entries in the graded work’s settings in the gradebook.',
            },
        },
        courses: {
            title: 'Courses and students',
            summary: 'Create classes once, keep time extensions, take them into the next school year.',
            s1: {
                h: 'Creating courses',
                p1: 'Under “Courses” you create your classes and courses and import the class list once (“Import list”: Mebis, a pasted list or Artemis). Enter time extension and large print on the student; they then apply to every exam of the course.',
            },
            s2: {
                h: 'Linking exams',
                p1: 'Choose the course when you create the exam or later in its details, in the first row “Course”; the course fills in subject, grade and class beside it, and the pen changes them. On the exam’s Students page, “Take students over from the course” fills the list (it opens by itself while the list is empty), and “Sync with course” brings it up to date later. What you change there for this exam only stays at a sync; every sync shows what changes first.',
            },
            s3: {
                h: 'Leaving students and a new school year',
                p1: 'When a student leaves the course, record it: they stay visible, greyed out, with their past exams, but are not taken into new exams. “Next school year” (in the “More actions” menu) creates a new course with the students you pick and, if you wish, archives the old one; every student’s history stays.',
            },
            s4: {
                h: 'Privacy',
                p1: 'Only the course name is stored unencrypted on the server. All student data is encrypted and stored where your results live. After a time you choose without a running course, the page suggests deleting former students.',
            },
        },
        trash: {
            title: 'Trash',
            summary: 'Get back anything deleted by mistake for 7 days.',
            s1: {
                h: 'What goes to the trash',
                p1: 'Almost everything you delete first spends 7 days in the trash: exams with their results, exercises of the library (also single versions) and their resource files, logos you remove or reset, single students, scans and submissions, scores, cleared gradings and annotations, exercises removed from an exam, and rejected or withdrawn proposals for shared exercises. Whatever you delete in one go shows up as one entry.',
                p2: 'Open the trash from the account menu next to the settings, or from the navigation menu on small screens.',
            },
            s2: {
                h: 'Restore or delete permanently',
                p1: '“Restore” brings back what is missing. It never overwrites anything you have now: if you created the same thing again in the meantime, the current version stays. When something could not come back, such as a scan whose exam no longer exists, the page tells you what and why. “Delete permanently” removes an entry at once, scans included; without it, the entry disappears by itself after 7 days.',
            },
            s3: {
                h: 'Hybrid mode',
                p1: 'In hybrid mode your results live only in this browser, and so does their trash. It appears on the same page, but you can restore it only in this browser and only while your account stays in hybrid mode. It is no replacement for a .examance backup. When an exam is no longer on the server, Examance asks on the start page whether to delete its results in this browser.',
            },
            s4: {
                h: 'What is deleted immediately',
                p1: 'Erasing a student under the GDPR in the settings takes effect at once and does not go through the trash; it also removes the student from entries already in it. Deleting your account and clearing the local workspace take effect at once as well. Results whose retention period expires are removed directly as well.',
                p2: 'For older entries, ask your administrator: they can copy entries from the nightly backup back into your trash as long as a backup from that time still exists. You then restore them from there as usual.',
            },
        },
        settings: {
            title: 'Settings',
            summary: 'One topic at a time: Features, Grading and scans, LaTeX and printing, Storage and sharing, Courses, Display, Sign-in and security, and Data and privacy.',
            shareDefault: {
                h: 'Sharing new exercises',
                p1: 'Choose whether Examance asks after you save an own exercise that is not shared yet, always shares it, or never asks. “Always share” needs a one-time confirmation that your exercises contain no personal data.',
            },
            s1: {
                h: 'Storage location',
                p1: 'Decides where the results are stored: entirely on the server, or in this browser only (hybrid). The setting belongs to your account and applies in all browsers; which options your account may use is decided by the server.',
            },
            s2: {
                h: 'LaTeX compilation',
                p1: 'In the browser (the source never leaves the device; the first run downloads the LaTeX environment, after that an edit typesets only the part from the change on again) or on the server (slower, no live preview). The browser is recommended and the default; if it cannot compile on a device, the server steps in where your account allows it. Both use the same TeX Live. Applies per browser.',
            },
            s3: {
                h: 'Language and colour scheme',
                p1: 'Interface in German or English; light, dark or following the system; both can also be switched from the navigation bar. The printed exam is always in German.',
            },
            s4: {
                h: 'Logo on the exam',
                p1: 'Under “Exam logo” you upload your own logo (PNG, JPEG or PDF, at most 2 MB), choose “No logo”, or reset to the default. A single exam can override the logo.',
            },
            s5: {
                h: 'Fine-tuning MC detection',
                p1: 'Detection method and thresholds, e.g. for very light or dark scans. Saves itself and applies only to future detection runs and only in this browser; “Reset to defaults” restores the built-in values.',
            },
            s6: {
                h: 'Improve MC detection (optional)',
                p1: 'When this option is on, the browser sends small anonymised crops of the boxes of every verified tick-box question (no question text, names or ids) to this installation’s server. Off by default, applies only to this browser.',
            },
            s7: {
                h: 'Session and deletion',
                p1: 'The session locks itself after a period of inactivity; while your sign-in is still valid (up to 7 days) your password or passkey opens the data again without a new sign-in. Under “Data and privacy” you erase individual student records (GDPR requests); “Delete account” deletes your whole account after confirmation by email. Both are final and bypass the trash.',
            },
            s8: {
                h: 'Updates and maintenance',
                p1: 'Before an update or maintenance, Examance reminds you twice to save your work; "I\'ve saved my work" tells the administrators. Just keep the tab open: changes that did not get through are sent automatically afterwards.',
            },
        },
        security: {
            title: 'Sign-in and security',
            summary: 'Check and change your factors, change your password, replace your codes.',
            s1: {
                h: 'What this page shows',
                p1: 'For every factor: whether it is set up, when it was last used, and whether it can also open your encrypted data. An authenticator app cannot.',
            },
            s2: {
                h: 'Changing your password',
                p1: 'You change your password here directly; nothing is re-encrypted, and you stay signed in. Other devices are signed out; passkeys and recovery code stay valid.',
            },
            s3: {
                h: 'Backup codes and the recovery code',
                p1: 'Backup codes stand in for the authenticator app, each works once. The recovery code opens your encrypted data if you forget your password; a new one invalidates the old one.',
            },
            s4: {
                h: 'Removing a factor',
                p1: 'A factor can only be removed while two remain afterwards and at least one of them can open your data.',
            },
            s6: {
                h: 'Confirming changes',
                p1: 'You confirm new factors, backup codes and a new recovery code with a passkey, the authenticator app or a backup code. If you have lost your only second factor and have no backup code left, contact your administrator.',
            },
            s5: {
                h: 'Lost second factor',
                p1: 'Sign in with a backup code or another factor you set up. If you have neither, your administrator resets your sign-in factors. If you suspect that someone else uses your account, say so: your current password is then blocked as well.',
            },
        },
        accounts: {
            title: 'Accounts and roles',
            summary: 'Requesting an account, approval and features, roles, password resets.',
            s1: {
                h: 'Requesting an account',
                p1: 'Every use needs a server account. With “Request an account” on the sign-in page you confirm your email address and choose a password. With an allowed domain the account is active right away, otherwise it waits for approval by the administrators.',
            },
            s2: {
                h: 'Approval and features',
                p1: 'Your administrator decides what your account may use: results on the server, LaTeX on the server, sharing exercises. Options your account may not use show as “not enabled”.',
            },
            s3: {
                h: 'Two sign-in factors',
                p1: 'You sign in with a passkey on its own, or with two of three factors: password, authenticator app, passkey. Enrol all three where you can, then losing one is merely inconvenient.',
            },
            s4: {
                h: 'Passkeys',
                p1: 'A passkey signs you in with a fingerprint, your face or a device PIN and is enough on its own. Whether it can also open your encrypted data depends on the device; “Enable data access” sets that up.',
            },
            s5: {
                h: 'Resetting a password',
                p1: '“Forgot password” resets it: confirm with a second factor, choose a new password and enter your recovery code once, so your existing data stays readable.',
            },
            s6: {
                h: 'Recovery code',
                p1: 'The code is shown exactly once. Keep it outside the browser. Without it and without your old password, encrypted data stays permanently unreadable, also for the administrators.',
            },
            s7: {
                h: 'Too many failed attempts',
                p1: 'After several wrong passwords the account is locked briefly; the lock ends by itself. If you did not cause it, somebody else is trying to sign in.',
            },
            s8: {
                h: 'Roles',
                p1: 'Teachers work with exams, exercises and results. Administrators manage accounts and the server only and see no exam content. Someone who does both uses two accounts.',
            },
            s9: {
                h: 'For administrators: managing accounts',
                p1: 'In User Management you invite people by email, approve registrations, set always-allowed domains and switch features per account. Only list domains whose mailboxes your institution hands out itself.',
            },
            s10: {
                h: 'For administrators: layout reports',
                p1: 'When a teacher reports a layout problem, the “Layout reports” tab shows the LaTeX code, the PDFs and who reported it. Publish only with consent; “Mark as resolved” notifies the teacher.',
            },
            s11: {
                h: 'For administrators: maintenance mode',
                p1: 'Under User Management → Maintenance you announce maintenance with a lead time and duration. Signed-in teachers are reminded; from the second reminder sign-in is paused; “Start now” cuts the countdown short.',
            },
            s12: {
                h: 'Key copy changed',
                p1: 'If you changed your password, recovery code or passkeys on another device, this browser asks once. Confirm only if you made the change yourself; otherwise cancel, do not sign in and tell your administrator.',
            },
        },
        privacy: {
            title: 'Privacy and security',
            summary: 'What is encrypted, what protects the session, how long data is kept.',
            s1: {
                h: 'Zero knowledge',
                p1: 'Your data key is unlocked in the browser with your password, passkey or recovery code and never transmitted. Student data, scans, annotations and scores reach the server only encrypted (AES-256-GCM).',
            },
            s2: {
                h: 'Session hygiene',
                p1: 'Lock the session when you leave the computer; no decrypted data remains in memory afterwards. After a longer idle period this happens automatically.',
            },
            s3: {
                h: 'Retention',
                p1: 'Exams carry a retention period, after which they can be removed. Student-related data can be deleted individually without losing the exam’s statistics. Deleted items first sit in the trash for 7 days; the GDPR erasure in the settings, by contrast, takes effect at once.',
            },
            s4: {
                h: 'No password, no data',
                p1: 'There is no back door. Lose the password and recovery code and the encrypted content of your account is gone for good; in hybrid mode that includes the results in this browser. Back them up regularly as a .examance archive.',
            },
        },
    },
};
