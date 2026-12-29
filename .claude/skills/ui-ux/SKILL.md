---
name: ui-ux
description: Entry point of the UI/UX Behaves suite. Use when a page, flow, table, form, dialog, tabs, notification, date input or setting is planned, built, reviewed or described as a ticket with acceptance criteria, or when states (empty, loading, error, warning) are missing, or when people who are blind, have low vision, are deaf or hard of hearing must be able to use it (zoom, large text, contrast, alt text, captions), or when older people, people new to computers or people with unsteady hands must be able to use it (large touch targets, visible labelled controls instead of gestures and hover, familiar layout after an update or redesign).
---

# UI/UX Behaves

**Human first: these rules are written for people, not for machines.** They exist for the person
who uses the screen, not for the AI or the team that builds it.

## Human first (above every other rule)

The person comes before the system, the metric and the technology. When rules, goals or
constraints pull in different directions, choose what serves the person using the screen: their
time, their understanding, their control and their dignity.

- The person decides, the software suggests: safe defaults that each person can switch, never a
  ban and never a trick.
- A screen is done when people can use it, not when a metric rises. Clicks, revenue or delivery
  speed never justify pressure, confusion or leaving someone out.
- Preventing and explaining errors is the system's job; an error is never the person's fault.
- Nobody is left out: whoever sees, hears, taps or reads less well, or needs their own pace, counts
  fully.
- When in doubt, ask the people who use it instead of guessing for them.

The suite is fixed. **Only the design system is interchangeable.** The sub-skills speak in behaves
(`table.noResults`, `field.invalid`) and token roles ("error colour", "spacing 05"), never in the
components of a particular design system. Which component implements a behave is written once in
the design-system mapping (`references/design-system-mapping.md`, copied into your design-system
skill and filled in). Switching design systems means a new mapping with the same keys.

## Sub-skills

| Topic | Skill |
|---|---|
| List, table | `ui-ux-table` |
| Form, field, toggle | `ui-ux-form` |
| Date, time, range | `ui-ux-date` |
| User action, delete, send, permissions, AI suggestions | `ui-ux-active` |
| System feedback, loading, notification | `ui-ux-passive` |
| Tabs | `ui-ux-tabs` |
| Dialog, side panel | `ui-ux-dialog` |
| Chart, key figure, report | `ui-ux-chart` |

## Behave grid

Every state gets a key `context.state[.severity]` and sits on three axes:

- **Phase:** idle → interact → processing → outcome → recovery → done
- **Semantics:** info · success · warning · error · progress · empty · blocked
- **Trigger:** on-input · on-blur · on-submit · on-async · timed · on-focus

All keys: `references/behave-catalog.md`. A new state is added there first, then mapped in the
design-system mapping.

**Required for every container** (page, table, form, dialog): `loading`, `empty`, `ready`, `error`,
plus `warning` wherever there is risk. Further behaves only where harm or frequency justify them.

## Tools

The suite ships text only; the checks run with your own search and read tools. Each procedure is a
reference file of this skill, so any agent can follow it (in Claude Code also as a command,
`/ui-ux-behaves:<name>`).

- Review (`references/review.md`): one screen against the behaves and the masters, heuristics H1
  to H10 answered one by one.
- Walkthrough (`references/walkthrough.md`): one task step by step from a newcomer's view, four
  questions per step (cognitive walkthrough, `references/cognitive-walkthrough.md`).
- Audit (`references/audit.md`): counts source patterns that break behaves (spinner over an area,
  toggle in a submitted form, disabled submit, "Are you sure?") and works as a ratchet. Patterns
  come from a config per design system; example for Carbon React in the repository's `examples/`.
- Copy check (`references/copy-check.md`): finds the same word repeated in elements close
  together, from rendered text or an aria snapshot.
- Mapping check: compare the keys between the `behave-keys` markers of `references/behave-catalog.md`
  and of your design-system mapping. Every catalog key appears exactly once, none is left empty,
  and the mapping has no keys the catalog does not know.

The audit only finds patterns. A clean run does not prove that states exist; that is the review.

## Who uses the app

