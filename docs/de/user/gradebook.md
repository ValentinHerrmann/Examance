---
editLink: false
---

# Notenbuch {#gradebook}

Jeder [Kurs](courses.md) hat neben der Schülerliste den Reiter **Noten und Leistungsnachweise**. Dort sammeln Sie alles, was Sie außer schriftlichen Prüfungen bewerten (mündliche Mitarbeit, Referate, Projekte, Abfragen, praktische Leistungen), zusammen mit den Noten der Prüfungen des Kurses, und sehen gewichtete Durchschnitte je Halbjahr. Schriftliche Tests wie eine Stegreifaufgabe sind Prüfungen: Legen Sie sie unter **Prüfungen** an und verknüpfen Sie den Kurs, dann erscheinen ihre Noten hier von selbst.

![Notenbuch eines Kurses: Prüfungen, Abfragen und Referate nach Kategorien, mit Durchschnitten](../../screenshots/story/gradebook.jpg)

## Bewertungsschema wählen {#scheme}

Beim ersten Öffnen von **Noten und Leistungsnachweise** wählen Sie, wie im Kurs bewertet wird. Vorlagen:

- **Bayern Sek I**: Noten 1–6 mit Tendenzen (2+, 2-), große zu kleinen Leistungsnachweisen 2 : 1, dazu ein Durchschnitt für das ganze Schuljahr.
- **Bayern Oberstufe**: 0–15 Punkte, Klausuren zu kleinen Leistungsnachweisen 1 : 1, vier Halbjahre (1. bis 4.) über zwei Schuljahre in einem Kurs, jedes mit eigener Zeugnisnote und ohne Jahresschnitt.
- **Schriftlich : mündlich**: Noten 1–6, zwei Kategorien im Verhältnis 50 : 50.
- **Einfacher Durchschnitt**: alle Noten zählen gleich.

**Bewertungsschema** ändert es jederzeit:

- **Notenskala**: Noten 1–6 oder Punkte 0–15, mit oder ohne Tendenzen. Tendenzen (2+ … 6+, 1- … 5-; es gibt kein 1+ und kein 6-) sind nur Anzeige: 2+ und 2- zählen in jedem Durchschnitt als 2. Ändern Sie die Skala, wenn schon Noten eingetragen sind, fragt Examance nach und rechnet sie nach der amtlichen Tabelle um (z. B. 2+ = 12 Punkte, 10 Punkte = 2-); Prüfungsnoten werden ohnehin neu berechnet.
- **Kategorien** mit ihren Gewichten (2 : 1, 50 : 50, 3 : 2 …). Jede Bewertung zählt in einer Kategorie; die mit **Prüfungen** markierte Kategorie nimmt die Prüfungen des Kurses auf. Jedes Gewicht muss größer als 0 sein. Entfernen Sie eine Kategorie, in der schon Bewertungen zählen, fragt Examance nach und nennt, wie viele in die Standardkategorie wandern (Prüfungen in die mit **Prüfungen** markierte, alles andere in die erste andere Kategorie).
- **Halbjahre**: Jeder Zeitraum beginnt an einem Tag, den Sie als TT.MM. eingeben (etwa 15.02. für das 2. Halbjahr), und läuft bis zum Beginn des nächsten. Bewertungen ordnen sich nach ihrem Datum ein. Entfernen Sie einen Zeitraum, in dem schon Bewertungen zählen, fragt Examance nach; sie ordnen sich dann nach ihrem Datum in die übrigen Zeiträume ein.
- **Kurs läuft über zwei Schuljahre**: für einen Kurs wie in der Oberstufe, in dem alle Halbjahre zusammen zählen. Jeder Zeitraum sagt dann auch, ob er im 1. oder 2. Schuljahr liegt; das Schuljahr des Kurses ist das erste, und Daten im zweiten Jahr landen in dessen Halbjahren. Ein solcher Kurs hat keinen Schuljahresschnitt. Soll der Kurs wieder ein Jahr dauern, legen Sie alle Zeiträume zurück ins 1. Schuljahr.
- **Symbole** wie ++, +, o, -, --: was jedes in der Notenskala zählt. Ein Symbol ohne Wert ist nur eine Notiz und zählt nie. Steht im Feld etwas anderes als eine Zahl, wird es markiert, und **Speichern** wartet auf die Korrektur. Jedes Symbol braucht einen eigenen Namen. Benennen Sie eines um, ändert es sich in allen Noten und Mitarbeitsnotizen, die es verwenden; ein verwendetes Symbol lässt sich nicht entfernen. Ändert sich die Skala, werden die Werte eigener Symbole und die Punktestufen der Mitarbeit mit umgerechnet. Die Werte der Symbole sind frei; die Noten der Punktestufen und die Grenze für „gefährdet“ müssen auf der Skala liegen (Noten 1–6 bzw. 0–15 Punkte).

