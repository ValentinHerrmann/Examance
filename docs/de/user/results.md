---
editLink: false
---

# Ergebnisse und Auswertung

Jede Prüfung endet mit drei Schritten in der Seitenleiste: **Ergebnisse** zeigt die Notenverteilung, Kennzahlen und Grenzfälle, **Einsicht** gibt die korrigierten Prüfungen an die Schüler:innen weiter (Reiter **An Schüler:innen senden**, siehe [Ergebnisse teilen](#share)) und sammelt ihre Einsprüche (Reiter **Einsprüche**), und **Export** exportiert Übersichtsblatt, korrigierte Prüfungen und mehr für Ihre Unterlagen, siehe [Export](#archive). Die **Auswertung** in der Navigationsleiste fasst mehrere Prüfungen zusammen. Beide lesen dieselben verschlüsselten Ergebnisse; auf dem Server wird nichts berechnet.

![Prüfungsergebnisse](../../screenshots/pitch/08-results.jpg)

## Notenschlüssel {#grading-key}

Der Notenschlüssel legt fest, welcher Prozentwert welche Note (1 bis 6) ergibt. Sie bearbeiten ihn im Schritt **Ergebnisse**, neben der Verteilung (auf schmalen Bildschirmen darunter); Änderungen zeigen sich sofort in den Diagrammen und werden mit **Speichern** gesichert, das erscheint, sobald Sie etwas ändern. Wählen Sie eine Voreinstellung oder legen Sie eigene Grenzen fest:

| Voreinstellung | Note 4 ab |
|---|---|
| **Klassisch** | 50 % |
| **Oberstufe** | 40 % |
| **Gleichmäßig** | gleichmäßig verteilte Grenzen |
| **Individuell** | Ihr eigener Mindestprozentwert je Note |

Beim Korrigieren werden die aktuelle Note und die Punkte bis zur nächsten Note laufend angezeigt. Die Statistik verwendet denselben Schlüssel.

## Prüfungsstatistik {#distribution}

Drei Diagramme zeigen, wie die Klasse abgeschnitten hat. Alle lesen sich vom **besten Ergebnis links** zum schlechtesten rechts und färben ihre Balken nach Note (1 dunkelgrün bis 6 dunkelrot).

1. **Notenverteilung**: immer die volle Skala von 1 bis 6, auch wenn eine Note nicht vorkommt. Eine Note, die niemand erreicht hat, ist ebenfalls eine Aussage. Grenzfälle sind dunkler abgesetzt: **„+“** oben im Balken (knapp unter der besseren Note), **„−“** unten (knapp über der schlechteren Note).
2. **Prozentverteilung**: alle Prozentbereiche in gleich breiten Schritten von höchstens 5 %. Die Schrittweite richtet sich nach dem Notenschlüssel, sodass jede Notengrenze auf einer Balkengrenze liegt und kein Balken zwei Noten mischt (zum Beispiel 2,5-%-Schritte beim klassischen Schlüssel mit Grenzen wie 62,5 %). Bereiche nennen zuerst die obere Grenze (100–85 %), passend zur Achse.
3. **Kombiniertes Diagramm**: die Prozentbalken vor den Notenbalken, jeder Notenbalken beschriftet mit Note, Bezeichnung, Anzahl und Anteil. Ein Streifen darüber markiert den **Durchschnitt (●)** und den **Median (◇)** und zeigt Durchschnitt ± Standardabweichung als Klammer; eine feine Kurve hinter den Balken zeigt zum Vergleich die Normalverteilung mit diesen Werten.

Feste Beschriftungen (Noten, Notenbezeichnungen, Bereiche) sind grau; Werte, die sich beim Weiterkorrigieren ändern (Anzahlen, Anteile), sind weiß. Wo Balken zu schmal für eine Beschriftung sind, bleibt an jeder Notengrenze eine Beschriftung stehen, und der Tooltip zeigt den Rest.

### Kennzahlen {#figures}

Die Zeile über den Diagrammen zeigt den **Notendurchschnitt** der Klasse, die **Bestehensquote** (Note 4 oder besser; bei einem Schlüssel mit 0–15 Punkten ab 5 Punkten; leer bei anderen Schlüsseln), die **durchschnittliche Punktzahl** sowie **Mittelwert**, **Median** und **Standardabweichung** der Prozentwerte. Ein Klick auf den Namen einer Kennzahl erklärt sie. Notendurchschnitt, Ø Punkte, Ø Prozent und Median sind in der Farbe der Note eingefärbt, der sie entsprechen.

### Grenzfälle {#borderline}

Die Kachel **Grenzfälle** zählt die knappen Fälle, und eine Tabelle unter dem kombinierten Diagramm listet jede Abgabe knapp an einer Notengrenze auf:

- **+** bedeutet höchstens **0,75 Punkte** unter der nächstbesseren Note;
- **−** bedeutet höchstens **0,5 Punkte** über der Untergrenze der eigenen Note (genau auf der Grenze zählt als −).

![Grenzfälle und Notenverteilung](../../screenshots/guide/results-borderline.jpg)

Jede Zeile nennt die erreichten Punkte, die Grenze in Punkten und den Abstand dazu. Ein Klick auf eine Zeile öffnet die Abgabe in der Korrektur, weiterhin anonym, mit derselben Nummer. Nützlich für einen zweiten Blick, bevor Sie die Prüfungen zurückgeben.

### Teilweise korrigierte Abgaben {#partial}

Abgaben, bei denen noch nicht alle Aufgaben korrigiert sind, fließen mit einem **vorläufigen Prozentwert** ein, berechnet über die bisher korrigierten Aufgaben. Diese Anteile sind in einem helleren Ton dargestellt, damit eine halb korrigierte Klasse nicht wie ein fertiges Ergebnis aussieht. In der Grenzfall-Tabelle zählen die Punkte der bisher korrigierten Aufgaben.

### Diagramme herunterladen {#charts-download}

Das Download-Menü (Pfeilsymbol) jedes Diagramms speichert es als **SVG**, **PDF** oder **PNG** mit transparentem Hintergrund und dunkler Schrift, bereit für eine helle Seite oder eine Folie. SVG und PDF sind Vektorgrafiken; PNG wird in 8K (7680 × 4320) erzeugt, auf iPads und anderen Geräten mit wenig Speicher in 4K (3840 × 2160).

## Ergebnisse exportieren {#export}

Der **CSV-Export** der Noten, zum Beispiel für die Notenverwaltung der Schule, enthält Pseudonym, Ersatzcode, Name, Punkte, Maximalpunktzahl, Prozentwert und Note.

**Sichern / Weitergeben** an einer Prüfung (im Menü ihrer Karte in der Prüfungsliste oder in der **Übersicht** der Prüfung) mit dem Format **Lesbares ZIP** bündelt eine Prüfung in einer einzigen ZIP. Wählen Sie die Teile, die Sie brauchen:

| Teil | Enthält |
|---|---|
| **Korrigierte Scans (PDF)** | jede Abgabe mit eingezeichneten Korrekturen und [ausgefüllten Punktekästchen](./grading#score-boxes); auch teilweise korrigierte (Dateiname mit `_teilweise`, unkorrigierte mit `_unkorrigiert`); der Name steht in Rot oben auf jeder Seite |
| **Alle korrigierten Arbeiten in einer PDF (zum Ausdrucken)** | eine Datei, nach Namen sortiert |
| **Zusammenfassung (PDF)** | Metadaten, Notenschlüssel in Punkten und Prozent, Durchschnitt, das kombinierte Diagramm und die Schülerliste mit Punkten und Noten, teilweise korrigierte hervorgehoben |
| **Noten (CSV)** | Excel-kompatible Notenliste |
| **Kompilierte Angabe und Lösung (PDF)** | die Blätter mit Angabe und Lösung (das Kompilieren kann etwas dauern) |
| **LaTeX-Quelltext** | eine eigene ZIP mit Prüfung und Lösung, ihren Dateien und dem Logo, bereit für Overleaf (Compiler XeLaTeX); nur mit diesem Teil lässt sich die ZIP später (ohne Ergebnisse) wieder importieren |

::: warning Klarnamen, unverschlüsselt
CSV und ZIP enthalten **Klarnamen** und sind **nicht verschlüsselt**. Bewahren Sie sie nur an sicheren Orten auf und löschen Sie sie nach der Verwendung. Jeder ZIP-Export wird protokolliert.
:::

Die ZIP enthält keine Mebis-Option: Rückmeldedateien für Mebis gibt es nur unter [Ergebnisse teilen](#share).

Für eine verschlüsselte Kopie, die sich wieder importieren lässt, wählen Sie stattdessen **Wieder importierbare, passwortgeschützte Sicherung**, siehe [Sicherung und Übertragung](./backup#exam-backup).

### Dateinamen {#file-names}

Jede heruntergeladene Datei einer Prüfung beginnt mit dem Prüfungsdatum, damit sie sich im Ordner nach Datum sortiert, gefolgt von Fach, Klasse, Prüfungsart und Nummer, zum Beispiel `2026-11-05_Informatik_10a_Kurzarbeit_1_Loesung.pdf`. Dateien einzelner Schüler:innen tragen danach den Namen (`…_Kurzarbeit_1_Mustermann_Max.pdf`). Fehlt ein vollständiges Datum, steht `0000-00-00` am Anfang; sind Fach, Klasse, Prüfungsart und Nummer leer, folgt der Titel der Prüfung. Umlaute werden umschrieben (`ü` wird `ue`), Leerzeichen werden zu `_`.

## Ergebnisse teilen {#share}

Der Reiter **An Schüler:innen senden** im Schritt **Einsicht** gibt jedem:jeder Schüler:in die korrigierte Prüfung. Er ist eine Seite mit vier nummerierten Schritten: 1 die Schüler:innen, 2 der Weg (Zettel zum Austeilen, E-Mail, Artemis oder Mebis-Dateien) mit seiner Einrichtung und der Sprache der Nachricht, 3 Schutz und Optionen (Linkschutz, Schlüssel bzw. Code in der Nachricht, Musterlösung, Notenschlüssel, Klassenstatistik, Gültigkeit), 4 Vorschau und Versand; die Schaltfläche zum Senden bleibt unten sichtbar. Darunter stehen die aktiven Links, die sich widerrufen lassen, alle auf einmal mit **Alle Links widerrufen**. Einzelheiten: [Korrigierte Prüfungen mit Schüler:innen teilen](./students#share-results).

## Die Seite Export {#archive}

Der Schritt **Export** sammelt, was Sie für Ihre Unterlagen aufbewahren möchten.

**Archiv als ZIP** ist die Hauptaufgabe der Seite. Haken Sie an, was hineinkommt: zuerst die Ergebnisse (**Korrigierte Scans (PDF)**, **Alle korrigierten Arbeiten in einer PDF (zum Ausdrucken)**, **Zusammenfassung (PDF)**, **Noten (CSV)**), zuletzt die Quellen (**Kompilierte Angabe und Lösung (PDF)**, **LaTeX-Quelltext**). Am Anfang ist alles Verfügbare angehakt. Mit **Zusätzlich eine Sicherung** kommt eine eigene, passwortgeschützte Datei dazu, die Examance wieder importieren kann (siehe [Sicherung und Übertragung](./backup#exam-backup)). Dann starten Sie mit **ZIP herunterladen**. Ist der Export fertig, nennt die Seite den Dateinamen. Das ZIP enthält personenbezogene Daten Ihrer Schüler:innen und ist nicht verschlüsselt. Bewahren Sie es so sorgfältig auf wie die Prüfung selbst.

**Einzelne PDFs** stehen auf breiten Bildschirmen daneben, sonst darunter:

- **Übersichtsblatt der Ergebnisse** (Prüfungsdaten, Notenschlüssel, Statistik und die Ergebnisse aller Schüler:innen).
- **Alle korrigierten Arbeiten (Druck-PDF)**: alle korrigierten Scans mit eingebrannten Anmerkungen in einer nach Namen sortierten Datei. Unter **Druckoptionen** wählen Sie, ob jede Arbeit auf einem neuen Blatt beginnt oder die Arbeiten direkt hintereinander stehen. Gibt es Einsprüche, wählen Sie dort auch, wie sie mitgedruckt werden. Diesen Teil gibt es nur, wenn die Funktion Scans eingeschaltet ist.

Beide Dateien entstehen erst, wenn Sie **PDF erstellen** wählen. Danach zeigt die Seite eine Vorschau, **PDF herunterladen** und **Neu erstellen**. Ändern Sie eine Druckoption, ist die alte Druck-PDF veraltet: Die Seite meldet **Einstellungen geändert, neu erstellen.** und bietet sie nicht mehr an.

## Auswertung über mehrere Prüfungen {#analytics}

Die **Auswertung** fasst mehrere Prüfungen zusammen. Die Seite zeigt zuerst, was Aufmerksamkeit braucht: die Kennzahlen, Hinweise, die [Aufgaben](#topics), die [Varianten](#variant-fairness), das Histogramm und unten die Statistiken gelöschter Prüfungen. Solange keine Abgabe bewertet ist, steht dort **Noch nichts ausgewertet** mit **Zu den Prüfungen**; die Statistiken gelöschter Prüfungen bleiben sichtbar. Lässt sich die Seite nicht laden, wählen Sie **Erneut versuchen**.

Das **Histogramm der Gesamtergebnisse** ordnet alle vollständig korrigierten Abgaben nach dem Anteil der Maximalpunkte ihrer Prüfung in 5-%-Bereiche ein. Wie die Statistik einer Prüfung zeigt es Notenbereiche, Mittelwert, Median, Standardabweichung und eine Normalverteilungskurve. Weil die Prüfungen verschiedene Notenschlüssel haben können, folgen Farben und Bereiche einem einheitlichen Referenzschlüssel (linear, bestanden ab 40 %).

![Auswertung über mehrere Prüfungen](../../screenshots/pitch/09-analytics.jpg)

### Persönliche Statistiken {#personal-statistics}

Examance führt für jede korrigierte Prüfung **persönliche Statistiken**: die Punkte pro Aufgabe und die Gesamtpunkte, ohne Namen, Scans, Anmerkungen oder eine Verbindung zu einem:einer Schüler:in, gemischt und so verschlüsselt, dass nur Sie sie lesen können. Sie werden beim Korrigieren automatisch aktualisiert, in beiden Speichermodi, und liegen auch dann auf dem Server, wenn die Ergebnisse selbst nur in einem Browser gespeichert sind.

Sie überdauern die Ergebnisse: Endet die Aufbewahrungsfrist einer Prüfung und werden ihre Ergebnisse gelöscht, zählt die Prüfung weiter in der Auswertung, und ihre Statistikseite zeigt die Diagramme mit dem Hinweis „persönliche Statistiken“. Dasselbe gilt in einem Browser, der die Ergebnisse eines Kontos im hybriden Modus nicht enthält.

- **Alle Ergebnisse einer Prüfung löschen** löscht auch ihre persönlichen Statistiken.
- **Eine Prüfung löschen** fragt, ob sie erhalten bleiben sollen („In meinen persönlichen Statistiken behalten“, vorausgewählt). Behaltene Statistiken gelöschter Prüfungen stehen unten in der **Auswertung**, wo Sie sie löschen können.
- **Meine persönlichen Statistiken löschen** auf der Statistikseite einer Prüfung entfernt sie, sobald keine Ergebnisse mehr vorhanden sind.
- Die passwortgeschützte Sicherung nimmt sie mit.

### Aufgaben mit schwachen Ergebnissen {#topics}

Die Tabelle **Qualität der Aufgaben und Fragen** beginnt mit den schwächsten Aufgaben. Jede Zeile nennt Themenschlagwort, Prüfungen, durchschnittliche Punktzahl und Qualitätsstatus. Die Prüfungen sind Links (eine gelöschte Prüfung steht nur als Text da), und der Name der Aufgabe öffnet die Aufgabe. Die Kennzahl **Auffällige Aufgaben (< 60%)** führt zu dieser Tabelle, sobald sie größer als 0 ist; liegt keine Aufgabe darunter, sagt die Tabelle das. Gibt es Aufgaben ohne Bewertung, blendet **Alle Aufgaben anzeigen (inkl. unbewertet)** sie ein. Jede Tabelle hat dafür ihren eigenen Schalter.

Von den Ergebnissen einer Prüfung führt **Auffällige Aufgaben** direkt hierher, wenn die Funktion Auswertungen eingeschaltet ist.

### Variantenfairness {#variant-fairness}

Für Aufgaben mit [Varianten](./exercises#variants) vergleicht die Auswertung, ob eine Fassung systematisch schwerer war als die andere. Das ist die Grundlage, um eine unfaire Variante zu überarbeiten.

![Vergleich der Varianten A und B](../../screenshots/pitch/09b-variant-comparison.jpg)
