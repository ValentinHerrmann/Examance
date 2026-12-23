---
editLink: false
---

# Bewertungsraster {#criterion-sheets}

Ein Bewertungsraster bewertet ein Referat, ein Projekt oder jede andere Leistung Kriterium für Kriterium, wie die Papierbögen vieler Schulen. Ihre Raster verwalten Sie im Menü unter **Bewertungsraster** und verwenden eines, wann immer Sie im [Notenbuch](gradebook.md) eine Note **Mit Bewertungsraster** anlegen.

## Raster anlegen {#create}

**Neues Bewertungsraster** öffnet den Editor. Er speichert sich beim Tippen selbst. Wurde das Raster inzwischen an anderer Stelle gespeichert (in einem anderen Tab, auf einem anderen Gerät oder vom Agenten), fragt der Editor, welche Fassung bleibt: **Meine Änderungen behalten** speichert Ihre Fassung darüber, **Gespeicherte Fassung übernehmen** zeigt die gespeicherte und verwirft Ihre Änderungen, **Später entscheiden** lässt Ihre Änderungen vorerst ungespeichert; Ihre nächste Änderung fragt erneut.

- **Punkte pro Kriterium**: Jedes Kriterium hat Stufen wie 0–3 BE, jede mit einer optionalen Beschreibung. Ein **Faktor** multipliziert die Stufe; ein negativer Faktor zieht ab (etwa −5 für Unpünktlichkeit). Die Summe ergibt über den Notenschlüssel der Spalte die Note; das Maximum zählt nur positive Faktoren.
  - Die **volle Punktzahl** eines Kriteriums ist seine höchste Stufe mit Beschreibung; ein Kriterium, das nur bis 2 BE beschrieben ist, bringt also höchstens 2 BE. Im Zeilenmenü (⋮) legen Sie sie selbst fest; höhere Stufen sind dann **Bonus**: Sie können sie vergeben und sie zählen, erhöhen aber das Maximum nicht.
