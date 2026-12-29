---
name: ui-ux-form
description: Forms and input fields. Use when a form, input mask, field or toggle is created or reviewed, when validation, required fields, error messages, warnings, unsaved changes, autosave or submitting are involved, when a comment, reply or chat field sits next to a video, audio or other media that plays, or when people add images, video, audio or voice messages (image descriptions, alt text, captions, transcripts); or when a long form, application, order, registration or other task is split into several steps (wizard, stepper, summary and confirmation page); for date fields also ui-ux-date.
---

# Forms

Principle: **validate late, report close, never lose input.** Errors sit at the field, not in a
toast; every error says how to get it right.

## Field behaves

| Key | Rule | Trap |
|---|---|---|
| `field.focus` | Focus clearly visible | Focus ring removed by styling |
| `field.validating` | "Checking …" only for server checks (duplicate, reference number) | Check on every keystroke |
| `field.valid` | Success only for hard fields (password, IBAN checksum) | Green tick on every field |
| `field.invalid` | Message at the field: problem + solution ("A German IBAN has 22 characters") | "Invalid input" |
| `field.warning` | Non-fatal: allow, warn ("Date falls on a weekend") | Warning blocks saving |
| `field.optional` | Required is the norm; optional is marked "(optional)" | Asterisk without explanation |
| `field.readonly` / `field.disabled` | Always say why (permission, status) | Silent grey |
| `field.override` | Check can be overridden for address/phone; never for IBAN or reference numbers | User cannot proceed |
| `field.repeatedError` | From the 2nd identical error, more help (example, short steps, help link to the exact section); from the 3rd, a way to ask a person | Same text over and over |

**Timing:** validate on leaving the field (`on-blur`) and on submit. While typing only to remove an
error already shown. Parse tolerantly: spaces, groups, upper/lower case.

## Form behaves

| Key | Rule |
|---|---|
| `form.errorSummary` | On submit with errors: summary at the top with links to the fields, focus on the summary or the first field; never the only indication |
| `form.submitting` | Submit button shows progress, double click has no effect |
| `form.submitSuccess` | Specific, with next step (`ui-ux-active`) |
| `form.submitFailed` | Input stays, reason in user language, "Try again" |
| `form.dirty` / `form.dirtyGuard` | Unsaved changes visible as text ("Unsaved changes" next to Save), gone after saving; colour alone is not enough. Leaving with unsaved changes (in-app link, browser back) asks in the app's own dialog: "Keep editing" (initial focus, also Escape) and "Discard changes"; never `window.confirm` (its buttons cannot be named). The browser's leave prompt only for reload and closing the tab. Nothing changed → no question. Where `form.autosave` keeps a draft that comes back, leaving needs no question as long as the draft is stored; the status says it is a draft, not saved |
| `form.autosave` | Where interruptions are frequent (data entry on the phone): draft saved automatically, state visible ("Saved 10:42") |

**Default: the submit button stays enabled.** A disabled button does not explain what is missing,
cannot be focused by keyboard users and is often missed by screen readers. Pressing it shows the
field errors and the summary instead (`form.errorSummary`). Exceptions where disabling is fine:

- While sending (`form.submitting`), to prevent a double submit; the button shows progress.
- A short form (one to three fields, all visible) where the missing input is obvious and a hint next
  to the button says what is needed, for example a search with one field.
- A block that the user cannot resolve in the form (no right, a closed period): then a visible hint
  with the reason and a way out (`action.blocked`).

Whatever the case, the reason is visible on screen, not only in a tooltip.

**Toggles** take effect immediately, without a save button. The label says what happens and where
("Show in lists"), not only the object. If the toggle acts outside the page, the help text below
names the place, ideally with a link. No toggle for something that only applies after submitting;
use a checkbox or a choice instead (mapping, feedback: `../ui-ux/references/masters.md`).

Concurrent editing: conflict protection instead of silent overwriting (`status.conflict`).

## Long tasks in steps

| Key | Rule | Trap |
|---|---|---|
| `flow.steps` | **A long task comes in named steps, one topic at a time, and it can wait.** When a task needs more than about one screen of fields or ends in something that counts (apply, order, register, transfer), it is split into steps: one topic and one heading per step, "Step 2 of 4" with the names of the steps in words, not only dots. Before step 1 the screen lists what will be needed (documents, numbers) and how long it takes. "Back" is a visible button in the same place on every step, and going back or forward never loses input, with the browser's back button too. Every step is saved when it is left (`form.autosave`), so the person can stop and go on later, on another day or device, from "Continue where you left off"; the first step says so and for how long entries are kept. Nothing already entered is asked again. Before the step that counts comes a summary of all entries with "Change" at each section; the last button says what happens ("Order and pay 24.90 €"), and until it is pressed nothing is sent or charged. Afterwards a confirmation page that stays: what was done, what happens next and when, a reference number, also sent as a message, printable. Each person who knows the task can choose "Show all steps on one page" where the task allows it | Dots without words; the browser's back button empties the form; "Next" on the last step submits without a summary; a document asked for in step 4 that nobody announced; the confirmation as a toast that vanishes; a step that expires while the person looks for a document (`time.ownPace`, `ui-ux-passive`); a wizard for three fields |

