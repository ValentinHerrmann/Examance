---
editLink: false
---

# Aufgabenbibliothek

Aufgaben liegen in Ihrer Bibliothek, nicht in einer Prüfung. Sie schreiben jede Aufgabe einmal, verschlagworten sie und verwenden sie in beliebig vielen Prüfungen. Weil jede Prüfung sich merkt, welche Version einer Aufgabe sie verwendet hat, können Sie eine Aufgabe weiter verbessern, ohne die Auswertung vergangener Prüfungen anzutasten.

![Aufgabenbibliothek](../../screenshots/pitch/02-library.jpg)

## Aufgaben finden und ordnen {#library}

Jede Aufgabe ist mit **Jahrgang**, **Fach** und **Thema** verschlagwortet. Die Filter oben grenzen die Bibliothek ein:

- Auf schmaleren Bildschirmen (zum Beispiel einem iPad) ist die Filterspalte zu einer Leiste mit einem Symbol je Filter eingeklappt; ein Punkt am Symbol zeigt einen gesetzten Filter. Ein Tipp auf ein Symbol klappt die Spalte nur kurz auf: Sobald Sie einen Filter gewählt haben (Auswahl getroffen, Suche mit Enter bestätigt), klappt sie nach einer Sekunde wieder ein, nie während Sie tippen. Escape oder ein Tipp daneben klappt sie ohne Änderung ein. Die Schaltfläche unten in der Leiste klappt die Spalte dauerhaft auf oder ein.
- Die Zahlen an den Themen zählen nur, was zu den übrigen Filtern passt; Themen ohne Treffer werden ausgeblendet.
- **Sortieren nach** ordnet die Liste nach Name, letzter Änderung, Punkten, Jahrgang oder Fach. Ihr Browser merkt sich die Wahl.
- Klappen Sie einen Eintrag auf, sehen Sie je Variante, in welchen Prüfungen die Aufgabe verwendet wird. Ein Klick auf eine Prüfung zeigt eine kurze Übersicht, von der aus Sie sie in einem neuen Tab öffnen können.
- **Vorschau** zeigt das zuletzt kompilierte PDF. Gibt es noch keines, fragt Examance, ob es jetzt kompiliert werden soll.

Aufgabennamen sind fast überall in der App anklickbar (im Schritt **Aufgaben**, beim Korrigieren, in der Auswertung) und öffnen die Aufgabe direkt im Editor.

### Favoriten und Archiv {#favorites}

Die Bibliothek ist gegliedert in **Favoriten** (mit dem **Stern** markierte Gruppen; sie bleiben zusätzlich unter **Alle**), **Alle** und **Archiv** (Gruppen, die Sie über **Archivieren** unten in einer aufgeklappten Gruppe archiviert haben). Das Archiv ist zunächst eingeklappt, und Ihr Browser merkt sich, welche Abschnitte offen sind. Archivieren entfernt nichts aus Prüfungen und löscht nichts; **Aus dem Archiv holen** holt eine Gruppe zurück. Eine duplizierte oder übernommene Gruppe beginnt ohne Stern und außerhalb des Archivs.

### Mehrere Gruppen auf einmal {#bulk}

Jede Aufgabengruppe der eigenen Bibliothek hat ein Kästchen; das Kästchen in der Leiste über der Liste wählt alle Gruppen aus, die die Filter zeigen (ändern Sie einen Filter, fallen ausgeblendete Gruppen aus der Auswahl). Für die ausgewählten Gruppen können Sie:

- Thema, Jahrgangsstufe und Fach aller Gruppen **bearbeiten**; die Namen bleiben je Gruppe. Wie bei Prüfungen zeigt ein Feld den gemeinsamen Wert oder „Verschiedene Werte“, übernommen werden nur geänderte Felder, und der Dialog listet vor dem Übernehmen jede Änderung je Gruppe auf. Die Änderung gilt für alle Varianten und Versionen einer Gruppe.
- Sie alle als **Favorit** markieren oder **archivieren** (und beides wieder aufheben).
- Sie als eine ZIP-Datei **exportieren**.
- Sie **teilen** oder **nicht mehr teilen** (ausgegraut mit dem Grund, wenn das Teilen für Ihr Konto nicht freigeschaltet ist). Von anderen übernommene Gruppen werden nie als eigene geteilt.
- Sie samt allen Varianten und Versionen als einen Papierkorb-Eintrag **löschen**. Gruppen, die eine Prüfung verwendet, werden aufgeführt und behalten; entfernen Sie sie zuerst aus diesen Prüfungen.

