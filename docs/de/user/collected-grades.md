---
editLink: false
---

# Sammelnoten {#collected-grades}

Eine **Sammelnote** fasst viele kleine Leistungen zu einer Note im [Notenbuch](gradebook.md) zusammen, etwa einen Kurztest in fast jeder Stunde, Hausaufgabenkontrollen oder Artemis-Aufgaben. Jede Leistung ist ein **Teil** mit Punkten; der Prozentsatz über alle Teile wird über den Notenschlüssel zur Note. Regeln legen fest, wie ein Teil zählt, wenn jemand am Testtag oder in der Stunde davor gefehlt hat.

Sie legen eine im Notenbuch mit **Neue Note → Sammelnote** an. Sie öffnet sich auf einer eigenen Seite mit den Reitern **Punkte** und **Einstellungen**; das Notenbuch zeigt das Ergebnis wie jede andere Note und öffnet die Seite, wenn Sie die Spalte antippen.

## Teile und Punkte {#parts}

- **Teil hinzufügen** fragt Titel, Datum, Höchstpunktzahl und bei Bedarf das Datum der Stunde davor ab (siehe [Regeln](#rules)).
- Tragen Sie die Punkte in die Tabelle ein; **Enter** springt zur nächsten Person. Dezimalkommas gehen. Ein Tipp auf den Kopf eines Teils bearbeitet oder löscht ihn.
- Ein leeres Feld ohne Fehltag zählt als **0**. Bei Schüler:innen, die später in den Kurs aufgenommen wurden, zählen Teile vor ihrem Eintrittstag nicht.
- **Zu prüfen:** Rot markiert und über der Tabelle gezählt sind Einträge, die nicht zusammenpassen: am Testtag gefehlt, aber mit Punkten, oder am Testtag da, aber ohne oder mit 0 Punkten. So fällt ein vergessener Fehltag oder eine fehlende Punktzahl auf.
- Die letzte Spalte zeigt Prozent und Note. Ein Tipp darauf setzt die Note von Hand; ein leeres Feld rechnet wieder. Eine von Hand gesetzte Note ist mit einem Stift markiert.
- Am Handy ist jede:r Schüler:in eine Karte mit den eigenen Teilen.

Jede Änderung lässt sich im Hinweis unten rückgängig machen.

## Regeln für Fehltage {#rules}

Das Menü (⋮) in einer Zelle markiert **am Testtag gefehlt** oder **in der Stunde davor gefehlt**. Fehltage werden als Datum gespeichert, eine Markierung gilt also für alle Teile an diesem Tag.

Unter **Einstellungen** legen Sie für beide Fälle fest, wie der Teil zählt:

| Regel | Höchstpunktzahl | Erreichte Punkte |
|---|---|---|
| Normal werten | zählt | zählen (fehlend = 0) |
| Nicht werten | zählt nicht | zählen nicht |
| Nicht werten, Punkte als Bonus | zählt nicht | zählen |
| Halb werten, Punkte als Bonus | zur Hälfte | zählen |
| Nur werten, wenn besser | zählt | zählen, aber nur wenn der Teil über dem eigenen Prozentsatz der anderen Teile liegt |
| Eigene Regel | 100 %, 50 % oder 0 % | ja oder nein, wahlweise „nur, wenn es hilft“ |

Standardmäßig zählt ein am Testtag verpasster Teil nicht, einer nach einer verpassten Stunde normal.

**Unterrichtszeiten**: Haken Sie Ihre Unterrichtstage an und tragen Sie die Stunden ein (etwa `5-6`). Die Stunde vor einem Teil ist der letzte Unterrichtstag vor seinem Datum; ändern Sie sie beim Teil, wenn eine Stunde ausfiel oder Ferien dazwischen lagen. Die Stunden zählen beim [Import von Fehltagen](#absences): Ein Teil-Fehltag zählt nur, wenn er Ihre Stunden berührt.

Notenschlüssel, Gewicht und Kategorie stehen im selben Reiter; eine Änderung rechnet alle Ergebnisse neu.

## Punkte importieren {#import}

**Punkte importieren…** liest:

- **Datei**: einen Punkteexport aus Artemis (CSV) oder Mebis. Jede Punktespalte wird ein Teil; die `Max`-Zeile von Artemis gibt die Höchstpunktzahl, Summen und Durchschnitte werden übersprungen, und Schüler:innen werden zuerst über den Artemis-Login, dann über den Namen zugeordnet.
- **Einfügen**: eine Liste mit Name und einer Punktespalte je Teil.
- **Artemis**: Verbinden Sie Ihren Artemis-Kurs, haken Sie die Quizze an und laden Sie die Ergebnisse direkt. Artemis liefert jedes Ergebnis in Prozent; daraus werden mit der Höchstpunktzahl des Teils Punkte, auf eine Nachkommastelle wie im Artemis-Export. Zum Lesen aus Artemis braucht es keine Freigabe durch die Administration.

Wählen Sie je Spalte einen neuen oder einen vorhandenen Teil. Neue Teile brauchen ein **Datum**: Tragen Sie es von Hand ein, es wird nie aus der Datei geraten (Artemis-Quizze bringen ihres mit). Die Vorschau zeigt die zugeordneten Zeilen, lässt die übrigen zuordnen und listet abweichende Punkte, die nur überschrieben werden, wenn Sie das einschalten.

## Fehltage importieren {#absences}

**Fehltage importieren…** liest den Fehlzeitenbericht Ihrer Schule (CSV mit Name, Vorname, Datum von und Datum bis). Examance übernimmt **nur** die Tage, an denen ein Teil geschrieben wurde, und die Stunden davor, nur für Schüler:innen dieses Kurses und nur als Datum. Gründe, Art der Absenz, andere Tage und andere Schüler:innen werden nie gespeichert, die Datei selbst auch nicht. Die Vorschau zeigt nur Anzahlen.

Ein Teil-Fehltag („befreit 3. bis 4. Stunde“) zählt nur, wenn diese Stunden Ihre Stunden an diesem Wochentag berühren. Legen Sie zuerst die Teile an und importieren Sie dann; nach neuen Teilen importieren Sie den Bericht erneut.