Wählen Sie später eine andere Vorlage, übernimmt sie Skala und Kategorien; Ihre Halbjahre (außer die Vorlage dauert eine andere Zahl von Schuljahren, wie die Oberstufe), eigenen Symbole und die Einstellungen zur Mitarbeit bleiben. Würde die Vorlage eigene Kategorien oder eigene Zeiträume ersetzen, fragt Examance vorher.

**Speichern** ist ausgegraut, solange etwas nicht stimmt; daneben steht der Grund, zum Beispiel ein Gewicht, das nicht größer als 0 ist, oder ein Beginn, der kein Datum ist. Schließen Sie das Fenster mit ungespeicherten Änderungen, fragt Examance **Änderungen verwerfen?**.

![Bewertungsschema: Skala, gewichtete Kategorien, Halbjahre und Symbole](../../screenshots/pitch/33-grade-scheme.jpg)

## Bewertungen {#items}

Eine Kurskarte (auf der Startseite und unter Kurse) zeigt die noch nicht fertigen Noten des aktuellen Halbjahrs, die neuesten zuerst, jeweils mit der Zahl der bewerteten Schüler:innen (etwa „18/25 bewertet“): eine Abfrage, ein Referat mit Bewertungsraster oder einen Zeitraum der mündlichen Mitarbeit. Tippen Sie eine an, um weiterzumachen: Es öffnet sich die Klassenliste, der Reiter Bewerten des Referats oder der Mitarbeitszeitraum. Bis zu drei werden gezeigt; **Alle anzeigen** öffnet die Notentabelle des Kurses. Ist nichts offen, heißt die Schaltfläche der Karte **Note eintragen**, sonst **Neue Note**.

**Neue Note** (oben rechts im Kurs oder auf einer Kurskarte) fragt, wie Sie bewerten: **Note direkt eintragen** (eine Note je Schüler:in in der Klassenliste), **Mit Bewertungsraster** (die Note ergibt sich aus Kriterien, für jede Art von Leistung), **Mitarbeit protokollieren** (mündliche Mitarbeit über das Halbjahr) oder **Aus Liste importieren**. Darunter stehen jeweils die Arten der Leistung, etwa Abfrage · Praktische Leistung · Referat; ein Tipp darauf legt sofort los, oder Sie tippen die Methode an und wählen die Art danach. Bei **Andere…** unter „Note direkt eintragen“ geben Sie der Note einen Namen. Alles andere ist ausgefüllt: das heutige Datum mit seinem Halbjahr, die Kategorie, die das Schema für diese Art vorsieht, die Skala des Kurses und Gewicht 1. Der Titel ist die Art; das Datum steht daneben. Danach öffnet sich die Klassenliste für die ersten Noten. Gespeichert wird die Bewertung mit ihrer ersten Note.

**Mündliche Mitarbeit** ist ein Sonderfall: Sie sammelt über einen Zeitraum viele kleine Einträge statt einer Note und schlägt daraus die Note vor. Siehe [Mitarbeit](participation.md).

