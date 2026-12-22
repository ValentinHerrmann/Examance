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
| Teacher UI address (and e-mails to teachers) | Sie | du |
| Student-facing pages (`sharing.*`, `signup.*`, result slips, the printed `Deine Initialen`) | du | Sie |

### Schüler:in

- Plural in every case: Schüler:innen (die Schüler:innen, den Schüler:innen, die Namen der Schüler:innen). Prefer the plural where a sentence works either way.
- Singular: Schüler:in. Articles and pronouns use the colon too: short forms where they read naturally (ein:e, kein:e, jede:r), otherwise both forms, masculine first like the noun (der:die, den:die, dem:der, einen:eine, einem:einer, jedem:jeder). Rephrase rather than write a genitive singular (des:der Schüler:in) or a gendered pronoun (seine:ihre); "die Person" or the plural usually works.
- Compounds keep the plain stem: Schülerdaten, Schülerliste, Schüler-ID, Schülerbogen.
- Out of scope: code identifiers, stored data, and output printed on exams or exported PDFs that follows a school form (e.g. the "Schüler/-in:" header of a graded PDF).

## English

| Concept | Use | Avoid |
|---|---|---|
| Student | student | pupil |
| Sign in | sign in | log in |
| Printed exam paper (Angabe) | task sheet | exercise sheet |
| One exercise of an exam | exercise | task (a to-do in `home.tasks` is a task) |
| Product names | Examance, Examtimer | Exam timer |