- **Note pro Kriterium**: Jedes Kriterium bekommt eine Note mit einer **Gewichtung** (größer als 0); die Gesamtnote ist der gewichtete Durchschnitt, eingetragen als ganze Note (genau x,5 geht zur besseren Note: 2,5 wird 2, 10,5 Punkte werden 11).
- **Abschnitte** fassen Kriterien unter Überschriften zusammen. **Kommentarzeilen** nehmen freien Text je Schüler:in auf und, wenn Sie es einschalten, eine Bewertung, die wie ein Kriterium zählt.
- Alle Texte eines Rasters lassen einfache Formatierung zu: `**fett**`, `*kursiv*`, Zeilenumbrüche, Leerzeilen zwischen Absätzen und Listen, die mit `- ` oder `1. ` beginnen, und Überschriften mit `# ` oder `## `.
- **Gemeinsame und einzelne Bewertung auf dem Raster markieren** (standardmäßig an) setzt bei Kriterien, die nicht auf die übliche Art bewertet werden, einen kleinen Hinweis wie „individuell“ ([Gruppen](#teams)).
- Ein Raster kann **mehrere Noten** ergeben (etwa eine für die schriftliche Ausarbeitung und eine für den Vortrag). Jede Note wird eine eigene Spalte im Notenbuch, und Sie füllen alle auf einer Seite aus.

Spätere Änderungen am Raster ändern keine schon vergebenen Noten: Eine Präsentation behält das Raster so, wie es war, bis Sie die Änderungen in ihrem Reiter **Raster** übernehmen.

**Gedruckte Raster** setzen jede Note auf eine eigene Seite, als eine Tabelle mit den Abschnitten als Zwischenzeilen; die Schrift wird kleiner, bis eine Note möglichst auf eine Seite passt. Die BE-Spalte zeigt, was jedes Kriterium wert ist („/ 3“), ausgefüllte Raster die vergebenen Punkte („2 / 3“) und die Summe gegen das Maximum, damit Schüler:innen sehen, wie ihre Note zustande kommt.

![Editor für Bewertungsraster: Abschnitte, Kriterien mit Stufen und Faktor](../../screenshots/pitch/34-rubric-editor.jpg)

## Referat oder Projekt planen {#plan}

Wählen Sie im Reiter **Noten und Leistungsnachweise** eines Kurses **Neue Note** und unter **Mit Bewertungsraster** **Referat / Präsentation**, **Projektarbeit** oder eine andere Art. Der nächste Schritt zeigt Ihre Raster mit Bewertungsart und Zahl der Kriterien: Wählen Sie eines, oder legen Sie mit **Neues Raster anlegen** eines an (es öffnet sich im Editor und ist nach dem Schließen ausgewählt). Für eine einfache Note je Schüler:in wählen Sie stattdessen **Note direkt eintragen**. **Weiter zum Plan** öffnet die eigene Seite der Präsentation. Ein Klick auf den Spaltentitel oder eine Zelle in der Notentabelle öffnet dieselbe Seite, und die Startseite zeigt die Vorträge von heute und dieser Woche.

Alle Präsentationen und Projekte eines Kurses stehen außerdem im Reiter **Bewertungsraster** des Kurses, mit der Zahl der fertig bewerteten Schüler:innen; **Neu mit Bewertungsraster** legt dort auf dieselbe Weise eine an. Der Reiter funktioniert auch ohne Notenbuch (siehe [Funktionen](./settings#features)); hat der Kurs noch keine Notenskala, wählen Sie sie zuerst dort. In der Bibliothek legt **In Kurs verwenden…** an einem Raster eine Präsentation mit diesem Raster im gewählten Kurs an.

Die Seite hat sechs Reiter: **Raster**, **Plan**, **Bewerten**, **Ergebnisse**, **[Senden](#send)** und **Einstellungen**. **Drucken / Exportieren** oben enthält alles zum Drucken: das Raster der Gruppe oder Person, die Sie gerade bewerten, alle ausgefüllten Raster, ein leeres Raster, den Plan als PDF und die [Artemis-Teamdatei](#artemis).

Im Reiter **Plan** legen Sie alles vor dem ersten Vortrag fest. Jede Gruppe ist eine Karte mit ihrer Nummer in der Reihenfolge, ihrem Namen, Datum, Thema und ihren Mitgliedern; die Karten sind nach Tagen gruppiert und ordnen sich selbst nach Datum, Gruppen ohne Datum zuerst; Bewerten, Ergebnisse und gedruckte Raster gehen nach Datum, ohne Datum zuletzt. Innerhalb eines Tages bleibt Ihre Reihenfolge. Daneben (auf kleinen Bildschirmen darunter) stehen die Schüler:innen, als Sitzplan des Kurses oder als Liste (umschalten mit **Sitzplan** / **Liste**). Wer schon in einer Gruppe ist, erscheint blass mit seiner Gruppennummer.

- **Gruppen bilden** teilt die Klasse in Gruppen à 3 (oder jede andere Größe), nach Liste oder zufällig. **+ Gruppe** fügt eine leere hinzu; neue Gruppen haben noch kein Datum und stehen oben.
- Ziehen Sie eine:n Schüler:in aus dem Sitzplan oder der Liste auf eine Gruppenkarte; das geht mit Maus, Finger und Stift. Auf einem Tablet folgt ein Name sofort dem Finger; zum Blättern wischen Sie neben den Namen. Einen Namen ziehen Sie von einer Karte auf eine andere, eine Karte am Griff auf eine andere Karte, um sie dorthin zu setzen; auf einer Karte eines anderen Tages abgelegt, übernimmt sie dessen Datum. Statt zu ziehen können Sie einen Namen antippen und dann **Hierher** auf der Zielkarte (**Abbrechen** oder erneutes Antippen hebt die Auswahl auf); mit der Tastatur nimmt die Leertaste einen Namen auf, die Pfeiltasten bewegen ihn und die Leertaste legt ihn ab.
- Auf **Neue Gruppe** gezogen, bekommt ein:e Schüler:in eine eigene Gruppe (mit dem eigenen Namen). Ohne angetippten Namen fügt **Neue Gruppe** eine leere Gruppe hinzu.
- × an einem Namen, oder ihn zurück zu den Schüler:innen ziehen, nimmt ihn aus der Gruppe. Wer in keiner Gruppe ist, präsentiert allein und wird allein bewertet; für Einzelreferate mit Datum und Thema geben Sie jeder Person eine eigene Gruppe (**Gruppen bilden** à 1).
- **Beamer-Ansicht** zeigt den Plan groß auf dem ganzen Bildschirm, um Gruppen im Unterricht gemeinsam einzuteilen: Sie ziehen die Namen am Laptop oder an der interaktiven Tafel, die Klasse sieht mit. Sichtbar sind nur Namen, Sitzplätze, Gruppen, Termine und Themen, nie Noten, Mitarbeitszeichen oder Notizen; bearbeiten können Sie dort alles wie im Reiter. **Esc** oder die Schaltfläche oben rechts schließt sie; ein Ziehen brechen Sie dort ab, indem Sie außerhalb einer Gruppe loslassen.

![Reiter Plan: Gruppen mit Datum und Thema, nach Tagen geordnet](../../screenshots/pitch/35-presentation-plan.jpg)

## Mit einem Raster bewerten {#grading}

Der Reiter **Bewerten** zeigt den Plan nach Tagen, unter jeder Gruppe ihre Mitglieder, jeweils mit Stand (fertig bewertet, teilweise, noch offen) und Ergebnis. Er öffnet beim ersten Vortrag von heute, der noch nicht fertig bewertet ist. Wählen Sie links jemanden (oder mit ↑/↓), tippen Sie für jedes Kriterium eine Stufe oder Note an und schreiben Sie die Kommentare; **Weiter** folgt dem Plan. Auf dem Handy ist die Liste ein Auswahlfeld mit Pfeilen. Die Überschrift zeigt Thema, Tag und Platz im Plan. Das Ergebnis steht unter jeder Note. **Note selbst festlegen** (bei Punkten: **Punkte selbst festlegen**) ersetzt das berechnete Ergebnis; leeren Sie das Feld, gilt wieder das berechnete.

Ein KI-Agent, dem Sie das [Vorschlagen von Kriterien](./agents#criterion-suggestions) erlaubt haben, füllt Raster als Vorschlag aus: Ein Roboter-Symbol zeigt, bei wem einer offen ist, und beim Ergebnis stehen ein **KI**-Abzeichen und die Begründung des Agenten. Eine solche Note zählt erst, wenn Sie **KI · Bestätigen** klicken.

**Ergebnisse** zeigt alle Schüler:innen unter ihrer Gruppe mit jeder Note des Rasters; ein Stift markiert ein selbst festgelegtes Ergebnis, ein Personensymbol ein Mitglied, das von seiner Gruppe abweicht. Ein Name öffnet dort das Bewerten. **Einstellungen** enthält Kategorie, Gewicht, Halbjahr und Notenschlüssel der Spalte und löscht die ganze Präsentation. **Senden** gibt die Raster den Schüler:innen ([unten](#send)).

Der Reiter **Raster** zeigt das Raster wie gedruckt. **Im Raster-Editor bearbeiten** öffnet es in der Bibliothek; solange nichts bewertet ist, übernimmt die Präsentation die Änderungen sofort, und **Anderes Raster wählen** tauscht es aus.

Ändert sich das Raster in Ihrer Bibliothek nach der ersten Bewertung (hier oder aus einem anderen Kurs), zeigt der Reiter Raster einen Hinweis mit der Zahl der Änderungen. **Änderungen ansehen** listet jede Änderung mit eigenem Häkchen (neue, geänderte, verschobene oder entfernte Kriterien, Gewichte, Stufen, Noten), sodass Sie nur einen Teil übernehmen können; was Sie auslassen, wird beim nächsten Mal wieder angeboten. Würde eine Änderung vergebene Bewertungen ungültig machen (ein Kriterium mit Werten entfällt, eine Stufe gibt es nicht mehr, die Bewertungsart ändert sich, eine ganze Note entfällt), listet Examance alle betroffenen Schüler:innen und jedes Kriterium rot auf und fragt nach einer Bestätigung. Werte entfernter oder ungültiger Kriterien bleiben gespeichert und erscheinen beim Bewerten als „Früher“, zählen aber nicht mehr; eine entfernte Notenspalte kommt in den Papierkorb. Berechnete Ergebnisse werden neu berechnet, selbst festgelegte bleiben.

**Gewichte für diesen Kurs** ändert die Gewichte (bei einem Punkteraster die Faktoren) der Kriterien nur für diese Präsentation, ohne das Raster in der Bibliothek zu ändern. So geänderte Zeilen sind markiert; **Wie im Raster** stellt den Wert aus der Bibliothek wieder her. Übernehmen Sie später Änderungen aus der Bibliothek, bleiben hier gesetzte Gewichte, außer Sie haken sie an.

![Reiter Bewerten: Inhalt für die Gruppe, Vortrag je Person](../../screenshots/pitch/36-rubric-grading.jpg)

![Reiter Ergebnisse: jede Person unter ihrer Gruppe](../../screenshots/pitch/37-presentation-results.jpg)

## An Schüler:innen senden {#send}

Der Reiter **Senden** gibt jedem:jeder Schüler:in das ausgefüllte Raster, genauso wie Sie [korrigierte Prüfungen senden](./students#share-results): 1 die Schüler:innen, 2 der Weg (Zettel zum Austeilen, E-Mail, Artemis oder Mebis-Dateien), 3 der Schutz (nur Link, persönlicher Schlüssel oder Code; der Schlüssel geht nur bei Schüler:innen, die einen Aufkleber-Schlüssel aus einer Prüfung haben), der Code in der Nachricht und die Gültigkeit, 4 Vorschau und Versand. Schüler:innen mit fertig bewertetem Raster sind vorausgewählt; teilweise bewertete können Sie dazunehmen, sie tragen einen halb gefüllten Kreis. Jede Person bekommt ein PDF mit allen Noten des Referats. Einwände, Musterlösung, Notenschlüssel und Klassenstatistik gibt es bei Bewertungsrastern nicht. Solange ein Vorschlag eines KI-Agenten unbestätigt ist, lässt sich nichts senden. Erneutes Senden behält den Link einer Person; **Widerrufen** beendet ihn. Wird das Referat oder die Person gelöscht, werden ihre Links widerrufen.

## Gruppen {#teams}

Gruppen legen Sie im Reiter **Plan** an; sie gelten für alle Noten des Rasters. Jede:r Schüler:in ist in höchstens einer Gruppe. Wählen Sie links eine Gruppe, gilt jede Bewertung für alle Mitglieder. Jedes Kriterium, oder ein ganzer Abschnitt, hat eine Gruppenart:

- **Gemeinsam, einzeln änderbar** (Standard): Der Wert der Gruppe gilt für alle Mitglieder, und Sie können ihn für Einzelne ändern; die Zeile zeigt dann, dass sie abweicht, und **Wert der Gruppe übernehmen** stellt ihn wieder her.
- **Gemeinsam**: ein Wert für die ganze Gruppe. Sie können ihn auch bei einem Mitglied ändern; die Änderung gilt dann für die ganze Gruppe.
- **Einzeln**: Jede:r Schüler:in wird für sich bewertet. Diese Zeilen erscheinen nicht bei der Gruppe; wählen Sie dafür eine:n Schüler:in.

**Gruppen nach der Bewertung ändern.** Würde eine Änderung im Plan Bewertungen löschen, fragt Examance vorher und zeigt genau, was gelöscht wird. Wer eine bewertete Gruppe verlässt, verliert alle Bewertungen für dieses Referat oder Projekt; der Rest der Gruppe behält seine. Wer in eine bewertete Gruppe wechselt, übernimmt die Werte der Gruppe; Einzelkriterien bleiben leer. Eine bewertete Gruppe entfernen, **Gruppen bilden** und ein Artemis-Import löschen die Bewertung der ersetzten Gruppen. Gelöschte Bewertungen landen im [Papierkorb](trash.md).

### Artemis-Teamdateien {#artemis}

**Aus Artemis importieren** im Reiter Plan übernimmt die Gruppen aus einem Artemis-Teamexport (eine JSON-Liste mit `teamName`, `username`, `firstName`, `lastName`). Jeder Eintrag wird über den Artemis-Benutzernamen einer Person des Kurses zugeordnet, sonst über den Namen; eine Vorschau zeigt die Gruppen, Einträge ohne oder mit mehreren passenden Schüler:innen und Schüler:innen ohne Gruppe. **Übernehmen** ersetzt alle Gruppen. **Für Artemis exportieren** unter **Drucken / Exportieren** schreibt dasselbe Format. Benutzernamen kommen aus einer importierten Teamdatei oder beim Laden der Klassenliste aus Artemis; wer keinen hat, bekommt ein leeres `username`, und Examance fragt vor dem Export nach.

### Schüler:innen bilden Gruppen selbst {#team-signup}

**Gruppen per Link** im Reiter Plan öffnet einen Link für die ganze Klasse. Legen Sie die kleinste und größte Gruppe fest, ob die Schüler:innen ein Thema angeben, eine eigene Frage (zum Beispiel „Link zu eurem Repository“) und bis wann der Link offen bleibt (höchstens 90 Tage). Zeigen Sie den QR-Code im Unterricht oder teilen Sie den Link.

Pro Gruppe öffnet eine Person den Link, wählt alle Mitglieder aus, sich selbst eingeschlossen, aus den Mitschüler:innen, die noch in keiner Gruppe sind, und bestätigt. Jeder Name lässt sich nur einmal anmelden: Die Schüler:innen können es danach nicht mehr ändern. Um eine Gruppe zu ändern, verschieben Sie Schüler:innen im Plan; wen Sie aus einer Gruppe nehmen, der ist auf dem Link wieder frei.

Die Gruppen erscheinen als neue Gruppen im Plan, sobald Sie das Referat oder Projekt öffnen, mit Thema und Antwort auf der Gruppenkarte. Eine Gruppe, deren Mitglieder Sie inzwischen alle eingeteilt haben, wird nicht übernommen.

- Wer den Link hat, sieht die Namen der Schüler:innen ohne Gruppe. Teilen Sie ihn nur mit der Klasse. Die Schüler:innen tippen mindestens 3 Buchstaben eines Namens, um Mitschüler:innen zu finden.
- Mit **Nur mit Einmal-Code anmelden** drucken Sie Codes (**Codes drucken**) und geben jeder Gruppe einen; jeder Code gilt einmal. Dann zeigt der Link erst nach einem gültigen Code Namen an.
- Schüler:innen, die für dieses Referat oder Projekt schon eine Bewertung haben, stehen nicht auf dem Link; teilen Sie sie selbst ein.
- Neue Gruppen kommen ohne Ihre Bestätigung in den Plan, wenn Sie das Raster öffnen; ein Hinweis nennt jede mit ihren Mitgliedern.
- **Link schließen** beendet die Anmeldung; bereits angemeldete Gruppen bleiben im Plan. Löschen Sie das Raster aus dem Kurs, wird auch der Link geschlossen; er kommt beim Wiederherstellen nicht zurück. Die Löschfrage nennt angemeldete Gruppen, die noch nicht im Plan sind; sie werden mit gelöscht. Ihre Administration kann die Funktion für Ihr Konto abschalten; ein offener Link nimmt dann keine Gruppen mehr an, bereits angemeldete kommen noch in den Plan, und Sie können ihn schließen.

## Teilen {#sharing}

Erlaubt Ihre Administration das Teilen, macht **Teilen** ein Raster für Kolleginnen und Kollegen unter **Von anderen geteilt** sichtbar. Sie übernehmen es mit **In meine Raster übernehmen** und arbeiten mit ihrer Kopie. Ändern Sie Ihr Raster, zeigt deren Kopie eine neue Fassung an; **Neue Fassung übernehmen** zeigt zuerst, was sich an der Kopie ändert, und das Bestätigen übernimmt genau diese Fassung. Ändert sich das Original, während die Liste offen ist, zeigt Examance die neue Liste, statt eine ungesehene Fassung zu übernehmen. Wurde die Kopie inzwischen geändert, warnt die Liste, dass diese Änderungen ersetzt würden. Eine Kopie ist eine Abwandlung, die Sie weiterteilen dürfen; die geteilte Ansicht zeigt sie unter dem Original, sobald sie eigene Änderungen hat (siehe [Kopien und Abwandlungen](./sharing#forks)).

Gelöschte Raster landen im [Papierkorb](trash.md).