**Weitere Einstellungen…** im selben Fenster öffnet stattdessen das ganze Formular, der Stift in der Spaltenüberschrift einer Bewertung öffnet es später. Der Titel der Spalte öffnet die Details: bei einem Bewertungsraster die Seite der Präsentation, bei einer Prüfung ihre Übersicht, bei mündlichen Noten die Mitarbeit. Einfache Noten haben keine eigene Seite; der Titel erklärt nur, dass Sie sie direkt in der Tabelle ändern. Es legt Titel, Art (mündliche Mitarbeit, Referat, Projektarbeit, Abfrage, praktische Leistung oder eine eigene Art), Kategorie, Datum, Halbjahr und Gewicht in der Kategorie an (1 normal, 2 doppelt, 0 gar nicht). Bewertet wird:

- in der Skala des Kurses (Noten oder Punkte),
- in der anderen Skala (Punkte in einem Notenkurs oder umgekehrt),
- in **Rohpunkten** mit Höchstpunktzahl und Notenschlüssel (zum Beispiel 17 von 20 Punkten),
- mit **Symbolen** aus dem Bewertungsschema.

Für die Durchschnitte wird alles in die Skala des Kurses umgerechnet: Punkte und Noten nach der amtlichen Tabelle (15 Punkte = 0,7, 14 = 1, 11 = 2 … 0 = 6), Rohpunkte über den Notenschlüssel, Symbole über ihre Werte. Eine Rohpunkte-Spalte zeigt in der Tabelle die Note, die Punkte klein darunter.

**Nicht in die Durchschnitte einrechnen** lässt eine Bewertung in der Tabelle stehen, ohne dass sie zählt.

