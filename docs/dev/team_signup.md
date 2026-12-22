# Team sign-up links

Issue #434. Students form their own project or presentation teams for a criterion-sheet use: the teacher opens one class link in the use's Plan tab, one student per team opens it, picks the members from the classmates who are not in a group yet and submits once. The server stores ciphertext and opaque handles only.

## Flow

1. **Open** (`SignupPanel`, Plan tab, behind the per-account switch `student_signup`): size limits (1–50), optional topic, an optional question of the teacher's own, optional one-time codes, deadline (default 14 days, at most 90). `teamSignupSync.openSignupLink` mints the link, seals the header and marks every grouped student as taken. A new link closes the old one with everything on it.
2. **Sign up** (`/teams#<linkId>.<token>`, a public path; `routes/teams`, `components/signup/TeamSignupForm`): with codes required the page first asks only for a code: `POST /signups/{id}/open` serves the header only with an unspent code (checked, not spent; `403 ERR_SIGNUP_CODE` otherwise), and submit checks it before any other validation, then spends it. The form lists no names until the search has 3 letters, then only the matching free students; picked members show as removable chips. A loud confirmation lists the names first. `POST /signups/{id}/submit` claims every member and stores the sealed team in one transaction; a member already claimed refuses the whole team (`409 ERR_SIGNUP_TAKEN`, the page reloads the list), a wrong or spent code answers `403 ERR_SIGNUP_CODE`, a size outside the limits `422 ERR_SIGNUP_SIZE`, a link with too many unprocessed teams `409 ERR_SIGNUP_FULL` (its own message). A repeat of a stored submission (same id on the same link, checked before the code) answers 204 again without comparing the content, so the page retries a lost answer with the same id (`withRetry`) instead of reporting the team as taken, and reuses the id only while members, topic and note are unchanged (#468); retries, link repair and error reports as on the result page (`result_sharing.md` "Student page").
3. **Apply** (`teamSignupSync.syncSignup`): whenever the teacher opens the sheet use (the page, any tab) and after every plan save, waiting teams become groups (`teamSignup.applyTeams`: a new group per team, topic and answer on its slot as `topic` and `note`; members the teacher grouped meanwhile stay where they are, a team with no free member is skipped). No approval is asked; the notice above the tabs' content names each new group with its members (`syncNotice`). When the link cannot be updated after the plan was stored, `syncSignup` still returns the items and names, with `error`.
   Students with any grade on the use (`teamRegrade.gradedStudents`) are never free: they are left out of the header, claimed like grouped students (so a forged submit is refused) and skipped by `applyTeams` (the teacher's notice counts members left out this way, `syncNotice`), because adding them to a team would delete their grade without the teacher's warning (see criterion_sheets.md "Group edits and grades"). Only after the plan is stored are the submissions it read (added or skipped teams) deleted on the server; one that does not open or sanitize stays waiting (it still counts towards the 300 per link and goes with the link); then claims and the free list are published.
4. **Free again**: a student the teacher takes out of a group loses their claim at the next save and appears on the link again. Claims change only as diffs against the list the same sync read (`claimDiff`), never as a full replace, so a team submitted between read and write keeps its claims.
5. **Close** (`DELETE …/signup`) or expiry deletes link, claims, codes and waiting submissions (retention, like result shares). Deleting the sheet use closes it first (`gradebook/deleteGradeItems.ts`, behind the use's Settings tab and the gradebook column's Delete, which counts as deleting the use when it is the last column; the connector's `sheet_use_delete` does the same): result links, then the sign-up link, then the columns, so a failure leaves the use in place. The server cannot do it, since the scope key is an HMAC it cannot match to a grade item. A use restored from the trash comes back without a link. Deleting the course drops the link; links are never captured into the trash.

`syncSignup`, `openSignupLink`, `updateSignupLink`, `newSignupCodes` and `closeSignup` run one at a time (`serial`), so a plan save and an open never interleave their claim diffs.

## Crypto

| Value | Derivation | Who has it |
|---|---|---|
| link token | 16 random bytes in the fragment (`newShareLink`) | the link |
| lookup secret | `lookupSecret(link)` (shareCrypto); the server keeps its SHA-256 | the link |
| content key | `HKDF(token, salt = linkId, "examance-signup-key:v1")` (`signupContentKey`) | the link; the teacher through `wrapShareKey` |
| header | AES-GCM under the content key, AAD `signup:v1:<linkId>:header`: title, course title, free students `{h, name}`, sizes, topic flag, question | anyone with the link |
| team | same key, AAD `signup:v1:<linkId>:<submissionId>`: member handles, topic, answer | anyone with the link (the server serves teams only to the teacher) |
| handle | `HMAC(K_sticker, "signup:<linkId>:<rosterStudentId>")` (`signupHandle`) | the teacher's account; opaque and per link on the server |
| code hash | `SHA-256("<linkId>:" + normalizeCode(code))` (`signupCodeHash`, `team_signups.code_hash`) | the server; the code itself only on the printed slip |

Opened headers and teams are student-written: they go through `sanitizeHeader` and `sanitizeTeam` only.

## Server

`team_signup_links` (one per `course_id` + `scope_key`, the sheet use's pseudonym as for sheet result shares), `team_signup_claims` (primary key link + handle: this is what makes "each name once" hold under races), `team_signup_codes` (spending deletes the row), `team_signup_submissions`. Only `services/team_signups.py` reads or writes them. Teacher routes under `/courses/{id}/sheet-shares/{scope_key}/signup` are registered before `sheet_shares` (its `DELETE /{share_id}` would take `/signup`). Public routes: `POST /signups/{id}/open` (120/min) and `/submit` (30/min), sized for a class behind one school NAT address, body limit `BODY_LIMIT_SHARE_REVIEW`; unknown, expired, closed, wrong-lookup and switched-off links all answer `404 ERR_SIGNUP_NOT_FOUND`. At most 300 waiting teams per link.

Switched off (`student_signup`) or blocked (`team_signup` module), a link takes no more teams (public 404) and none can be opened or changed (`403 ERR_FEATURE_NOT_ALLOWED` on `PUT`, `/claims`, `/codes`); reading it, deleting it and deleting a waiting team stay open to the owner.

## Hybrid mode

Waiting teams are an inbox: they live on the server only until the teacher's browser adds them to the plan, which then follows the account's mode like every grade item. Claims are opaque handles; the free names are readable only with the link. Documented in `docs/data_flow_and_security.md` next to result sharing.
