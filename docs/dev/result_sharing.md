# QR stickers and result sharing

Issues #207 and #83. Teachers print QR name stickers for the exam sheets and later give each student their graded PDF through a personal link. The server only ever stores ciphertext it cannot open.

## Student data (class list)

The exam's **Students page** (`routes/exam/[id]/students`, `lib/students/classList.ts`, `components/students/StudentImport.svelte`, the table is `manual-grading/RosterManager`) is the only place where student data is entered: names, LMS ids, e-mail addresses. The Print step's sticker form, the exam copies and the Share page only read the exam's students; a later cross-exam student management feeds the same import.

- **Pre-created students.** `listedStudent` makes an ordinary `StudentRecord` before any scan: `pseudonymFor(examId, formatStudentQr(name, id || randomCode(6)))`, so the raw value is exactly the sticker payload. Sealed `fromList: true` marks it. `planImport` (new, updated, unchanged, via `matchContacts`) runs before `applyImport` writes through `studentRepository`, so it follows the storage mode.
- **Scan merge.** A student save replaces the whole sealed record (locally and in the server upsert). `ingestScans` therefore reads the exam's students once and `mergeScannedStudent` starts from a matching row (by `joinKey`) and keeps every stored field (e-mail, `fromList`, course link, per-exam overrides); the scan only fills an empty name, number or fallback code. Never save a scanned student without this merge.
- **Scan deletion** keeps `fromList` students and deletes only the submission (`scan/+page.svelte` `deleteScanOf`).
- **Deleting** a student goes through `StudentDeleteDialog`: a student with a scan takes the scan, all grading and share links along, which the dialog states (with the number of graded ones) and confirms only after a tick; one trash group. If a duplicate exists, it offers merging instead.
- **Edit** (`StudentEditDialog`, `editWarnings`): one dialog for one row (the row's Edit) or the selected rows (toolbar), with name, student number, Mebis ID, Artemis ID and e-mail. The toolbar is always shown; its actions are greyed out with the reason while the selection does not fit. Warnings (renamed scanned student, changed or removed id, duplicate id or name, removed address) need "save anyway"; only an empty name blocks.
- **Class-list numbers** (issue #266): sealed `classPosition`, read only through `numberStudents` (stored numbers first, then unnumbered rows by surname with the next free numbers, so an old list is numbered without a write). `applyImport` numbers new rows in file order, `nextClassPosition` appends (none while the list was never numbered), `renumberStudents`/`moveStudent` return the rows to save. `stickerEntries` orders by it and sets `StickerEntry.number` (padded by `positionLabel`); stickers, key slips and the copies' corner tab print it through `printedLabel`.
- **Merge** (`mergeStudents`, `applyMerge`, `StudentMergeDialog`; suggestions from `duplicateCandidates`: two rows with the same `nameKey`): the row with the scan stays, else the non-list (sticker) row, and its pseudonym and raw value never change, so the printed code and personal key stay valid. Empty fields are filled from the other row (marked "from B"), so a Mebis row and an Artemis row end up with both ids. A merge only happens when something already went wrong, so every field both rows fill with different text is a choice (`MergeChoice`, also when the values are only spelled differently, marked `equivalent`), preset to the kept row. The dialog previews the resulting entry and what it means for delivery (`mebisIdOf`/`artemisIdOf`, e-mail, scan kept) and merges only after "I checked the result". Two scanned rows are refused. The dropped row goes to the trash.
- **Grade rows** (`buildGradeRows`) mark a student without a submission as "no exam scanned" instead of "ungraded".

## QR name stickers

- `lib/qr/stickerSheet.ts` (`renderStickerSheet`) draws an A4 sheet of 5 × 7 labels with pdf-lib. QR codes are vector modules from the bundled `qrcode` package (`lib/pdf/labelKit.ts` `drawQr`); there is no external QR service, because the CSP allows `script-src 'self'` only.
- The payload is `Lastname, Firstname_ID` (`formatStudentQr` in `utils/studentQr.ts`), which is also the DiRueLei format. `parseStudentQr` reads it back, and the scanner stores the whole text as the student's raw id (`pseudonymRaw`).
- If a listed student has no id, a random 6-character id is minted (never one from the name, so two students with one name never share a pseudonym, #468); the stored `pseudonymRaw` makes reprints identical.
- **Personal keys.** With the option on, each student's first sticker carries a strip with name and key (`personalKey(raw)`, so no storage) above the QR code, behind a dashed cut line; the teacher cuts it off before the sticker goes onto the paper, so no label is spent on the key. Students who already carry a sticker (DiRueLei or an older sheet) get key slips only, on plain paper (`renderKeySlips`). Key slips and the share code slips are drawn by one `labelKit.drawKeySlip`.
- `K_sticker = HKDF-SHA-256(data key, salt "examance-sticker-v1", info "sticker")`. Ids and keys are HMACs under it, so only this account can reproduce them, and a reprint always matches.
- Students added by hand or opened from unmatched pages have a minted UUID as their raw id. They carry no sticker, so `stickerRawOf` returns null for them.

## QR codes printed on exam copies

Issue #211. Instead of stickers, `lib/qr/examCopies.ts` (`renderExamCopies`) stamps each student's code onto a copy of the compiled student sheet; the sticker form (`sharing/StickerSheetForm`, on the Print step `routes/exam/[id]/print`) offers it as a second output, greyed out for results-only exams (`copiesUnavailable`).

- **Layout.** Every exam (Schulaufgabe.sty; there is no option, so the OMR template never depends on how sheets were printed: the former opt-in `schnittecke` is a no-op and `exams.cut_corner` was dropped in 0053) keeps each page's outer top corner free (top right on odd pages, top left on even ones), the corner a guillotine through a long-edge duplex or booklet stack cuts. Copies are always printed that way (there is no single-sided option: a single-sided stack would cut the mirrored even pages' header). The cut line runs from 75 mm left of the corner to 20 mm down the side; moved 3 mm outward as tolerance it gives an 86.6 × 23.1 mm triangle. `\geometry{top=11.9mm,left=5mm,right=5mm}` (headheight 30pt, headsep 0) widens the text to 5 mm from the sides (200 mm) and starts the body at 22.4 mm, below the zone (21.8 mm deep at the 5 mm text edge): 7.9 mm lower than the former layout, 10 mm wider. The fancyhdr offsets drop to 0, so the head keeps its 5 mm edge distance, and `\SA@headgap` (1.5 cm) keeps the header cells 20 mm from the paper edge. The body cannot wrap around the markers or the zone (a diagonal top or bottom notches): TeX builds lines before it breaks pages, so it cannot know which lines land in a page corner (wrapfig works only because its figure is anchored in the text), and answer boxes, grids and MC tables span the full width. The points table is the one known block at a known place: it fills the strip between the bottom markers (184 mm wide, 1.5 mm clear of them, so the scanner never sees a merged blob) and ends level with their bottom edge, lowered 6 mm below the body (which ends 12.5 mm from the bottom) with zero declared depth so page breaks stay put (`\SA@scoretable`; `\ExamNotes` reserves 6 mm less). The page number therefore moves into the header as "Seite X" on the cut side, 20 mm from the edge like the title opposite (none on page 1). The guide's true-scale sketch (`docs/screenshots/guide/cut-corner-layout.py`, `exams#cut-corner`, linked from the exam editor) mirrors these numbers; regenerate it when they change. The 3 mm tolerance and 3 mm text clearance are what keep this small. The header mirrors on even pages (running head on the uncut side); page 1's header (`\SA@firsthead`) has the logo, then the title with course, date, duration and teacher in one smaller line centred under it (separate items joined by a centred dot, empty ones left out: `\SA@infoline`; `\SA@splitdatum` splits the duration off `\Datum`'s brackets inside the sty, so exam sources and their OMR template hashes stay unchanged). The QR box and the info text fill the text width, the box flush with the markers' outer edge (`\Namenszeile`), in the room up to 60.5 mm from the cut side (each scaled down only if it does not fit). The head rule spans only the text width. Since issue #227 the markers are 5 mm solid squares centred where the former 8 mm ones were: both top markers sit 13.5–18.5 mm from the top, the one by the cut corner 47.5–52.5 mm from its side, the other at the usual 6.5 mm inset; the bottom pair sits 6.5–11.5 mm from the edges. All four stay: with three, registration falls back to an affine fit that the OMR worker always flags as uncertain, and template prep rejects pages with fewer than four. The QR box keeps its caption and initials field for spare plain copies; `examCopies.ts` blanks them under the stamped code. The tab is tinted light grey (`black!7`) on every page; personalised copies blank page 1's tab under name and key, and their cut line carries vector scissors (no font) instead of a text hint. Exams printed under the former layout keep their stored OMR template until an edit re-captures it (the hash covers `main.tex`, not the `.sty`). Geometry constants live in `lib/qr/cutCorner.ts` and mirror the sty.
- **Tab.** `drawCornerTab` (`qr/examCopies.ts`) draws page 1's tab: the dashed line, then name (Helvetica-Bold 9 pt) and key (Courier-Bold 8.5 pt) parallel to it on the corner side, each row's descender 3 mm (perpendicular) from the line and its ascender 4 mm from both paper edges, centred in the room that leaves. A long name shrinks to 7 pt, then its given names become initials (`abbreviateGivenNames`, `utils/studentQr.ts`: "M. Mustermann-Müller"), and only then is it shortened; the key always fits. A small rotated hint sits in the tolerance band outside the line. Every other page gets only the dashed line at its outer corner (`drawCutLine`); an odd copy of an exam without page codes gets a blank back page (with page codes the sheet already ends on a full sheet, `docs/dev/multi_sheet_exams.md`).
- **Stamping.** Every sticker box is found through its `omr://__qr__` link (`parseOmrUri` ignores it); page codes (`omr://__page__/<n>`) get the student's sticker ID, never the name (issue #220, `docs/dev/multi_sheet_exams.md`). The payload is the sticker payload, so personal keys and sharing are unchanged. Name, key and a hint run parallel to the cut line, at least 4 mm inside it and 4 mm from the paper edges; a long name shrinks to 7 pt before it is shortened. Without page codes, odd copies get a blank page.
- **No covering.** Scans are stored, graded, exported and shared exactly as scanned: nothing is painted over the corner. Teachers cut it off before scanning; an uncut corner keeps the name visible, which they want, and exported PDFs must show the original (legal requirement), so for consistency no view covers anything.

## Sharing

The flow lives in `lib/sharing/shareService.ts`:

1. `loadResults` and `forEachGradedPdf` from `export/examExport.ts` render each chosen student's PDF with `renderGradedPdf`. The ZIP export uses the same loop. Scans are fetched one submission at a time (`submissionRepository.getById`), so memory holds one scan and an unreadable scan (a missing file answers 503 `ERR_BLOB_STORE_UNAVAILABLE`) becomes a warning for that student instead of failing the run. Results come through the repositories, so sharing works in both storage modes.
2. `shareCrypto.ts` mints a link `/result#<shareId>.<token>` (16 random bytes) and seals the PDF.
3. `api/resultShares.ts` uploads the ciphertext with `POST /exams/{id}/shares`.
4. `slipsPdf.ts` prints one slip per student with the link's QR code.

**Keys.** The link fragment never reaches the server.

| Value | Derivation | Who holds it |
|---|---|---|
| lookup secret | `HKDF(token, salt = shareId, info "examance-share-lookup:v1")` | the student sends it to fetch the ciphertext; the server stores only its SHA-256 (`lookup_hash`) |
| content key, factor `none` | `HKDF(token, salt = shareId, info "examance-share-key:v1:none")` | the link |
| content key, `sticker`/`code` | `HKDF(token ‖ Argon2id(code, kdf_salt), salt = shareId, info "examance-share-key:v1:<factor>")` | link plus code; `kdf_salt` is random and stored with the share |
| `K_wrap`, `wrapped_key` | HKDF of the account's data key; wraps token and content key so the teacher can update the share and mail the link | only the owning account; the server stores the wrapped bytes |
| `K_review` | `HKDF(content key, salt = shareId, info "examance-share-review:v1")` | seals objections and replies; see [grading review](grading_review.md#keys) |

**Sealing.** AES-256-GCM, AAD `share:v1:<shareId>`. The plaintext is `[u32 header length][header JSON {filename, examTitle, documents: [{kind, length}]}][documents…]`: the graded PDF, then the sample solution when the teacher ticked it (compiled once per run with `compileExamPreview`; a failed compile ends the run before anything is uploaded). A header without `documents` (v1) is one graded PDF. Optional header fields (`items`, `gradingKey`, `classStats`) need no version bump: absent means an older share.

**Grading key and class statistics** (issue #413, opt-in per send, link channels only). `ShareRequest.includeGradingKey`/`includeStats` put `ShareHeader.gradingKey` (`gradingKeyRows`, the same rows the summary PDF prints, points for the student's version) and `classStats` (paper count, mean points, grade average, papers per grade: `shareClassInfo`, `lib/sharing/classInfo.ts`) into the sealed header; the student page shows them below the PDF (`ResultClassInfo`). Aggregates only, never a per-student value, and no borderline cases or point histogram; there is deliberately no minimum class size (the teacher's choice, the guide warns about small classes). Statistics count fully graded papers only (`classStatsAvailable` gates the option), so partial grading never reaches students as final. With versions of different maxima the mean points is the class's mean percentage scaled to the student's version maximum. The service, not the page, drops both for PDF deliveries. A republish keeps the header's class statistics as sealed at sharing, so classmates' pages never disagree after one student's regrade. Older shares lack the fields and show nothing.

**Codes** have 8 characters from the `randomCode` alphabet (32 letters, 40 bits) and are printed as `ABCD-EFGH`. The token carries the security: someone without the link cannot even fetch the ciphertext. The code protects against a forwarded link, and Argon2id makes guessing it offline expensive.

**Factors**, chosen per share on the Share page (`routes/exam/[id]/review` (Send to students tab of the Review step, issue #276), issue #212: four numbered steps `ShareStudents`, `ShareChannel`, `ShareOptions`, then preview and send; key slips print in `StickerSheetDialog` on top of the page so its state survives):
- `none`: the link alone opens the PDF.
- `sticker`: the personal key from the sticker sheet.
- `code`: printed on separate code slips so it can be handed out apart from the link. `shareCode` uses the student's personal key (`personalKey(raw)`, the one on their sticker or copy), so the slips double as a reprint of a lost key; only students without a sticker get a fresh `randomCode`, which is never stored.

**Code in the message** (opt-in, e-mail and Artemis link mode). `ShareRequest.includeCode` hands the code to `deliverLink`; the mail endpoint takes an optional `code` (`^[A-Z0-9-]{1,16}$`) and `result_link_mail` writes it instead of the "you also need your key" sentence; the Artemis text uses `withKey`. The Share page and the delivery preview warn that whoever reads the message can open the exam. It is the teacher's documented choice; the default stays a separate factor.

**Language.** Messages to students use `ShareRequest.language` (default `de`), not the UI locale: `translateIn(language, …)` for Artemis, the request `locale` for the mail.

**Channels.** `lib/sharing/channels.ts` lists how results reach students. Each channel names the factors it carries, which students it cannot reach and what it `requires` (account switch, server mail), each with a reason. The Share page never hides a channel: `channelUnavailable` greys it out with that reason inline (visible without hover, for touch). It mutes factors that no chosen student can use, and shows the reason (`incompatibleStudents`). See [Delivery channels](#delivery-channels).

## Delivery channels

Issue #209 adds e-mail and Artemis next to the slips, and file-based Mebis support, modelled on DiRueLei.

| Channel | Delivery (`sharing/delivery.ts`) | Factors | Cannot reach |
|---|---|---|---|
| `slips` | link slips PDF | `none`, `sticker`, `code` | nobody |
| `email` | links collected, sent in batches of 100 via `POST /integrations/mail/results` | `sticker`, `code` | students without `email` |
| `artemis` | per student `POST /integrations/artemis/messages` (link mode) or `/files` (PDF mode, no share is made) | `sticker`, `code` (ignored in PDF mode) | students without an Artemis id (`artemisIdOf`) |
| `mebis` | graded PDFs zipped in the browser at `mebisFeedbackPath` (the only Mebis ZIP; the ZIP export has no Mebis part since issue #212), downloaded at the end; no share is made | none (`sendsPdf`) | students without a stored Mebis id (`mebisIdOf`) |

`result_mail` (capabilities, server-derived like `training_donation`) is `result_delivery` and a configured SMTP host (`mail_configured()`, also checked by the mail endpoint); without it e-mail is greyed out with the reason.

**Why no `none`:** e-mail and Artemis hand the link to a third party: our server, the mail provider and Artemis. With a second factor that party holds the token but not the code, so it still cannot derive the content key. On these channels the code factor prints only the code slips (`renderShareSlips` with `codesOnly`), for handing out in class.

**Student contact data.**
- `StudentRecord.email` is sealed like the name (`db/dbEncryption.ts`), so it follows the account's storage mode.
- `mebisIdOf`/`artemisIdOf` (`utils/studentQr.ts`) return only the sealed `mebisId`/`artemisId` the class list or the teacher stored (each from a contact of that `source`), never the sticker's id: a sticker does not say which list it came from, so its number once became an Artemis recipient (issue #284). `normalizeLmsId` strips DiRueLei's `Teilnehmer/in` prefix. A Mebis id is never compared with an Artemis id: `matchContacts` matches a contact by the id of its own source (for Mebis also a DiRueLei sticker carrying that prefix, `mebisStickerId`, which the import then stores), then by name, so a Mebis list and an Artemis course of one class meet on the same rows.
- Class lists from every source become `Contact[]` (`lib/lms/contacts.ts`):
  - a Mebis grading worksheet or participant CSV (`contactsFromMebisCsv`);
  - pasted lines (`contactsFromLines`);
  - Artemis course members (`fetchArtemisStudents`).
- `matchContacts` pairs contacts with students by sticker id first, then by name where exactly one student and one row share it; any other mix of a name lands in `ambiguous`, and `StudentImport` asks the teacher per row (`resolveImport`, #468). Only the Students page imports (see [Student data](#student-data-class-list)); the Share page shows each student's LMS id and address and links to the page.

**Preview.** Before an e-mail or Artemis run, `DeliveryPreview.svelte` shows:
- every student with their recipient and what they get;
- who is skipped and why;
- which data goes where.

Nothing is sent before the teacher confirms.

**Progress.** `shareResults` reports `SharePhase` with done/total: `preparing` (encrypt and upload links), `sending` (Artemis per student inside the loop, e-mail per batch from `Delivery.finish(progress)`), `packing` (Mebis) and `solution`. The page shows a filling bar with "x of y" and a percentage, and a `beforeunload` guard asks before the tab closes mid-run.

**Artemis relay** (`backend/app/services/artemis.py`, `routers/integrations.py`).
- It is a fixed client, not a proxy. There is no URL parameter. It calls only hosts in `ARTEMIS_ALLOWED_HOSTS` and only these endpoints:
  - `course/courses/{id}/students`, falling back to the older `core/courses/{id}/students` on a 404: Artemis moved it to its `course` module in 2026, and other instances update later;
  - `communication/courses/{id}/one-to-one-chats`;
  - `core/files/courses/{id}/conversations/{conv}`;
  - `communication/courses/{id}/messages`;
  - `quiz/courses/{id}/quiz-exercises` and `assessment/exercises/{id}/results-with-points-per-criterion` (quiz results for [collected grades](collected_grades.md), issue #443).
- **Reading needs no admin switch, sending does.** `read_router` (`/artemis/students`, `/artemis/quizzes`, `/artemis/scores`) depends only on `get_teaching_teacher`; `router` (messages, files, result mails) also on `require_result_delivery`.
- The teacher's token (the `jwt` cookie, pasted per run; host and course id are remembered in the browser) is sent as a bearer. It is never stored or logged.
- An upstream 401/403 or redirect becomes `400 ERR_ARTEMIS_AUTH`. A 401 from our API would read as an expired session. The send stops at the first one (`stopsRun` in `delivery.ts`, `forEachGradedPdf`'s `stopOn`) instead of sealing and sending every remaining student (issue #484).
- Every other failure becomes `424 ERR_ARTEMIS_UPSTREAM`, or `ERR_ARTEMIS_TIMEOUT` after the 20 s deadline per operation. It is never a 502 or 504: a proxy in front (Cloudflare, Caddy) may swap those for its own page without CORS headers, and the browser then reports a CORS error instead of the cause.
- Each failure logs the step (`students`, `chat`, `upload`, `message`), the host, and the upstream status or error class. Grep the backend log for `Artemis relay`.
- The 424 detail says `Artemis returned HTTP <status> (<step>)`, plus Artemis's own `errorKey`. The page shows it next to the translated message (`artemisErrorText`), so an endpoint move shows up without server logs.
- **When Artemis moves an endpoint again**, look it up in `ls1intum/Artemis`: the `@RequestMapping` prefix of the `*/web/*Resource.java` class plus the method mapping.

**Delivery status and bounces** (issue #221).
- `result_deliveries` (`models/result_delivery.py`, read and written only by `services/result_deliveries.py`) holds one row per exam, student (`student_key`, the `joinKey` pseudonym) and channel (`email`, `artemis`): `status` (`sent`, `failed`, `bounced`, `delayed`), an address-free `detail` (SMTP status such as `5.1.1`, or the relay's error text), `mail_token` and `watch_until`. A resend replaces the row. No address, name or link is ever stored.
- The mail endpoint takes `exam_id` and a `student_key` per recipient, each of whom needs a live link (`result_shares.require_live`, else `404 ERR_SHARE_NOT_FOUND`: the browser stores a share before it mails it). All kinds of mail count towards `RESULT_MAILS_PER_TEACHER_PER_DAY` (default 250, `429 ERR_MAIL_QUOTA`), reserved for the whole request before the first mail goes out; the Artemis `messages` and `files` endpoints take both optionally. Each records its outcome; a failed Artemis send is committed before the error is raised (`get_db` rolls back on errors). SMTP refusal texts can contain the address, so a failed mail keeps only `detail = "SMTP"`.
- Result mails carry `<examance-r.{token}@domain>` as Message-ID and are sent **from the result mailbox** (`RESULT_MAIL_*`, `email.result_sender()` passed as `Envelope.sender`): its own address in `From:` and its own SMTP login, so the envelope sender is the mailbox and bounces return there without send-as permission or subaddressing. The token lives only in the Message-ID, which every delivery report quotes back. The mail tells students not to reply. Without a complete result mailbox they go out from `SMTP_FROM_EMAIL` as before. Account mails and forwards always use `SMTP_FROM_EMAIL`; the settings refuse `RESULT_MAIL_ADDRESS == SMTP_FROM_EMAIL`, since the unmatched forwards would land in the mailbox that is emptied.
- `services/bounces.py` reads only the result mailbox (IMAP, `UNSEEN`, `BODY.PEEK`). `parse_bounce` accepts two kinds of mail and returns `None` for everything else, so a student's reply or an out-of-office answer that quotes our Message-ID never changes a status:
  - an RFC 3464 report (top level `multipart/report` with a `message/delivery-status` part): Action and Status from that part, the token from the returned original's Message-ID, else from the report's own `In-Reply-To`/`References`;
  - a bounce without a report part, recognised by `X-Failed-Recipients` or a `MAILER-DAEMON` sender: the token from the body, the status only from a quoted SMTP answer (`550 5.2.2 …`), never from headers.

  `Auto-Submitted` and an empty `Return-Path` decide nothing: bounces and out-of-office answers both carry them. Routing:
  - matched, `now < watch_until`: status only, the open Share page shows it;
  - matched after the window: status, and the report is forwarded to the sending teacher (`bounce_forward_mail`, German and English, original attached as `message/rfc822`); a `delayed` is never forwarded and never overrides `bounced`;
  - no bounce, or unmatched: no status, forwarded unchanged to `SMTP_FROM_EMAIL`;
  - our own forward coming back (`X-Examance-Forwarded`, `<examance-fwd.…>`): dropped, which prevents loops.

  Handled messages are deleted (they hold students' addresses); a failed forward or a failed commit leaves the message unread for the next poll. Logs carry counts only. One poll runs at a time (`ephemeral_store.incr` lock, 120 s TTL).
- Polls run from `POST /exams/{id}/deliveries/check` (the Share page, every `BOUNCE_POLL_MS` = 5 s until `watch_until`, `BOUNCE_WATCH_SECONDS` = 30 s after sending) and from `python -m app.cli poll-bounces` (the `bounce-cron` service, every 5 minutes). Leaving the page early calls `POST /exams/{id}/deliveries/close`, which ends the window so later bounces go to the teacher's inbox. `GET /exams/{id}/deliveries` lists the statuses; the exam sidebar's Results badge (`routes/exam/[id]/+layout.svelte`) counts the students not reached.
- Capability `result_bounces` = `result_mail` and a configured result mailbox (`result_mailbox_configured()`); without it the page does not wait and says that bounces are not watched.
- Lifetime: retention step 15 deletes rows older than `DELIVERY_STATUS_RETENTION_DAYS` (30, on the privacy page). Exam deletes drop them like shares, so a restored exam starts without statuses.

**Mebis.** There is no API (DiRueLei has none either).
- The Share page's Mebis channel is the only place that builds the Mebis ZIP (`Participant_<id>_assignsubmission_file_/<name>_<id>.pdf` per student, `mebisFeedbackPath`); the readable export dropped its Mebis part (issue #212).
- The teacher uploads it under "Upload multiple feedback files in a zip".

**Sticker sheet versus DiRueLei.** Both use the same label stock, so partly used sheets work in either app:
- A4, 5 × 7 cells of 3.5 cm, 0.5 cm gaps, margins 0.7 cm left and 1 cm top.
- Examance draws a larger vector QR code with the name above it; DiRueLei draws 2 cm with the name below.

## Criterion sheets {#criterion-sheets}

Issue #427: the sheet use's **Send** tab (`components/sheetUse/SendTab`) sends each student their filled sheet through the same run as exam results.

- **Shared parts.** `sendRun.ts` holds the owner-neutral run (`openRun` → `serve` per student → `finish`; `storeStudentShare`, factors, expiry, deliveries); `SendForm` (`sendForm.svelte.ts`) the page state and `SendSteps` the four steps, both used by the exam page and the Send tab. `shareService.ts` adds what only exams have (solution, class info, objection threads); `sheetShare.ts` renders one PDF per student with every grade of the use (`renderFilledSheetPdf`, the print's `filledSheets`).
- **Owner.** `ShareOwner` (`api/resultShares.ts`, `services/share_owner.py`) is an exam or a sheet use: `course_id` plus `scope_key = HMAC(K_sticker, "sheet:" + rubricGroup)`. The student key is `HMAC(K_sticker, "roster:" + rosterStudentId)` (`crypto/stickerKey.ts`), the same in every use, so the server cannot tell grade items or roster rows apart. Rows hold either `exam_id` or `course_id` (check constraint; migration `0089`).
- **Hidden for sheets.** No objections (`review_until` is refused with 400; the public review endpoint answers 404), no republish, solution, grading key or class statistics (`ShareOptions examOptions={false}`), no "Print keys". The personal-key factor works for students with a `stickerRaw` on their roster row. The sealed header carries `kind: 'sheet'`, so the student page says "assessment sheet".
- **Selection.** Fully graded students (`rubricProgress` `done`) are preselected; partly graded ones carry a half-circle icon (`ShareStudents partialHint`). An unconfirmed agent grade blocks the send, like printing.
- **Messages.** `POST /integrations/result-mails` with `kind: "sheet"` and `sheet_course_id`/`sheet_scope_key` uses the sheet wording; Artemis messages take the same pair (`sheetMessage`/`sheetPdfMessage`). Bounce forwards link to `/courses/{id}/sheets?sheet=<scope_key>`; the grades page finds the use whose `sheetScopeKey` matches and opens its Send tab.
- **Endpoints.** `/courses/{id}/sheet-shares/{scope_key}`: shares `POST/GET/DELETE` (`?student_key=`), `DELETE /{share_id}`, `GET /deliveries`, `POST /deliveries/check`, `POST /deliveries/close`. `DELETE /sheet-shares/students/{student_key}` revokes a roster student's links in all of the teacher's courses.
- **Lifetime.** Deleting a course drops its sheet links (`drop_courses`, never captured into the trash). Deleting a sheet use revokes its links first (`gradebook/ItemSettingsTab`, `revokeSheetUse`); a failed revoke stops the delete. Deleting a roster student (`rosterStudentRepository.delete`) revokes from the client in every mode, best effort.

## Server

- **Storage.** `result_shares` (`models/result_share.py`, read and written only by `services/result_shares.py`) holds:
  - `student_key`, the student's version-2 pseudonym from `joinKey`, which is stable across a re-key;
  - `lookup_hash`, `factor`, `kdf_salt`, `iv`, the ciphertext and `expires_at`.
  - `language` (`de`/`en`), set by an e-mail or Artemis send and kept by a slips send, so the objection reply mail goes out in the language the student got (issue #484).

  The ciphertext lives in the `shares` blob kind or in the deferred `ciphertext` column, following `BLOB_STORAGE_BACKEND` like scans do.
- **One link per student (issue #310).** Sharing a student again keeps their link: `storeStudentShare` unwraps the current share's token (`unwrapShareKey`), seals the new PDF under the same `ShareLink` with the new factor and code (a new salt, so a new content key), and posts it under the same id; `create_or_replace` then updates the row in place (id, `lookup_hash` and `created_at` stay; a different `lookup_hash` answers 409 `ERR_SHARE_LINK_MISMATCH`). The thread is read with the old key and sealed again with the new one (`review` in the body), and an unanswered objection is also saved into the review record first. `keep_expiry` keeps the link's expiry (the picker's "keep" option, preselected when a chosen student has a link); otherwise it is counted from now, and messages and slips carry each link's own date. A student without a sticker gets a new code with factor `code` (the old one is not stored). If the kept link or its thread cannot be opened, the student is skipped with a warning and the link stays. The body's `review` carries the thread's `submitted_at`/`replied_at` as read; a thread changed since (an objection sent during the send) answers 409 `ERR_SHARE_REVIEW_CHANGED` and the student is skipped, because the new key would make it unreadable. Protection `none` onto a kept link with a key or code (`downgrades`) needs the teacher's confirmation (`allowDowngrade`): whoever got an earlier message could then open it. An answered thread stays on the link, so the student cannot object again there. Only a revoke ends a link; a share without a `wrapped_key` (before issue #226) cannot be kept and gets a new link. Updates without a send also go in place: `PUT /exams/{id}/shares/{share_id}/content` re-seals under the same link when the share has a `wrapped_key` (shares made before issue #226 do not, and must be shared again). See [grading review](grading_review.md).
- **Teacher endpoints.** `POST/GET/DELETE /exams/{id}/shares` (`DELETE ?student_key=` revokes one student) and `DELETE /exams/{id}/shares/{share_id}`, plus the review endpoints of [grading review](grading_review.md#server) (`PUT …/content`, `POST …/review/open`, `PUT …/review/reply`, `GET /exams/{id}/reviews`). They depend on `get_teaching_teacher` and are not gated by `server_results`: the server can never read a share.
- **Objection counts (issue #414).** The exam sidebar badge and the Objections tab's count are `progress.results.objections`: live links only, a reply without `reply_complete` read as complete. `GET /exams/summaries` carries the same rule for every exam at once (`open_objection_count`, `result_shares.open_objection_counts`) plus two signals the server already holds in plaintext: `review_record_count` (live submissions with a `grading_reviews` row; 0 in hybrid) and `unflagged_reply_count` (live replies without `reply_complete`, `unflagged_reply_counts`). The home task "unanswered objections" counts what the Objections tab shows as open, including objections kept in the results record after their link expired or was revoked, and judges an unflagged reply by its items. The server cannot count those (the `result_share_reviews` row dies with the share, the record is sealed), so `homeData.objectionTasks` reads an exam's records only when a kept objection is possible (`review_record_count > 0`; in hybrid always, locally), and runs `loadReviewOverview` with them only when one is unanswered (`keptRecordOpen`) or an unflagged reply exists; otherwise it takes `open_objection_count`. Four exams at a time; a failed read falls back to `open_objection_count`. Never add a plaintext "answered" column for this.
- **Public endpoint.** `POST /shares/{id}/open {lookup_b64}` needs no session and is limited to 120/minute per IP; `POST /shares/{id}/review` and `…/review/withdraw` are public too (30/minute). The limits only guard load (the token has 128 bits) and leave room for a class behind one school NAT address; behind Cloudflare they need the real client address (`docs/hosting.md` 4.4). Unknown, expired, revoked and wrong-lookup requests all answer the same `404 ERR_SHARE_NOT_FOUND`.
- **Lifetime.**
  - A teacher picks 7, 14, 30 or 90 days (`RESULT_SHARE_EXPIRY_DAYS`).
  - The retention run deletes expired shares (step 14) and sweeps orphaned files.
  - Deleting an exam deletes its shares outright. They are not captured into the trash, because a restored exam must not revive links.
  - Deleting a student revokes their link: server side for version-2 keys, and from the client in every mode (`studentRepository.delete`), because a hybrid delete never reaches the server.
  - Account deletion drops the files with the cascade.
- **Hybrid accounts.** This is the only path on which result data, as ciphertext only, reaches the server in `hybrid` mode. The Share page says so.

## Student page

`routes/result/+page.svelte` is a public path (`isPublicPath`, exact match `/result`). It runs these steps:

1. Parse the link from the whole URL (`parseShareLink`): it tolerates a `#` that a mail client, messenger or QR app percent-encoded (`%23`, `%2523`) and junk after the token.
2. Derive the lookup and fetch the ciphertext with the long timeout (the whole sealed PDF comes base64 in the answer; 25 s are too short on weak mobile data).
3. Ask for the code when the factor needs one.
4. Decrypt in the browser and show the PDFs view-only: `PdfEmbedViewer`, or `DualPdfPreview` with `downloadable={false}` when a solution is included (EmbedPDF's export and print are disabled). This deters casual downloading only; the bytes are in the student's browser.
5. With objections enabled, `ReviewForm` shows one field per item and the teacher's reply once given; after an in-place update it shows "Grading updated on" plus the date (`grading_review.md`).

**Robustness** (shared with `/teams` through `lib/sharing/studentPage.ts`): a student link must never end on the sign-in page or a dead end.
- `studentLinkRepair` (`navigationStore.ts`) runs first in the root layout's `onMount`: a damaged path (`/result%23…`, `/Result#…`, `/teams/…`) is replaced with the canonical link before anything else boots. Signed-out visitors of an unknown path see the 404 with a "Sign in" button; only existing routes redirect to /unlock.
- `withRetry` repeats a transient failure (network, 408, 5xx, 429 with its `Retry-After`, at most a minute) twice with a notice ("many are opening it right now"), then the page offers **Try again**. 404 means expired or revoked and is final.
- A GCM failure (`OperationError`) is "key incorrect"; any other decryption error (Argon2 or WASM blocked) says the browser could not decrypt. A viewer that shows nothing within 45 s gets a reload notice instead of a blank box.
- `hooks.client.ts` gives every unexpected client error a `ref` (`errorRef`: type and message, no URL query or fragment, no link ids, no quoted data). On a student path `+error.svelte` shows "could not be loaded", **Reload** (keeps the fragment) and the ref, never the HTTP-cat dialog or "Back to exams".
- **Anonymous error reports**: a failure the page cannot recover from (after retries, decrypt, viewer, boot) sends one `POST /api/v1/client-reports` per page load (`reportStudentPageError`: page, stage, `errorRef`, status, `browserSummary` such as "Safari 16 iOS 16", app version; no cookies, never the URL, link, code or names). The server logs one line (`client report page=… stage=…`) without the client address and stores nothing (`routers/client_reports.py`, 20/min). Grep the backend log for `client report`.

A wrong code fails GCM authentication and shows "key incorrect". The page sets `noindex` and `no-referrer`.