**Why:** short-term memory and concentration decline with age (W3C, Older Users and Web
Accessibility), and the W3C's guidance for cognitive accessibility asks that processes do not rely
on memory, that people can go back and that no data is lost. Half of the older people in one test
series kept a written list of steps for the sites they use (Nielsen 2013): the steps on screen
should match what one would write on that slip. Steps are for tasks; tabs are not a wizard
(`ui-ux-tabs`). Research: `../ui-ux/references/own-pace.md`.

## Writing next to media

| Key | Rule | Trap |
|---|---|---|
| `media.pauseOnInput` | **Pause while writing is the default; the person decides.** As soon as a text field on the same screen gets focus (comment, reply, chat, caption, search), every video, audio, animation with sound, story and carousel that plays by itself pauses at its position. It stays paused until the person presses play; sending or leaving the field does not restart it. Nothing advances to the next item while the field has focus. The play control shows the paused state; the draft is kept. A switch "Keep playing while I write" (off by default) lets the person turn this off; it is not a ban | Video keeps running behind the comment field by default; the next clip or story starts while typing; no way to keep watching for those who want to; the switch hidden deep in the settings or reset on every visit |

**Why:** writing needs the whole attention. Picture and sound that keep running pull it away,
create time pressure ("say it before the moment is gone") and push people to type faster than they
think. On the go, eyes and mind are already split between the screen and the street; media that
keeps playing takes the rest. Pausing returns control to the person (H3) and matches WCAG 2.2.2
Pause, Stop, Hide and 1.4.2 Audio Control. The rule forbids nothing: whoever wants to keep watching
switches it on, and the app respects that choice.

**The switch "Keep playing while I write":** off by default. Reachable in one step from the field
(for example a small control in the comment sheet) and in the personal settings, both the same
setting. Remembered per person on the server, so it holds after reloading and on another device;
switching it off again works in the same places. When it is on, media plays and advances as it
would without the field.

**Exceptions to the default:**
- Writing *about* a moment is the task (timestamp comments, transcription, captioning, notes on a
  recording): the media still pauses on focus by default and the comment takes the paused
  position as its timestamp. Play/pause and "back 5 s" work by keyboard from inside the field.
- Live content that cannot be paused (a live stream, a call): it keeps running, but its sound is
  lowered while the field has focus, and nothing new starts on its own. Where the stream is
  buffered, pausing (time shift) is offered.

**Acceptance criteria** (adapt to the screen):

1. Given a video plays with sound, when the comment field gets focus, then the video pauses within
   a moment at its current position and the play control shows "Play".
2. Given the person sends the comment or leaves the field, the video stays paused until the person
   presses play; the position is unchanged.
3. While the field has focus, no next clip, story or carousel slide starts by itself.
4. With the keyboard alone and with a screen reader, focus stays in the field when the media pauses;
   no announcement interrupts the typing; the play control's accessible name says "Play".
5. Given the person switched on "Keep playing while I write" at the field or in the settings, the
   media keeps playing while they write, also after reloading and on another device; the switch is
   off for everyone who never touched it and can be switched off again in the same places.
6. On a phone, the same holds when the on-screen keyboard opens.

## Adding images, video and audio

Whoever adds media also makes it usable for people who cannot see or hear it. The screen asks for
that **at the media, while it is added**, not at the end of the flow and not behind "Advanced
settings". Why and research: `../ui-ux/references/seeing-and-hearing.md`.