**Gruppen.** Referate und Projekte können Gruppen haben. In der Klassenliste bekommt eine Gruppe eine Note, die jedes Mitglied übernimmt; einzelne Mitglieder ändern Sie danach, ihre eigene Note bleibt dann erhalten. Mitglieder, die den Kurs verlassen haben, werden übersprungen. Löschen Sie die Note der Gruppe, verschwindet sie bei jedem Mitglied, das noch die Gruppennote trägt. Mit einem [Bewertungsraster](criterion-sheets.md#teams) bewerten Sie Gruppen direkt im Raster.

**Prüfungen**, die mit dem Kurs verknüpft sind, erscheinen von selbst, mit der Note aus dem Notenschlüssel der jeweiligen Prüfung. Zeigt die Notenseite eine neu verknüpfte Prüfung zum ersten Mal, fragt sie, in welcher Kategorie die Prüfung zählt; die Prüfungskategorie ist nur für eine Schulaufgabe vorgeschlagen, andere Prüfungen beginnen in der anderen Kategorie. **Später** fragt beim nächsten Besuch erneut. Der Stift in der Spaltenüberschrift der Prüfung legt Kategorie, Gewicht und Halbjahr fest, ihr Titel öffnet die Prüfung. Noten noch nicht fertig bewerteter Prüfungen stehen kursiv und zählen noch nicht. Damit die Note einer Person erscheint, muss sie in der Prüfung mit dem Kurs verbunden sein (auf der Seite „Schüler:innen“ der Prüfung übernommen oder abgeglichen). Hat ein:e Schüler:in in einer Prüfung mehrere bewertete Arbeiten (etwa nach einer Nachschrift), zählt keine und die Zelle zeigt **?**, bis Sie über der Tabelle **Arbeit auswählen** klicken und die Arbeit wählen, die zählt.

## Noten eintragen {#entry}

**In der Tabelle.** Tippen Sie auf eine Zelle: Direkt dort öffnet sich ein kleines Fenster mit dem Namen, den Notenknöpfen, einer Notiz und **Ganze Klasse…** für die Klassenliste dieser Bewertung.

- **Noten**: eine Reihe 1 bis 6. Ist eine Note gewählt, fügen **+** und **−** daneben eine Tendenz hinzu (es gibt kein 1+ und kein 6−). Tendenzen sind nur Anzeige und zählen wie die ganze Note. Einzelnoten sind immer ganze Noten: Eine Note mit Nachkommastelle, ob eingetippt, importiert oder aus einem Prüfungs- oder Notenschlüssel, einem Bewertungsraster oder einer anderen Skala, zählt als nächste ganze Note, genau x,5 als die bessere (2,7 wird 3, 2,5 wird 2; 10,5 Punkte werden 11). Durchschnitte behalten ihre Nachkommastellen, und die Statistik einer Prüfung behält die genauen Noten ihres Schlüssels (1,3 bleibt 1,3).
- **Punkte 0–15**: sechs Gruppen wie die Noten (15–13, 12–10, 9–7, 6–4, 3–1, 0). Ein Tippen auf eine Gruppe zeigt ihre genauen Punkte.
- **Rohpunkte**: ein Zahlenfeld bis zur Höchstpunktzahl. **Symbole**: je ein Knopf.
- **Mit Maus und Tastatur** ist ein Feld zum Tippen bereit: Geben Sie `2-`, `2+`, `11` oder ein Symbol ein und drücken Sie Enter. Die Note wird gespeichert, und das Fenster springt zur nächsten Person derselben Spalte. Die Pfeiltasten gehen nach oben und unten, Esc schließt.

**Die Klassenliste** ist für Handy oder Tablet im Unterricht gemacht:

- **Liste**: die ganze Klasse mit je einer Reihe von Notenknöpfen; ein Tippen speichert.
- **Einzeln nacheinander**: eine große Karte je Schüler:in mit großen Notenknöpfen und einer Notiz auf Wunsch. Nach jeder Note geht es von selbst weiter (abschaltbar mit **Nach der Note weiter**); nach einer bloßen Ziffer wartet es kurz, damit Sie noch **+** oder **−** tippen können, was sofort weitergeht.
- Das Zahnrad oben öffnet die Einstellungen der angezeigten Bewertung.

Jede Note wird sofort gespeichert. Eine Meldung unten zeigt, was gespeichert wurde, mit **Rückgängig** für einige Sekunden. Ein erneutes Tippen auf die gewählte Note ändert nichts; **✕** entfernt die Note (sie kommt in den [Papierkorb](trash.md)).

## Noten importieren {#import}

Noten, die Sie schon anderswo haben, etwa in einer Tabelle, einer Notiz-App oder Mebis, übernehmen Sie mit **Noten importieren** oben auf der Seite, der Kachel **Aus Liste importieren…** in **Neue Note** oder dem Import-Knopf oben in der Klassenliste einer Bewertung.

**Einfügen oder Datei wählen.** Drei Arten von Listen werden gelesen:

- **Freier Text**, eine Person je Zeile: auf Wunsch die Nummer der Klassenliste, der Name, dann eine oder mehrere Noten.

  ```text
  1 Anna Berg 2-
  2 Berg, Tom 3+ 2
  Clara Dorn 11
  ```

- **Eine Tabelle oder CSV-Datei** mit Kopfzeile: eine Spalte `Name` (oder `Nachname` und `Vorname`), auf Wunsch `Nr.` für die Nummer der Klassenliste, dann je Note eine Spalte. Eine Spalte `Notiz` oder `Bemerkung` direkt nach einer Notenspalte wird zur Notiz dieser Note.

  ```text
  Name;Mündlich;Notiz;Referat
  Anna Berg;2;gute Fragen;1-
  Tom Berg;3+;;2
  ```

  Eine Tabelle ohne Kopfzeile geht auch (Name und Noten, getrennt durch Tabulator oder `;`).

- **Eine Mebis-Bewertungstabelle** (CSV-Download einer Aufgabe): die Note kommt aus der Spalte „Bewertung“, das Feedback wird zur Notiz.

**Vorschau.** Gespeichert wird erst, wenn Sie bestätigen:

- **Jede Notenspalte wird eine eigene Bewertung.** Wählen Sie ihre Art (nichts ist vorgewählt); die Spaltenüberschrift ist der Titel, den Sie ändern können. Eine Liste ohne Kopfzeile wird nach der Art benannt („Mündliche Mitarbeit“, „Mündliche Mitarbeit 2“). Das Datum ist heute; ändern Sie es später in den Einstellungen der Bewertung. Aus der Klassenliste einer Bewertung gestartet, füllt die erste Spalte diese Bewertung, weitere Spalten werden neue.
- **Schüler:innen** werden am Namen erkannt (in beliebiger Reihenfolge: „Anna Berg“ und „Berg, Anna“ sind gleich); hat eine Zeile eine Nummer der Klassenliste, muss sie ebenfalls zu dieser Person passen, sonst bleibt die Zeile unzugeordnet. Die Vorschau listet jedes zugeordnete Paar. Zeilen, die zu niemandem oder zu mehreren Schüler:innen passen, bekommen eine Schülerliste zur Auswahl oder werden übersprungen.
- **Spalten, die Sie nicht möchten**, schalten Sie mit **Diese Spalte nicht importieren** ab.
- **Noten werden auf der Skala des Kurses gelesen**, wie getippt: `2-`, `2+`, `11` oder ein Symbol. Zellen, die nicht zur Skala passen, werden aufgelistet und nicht übernommen.
- **Vorhandene Noten** bleiben, außer Sie schalten **Vorhandene Noten überschreiben** ein; die Vorschau listet jede Änderung („3 → 2“).

Nach dem Import bietet eine Meldung unten **Rückgängig** für den ganzen Import an. Die Liste wird nur in Ihrem Browser gelesen.

![Eingefügte Liste importieren: Namen der Klasse zugeordnet, Art gewählt, Vorschau vor dem Import](../../screenshots/pitch/32-grade-import.jpg)

## Durchschnitte und Zeugnisnoten {#averages}

Die Tabelle zeigt immer den ganzen Kurs, meist ein Schuljahr (zwei bei einem Kurs über zwei Schuljahre): alle Noten nach Datum, mit einer gestrichelten Linie, wo ein neues Halbjahr beginnt. Nach den Noten folgen je Halbjahr der gewichtete Durchschnitt jeder Kategorie (nur bei zwei oder mehr Kategorien), der Halbjahresschnitt und die Zeugnisnote und, wenn das Schema es vorsieht, der Schnitt des ganzen Schuljahrs mit der Jahreszeugnisnote. Mit Schuljahresschnitt ist die Zeugnisnote des letzten Halbjahrs die des Schuljahrs: Sie steht beim Schuljahr, frühere Halbjahre behalten ihre eigene (Zwischenzeugnis). Durchschnitte haben zwei Stellen und werden nie gerundet. Der Klassendurchschnitt ist die erste Zeile. Ausgetretene Schüler:innen sind ausgegraut.

In der Spalte **Zeugnis** tragen Sie die Note ein, die Sie für das Halbjahr selbst festlegen; sie ändert die Durchschnitte nicht. Solange keine eingetragen ist, steht dort ein Vorschlag aus dem Halbjahres- bzw. Schuljahresschnitt in blasser farbiger Schrift: bei Noten bis x,50 die x, ab x,56 die x+1; zwischen x,51 und x,55 die x+1 mit einem kleinen Pfeil-Symbol, weil auch die x noch möglich ist. Bei Punkten wird einfach gerundet. Eine eingetragene Zeugnisnote ist farbig hinterlegt.

## Die Tabelle lesen {#reading}

- **Farben**: Jeder Durchschnitt ist in der Farbe der Notenstufe hinterlegt (grün gut, rot schwach); die Noten selbst stehen auf einem kleinen Schild vor der Verlaufsfüllung. Vorläufige Prüfungsnoten bleiben ohne Farbe.
- **Schraffierte Zellen**: Eine Note fehlt, obwohl mindestens die Hälfte der Klasse schon eine hat.
- **Schuljahresschnitt** (oder, ohne einen solchen, der Schnitt des letzten Halbjahrs): Der Pfeil vergleicht die letzten drei Noten mit den früheren (nach oben = besser); die kleine Zahl darunter ist der Abstand zum Klassenschnitt, grün, wenn besser. Ein roter Rahmen und ein Warndreieck am Namen markieren gefährdete Schüler:innen. Die Schwelle legen Sie im Bewertungsschema fest (leer: 4,5 oder schlechter bzw. unter 5 Punkten).
- **Verlauf**: Jede Notenzelle ist in der Farbe ihrer Note gefüllt, je höher, desto besser, und die Füllung geht weich in die Nachbarnote über, sodass die Zeile wie ein Diagramm aussieht; zwischen zwei gleichen Noten bleibt sie flach. Leere Zellen zwischen zwei Noten werden grau und ohne Stufen überbrückt. Die Spalte **Verlauf** zeigt dasselbe als kleines Diagramm (gestrichelt der Klassenschnitt); mit Schuljahresschnitt erscheint sie, wenn Sie das Schuljahr aufklappen.
- **Zeile Klassendurchschnitt**: die erste Zeile. Die sechs kleinen Balken zeigen, wie viele Noten auf jede Notenstufe fallen; ihr Diagramm zeigt den Klassenschnitt über die Zeit mit der Spanne von der besten bis zur schlechtesten Note.
- **Spalten**: Eine Notenspalte zeigt nur das Symbol der Art und das Datum; mit der Maus darüber sehen Sie den Titel, ihr Info-Symbol zeigt die Details, den Link zu Bewertungsraster, Prüfung oder Mitarbeit und **Bearbeiten**. Die Schnitte jedes Halbjahrs sind zu einer schmalen Spalte in der Farbe des Halbjahresschnitts eingeklappt: Ein Klick auf den Namen des Halbjahrs klappt sie auf und zu, ein Klick auf **Ø** darunter sortiert. Vom Schuljahr steht nur der Schnitt (mit Trendpfeil) da, bis Sie es aufklappen; dann kommen der Abstand zur Klasse, die Jahreszeugnisnote und der Verlauf dazu. Die Notenspalten teilen sich die Breite gleichmäßig; seitlich scrollt die Tabelle erst, wenn sie zu schmal würden. Kurse ohne Schuljahresschnitt öffnen das letzte Halbjahr. Ihre Wahl merkt sich dieser Browser je Kurs.
- **Scrollen**: Die Tabelle scrollt in ihrem eigenen Feld, das den Bildschirm füllt; die Erklärung steht an seinem Ende.
- **Sortieren**: Ein Klick auf eine Spaltenüberschrift sortiert die Besten nach oben, ein zweiter die Schwächsten, ein dritter stellt die Klassenliste wieder her. Ausgetretene Schüler:innen bleiben immer unten.
- **Schuljahr einer Person**: Ein Klick auf den Namen zeigt das ganze Schuljahr in einem Diagramm, die Halbjahres- und Kategorienschnitte neben denen der Klasse und in welchem Viertel der Klasse die Person liegt.
- **Auf dem Handy** ist jede:r Schüler:in eine kleine Karte: oben Name, Schnitt und Trend (sie bleiben beim Scrollen durch die Karte sichtbar), darunter die Noten als Leiste von Kacheln nach Datum, gefüllt wie die Tabellenzellen (gestrichelt, wo ein Halbjahr beginnt) und eine Zeile mit den übrigen Halbjahresschnitten. Eine Zeugnisnote steht nur dann in Klammern hinter ihrem Schnitt, wenn Sie sie anders als den Vorschlag festgelegt haben; ein Tipp auf einen Schnitt (auch den oben) legt die Zeugnisnote fest. Ein Tipp auf Symbol und Datum einer Kachel zeigt dieselben Details wie in der Tabelle. Die Karte der Klasse steht zuerst. Ein Tipp auf eine Kachel ändert die Note; die Liste über den Karten wählt die Reihenfolge.

## Datenschutz {#privacy}

Noten, Notizen, Titel und Gruppen werden verschlüsselt und dort gespeichert, wo Ihre Ergebnisse liegen: auf dem Server im Modus „alles auf dem Server“, nur in diesem Browser im Hybrid-Modus. Beim [Wechsel des Speichermodus](settings.md#switching) ziehen sie mit um, sie sind Teil einer [Sicherung](backup.md) des ganzen Arbeitsbereichs, kommen beim Löschen in den [Papierkorb](trash.md) und gehören zum Datenexport und zur Löschung einer Person unter **Verlauf**.