## Ohne LaTeX-Kenntnisse starten {#without-latex}

Examance setzt Aufgaben mit LaTeX, aber Sie müssen LaTeX nicht lernen, um damit zu arbeiten:

- **Die Vorlage macht das Layout.** Kopf, QR-Feld, Punktekästchen, Aufgabentitel und das Lösungsblatt erzeugt die Prüfungsvorlage. Sie schreiben nur den Text der Aufgabe und ihre Lösung.
- **Bausteine per Klick.** [LaTeX-Bausteine einfügen](#snippets) setzt Lösungsfelder, Punkte, Formeln, Tabellen und Fachzeichnungen (etwa Baumdiagramm, Schaltplan oder Strukturformel) mit Platzhaltern ein, die Sie nur noch ausfüllen.
- **Auf der Seite tippen.** Mit LaTeX im Browser (voreingestellt) klicken Sie in die Vorschau und tippen dort; die Seite folgt nach etwa einer halben Sekunde. Siehe [Der Editor](#editor).
- **Multiple Choice ohne Code.** Ankreuzaufgaben schreiben Sie in einem Formular: Optionen, richtige Antworten, Punktabzug. Siehe [Multiple Choice](#multiple-choice).
- **Mit fertigen Aufgaben beginnen.** Übernehmen Sie Aufgaben aus der Fachschaft ([Teilen](./sharing)), duplizieren Sie eine Aufgabe aus den [Beispieldaten](./index#example-data), oder lassen Sie [Ihren KI-Agenten](./agents) oder einen [KI-Chat](#ai-prompts) einen Entwurf schreiben.
- **Fehler werden erklärt.** Lässt sich eine Aufgabe nicht setzen, nennt Examance die Zeile und die wahrscheinliche Ursache, siehe [Wenn das Kompilieren fehlschlägt](#compile-errors).

Wer LaTeX kennt, schreibt wie gewohnt: Aufgabe und Lösung stehen in einer Quelle, jedes `\BE` ist ein Punkt ([Punktzahl](#score)), und die Bibliothek lässt sich jederzeit [als lesbares LaTeX exportieren](#export).

![Bausteine per Klick im Aufgaben-Editor](../../screenshots/story/latex-editor.jpg)

## Der Editor {#editor}

Jede Aufgabe ist ein LaTeX-Fragment mit einer PDF-Live-Vorschau neben dem Quelltext. Name, Thema, Jahrgang und Fach stehen oben im Kopf des Editors. Der Name wird genau so als Aufgabentitel gedruckt, wie Sie ihn eingeben; mit **LaTeX im Titel verwenden** wirken LaTeX-Befehle darin (dann müssen Sonderzeichen wie `_ & # %` maskiert werden). Eine Prüfung kann das für alle ihre Titel einschalten ([Prüfungen](./exams)).

- **Strg + F** öffnet die Suche, **Strg + H** Suchen und Ersetzen (auf dem Mac **⌘**).
- **Live-Vorschau PDF** kompiliert die Aufgabe und zeigt Angabe und Lösung. Das erste Ergebnis klappt die Vorschau auf; haben Sie sie danach zugeklappt, bleibt sie beim Neukompilieren während des Tippens zu, bis Sie sie öffnen oder wieder auf **Live-Vorschau PDF** tippen. Mit der lokalen Engine setzt ein Kompilieren nach einer Änderung nur den Teil nach Ihrer Änderung neu, die Vorschau ist daher meist nach etwa einer Sekunde aktuell. Nach dem ersten Kompilieren kompiliert die lokale Engine auch von selbst neu, während Sie tippen, sodass die Seite Ihrem Tippen folgt; bei einem Fehler bleibt das letzte gelungene PDF stehen.
- **In der Vorschau bearbeiten**: Mit LaTeX im Browser funktioniert die Vorschau wie ein zweiter Editor. Ihr Cursor erscheint als blinkende Linie auf den Seiten. Ein Klick setzt ihn dorthin (neben einer Zeile an ihren Anfang oder ihr Ende), ein Doppelklick markiert ein Wort, ein Dreifachklick die Zeile, Ziehen markiert. Um stattdessen die Seiten zu verschieben, halten Sie beim Ziehen die Leertaste gedrückt oder ziehen mit der mittleren Maustaste; Mausrad und Trackpad scrollen wie gewohnt. Nach einem Klick auf die Seite leuchtet der Cursor im Quelltext kurz auf, damit Sie ihn dort sofort finden; nach einem Klick in den Quelltext pulsiert umgekehrt der Cursor auf der Seite. Was Sie tippen, landet an dieser Stelle im LaTeX, und die Seite folgt nach etwa einer halben Sekunde. Klicks treffen das angeklickte Zeichen auch, wenn Sie gerade erst getippt haben und die Seite noch den alten Stand zeigt; in Formeln und Zeichnungen landet der Cursor beim angeklickten Wort. Solange die Lösung zugeklappt ist, wird nur die Angabe kompiliert; beim Aufklappen wird die Lösung aktualisiert. Text, den die Vorlage erzeugt (Kopf, Punktekästchen, Aufgabentitel, der Rahmen von Multiple-Choice-Aufgaben), zeigt stattdessen einen kurzen Hinweis, denn er gehört nicht zu Ihrer Aufgabe. Auf dem Tablet setzt kurzes Tippen den Cursor und öffnet die Tastatur, langes Drücken markiert das Wort; Wischen und Zoomen mit zwei Fingern scrollen und zoomen weiter. Kompiliert der Server, setzt ein Klick stattdessen den Cursor im Quelltext, und Sie tippen dort.
- **Gezeichnete Seiten oder exaktes PDF**: Mit LaTeX im Browser bietet die Vorschau oben **Gezeichnete Seiten** (schnell: die Seiten werden direkt aus dem Satz gezeichnet und erscheinen beim Tippen) und **Exaktes PDF**. Die Wahl wird für Ihr Konto gemerkt, gezeichnete Seiten sind voreingestellt, und derselbe Schalter steht unter **Einstellungen → LaTeX und Druck** bei der LaTeX-Kompilierung (ausgegraut, solange der Server kompiliert). Eine Seite, die sich nicht zeichnen lässt, zeigt die passende Seite des exakten PDFs. Download und Druck nutzen immer das exakte PDF.
- **Speichern**: Eine vorhandene Aufgabe speichert sich zwei Sekunden nach Ihrer letzten Änderung selbst; neben dem **×** oben rechts zeigt ein Symbol den Stand (Kreisel: wird gespeichert, Häkchen: gespeichert, Warnzeichen: fehlgeschlagen; Antippen oder Zeigen nennt den Stand). Bilder und Dateien werden mit der Aufgabe gespeichert. Das **×** speichert vor dem Schließen, was noch offen ist. Lässt sich eine Änderung nicht speichern (etwa ohne Namen oder bei einer Ankreuzaufgabe ohne richtige Antwort), fragt Examance vor dem Schließen, ob sie verworfen werden soll. Eine neue Aufgabe und eine neue Version legen Sie weiterhin mit dem Knopf **Speichern** an.

![Aufgaben-Editor mit Live-Vorschau](../../screenshots/pitch/03-exercise-editor.jpg)

### Bausteine und Fächerpaletten {#snippets}

**LaTeX-Bausteine einfügen** über dem Quelltext bietet fertige Bausteine:

- **Allgemein**: Lösungen, Bewertungseinheiten, Formatierung, Seitenumbrüche.
- **Fächer-Tabs** für Mathematik, Informatik, Physik, Chemie, Biologie sowie Sprachen und Gesellschaft: zum Beispiel Baumdiagramme, Klassendiagramme, Schaltpläne, Strukturformeln oder Kreuzungsschemata.

Ein Klick setzt den Baustein an der Cursorstelle ein; Werte und Beschriftungen überschreiben Sie in den Platzhaltern. So sieht je ein Baustein aus Mathematik, Informatik, Physik, Chemie, Biologie und Sprachen und Gesellschaft gesetzt aus:

![Je Fach ein Baustein: der Knopf und die gesetzte Zeichnung](../../screenshots/guide/snippets.jpg)

Die Prüfungsvorlage lädt die Pakete, die diese Bausteine brauchen (etwa `chemfig`, `mhchem` und `circuitikz`), bereits selbst; Sie müssen nichts hinzufügen.

## Punktzahl {#score}

Die Punktzahl einer Aufgabe wird aus den **Bewertungseinheiten** im Quelltext gezählt:

| Befehl | Zählt |
|---|---|
| `\BE` | 1 Punkt |
| `\hBE` | ½ Punkt |
| `\qBE` | ¼ Punkt |
| eine richtige Option einer Multiple-Choice-Frage | 1 Punkt |

![Der Dialog „Punkte und Aufbau“](../../screenshots/guide/exercise-score.jpg)

Setzen Sie eine Bewertungseinheit an die Stelle, an der die Lösung den Punkt verdient: Der Erwartungshorizont zeigt sie als Haken, sodass beim Korrigieren genau zu sehen ist, wo die Punkte liegen.

Die Schaltfläche **Punkte und Aufbau** über dem Quelltext zeigt die aktuelle Punktzahl. Sie öffnet einen Dialog, der erklärt, wie die Punktzahl zustande kommt, und mit dem Sie sie auf einen festen Wert **vorgeben** können, statt zu zählen. Leeren Sie das Feld, um wieder zu zählen.

### Teilaufgaben {#parts}

**Teilaufgabe hinzufügen** gliedert eine Aufgabe in a), b), c). Jede Teilaufgabe erhält auf dem Bogen eine eigene Unterüberschrift und ein eigenes Punktekästchen. Die Teilaufgaben ergeben zusammen die Punktzahl der Aufgabe; auch die Punktzahl einer einzelnen Teilaufgabe lässt sich fest vorgeben (ein leeres Feld zählt die Bewertungseinheiten dieser Teilaufgabe). Beim Korrigieren vergeben Sie die Punkte je Aufgabe oder [je Teilaufgabe](./grading#parts).

### Anforderungsbereiche und Kompetenzen {#requirement-levels}

Sie können einen Anforderungsbereich (AFB) und Kompetenzen für die ganze Aufgabe oder je Teilaufgabe hinterlegen:

- **AFB I**: Reproduktion
- **AFB II**: Reorganisation und Transfer
- **AFB III**: Reflexion und Problemlösen

Sie stehen im Quelltext (als `\AFB{…}` und `\Kompetenz{…}`), erscheinen nur im Erwartungshorizont und reisen mit der Aufgabe in Varianten, Kopien und Archive.

### Seitenumbrüche {#page-breaks}

Examance hält Zusammengehöriges automatisch zusammen:

- Überschrift, Einleitung und Bilder einer Aufgabe bleiben mit der Teilaufgabe a) auf einer Seite;
- eine Teilaufgabe wird nicht getrennt, solange sie auf eine Seite passt;
- ein Bild bleibt beim Text danach.

Umbrochen wird zwischen den Teilaufgaben. Wo das nicht passt, erzwingt `\Seitenumbruch` (in der Palette **Allgemein**) an dieser Stelle eine neue Seite. Seitenumbrüche *zwischen Aufgaben* legen Sie im Schritt **Aufgaben** der Prüfung fest, siehe [Prüfung erstellen](./exams#page-breaks).

## Varianten und Versionen {#variants}

- **Varianten** sind gleichwertige Fassungen derselben Aufgabe, zum Beispiel für die Gruppen A und B. Sie teilen sich Korrektur und Statistik, sodass Sie sie später vergleichen können ([Variantenfairness](./results#variant-fairness)); sie erschweren aber das Abschreiben.
- **Versionen** halten die Korrekturgeschichte fest. Beim Speichern einer überarbeiteten Aufgabe entsteht eine neue Version; Prüfungen, die die alte Version verwendet haben, behalten sie, sodass ihre Auswertung gültig bleibt.
- **Duplizieren** legt eine eigene, nicht geteilte Kopie der ganzen Gruppe an: die aktuelle Version jeder Variante samt Dateien. So starten Sie eine ähnliche Aufgabe, ohne das Original zu verändern.

## Multiple Choice {#multiple-choice}

Eine Aufgabe kann **Freitext**, **Single Choice** oder **Multiple Choice** sein. Ankreuzaufgaben speichern ihre Optionen, die richtigen Antworten und einen optionalen **Punktabzug** je falsch angekreuzter Option (0 bedeutet keine Minuspunkte). Der Punktabzug gilt nur für Multiple Choice: Jedes falsche Kreuz kostet ihn, aber jede Frage bekommt mindestens 0 Punkte, nie weniger, egal wie viele falsche Kreuze sie hat. Eine Multiple-Choice-Frage bringt **1 Punkt je richtig angekreuzter Option**; eine fest vorgegebene Punktzahl der Frage (**Punkte und Aufbau**) rechnet das nicht um, sie begrenzt nur die Summe. Eine falsche Single-Choice-Antwort ergibt 0 Punkte.

- Bis zu 26 Optionen pro Frage. Optionen sind LaTeX wie die Frage: `$x^2$` druckt eine Formel, `\&` oder `\_` das Zeichen (ein einfaches `%` wird als Prozentzeichen gedruckt).
- **Spalten der Antwortoptionen** legt fest, in wie vielen Spalten (1–10) die Optionen gedruckt werden.
- **LaTeX-Code** öffnet den erzeugten LaTeX-Code zum Bearbeiten, wenn der strukturierte Editor nicht ausreicht. Die Optionen und der Lösungsschlüssel werden immer aus diesem LaTeX gelesen.

Angekreuzte Kästchen werden beim Einlesen der Scans automatisch erkannt, siehe [MC-Prüfung](./scanning#mc-verification).

Mehrere Ankreuzaufgaben lassen sich im Schritt **Aufgaben** zu einer **MC-Gruppe** zusammenfassen. Das ist reine Layout-Information für den Ausdruck, siehe [MC-Gruppen](./exams#mc-groups).

![Multiple-Choice-Editor](../../screenshots/pitch/03b-mc-editor.jpg)

## Bilder und Dateien {#files}

Hängen Sie die Dateien an, die Ihr Quelltext einbindet, zum Beispiel Abbildungen für `\includegraphics`. PNG, JPEG und PDF funktionieren; **SVG wird nicht unterstützt**, wandeln Sie es vorher in PDF um.

Eine fehlende Grafik bricht den Lauf nicht ab: Das PDF wird trotzdem erzeugt, und die fehlende Datei wird gemeldet. Prüfen Sie die Vorschau, bevor Sie drucken.

## LaTeX-Pakete {#packages}

Pakete stammen aus drei Quellen, und Examance lädt jedes Paket nur einmal:

1. **Die Vorlage** lädt bereits einen breiten Satz, darunter TikZ-Bibliotheken wie `arrows.meta`, `automata` und `positioning`. **Einstellungen → LaTeX und Druck → LaTeX-Pakete** listet sie auf. Fachpakete (Chemie, Schaltkreise, UML-Klassendiagramme, Struktogramme, Quelltext, SVG-Bilder) werden nur geladen, wenn eine Aufgabe ihre Befehle verwendet; das hält das Kompilieren schnell. Schalten Sie in den Einstellungen **Alle Fachpakete immer laden** ein, wenn Sie sie überall brauchen.
2. **Ihr Konto**: Im selben Abschnitt der Einstellungen fügen Sie Pakete und TikZ-Bibliotheken für alle Prüfungen hinzu und geben Vorlagenpaketen Optionen mit (zum Beispiel `dvipsnames` für `xcolor`).
3. **Eine einzelne Aufgabe**: **Pakete dieser Aufgabe** im Editor speichert eine `\usepackage`-Zeile am Anfang des Quelltexts, sodass das Paket mit der Aufgabe reist. Solche Zeilen dürfen Sie auch von Hand schreiben.

Pakete stellen Sie nicht pro Prüfung ein: Eine Prüfung nutzt die Pakete Ihres Kontos und ihrer Aufgaben.

Optionen werden zusammengeführt, sodass keine Optionskonflikte entstehen. Setzen zwei Aufgaben dieselbe Option unterschiedlich, zeigt **Ergebnis** den Konflikt und welcher Wert gilt.

Nicht unterstützt sind:

- `inputenc` und `fontenc` (sie funktionieren nur mit pdfLaTeX; Examance verwendet XeLaTeX),
- `paralist` (verträgt sich nicht mit `enumitem`; `enumerate` wird ebenfalls durch `enumitem` ersetzt),
- Optionen für `geometry`, `hyperref` und `eso-pic`, auf die sich Seitenlayout und Antwortbogen-Erkennung stützen.

Eigene Pakete können Sie als `.sty`-Datei hochladen und an die Aufgabe anhängen.

## Wenn das Kompilieren fehlschlägt {#compile-errors}

Lässt sich das PDF nicht erzeugen, nennt die Fehlermeldung wo möglich die **Aufgabe** und ihre **Zeile** im Aufgaben-Editor. Darunter stehen:

- die **wahrscheinliche Ursache**, wo Examance sie erkennt (ein unbekannter Befehl, ein fehlendes `$`, unausgeglichene Klammern, …);
- **Vollständiges LaTeX-Log**, um das ganze Protokoll zu lesen, zu kopieren oder herunterzuladen;
- **Prompt für KI-Chat erstellen** (siehe unten).

![Ein Kompilierfehler mit wahrscheinlicher Ursache](../../screenshots/guide/exercise-compile-error.jpg)

## Hilfe aus einem KI-Chat {#ai-prompts}

Examance sendet nie selbst etwas an einen KI-Dienst. Es bereitet einen Prompt vor, den Sie in einen KI-Chat Ihrer Wahl kopieren:

- **Nach einem Kompilierfehler** erklärt **Prompt für KI-Chat erstellen** dem Chat, wie Examance das Dokument aufbaut, welche Vorlagenbefehle es gibt und was der Compiler gemeldet hat. Den Code der betroffenen Aufgabe enthält der Prompt nur, wenn Sie das Häkchen dafür setzen. Schülerdaten sind nie enthalten.
- **Beim Schreiben** öffnet **KI-Prompt erstellen** in der Kopfzeile des Code-Editors einen Dialog. Beschreiben Sie, was die KI tun soll (eine Variante mit anderen Zahlen, eine zusätzliche Teilaufgabe, eine neue Aufgabe zu einem Thema, …). Der Prompt enthält die Vorlagenbefehle, die verfügbaren Pakete, die Namen der angehängten Dateien und, solange das Häkchen gesetzt ist, den aktuellen Code der Aufgabe. Fügen Sie den LaTeX-Code aus der Antwort wieder in den Editor ein.

![Prompt für einen KI-Chat vorbereiten](../../screenshots/guide/exercise-ai-prompt.jpg)

## Ein Layoutproblem melden {#layout-reports}

Sieht ein PDF falsch aus oder lässt es sich nicht kompilieren, obwohl der Code in Ordnung scheint, nutzen Sie **LaTeX-Fehler** (mit dem Käfer-Symbol) im Kopf jeder PDF-Vorschau (im Aufgaben-Editor, in den Schritten **Aufgaben** und **Drucken** und in den Vorschau-Dialogen):

1. Beschreiben Sie kurz, was falsch ist und wie es aussehen sollte.
2. Mit Ihrer Einwilligung werden LaTeX-Code, PDFs und Dateien **unverschlüsselt** an die Administration Ihrer Installation gesendet.
3. Ein eigenes, freiwilliges Häkchen (standardmäßig aus) erlaubt es, die Meldung als öffentliches GitHub-Issue zu veröffentlichen. Darin stehen Ihre Beschreibung, so wie Sie sie eingeben, Art und Stelle des Fehlers, Kompilierungsart, App-Version und Datum der Meldung sowie der LaTeX-Code mit allen Aufgaben samt Titeln, Lösungen und Namen eingebundener Dateien. In Prüfungen stehen für den Prüfungskopf (Name, Klasse, Datum, Fach, Testart, Nummer, Infotext) und für Überschrift und Hinweis des Schreibplatzes Platzhalter. Ihr Name und Ihre E-Mail-Adresse werden nicht hinzugefügt.

Ist das Problem gelöst, erhalten Sie eine E-Mail, gegebenenfalls mit einer Notiz.

## Export und Import (ZIP) {#export}

- **Exportieren (ZIP)** an einer Aufgabengruppe lädt ihre aktuellen Aufgaben als lesbares LaTeX herunter: je Aufgabe ein Ordner mit `exercise.tex` und ihren Dateien, ein Dokument mit allen Aufgaben der Gruppe und eine `manifest.json` mit den Metadaten. Optional kommen die mitgelieferten LaTeX-Dateien (`.sty`) und die kompilierten PDFs (Angabe und Lösung) dazu; das Kompilieren vieler Aufgaben kann einige Minuten dauern.
- **Bibliothek exportieren** lädt alle Ihre eigenen Aufgabengruppen samt Dateien und den mitgelieferten LaTeX-Dateien als eine ZIP herunter, ohne PDFs. Den Ordner können Sie bei Overleaf hochladen oder lokal mit XeLaTeX kompilieren (siehe die enthaltene `README.txt`).

Beide ZIPs lassen sich mit **Importieren** (Arbeitsbereich-Menü, Prüfungsliste oder Aufgabenbibliothek) wieder einlesen, auch in einer anderen Examance-Installation. Aufgaben, Varianten und Dateien werden angelegt; bereits vorhandene, unveränderte Aufgaben werden übersprungen, und die Varianten einer Gruppe bleiben zusammen.

Um auch Prüfungen und Ergebnisse zu sichern, nutzen Sie stattdessen eine [Arbeitsbereich-Sicherung](./backup).

## Mit Kolleginnen und Kollegen teilen {#sharing}

Wenn Ihre Installation es erlaubt, können Sie Aufgaben mit allen Konten der Installation teilen, Aufgaben anderer übernehmen und Verbesserungen zurückvorschlagen. Siehe [Aufgaben teilen](./sharing).