Before designing, write down the roles, the setting (office, field, phone) and how often people are
interrupted, from evidence: user messages, tickets with acceptance criteria, usage logs, legacy data,
help pages, domain rules. Everything else is an assumption with its cheapest test. No invented
personas or numbers.

**Depth of method:** convention or bug → finding, severity, fix. Core or costly task → cognitive
walkthrough of that task before release. New page with an open question → brief, three concepts,
recommendation in a plan document. Large initiative without a task → frame it first.

## Principles of the masters (apply everywhere)

Norman, Nielsen, Gestalt, UX writing, sound, respect, helpful feedback, seeing and hearing, people decide and at your own pace, with check questions
and cases: `references/masters.md`.

- **Mapping and feedback:** the effect is visible where the user acts. If it happens elsewhere, the
  label says where (no "basement switch").
- **Stable frame:** header, menu and side navigation stay the same on every tab; sudden empty space
  reads as contrast.
- **Proximity and white space:** spacing shows what belongs together; white space is intended,
  never a leftover.
- **No stuttering:** the same word not twice in close proximity; the heading carries the term.

## Accessibility (applies everywhere)

Target WCAG 2.2 AA. Every control has a name, role and state; focus is visible, order follows
meaning, and focus is set deliberately after dialogs and errors; messages use a live region; never
colour alone. Check with axe in an end-to-end test (nothing "serious" or "critical") and a keyboard
walkthrough. Never claim "compliant" from a scan alone.

**Seeing and hearing.** Design for people who are blind, have low vision, are deaf or hard of
hearing from the start (`references/seeing-and-hearing.md`): ask for image descriptions and captions
where the media is added (`media.altText`, `media.captions`, `ui-ux-form`), never one sense alone
(`signal.redundant`), help and sign-in without a phone call or picture puzzle (`contact.textRoute`,
`ui-ux-passive`), headings that carry the page, and the system's own settings respected:

| Key | Rule | Trap |
|---|---|---|
| `view.zoom` | **The person's own size, contrast and colours win.** Text sizes in relative units follow the browser's and the system's text size (large text, Dynamic Type); at 200 % text size nothing is cut off, overlaps or hides behind "…" without a way to read it. At 400 % zoom (320 CSS px wide) the page reflows into one column without horizontal scrolling; only tables, charts and maps scroll inside their own area. Pinch-zoom is never switched off. Fixed headers, footers and banners shrink or scroll away when zoomed, so they never take more than about a quarter of the height. Messages, labels and results stay next to what they belong to, so a magnified view shows them together. Text contrast at least 4.5 : 1 (large text 3 : 1), borders of controls and focus at least 3 : 1, in light and dark mode. The system's dark mode, increased contrast and reduced motion are followed by default, and each person can override them in the app (remembered per person) | `user-scalable=no`; font sizes in fixed pixels; text cut off in buttons at 200 %; a sticky header and cookie banner covering half the zoomed screen; an error shown only at the top of the page while the field is far below; dark mode with grey on black |

## At your own pace (applies everywhere)

Design for the person who taps carefully, reads every word, writes her steps on a slip of paper and
is afraid of breaking something or being cheated: older people, newcomers, anyone tired or
distracted (`references/own-pace.md`). No separate "senior mode": the safe behaviour is the default
for everyone, and whoever wants it denser or faster switches that on for themselves. Time belongs
to the person and the product's messages can be told from a scam (`time.ownPace`,
`message.genuine`, `ui-ux-passive`); long tasks come in named steps that can wait (`flow.steps`,
`ui-ux-form`); a trusted helper gets their own access instead of the password
(`help.trustedPerson`, `ui-ux-active`); and on every screen:

| Key | Rule | Trap |
|---|---|---|
| `touch.target` | **Large enough to hit, far enough from harm.** Everything that can be tapped or clicked is at least 44 × 44 CSS px (the control or its padded hit area), never below 24 × 24 (WCAG 2.5.8); the main action of a screen is at least 48 px high and full width on a phone. The whole row, card or label is the target, not only the small icon or the checkbox in it. Actions that delete, send or pay keep their distance from everyday actions (at least 16 px or another element between them), and nothing new appears under the finger where a button just was. One tap or click is enough: no action needs a double tap, a long press, a drag or a hover menu that must be held open; dragging always has buttons as a second way ("Move up", "Move down"). Each person can switch on "Larger controls" in the personal settings (targets of about 14 mm measured on the device, more space, remembered per person); it is on from the start where mainly older people use the product | Icon buttons of 16 px side by side; a 12 px "×" in the corner; "Delete" right next to "Edit"; text links stacked without space; a cascading menu that closes when the pointer slips; sorting only by drag; double click to open |
| `control.visible` | **Every action has a visible control with a word on it.** Whatever a swipe, long press, double tap, drag, pinch, hover, right click or keyboard shortcut can do, a visible button or menu entry can do too, findable without trying things out; the gesture stays as the faster way for those who know it. Icons carry a text label by default; each person can switch to "Icons only" in the personal settings. Main navigation is visible where there is room; where it must collapse, the button carries the word "Menu". Links look like links and buttons like buttons. Content that continues below says so (a cut-off item, "Show more"), and "Back" and the way to the start page are always visible in the same place | Swipe as the only way to delete; actions that appear only on hover; a bar of unlabelled icons; a hamburger icon without a word; "Rename" only in a long-press menu; pull-to-refresh as the only refresh; flat text that is secretly a button |
| `change.familiar` | **After an update, things are where they were and are called what they were called.** Main actions and navigation entries keep their name, place and order across releases; a change needs a reason from evidence, not taste. What has to move leaves a signpost at the old place for a stated time ("Invoices are now under Documents" with "Take me there"), shown where people look for it. New features are announced once, in a hint that can be dismissed (`notice.close`), never as a tour that stands between the person and their task. An update never resets personal settings, never switches a choice the person made and never signs them out without need. After a large redesign each person can keep the previous layout for a stated time and switch back and forth. Help pages and step-by-step instructions change in the same release | "Send" renamed to "Share"; the menu in a new order; a five-screen "What's new" before the task; settings back to factory defaults after the update; a redesign without a way back; help with screenshots of the old version |

## Responsive (applies everywhere)

Desktop first for office software: 1280 px full, 1024 px good, 375 px read and main action; usable
at 200 % text size and 400 % zoom (`view.zoom`); never scroll horizontally. Translations can be about 30 % longer. Every sub-skill
says what drops away on narrow screens.

## Language (applies everywhere)

Sentence case, no full stop at the end of labels, buttons and titles. Buttons are verb + noun
("Save changes"), never "OK". Use the terms of the users' daily work, not the system's internals
(H2). Say it once: what the heading already says is not repeated below it (H8).

## Feedback that helps (applies everywhere)

Nobody is left stranded. Every hint, warning, error, block and empty state says what happened in
the users' words, whether it was them or the system, what they can do now and what is kept. Every
one offers at least one action that moves the person forward, and a way to reach a person where
the task matters. The tone is calm and kind, describes the situation and never the person, and
states high standards with confidence that they can be met. Help grows with the difficulty:
prevent, explain in place, guide on the first problem, more help on repetition, then a person.
Pattern, examples and the Stanford and Harvard research it rests on:
`references/helpful-feedback.md`.

## Help (applies everywhere)

Every flow has help made of concrete steps, reachable from the page where the flow starts, and
searchable (H10). Help in context comes first: format next to the field, a "How it works" link at a
blocked action, more help after the same error repeats. Frequent users get shortcuts and remembered
settings, and hints they dismissed stay dismissed (H7). A help page is not an excuse for a screen
that cannot be understood without it.

## Acceptance criteria

Numbered, observable; each becomes a test step:

- "Given [situation], when [action], then [visible result]."
- "With the keyboard alone, one can [task] without [obstacle]."
- "A screen reader announces [name/state/message]."
- "If [operation] fails, [data] is kept and [way out] is offered."
- "When [problem] occurs a second time, [example or help link] is shown at [place]."
- "At [width/zoom], [content] stays readable and usable."
- "With sound off / without colour / with a screen reader, [signal or content] is still [shown/announced]."
- "With single taps on visible, labelled controls alone, one can [task] without a swipe, long press, drag or hover."
- "After [pause / expiry / update], [input, place or setting] is still there and [way on] is offered."
