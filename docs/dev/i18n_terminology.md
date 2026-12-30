# UI terminology (de / en)

The terms the interface uses (review F14, #496; owner decisions in #496). Use them in new German UI texts, the in-app help and `docs/de/`.

## German

| Concept | Use | Avoid |
|---|---|---|
| An exam | Prüfung (Prüfungsseite, Prüfungsdaten) | Klausur, Schulaufgabe. Exception: gradebook exam types (Klausur vs Test vs Stegreifaufgabe) are real distinctions |
| Role / person | Lehrkraft | Lehrer |
| Student | Schüler:in, plural Schüler:innen (rules below) | Schüler (generic), Schülerinnen und Schüler, Schüler/-in, SuS |
| Account | Konto | Account |
| Users | Benutzer | Nutzer |
| A person's Artemis identity | Artemis-Konto | Artemis-Nutzer |
| Sign in | anmelden / abmelden | Login |
| Something to start from (exam, sheet, MC answer sheet) | Vorlage | Muster. Keep Musterlösung (model solution) and the placeholder name Max Mustermann |
| The criterion-sheet feature (`rubrics.*`, `criterion_sheet`) | Bewertungsraster, plural Bewertungsraster (das Raster) | Bewertungsbogen, Bogen, Kriterienbogen, Kriterien as the name of the whole sheet. The Kriterien inside a Bewertungsraster stay Kriterien |
| Delete for good or move to the trash | löschen | entfernen |
| Take out of a list, exam, course or group without deleting it | entfernen | löschen |
| Make available to colleagues or students | teilen (geteilt, Teilen) | Freigabe, freigeben. Freigabe stays for an admin approving a registration and for enabling a feature on an account |
| Address, for everyone (teachers, admins, students), in the app, its e-mails and the guide | du, dein (lower case) | Sie. Exceptions: the legal texts (`legal.*`) and the pitches and posters |

### Schüler:in

- Plural in every case: Schüler:innen (die Schüler:innen, den Schüler:innen, die Namen der Schüler:innen). Prefer the plural where a sentence works either way.
- Singular: Schüler:in. Articles and pronouns use the colon too: short forms where they read naturally (ein:e, eine:n, kein:e, jede:r), otherwise both forms, masculine first like the noun (der:die, den:die, dem:der, einem:einer, jedem:jeder). Rephrase rather than write a genitive singular (des:der Schüler:in) or a gendered pronoun (seine:ihre); "die Person" or the plural usually works.
- Compounds keep the plain stem: Schülerdaten, Schülerliste, Schüler-ID, Schülerbogen.
- Out of scope: code identifiers, stored data, and output printed on exams or exported PDFs that follows a school form (e.g. the "Schüler/-in:" header of a graded PDF).

### Style

- Singular and plural: `{count|Abgabe|Abgaben}` gives the first form for exactly 1. Verbs and pronouns take the same form (`{count|wurde|wurden}`). A list without a count is phrased as a plural ("Fehlende Seiten: {pages}").
- No em dash as sentence glue: full stop, colon, comma or brackets. `—` alone means "no value". Page titles read "Titel · Examance".
- "und" instead of "&", no emoji, no advertising words ("sicher", "zu 100 %", "global") in labels.
- Privacy statements are checked against `docs/data_flow_and_security.md` before they are reworded.
- `tests/uiTexts.test.ts` checks these rules over both catalogs.

## English

| Concept | Use | Avoid |
|---|---|---|
| Student | student | pupil |
| Sign in | sign in | log in |
| Printed exam paper (Angabe) | task sheet | exercise sheet |
| One exercise of an exam | exercise | task (a to-do in `home.tasks` is a task) |
| Product names | Examance, Examtimer | Exam timer |
