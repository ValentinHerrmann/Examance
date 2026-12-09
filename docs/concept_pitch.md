# Decks and posters: sources

How the info material is made and maintained. Readers find the PDFs on the [Info material](user/material.md) page.

Two sets of material in German, each a deck (16:9) and a poster (A3 portrait), written as [Marp](https://marp.app) Markdown: sources in [`pitches/`](pitches/) and [`posters/`](posters/). All share the theme in [`pitches/examance-theme.css`](pitches/examance-theme.css), which reuses the app's dark-theme colour tokens, navbar, chips and step markers so the material reads as part of the product. Screenshots are taken in the app's dark theme to match. A third, promotional set has posters only, on a light theme of its own. Keep it at these three sets; adapt them instead of adding audience variants.

| Set | Deck | Poster | Audience and focus |
|---|---|---|---|
| UI | [PDF](pitches/examance-ui.pdf) · [source](pitches/examance-ui.md) | [PDF](posters/examance-ui.pdf) · [source](posters/examance-ui.md) (2 pages) | Everyone; the main selling material. One invented teacher's school year as a story in five chapters (write, grade anonymously, give back, the whole year, trust): each chapter opens with a pain point, then real screens with the benefit; privacy in one diagram and one card |
| Promotion | – | A2, one page each, three variants until the owner picks one or keeps them as a set: [Sonntag](posters/examance-story-sonntag.md) (before/after), [Schuljahr](posters/examance-story-schuljahr.md) (timeline), [Stimmen](posters/examance-story-stimmen.md) (quotes); PDFs beside them | Staff rooms and notice boards. Few words, big headline, real screens in device frames, the invented persona labelled as such in the footer, a QR code to examance.de and the beta note |
| Information | [PDF](pitches/examance-info.pdf) · [source](pitches/examance-info.md) | [PDF](posters/examance-info.pdf) · [source](posters/examance-info.md) (2 pages) | People who evaluate critically: computer science teachers, school leadership, data protection officer, IT. Workflow, architecture, what the server can read, key hierarchy, sign-in, storage modes, admin role, operating models, known limits, open decisions, pilot |

## Rules for these materials

- The UI set sells, the information set informs: the UI set tells a story and shows only what makes Examance special; the information set states what the product does, what it does not do and what is still open. In both, every claim must match the code and [`data_flow_and_security.md`](data_flow_and_security.md) / [`legal_audit_dsgvo.md`](legal_audit_dsgvo.md), with no unmeasured numbers ("half the time"); update the decks and diagrams when those change.
- Screenshots are real captures of the current UI with demo data only ([inventory](screenshots/pitch/README.md)), produced by the reproducible [demo instance](demo-instance/README.md), cut so app text prints near its real size. No real pupil data. The only reenactments are the agent chats, labelled as such in the footer, beside a real screenshot of what the connector made.
- Say "KI-Agent" as the app does, never "die KI": Examance contains no AI and never talks to an AI provider; the teacher's own agent (Claude Code, Claude Desktop, LM Studio, …) works through the Examance connector on their computer. Name the conditions for student data in full (admin switch, results on the server, local or self-hosted AI). Show agents for writing content; grading by AI stays a footnote.
- Teachers mostly care about creating exams: lead with the library, editor and exam builder.
- Speak to both LaTeX audiences. For teachers without LaTeX: the template does the layout, snippets and the MC form by click, typing on the preview page, ready-made exercises and explained compile errors. For LaTeX users: a library instead of .tex files (variants, versions), one source for task and solution with counted `\BE`, and a readable LaTeX export (no lock-in). Don't lead with the engine itself. Show the subject building blocks in action: one snippet per subject as chip → typeset drawing (`.snips` in the theme; images `screenshots/story/snippet-*`).
- Participation: one tap at the seat or name, saved at once with Undo; a complete log (entry time fixed, edits keep the old version, later deletes stay struck through, CSV per student or course); the teacher sets symbols, values and the calculation (mean or points with own thresholds). Showcase notes use only +, o and − (`seed-grades.mjs`). No price and no uniqueness claim: free seat-plan participation apps exist.
- A poster never has more than two pages; check the page count (`pdfinfo`) after every render.
- The legal documents are working templates; the decks say so and must keep saying so.

## Generated sources

- The UI deck and poster are written by hand. Their images come from `docs/screenshots/story/` (`demo-instance/capture-story.mjs`, then `python assets.py story`, which crops each capture to its slot). Poster rows are justified: each figure's `flex-grow` is its image's aspect ratio, so recompute it when an image changes. Captions are one line of what is shown plus the benefit in green.
- `pitches/diagrams/make-diagrams.py` writes the SVG diagrams of the information set (pipeline, pseudonymisation, key hierarchy, sign-in, what the server sees, storage modes, roles, deployment). They use the poster's print palette, so they work in both deck and poster.

## Rendering

Run from the source's directory (input file first, since `--theme-set` takes several values):

```
npx @marp-team/marp-cli <source.md> --pdf --html --allow-local-files \
  --theme-set ../pitches/examance-theme.css --theme-set ../posters/examance-poster.css -o <source.pdf>
```

Layouts depend on the screenshots' aspect ratios: after retaking screenshots, update the poster's `flex-grow` values, re-render all four PDFs and compare every page with the previous PDF (no blank bands, nothing running into the footer) before committing.

The promotional posters use `posters/examance-promo.css` (`examance-promo`, A2 at 1587 × 2245 px, `size: a2`; add it to `--theme-set`): a light palette re-implementing the app's light tokens on warm paper, CSS frames (`.window`, a dark macOS-style window; `.phone`; `.duo`) around the whole-window shots in `screenshots/promo/` (`python assets.py promo`), and icons plus the QR code from `posters/make-promo-assets.mjs` (Font Awesome Free and `qrcode` from `frontend/node_modules`; writes `posters/promo/`). Check one page each with `pdfinfo` and look at the page at 25 % as well, the distance it is read from.

The other posters use the `examance-poster` theme (A3, `size: a3`), which imports the slide theme and overrides the colours with a higher-contrast print palette (dark greys print muddy on office printers).

The app ships the two committed poster PDFs on its public posters page (`/about`, linked from the sign-in page as "Posters: features & privacy"; `frontend/src/lib/about/posters.ts`, issue #119). They are bundled at build time, so re-render and commit the PDF whenever a poster's `.md` changes; the next deployment picks it up.