| Key | Rule | Trap |
|---|---|---|
| `media.altText` | **Describe at the image, in the same step.** When an image is added (upload, paste, camera), a field "Image description" sits directly at its preview, one per image, visible without opening anything, before the person moves on; it is on for everyone. A one-line hint says what to write ("What in the picture matters for this post?") with a link to examples. A choice "Decorative, no description needed" marks it `alt=""`. An automatic suggestion is offered by a button "Suggest a description", is marked as a suggestion and is edited by the person; it is never prefilled or published unchecked. The field is optional and never blocks posting. If an image has no description when the person posts, one calm inline reminder appears in the composer with "Add description" and "Post without" (on by default; "Remind me about image descriptions" can be switched off in the personal settings, remembered per person). The author sees which of their images have a description ("ALT" tag) and can add or edit it after posting; anyone can open it ("Show description") | The description offered only on the last screen, in "Advanced settings" or as an opt-in in the accessibility settings; automatic text prefilled and posted unchecked; the file name as description; a modal that blocks posting; no way to add the description after posting |
| `media.captions` | **Speech gets captions, audio gets a transcript, checked by the person who adds them.** When a video with speech is added, captions are created as a draft in the same step and shown for review with easy correction ("Check captions"); the person can also upload a caption file. The checked captions are the default path: the draft goes live with the video once the person has looked at it (one press on "Captions are correct" is enough). An unchecked draft is never published silently; if the person chooses to publish without checking, viewers see the captions marked "Automatic, not checked" and the uploader can correct them later. Captions name the speaker when it is not obvious and the sounds that matter in brackets ("[door slams]", "[laughter]", "[music stops]"). Audio-only content (voice message, podcast, recorded call) gets a transcript next to the player. Captions are separate text (closed captions), not burnt into the picture. On playback a "Captions" control is always visible on the player; the default follows the system's caption setting, and captions are on when the media plays muted. Caption size, colour and background follow the system's caption style and can be changed in the player; every choice is remembered per person | Automatic captions published without review; only words, no speakers or sounds; captions burnt into the video, so they cannot be resized or read aloud; captions hidden in a settings menu; voice messages without a transcript |

**Acceptance criteria** (adapt to the screen):

1. Given the person adds an image, then the field "Image description" is visible at the image's
   preview in the same step, without opening settings or a menu; with several images, each has
   its own field.
2. Given the person presses "Suggest a description", then a suggestion appears in the field marked
   "Suggestion, please check"; nothing is filled in or posted without that action.
3. Given an image without a description, when the person posts, then one inline reminder offers
   "Add description" and "Post without"; posting is never blocked, and the reminder does not appear
   for people who switched it off.
4. Given the post is published, the author can add or edit each description, and a screen reader
   reads it as the image's name; decorative images are skipped.
5. Given a video with speech is added, then draft captions are shown for review in the same step;
   after publishing, a screen reader and the keyboard reach the "Captions" control on the player.
6. Given the media plays muted, captions are shown; given the person changes caption size or
   background, the choice holds after reloading and on another device.
7. Given a voice message or audio post, a transcript is available next to the player.

## Accessibility

- Every field has a visible label (a placeholder is not a label); help and error connected via
  `aria-describedby`, invalid via `aria-invalid`.
- The error summary is announced; links jump into the field.
- `autocomplete` and a matching input mode (email, number, phone).
- Order of fields = reading order = tab order.

## Responsive

- Form in a narrow column (about half width) at 1280 px; at 375 px single column, full width.
- Buttons not covered by the on-screen keyboard; error summary stays reachable at the top.

## Common mistakes

- Validating while typing; errors as toast or tooltip.
- Form cleared after a server error.
- Disabled submit button without a reason.
- Required-field errors on first opening.
- A toggle whose effect cannot be seen and whose label does not say where it happens.
- A video, sound or story that keeps playing or advances by default while the person writes a comment.
- No way to keep watching for those who want to (a ban instead of a default).
- The image description offered only at the end of the flow or in advanced settings.
- Automatic descriptions or captions published without the person checking them.
- A long application on one endless page, or in steps that cannot be paused, lose input on "Back"
  or end without a summary and a lasting confirmation.

## Checklist

- [ ] Validation on-blur + on-submit, message at the field with a solution?
- [ ] Error summary with links and focus?
- [ ] Server error: input kept, "Try again"?
- [ ] Leave guard for unsaved changes?
- [ ] Labels, `autocomplete`, announcements checked; single column at 375 px?
- [ ] Media pauses by default when a text field gets focus, plays again only when the person starts it, and "Keep playing while I write" can be switched on (`media.pauseOnInput`)?
- [ ] Image description at the image in the same step, suggestion only on request, editable after posting (`media.altText`)?
- [ ] Captions with speakers and sounds reviewed at upload, transcript for audio, caption choice remembered (`media.captions`)?
- [ ] Long task: named and counted steps, needs listed up front, "Back" without loss, pause and continue later, summary before it counts, confirmation page that stays (`flow.steps`)?

Heuristics (`../ui-ux/references/masters.md`): H2 the users' words (toggle label names the effect), H3 user control (media pauses while writing; caption and reminder settings per person), H5 error prevention, H6 recognition (description field visible at the image),
H9 recover from errors, H10 help after repeated errors (`field.repeatedError`).

Implementation: mapping of the keys in the design-system mapping (`../ui-ux/references/design-system-mapping.md`).
