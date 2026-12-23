# Legal Audit — DSGVO / BDSG / Bavarian School Law

**Subject:** Examance (repository: BlindGrade), a privacy-first exam authoring and grading application.
**Assumed deployment:** hosted, used and maintained in Germany, primarily for Bavarian schools. The current production installation is run by a private individual for teachers (shape C in §1).
**Method:** manual review of the source tree against the Regulation, read alongside a static security review of the same codebase. Every finding cites the code it is drawn from.
**Status of this document:** the code findings below were remediated in the same change set that introduced this file; each carries its post-fix state. The organisational findings (Art. 30, Art. 35, legal basis, operator identity) remain open and are the school's to complete.

> **This is not legal advice.** It is an engineering assessment of where the software helps or hinders compliance. The controller's DPO must review it, and the state-law parameters in §2 must be confirmed before production use.

---

## 1. Role model — who owes which duty

Examance supports three deployment shapes, and the duties differ. Every finding below is tagged **[C]** (controller), **[P]** (processor) or **[C+P]**.

| Deployment | Controller | Processor | Notes |
| :--- | :--- | :--- | :--- |
| **A — School self-hosts.** The school runs the backend itself (every user signs in with a server account; the former `all-local` mode with no backend was discontinued with issue #47). | The school | none | No Art. 28 contract needed. The school owes Art. 30 records, the Art. 35 DPIA, and the Art. 13 notice directly. |
| **B — A third party hosts for schools.** | Each school | The operator | Art. 28 contract required before any processing — see `DPA_template.md`. The operator owes Art. 32 measures, Art. 33(2) notification to the school, and sub-processor transparency. |
| **C — A private individual hosts for teachers** (the current production installation, issue #61). | The operator, for teacher accounts and the public pages; the teacher or their school, for pupil data | The operator, for pupil data | Shape B with a private operator: teachers sign up themselves. The public privacy statement (`/legal/datenschutz`) is written for this shape: it names the operator as controller for account, log and opt-in data (Art. 6(1)(b), (f), (a)) and as processor for pupil data (Art. 28). The operator's identity comes from build-time variables (`docs/hosting.md` §5.1), not from the repository. |

In shapes A and B the school is the controller: it decides that exams are graded and why. The teacher is not a separate controller; they act for the school. In shape C the teacher, or the school they act for, is the controller for pupil data. Each account uses one of two storage modes, chosen at first sign-in. In `hybrid` mode pupil identity, scans and scores stay in the teacher's browser, which changes the technical exposure but **not** the school's controllership — see L12; exercises and exam metadata still go to the backend. In `all-server` mode the pupil data also reaches the backend, as client-side ciphertext. (Until issue #47 a third mode, `all-local`, kept everything in the browser with no account.)

---

## 2. Jurisdiction and state-law parameters

DSGVO applies directly. BDSG supplements it. For a public school, the decisive additional layer is **state** law, which fixes the legal basis, the retention periods and the competent authority.

| Parameter | Bavaria (primary deployment) | Another Land — fill in |
| :--- | :--- | :--- |
| Legal basis for processing | Art. 6(1)(e) DSGVO in conjunction with **Art. 85 BayEUG** and **BaySchO** | *[state education act + school regulation]* |
| Supplementary state data-protection law | **BayDSG** | *[state DSG]* |
| Competent supervisory authority | **Bayerischer Landesbeauftragter für den Datenschutz (BayLfD)** — public bodies, including state schools. **Not** BayLDA, which supervises the private sector. | *[authority competent for public bodies]* |
| Statutory retention for written exam work | Set by BaySchO — **confirm the current period with the school's DPO**; this audit does not fix a number | *[period]* |
| Processing on private devices | Bavarian rules restrict processing student data on privately owned devices — relevant to `hybrid` mode for the student data it keeps in the browser (and, historically, the discontinued `all-local` mode), see L12 | *[state rules]* |

**Why Bavaria is assumed:** the codebase is built around Bavarian exam terminology — exam types such as *Kurzarbeit* or *Schulaufgabe*, the LaTeX package is `Schulaufgabe.sty`, and scoring uses *BE* (Bewertungseinheiten). If the deployment is in another Land, change the table above; nothing else in this document depends on it.

---

## 3. Data inventory

Derived from the backend models and `data_flow_and_security.md` §3. "Pseudonymous" means personal data under Art. 4(5) — the controller holds the means to re-identify.

| Data | Category | Where | Encrypted at rest? |
| :--- | :--- | :--- | :--- |
| Student name, student number, e-mail address (optional, for result delivery, issue #209) | Personal, of a minor | Browser IndexedDB; server only in `all-server` mode | Yes — AES-256-GCM, key never leaves the browser |
| Submission scan (exam paper) | Personal, of a minor | as above | Yes |
| Grading annotations | Personal, of a minor | as above | Yes |
| `total_score` per submission | **Pseudonymous, plaintext** | Server (`scan_submissions`) | **No** |
| `pseudonym_hmac` | Pseudonymous identifier | Server | n/a (is itself an HMAC) |
| Exam metadata (title, class, subject, date, teacher surname) | Personal (identifies a teacher and a class) | Server | **No** |
| Teacher email, role, password hash, approval timestamp, feature switches | Personal | Server (`teachers`) | Hash only (Argon2id) |
| Registration request: email address, SHA-256 of the verification token, expiry, last-sent time. Deleted when the link is used, otherwise by the retention job after expiry | Personal (a not-yet-verified address, possibly of a third party) | Server (`registration_requests`) | **No** (address in plaintext; the token is stored as a hash) |
| Registration note: optional free text (up to 500 characters) a registrant leaves for the approving admin; erased on approval, never stored for an allowlisted domain, purged with an unapproved account after `PENDING_ACCOUNT_RETENTION_DAYS` | Personal (free text, content up to the registrant) | Server (`teachers.registration_note`) | **No** |
| Always-allowed e-mail domains and the features their accounts receive | Not personal data | Server (`allowed_email_domains`) | n/a |
| Audit entries: teacher email, action, SHA-256 of target, hash of IP; deleted after `AUDIT_LOG_RETENTION_DAYS` (365) | Personal | Server (`audit_logs`) | **No** (IP as hash) |
| Maintenance presence: SHA-256 of a signed-in teacher's account id, marked online for 90 s and "saw / confirmed the maintenance notice" for 2 h; only counts reach admins (issue #130) | Pseudonymous, short-lived | Server ephemeral store (Redis, else process memory) | n/a (hashed, expires) |
| Maintenance backups: full database dump before each update (and optionally manual maintenance); deleted after `BACKUP_KEEP_MAINTENANCE_DAYS` (3) days | As the database | Server disk (`maintenance-backups/`), restic repository (tag `maintenance`) | Off-site copy encrypted by restic; local dump **No** (file mode 600) |
| MC training-data donation: 80×48 grayscale checkbox crop, verified label, detector reading, features | Opt-in, off by default, signed-in accounts only; anonymised at rest (no name/pseudonym/exam/submission/question id, no account, no IP stored; only a random per-box token) | Server (`omr_training_samples`) | No — not personal data as stored, but see note below |

Two consequences worth stating plainly: the "zero-knowledge" property is real for student identity, scans and annotations, and **not** claimed for scores or metadata; and pseudonymous is not anonymous, so the full Regulation applies to submissions.

---

## 4. Findings

### L1 — Expired exams never erased their student data · Art. 5(1)(e), 17(1)(a) · [C+P] · **Fixed**

`services/retention.py` soft-deleted the `Exam` row and nothing else. `StudentIdentity.retention_until` and `ScanSubmission.retention_until` were only ever set by the manual purge endpoint (`routers/user.py`), and no code path hard-deletes an `Exam` — so the identities, scans and annotations of every expired exam stayed in the database indefinitely, with no route to deletion at all.

This was the most serious compliance defect found: the application's central storage-limitation promise did not execute.

**Fixed:** exam expiry now stamps a grace deadline onto the exam's student identities and submissions, and the same job hard-deletes them once it passes. Covered by `tests/test_retention.py`, which fails against the previous implementation.

*Follow-up (issue #69):* the same gap remained for deliberate deletion. `DELETE /exams/{id}` soft-deleted only the exam (which the job then skips) and `DELETE …/submissions/{id}` set no deadline, so that data was never erased either. Both now stamp the grace deadline, restore no longer revives a deleted exam's rows, and migration `0034_deleted_exam_retention` backfilled the rows deleted before.

*Follow-up (issues #125 and #196, trash):* deliberate deletes no longer use the soft delete. A teacher's delete removes the live data at once and keeps an encrypted copy in the teacher's trash for `RETENTION_GRACE_DAYS` (7 days), erased by retention step 13 (scan files included), by the teacher, or at account deletion. A deletion on request (Art. 17: the student and submission erasures in `lib/gdpr/erasure.ts`, sent with `?permanent=true`) bypasses the trash and is immediate. Deleted data therefore survives for at most the grace period in the trash and, as before, in backups.

### L2 — Erasing one student deleted every student's submissions · Art. 5(1)(d), 17 · [C+P] · **Fixed**

`lib/gdpr/erasure.ts` selected the submissions to delete with `allSubs.filter((s) => s.pseudonymHash)` — a truthiness test, not an identity comparison. Every submission in the exam carries a `pseudonymHash`, so an Art. 17 request from one pupil destroyed the graded work of the entire class.

An erasure routine that over-deletes is both a data-loss bug and an integrity failure under Art. 5(1)(d); it would also destroy records the school is required by state law to retain.

**Fixed:** the filter now compares against the target `pseudonymId`.

### L3 — Compliance documents asserted controls the code lacked · Art. 28(3)(c)+(h), 32, 5(2) · [P] · **Fixed**

`DPA_template.md` is an Art. 28 contract template a school would sign. It asserted three technical measures that did not exist:

| Asserted | Actual |
| :--- | :--- |
| `SameSite=Strict` cookies | `SameSite=None` (`services/auth_session.py`) |
| XeLaTeX `-no-shell-escape` (formerly `tectonic --untrusted`) | flag absent from the command (`services/texrunner.py`) |
| Keys "never written to LocalStorage, SessionStorage, or IndexedDB" (`data_flow_and_security.md`) | written to both `sessionStorage` and `localStorage` (`stores/session.ts`) |

These are representations to the controller, not stale comments. Signing on them would misstate the Art. 32 measures.

**Fixed** on both sides: `--untrusted` was added to the code; the cookie and key-storage claims were rewritten to describe what the system actually does, including the trade-offs. See §5 for the remaining honest caveats.

### L4 — Sub-processors not named; no Chapter V assessment · Art. 28(2)+(3)(a), 44–49, 13(1)(f) · [C+P] · **Partly fixed**

The sub-processor list named "PostgreSQL 16 Hosting Provider" and "Redis 7 Hosting Provider" — categories, not parties, which does not satisfy Art. 28(2). It omitted **Cloudflare Pages** entirely, although the web interface is deployed there (a US-headquartered provider), so no third-country transfer assessment existed for the component that actually serves the application to users.

**Fixed in the template:** Cloudflare is now named with a transfer-basis column, and the remaining hosting providers have placeholder rows. **Open for the operator:** name the actual providers and record the transfer impact assessment. If the school self-hosts the frontend inside the EU/EEA, delete that row instead.

### L5 — No Impressum and no Datenschutzerklärung · § 5 DDG, Art. 12–14 · [C] · **Fixed**

Neither existed anywhere in the application. § 5 DDG requires a reachable Impressum; Art. 13 requires the information notice to be given at collection.

**Fixed:** `/legal/impressum` and `/legal/datenschutz` were added, linked from a footer on every page, and exempted from the unlock redirect so they are reachable without logging in. Since issue #61 both are written for deployment shape C and kept to the legal minimum (§ 18(1) MStV / § 5 DDG; Art. 13 mandatory items). The operator's name, address and e-mail are build-time variables (`VITE_LEGAL_*`, `docs/hosting.md` §5.1); a build without them shows marked placeholders and a "not configured" banner. The retention periods are read at runtime from the backend's settings (`GET /api/v1/privacy/retention`), so the statement cannot drift from what the retention job enforces. **Open:** a school self-hosting (shape A) or a commercial operator (shape B) must rewrite the text for its own role model and legal basis.

### L6 — No Art. 30 record and no Art. 35 DPIA · Art. 30, 35 · [C] · **Open (templates provided)**

Neither document existed. A DPIA is not optional here: the processing concerns **children's data** (Recital 38, vulnerable data subjects) and involves **systematic evaluation** of pupils, two criteria on the DSK's list of processing operations requiring a DPIA. The screening in `dpia_art35.md` concludes that a DPIA **is** required rather than leaving the question open.

Templates: `records_of_processing_art30.md`, `dpia_art35.md`. Both need the controller's input to complete.

### L7 — Audit entries retained forever · Art. 5(1)(e); 17(3) · [C+P] · **Fixed**

`models/audit_log.py` declared rows "NEVER soft-deleted", and nothing ever deleted them. They hold `teacher_email` and a hashed IP. Art. 17(3)(b) justifies keeping an audit trail for a defined period; it does not justify keeping it forever.

**Fixed:** entries older than `AUDIT_LOG_RETENTION_DAYS` (default 365) are deleted by the retention job.

### L8 — Teachers had no access or erasure route · Art. 15, 17 · [C+P] · **Fixed**

`routers/user.py` could purge *student* data but offered the account holder nothing. Teachers are data subjects too: the system holds their email, role, authored exams and audit trail.

**Fixed:** `GET /api/v1/user/me/export` (Art. 15/20) and account deletion (Art. 17; since PR #64 confirmed through a mailed single-use link, `POST /user/me/deletion-request` then `POST /auth/account-deletion/confirm`, with the option to keep authored exercises without an owner). Deletion soft-deletes the teacher's exams and student data on the standard grace period and removes the account; audit rows are retained with `teacher_id` nulled under Art. 17(3)(b) and age out under L7's period. That retention decision is documented in the endpoint rather than left implicit.

### L9 — No subject access export for a student · Art. 15(3), 20 · [C] · **Fixed**

The only export was `.bgproj` — a whole-workspace backup encrypted with the teacher's key. Useful for recovery, useless as the "copy of the personal data undergoing processing" a pupil or parent is entitled to. Answering an access request meant assembling it by hand.

**Fixed:** `lib/gdpr/subjectAccess.ts` produces a decrypted, readable JSON export for one student, surfaced in Settings beside the existing erasure button, and logged as a disclosure in the audit trail.

### L10 — Retention window unbounded · Art. 5(1)(e) · [C+P] · **Fixed**

`retention_until` accepted any date, including the year 2999, and the erasure grace period was hardcoded.

**Fixed:** an upper bound (`RETENTION_MAX_DAYS`, default 10 years) is enforced on create and update; the grace period is configurable.

*A note on the lower bound:* a floor was initially added on the theory that state law requires exam work to be kept. That was wrong and was removed. The statutory duty binds the **school's records management** over official graded work; forcing it onto every `Exam` row would prevent a teacher from deleting a draft or a practice exam, working directly against Art. 5(1)(e). `RETENTION_MIN_DAYS` therefore defaults to 0 and exists only for schools that choose to enforce a floor in software.

### L11 — Legal basis never stated · Art. 6(1)(e), 13(1)(c) · [C] · **Open**

No document stated why the processing is lawful. For a Bavarian public school it is Art. 6(1)(e) plus Art. 85 BayEUG / BaySchO — **not consent**. This matters practically: consent must be freely given and revocable, and pupils cannot freely refuse to have their exams graded. Asking for consent here would be both unnecessary and misleading.

The Datenschutzerklärung template states this with a placeholder for the state-law citation. The controller must confirm it.

### L12 — `hybrid` (formerly also `all-local`) puts student data on the teacher's device · Art. 32; state rules on private devices · [C] · **Improved, residual risk stands**

*Current state (issue #47):* `all-local` and the local passphrase login are discontinued; every user has a server account and the data key comes from the account's key envelope (password, passkey or recovery code). In `hybrid` mode student identities, scans and scores live only in the teacher's browser profile (IndexedDB, encrypted); in `all-server` mode they are stored on the server as ciphertext. Old local-mode browser data cannot be opened anymore and is only offered for deletion. *History (until issue #47):* `all-local` was the default mode and kept the same student-data exposure with no server at all. Until the fix described below, the anonymous variant generated a random password and stored it **in cleartext in `localStorage`, beside the IndexedDB it protected** — so encryption at rest gave no protection whatsoever against anyone with access to the browser profile.

**Fixed (historical, local vault):** the vault was keyed by a passphrase the user supplied, which is never persisted; only the salt and nonce are stored. Existing vaults are re-encrypted on next unlock.

**Residual risk, stated deliberately:** while a tab is unlocked, the derived session key sits in `sessionStorage` so the workspace survives a page reload; since issue #179 only sealed under a non-extractable per-tab key in IndexedDB, which stops passive storage reads but not script on the origin. Anyone who can run script on the origin, or who reaches an already-unlocked tab, can read the data. `hybrid` (for its local portion; previously also `all-local`) protects a *stored* device, not an *unattended* one.

**Open for the controller:** Bavarian rules restrict processing student data on privately owned devices. If teachers use personal laptops, the school must authorise it and set conditions (full-disk encryption, screen lock, no shared profiles). This is an organisational control the software cannot supply.

### L13 — Breach checklist named no DPO or authority · Art. 33, 34 · [C+P] · **Fixed**

The checklist gave no DPO, no supervisory authority, no owner of the 72-hour clock, and omitted the Art. 33(2) processor→controller step entirely. Its risk assessment also asserted that encrypted dumps are safe without qualification — an Art. 34(3)(a) argument that fails if a passphrase was weak, if a client device was involved, or if the vault predates the PBKDF2 increase.

**Fixed:** contacts table with BayLfD named (and BayLDA explicitly excluded as non-competent), an explicit Art. 33(2) step, and a conditional Art. 34(3)(a) test rather than a blanket claim.

### L14 — "Anonymized analytics" overstated · Recital 26, Art. 4(5), 28(3) · [C+P] · **Fixed**

The DPA described the analytics as anonymised while per-submission scores are stored server-side in plaintext against a pseudonym. **Fixed:** the template now distinguishes pseudonymous submission data (personal data, full Regulation applies) from aggregated class statistics, which have no minimum group size and count as personal data, in particular for small groups.

### L15 — Scope note: the access-control defects did not expose student data · [C+P] · **Recorded**

The security review found that any authenticated teacher could read, modify or delete any other teacher's **exercises**, and link a foreign exercise into their own exam to read it back. This is a serious confidentiality failure — it exposes unreleased exam questions and answer keys — but it is **not** a personal-data breach: the affected records contain teacher-authored content only.

The endpoints holding student data (`routers/submissions.py`, `routers/students.py`) were correctly scoped by exam ownership throughout, and remain so.

This distinction is recorded deliberately so that, if the defect is ever assessed retrospectively, it is not over-reported as an Art. 33 notifiable breach on the strength of the security finding's severity alone. It was still a genuine Art. 32 failure and has been fixed.

### L16 — Third-party asset loads disclosed every user to CDNs · Art. 13(1)(e), 30(1)(d), 44 ff. · [C+P] · **Fixed**

**The original security review missed this entire class of defect.** It audited what the application sends to its own backend and did not check what the browser fetches from other origins. Two live third-party loads were found afterwards:

- **pdf.js worker** — `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/<version>/pdf.worker.min.mjs`, on five call sites in the exam, scan and grading views. It executed on every PDF open, i.e. in the core grading workflow.
- **`http.cat` status images** — `HttpCatModal` is mounted globally in `routes/+layout.svelte` and requested `https://http.cat/<status>` on **every** API error.

Neither is a disclosure of exam content: only request metadata leaves the browser. But that metadata — IP address, User-Agent, `Referer`, timing, and in the `http.cat` case the failing status code — is personal data, sent to operators in a third country, on the ordinary path of a teacher's work. That makes them recipients under Art. 13(1)(e) and Art. 30(1)(d), and a Chapter V transfer. None was named in any document; `docs/` stated the opposite.

**Fixed:** the pdf.js worker is bundled and served from our own origin (`src/lib/pdf/pdfjs.ts`). The `http.cat` image is removed — the modal now renders the status code and text locally. Redistributing the artwork was not an option, as it is not licensed for reuse.

Two controls now hold the line, which is the point of the finding: the CSP is `default-src 'self'` with no CDN allowances, so a reintroduced load is *blocked* rather than silently working; and `frontend/tests/cspHeaders.test.ts` fails the build if any file under `frontend/src/` names an off-origin host outside a small allowlist (XML namespaces, `localhost`, and a form placeholder).

**Reintroduced deliberately (issue #59):** the owner decided the `http.cat` status image comes back, with the rule that sending the IP address is acceptable and nothing more. `HttpCatModal` requests `https://http.cat/<status>` only while the error modal is open, with `referrerpolicy="no-referrer"` (on top of the site-wide `Referrer-Policy: no-referrer`) and without credentials. What reaches the operator is the IP address, User-Agent, timing and the status code in the URL path; no Referer, no cookies, no application content. It is image-only: CSP `img-src` allows exactly `https://http.cat`, `script-src` and `connect-src` are unchanged, and `http.cat` is the one third-party entry in the `cspHeaders.test.ts` allowlist. The operator is named as a recipient in the Art. 30 record and in the privacy policy (Datenschutzerklärung §7, legal basis Art. 6(1)(f)). The image is still not self-hosted (licence). The text rendering remains as loading and failure fallback.

**Note for a reader assessing the past:** these loads were live in every deployed version before this branch. If a retrospective assessment is needed, the exposure is request metadata only, continuous, to Cloudflare Inc. (pdf.js) and the `http.cat` operator.

**Note on the MC training-data donation:** it does not reopen this finding. The donation, when a teacher switches it on in Settings and is signed in, goes only to the same operator-configured backend the app already talks to — no new host, and covered by the existing CSP. It is opt-in and off by default, unlike the loads above, which were unconditional. See `data_flow_and_security.md` "Training-data donation (opt-in)" for what is and is not sent.

### L17 — Student name and fallback code stored in plaintext in IndexedDB · Art. 5(1)(f), 32 · [C+P] · **Fixed**

`encryptStudent()` (`lib/db/dbEncryption.ts`) writes `fallbackCode`, `studentName` and `studentNumber` into the returned `StudentRecord` **in addition to** the encrypted `payloadCt`/`payloadIv` it produces from the same fields, and `studentRepository.ts` persists that record as-is via `db.students.put()`. `fallbackCode` is also a plaintext Dexie index (`db.ts`: `students: 'pseudonymId, examId, fallbackCode'`).

This contradicts `data_flow_and_security.md` Core Invariant 1 ("zero unencrypted text" when locked) for exactly the fields — a pupil's name and ID number — that invariant exists to protect, in `hybrid` mode (and, until issue #47, `all-local` mode).

**Found during a documentation review** (2026-08-17) while verifying the storage table in §3 against the live schema.

**Fixed.** `encryptStudent()` no longer re-emits the three fields: what it returns carries the pupil's identity only inside `payloadCt`, and callers read it back through `decryptStudent()`. Called without a key it now refuses to write identity data at all, rather than falling through to plaintext columns. `studentRepository.save()` performs the local `db.students.put()` only outside `all-server` mode — the write used to happen before the mode check, so pupil names persisted locally even in the mode whose whole point is that nothing does. Dexie **v9** drops the `fallbackCode` index (nothing queried it, and an index is itself a plaintext copy) and strips the three columns from every stored row; the strip needs no key, so it also runs on a locked vault.

Two things a reader should not over-read. The upgrade rewrites rows on this device when the browser next opens the database — a device that never opens it again keeps its old rows. And server-side `student_identities` rows were never affected: they only ever held ciphertext.

### L18 — Self-registration adds processing the privacy notice did not describe · Art. 13, 5(1)(c)+(e), 25, 30, 35 · [C+P] · **Mostly fixed (notice done; Art. 30 and DPIA open)**

Issue #53 lets anyone register for an account (always available). That adds data categories and a data-subject group the earlier findings did not cover: a registrant's e-mail address before verification (possibly of a third party who never asked for anything), a hashed verification token, an optional free-text note for the approving admin, the approval timestamp and per-account feature switches. See §3.

*What the code does about it.* The design follows data protection by default (Art. 25): nothing is created before the mailed link is used, so `teachers` holds verified addresses only; registration answers identically for known and unknown addresses, with the mail sent after the response, so it is no account-existence oracle; a pending account holds no token of any kind and can create no data; the note is never put into a mail, is erased on approval and is not stored at all for an allowlisted domain; the admin notice mail carries a count, not registrant data; expired requests and accounts nobody approves are erased by the retention job (`PENDING_ACCOUNT_RETENTION_DAYS`, default 90); every step is in the audit trail. The risks are assessed as R11–R14 in `dpia_art35.md`.

*What is still open.*
- **Privacy notice: done for shape C (issue #61).** The German text in `frontend/src/lib/i18n/de/legal.ts` (mirrored unchanged in `en/legal.ts`) describes registration and approval (§3), names the mail provider as a processor category (§6) and states the real retention periods of requests and pending accounts (§9). The legal basis for the registrant's data is Art. 6(1)(b) (steps prior to the user relationship the registrant asked for). A school or commercial operator must still settle its own basis, since the school-law basis in L11 may not carry a registrant who is not yet a teacher.
- **Registrants cannot use the in-app Art. 15/17 routes** from L8: a pending account has no session. The operator must answer such requests by hand (R14).
- **Complete `records_of_processing_art30.md` and the DPIA** for the new categories and for the mail provider behind `SMTP_HOST`, which registration now makes mandatory.
- **Allowlist is a trust decision.** An admin who lists a public mail provider approves everyone there. The Admin UI warns; nothing else prevents it (R12).

### L19 — Result delivery by e-mail and Artemis sends pupil data through the server · Art. 5(1)(c), 13, 28, 30, 35 · [C+P] · **Open (notice, records, DPIA)**

Issue #209 lets a teacher send each pupil their result link by e-mail, or through a direct message in Artemis (link or, if chosen, the plain graded PDF). Both pass through the backend: pupil e-mail addresses and links go to the mail provider behind `SMTP_HOST`; the teacher's Artemis token, the pupils' Artemis ids and messages (and in PDF mode the graded exam in plaintext) go to the Artemis instance.

*What the code does about it.* A per-account admin switch `result_delivery` (on by default like the other switches) lets an admin withhold it. The relay forwards only to hosts in `ARTEMIS_ALLOWED_HOSTS` and only to four fixed Artemis endpoints; it stores and logs neither token, address, link nor PDF. The mail endpoint accepts only this installation's `/result#…` links and builds the mail from a fixed text (the exam or sheet title, at most 200 characters, is the only text the teacher writes), at most 100 recipients per request, a number of requests per hour and account that follows the daily limit, and `RESULT_MAILS_PER_TEACHER_PER_DAY` (default 250) mails per account and day, each for a pupil with a live link. Links sent this way always need a second factor (sticker key or code), so neither the server nor Artemis can open the PDF. Pupil e-mail addresses are stored sealed with the pupil like the name (§3). A mandatory preview shows the teacher which data goes where before anything is sent; PDF mode is labelled as plaintext to Artemis.

*Key in the message.* The teacher may opt in to sending the pupil's key or code inside the e-mail or Artemis message; then the recipient channel (mail provider, Artemis) could open the result. The dialog and preview warn; the privacy statement and DPIA should name this option.

*Open.* The privacy statement (`frontend/src/lib/i18n/de/legal.ts`, binding German text, never machine-translated) does not yet describe e-mail delivery to pupils or the transfer to Artemis; the operator must add it before enabling the switch. Extend the Art. 30 record and the DPIA for the new recipients (mail provider as processor; the Artemis operator, which the school or university must already have a basis for).

---

## 5. Honest caveats

Things a reader should not conclude from this document:

- **"Zero-knowledge" is not absolute.** It holds for student identity, scans and annotations. Scores and exam metadata are plaintext on the server. The phrase is used in the marketing sense, and the DPA now says which fields it covers.
- **Encryption at rest depends on the passphrase.** A weak account password or badly stored recovery code is offline-guessable against a stolen dump or browser profile. (Until issue #47 the same applied to the local passphrase, with only a 12-character minimum.)
- **Vaults written before the PBKDF2 increase** are still openable via a decrypt-only legacy path at 1,000 iterations, until re-encrypted. Data protected only by that key is materially weaker.
- **Subresource integrity is not enforced.** `sri-manifest.json` declares `"enforced": false`; no WASM binary is vendored or hash-verified. The build step reports the absence of the control rather than pretending to pass. The Argon2 module that derives every key is therefore loaded unverified.
- **The Vite dev-server advisory (GHSA-4w7w-66w2-5vf9) is closed.** It was open while the frontend was on Svelte 4 (pinned to Vite 5); the Svelte 5 / SvelteKit 3 / Vite 8 migration removed it, and `npm audit` reports no known advisory for the full frontend tree at the time of that change. It only ever affected the development server, never the shipped static files.
- **This review missed the third-party asset loads on its first pass** (L16). The methodology audited requests to our own backend and did not enumerate what the browser fetches from other origins; two CDN loads were live in every deployed version until they were found afterwards. Treat the "no external hosts" property as resting on the CSP and the test that now enforce it, not on the thoroughness of this document.
- **Historical (Tectonic era, replaced by TeX Live in issue #341):** the full LaTeX compile path was not executed end-to-end during this work: the sandbox could not reach Tectonic's TeX Live bundle. `--untrusted` was confirmed to be a real, documented flag on the pinned version and its placement is unit-tested, but a live compile should be run before deployment.
- **Historical (Tectonic era; the server now runs TeX Live in an internal-network container without secrets, each run limited to its own job folder and the TeX installation, see `docs/dev/latex.md`):** `--untrusted` does not confine file reads (found in issue #69, from the Tectonic 0.17.0 source: its filesystem layer always allows absolute and `../` paths). A teacher with server LaTeX could typeset any file the backend user may read, which included the process environment holding `SECRET_KEY` and the database password. Mitigated by starting Tectonic with a secret-free environment, marking the server process non-dumpable (its `/proc` entries become unreadable to the compiler) and starting the container healthcheck with an empty environment. Residual: files readable by the backend user (application code, Tectonic cache) remain readable; a separate compile container without secrets would remove that too.

---

## 6. What remains open

Ordered by what blocks a school deployment.

1. **Set the operator details for the legal pages** (L5) — the `VITE_LEGAL_*` build variables of every frontend build (`docs/hosting.md` §5.1). In shape A or B, also rewrite the text for that role model (DPO, school-law legal basis). Blocking: shipping without these is unlawful on day one.
2. **Confirm the state-law parameters in §2** with the school's DPO, especially the statutory retention period. Blocking.
3. **Conduct the DPIA** (L6) using `dpia_art35.md`. Blocking: it is required, and it must precede processing.
4. **Complete the Art. 30 record** (L6) using `records_of_processing_art30.md`.
5. **Name the sub-processors and record the transfer assessment** (L4). Blocking in deployment shape B.
6. **Decide the private-device question** (L12) if teachers use personal machines.
7. **Set a real `SECRET_KEY`** and confirm the app refuses to start without one — it now does.
8. **Consider enforcing SRI** (§5) by vendoring and hashing the WASM binaries.
9. **Self-registration (issue #53), which has no switch:** extend the Art. 30 record and the DPIA (L18). The privacy statement covers it for shape C since issue #61.
10. **Result delivery (issue #209):** before teachers use it in production (the switch is on by default), extend the privacy statement, the Art. 30 record and the DPIA (L19).

---

## 7. Related documents

- `data_flow_and_security.md` — architecture and key handling, corrected alongside this audit
- `DPA_template.md` — Art. 28 contract, corrected alongside this audit
- `breach_response_checklist.md` — Art. 33/34 procedure, extended alongside this audit
- `records_of_processing_art30.md` — Art. 30 template
- `dpia_art35.md` — DPIA screening and template
- `account_creation_and_management.md` — how accounts are invited, registered, approved and restricted (§7)
